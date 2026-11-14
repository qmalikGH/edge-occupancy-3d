/**
 * The occupancy simulation. It simulates people, not desks: every team gets a number of people, every person
 * has habits (favourite days, usual arrival, whether they book), and each day those habits turn into bookings,
 * no-shows, walk-ins and sensor readings. Pure function: same inputs → same output.
 */
import type { Manifest, OccupancyDay, OccupancyFile, Place, TeamInfo } from '../src/data/types.ts';
import { ASSUMPTIONS, type Assumptions, WEEKDAYS, type Weekday } from './assumptions.ts';
import { buildCalendar, type CalendarDay } from './calendar.ts';
import { type DayPattern, hhmm } from './daypattern.ts';
import { normal, type Rng, shuffle, stream, uniform, weighted } from './random.ts';

interface Team {
  info: TeamInfo;
  desks: number[]; // indices into places
  /** Desks of the other zones on the same floor, nearest zone first. */
  fallback: number[][];
  ratio: number;
  noShow: number;
  anchors: Set<Weekday>;
}

interface Person {
  id: string;
  team: Team;
  frequency: number;
  favourites: Set<Weekday>;
  books: 'always' | 'sometimes' | 'never';
  wholeDay: boolean;
  habitArrival: number;
  habitDeparture: number;
  weekOff: number; // -1: no week off
  offInSchoolHoliday: boolean;
  homeDesk: number;
}

/** One person's (or guest's) day at a desk. Times in minutes after midnight. */
interface Visit {
  arrive: number;
  leave: number;
  lunchFrom: number;
  lunchTo: number;
}

const NO_LUNCH = { lunchFrom: 0, lunchTo: 0 };

export function simulate(manifest: Manifest, pattern: DayPattern, a: Assumptions = ASSUMPTIONS): OccupancyFile {
  const seed = a.seed;
  const places = manifest.places;
  const slotStarts = Array.from({ length: a.slots.count }, (_, i) => a.slots.start + i * a.slots.minutes);
  const half = a.slots.minutes / 2;
  const toSlotFrom = (t: number) => clamp(Math.floor((t - a.slots.start) / a.slots.minutes), 0, a.slots.count);
  const toSlotTo = (t: number) => clamp(Math.ceil((t - a.slots.start) / a.slots.minutes), 0, a.slots.count);

  const teams = buildTeams(places, a);
  const people = teams.flatMap((t) => buildPeople(t, pattern, a));
  const guestDesks = places.flatMap((p, i) => (p.kind === 'desk' && p.floor === a.guests.floor ? [i] : []));
  const rooms = places.flatMap((p, i) => (p.kind === 'room' ? [i] : []));
  const desksOnFloor = new Map<number, number>();
  for (const p of places) if (p.kind === 'desk') desksOnFloor.set(p.floor, (desksOnFloor.get(p.floor) ?? 0) + 1);
  const officeDesks = teams.reduce((s, t) => s + t.desks.length, 0);

  const hSd = Math.sqrt(1 - a.person.habitShare);

  const days: OccupancyDay[] = buildCalendar(a.calendar).map((day): OccupancyDay => {
    if (day.closed) return { date: day.date, label: day.label, closed: day.closed };
    const dayRng = stream(seed, 'day', day.date);
    const cells = places.map(() => new Array<string>(a.slots.count).fill('0'));

    // 1. Who plans to come today?
    const teamMood = new Map(teams.map((t) => [t.info.id, Math.max(0.5, normal(stream(seed, 'mood', day.date, t.info.id), 1, a.teamDayNoise))]));
    const planned: Person[] = [];
    for (const p of people) {
      const r = stream(seed, 'plan', day.date, p.id);
      if (onLeave(p, day)) continue;
      if (r() < chanceToCome(p, day, teamMood.get(p.team.info.id) ?? 1, a)) planned.push(p);
    }

    // 2. Bookings are made in advance, in random order; each desk holds at most one booking per day.
    const bookedBy = new Int32Array(places.length).fill(-1);
    const bookFrom = new Int32Array(places.length);
    const bookTo = new Int32Array(places.length);
    const sitter = new Map<number, Visit>(); // desk → the visit of whoever actually sits there
    const deskOf = new Map<Person, number>();
    const taken = (i: number) => bookedBy[i] !== -1 || sitter.has(i);
    const wantsToBook = planned.filter((p) => p.books === 'always' || (p.books === 'sometimes' && stream(seed, 'books', day.date, p.id)() < 0.5));
    const bookers = new Set<Person>();
    for (const [n, p] of shuffle(dayRng, wantsToBook).entries()) {
      const desk = findDesk(p, taken, dayRng);
      if (desk < 0) continue;
      const from = p.wholeDay ? Math.min(a.booking.wholeDayFrom, p.habitArrival - 15) : p.habitArrival - 15;
      const to = p.wholeDay ? Math.max(a.booking.wholeDayTo, p.habitDeparture + 15) : p.habitDeparture + 15;
      bookedBy[desk] = n;
      bookFrom[desk] = toSlotFrom(from);
      bookTo[desk] = toSlotTo(to);
      deskOf.set(p, desk);
      bookers.add(p);
    }

    // 3. On the day: some bookers do not turn up; everybody else gets a concrete arrival, departure and lunch.
    const showsOnFloor = new Map<number, number>();
    const walkIns: [Person, Visit][] = [];
    for (const p of planned) {
      const r = stream(seed, 'day', day.date, p.id);
      if (bookers.has(p) && r() < noShowChance(p, day, a)) continue;
      const visit = drawVisit(r, p, pattern, hSd);
      const floor = p.team.info.floor;
      showsOnFloor.set(floor, (showsOnFloor.get(floor) ?? 0) + 1);
      const desk = deskOf.get(p);
      if (desk !== undefined) sitter.set(desk, visit);
      else walkIns.push([p, visit]);
    }
    // Walk-ins take a desk nobody has booked (their usual one if possible).
    for (const [p, visit] of shuffle(dayRng, walkIns)) {
      const desk = findDesk(p, taken, dayRng);
      if (desk >= 0) sitter.set(desk, visit);
    }

    // 4. Guests on the conference floor.
    const guestCount = clamp(
      Math.round(guestDesks.length * a.guests.demand * (a.demand[day.label] / a.demand.Tue) * day.factor * Math.max(0, normal(dayRng, 1, 0.15))),
      0, guestDesks.length,
    );
    for (const desk of shuffle(dayRng, guestDesks).slice(0, guestCount)) {
      const arrive = clamp(normal(dayRng, a.guests.arrival.mean, a.guests.arrival.sd), 7.5 * 60, 16 * 60);
      const leave = Math.min(arrive + uniform(dayRng, a.guests.stay.min, a.guests.stay.max), 19 * 60);
      sitter.set(desk, { arrive, leave, ...NO_LUNCH });
      if (dayRng() < a.guests.booked) {
        bookedBy[desk] = -2;
        bookFrom[desk] = toSlotFrom(arrive - 15);
        bookTo[desk] = toSlotTo(leave + 15);
      }
    }

    // 5. Desk states: booking × sensor, per half hour.
    places.forEach((place, i) => {
      if (place.kind !== 'desk') return;
      const visit = sitter.get(i);
      const row = cells[i] as string[];
      slotStarts.forEach((s, k) => {
        const booked = bookedBy[i] !== -1 && k >= (bookFrom[i] ?? 0) && k < (bookTo[i] ?? 0);
        const used = visit !== undefined && presentMinutes(visit, s, s + a.slots.minutes) >= half;
        row[k] = booked ? (used ? '1' : '2') : used ? '3' : '0';
      });
    });

    // 6. Meeting rooms follow how busy their floor is today.
    const buildingLevel = [...showsOnFloor.values()].reduce((s, n) => s + n, 0) / Math.max(1, officeDesks);
    for (const i of rooms) {
      const room = places[i] as Place;
      const level = room.floor <= 1 ? buildingLevel : (showsOnFloor.get(room.floor) ?? 0) / Math.max(1, desksOnFloor.get(room.floor) ?? 0);
      fillRoom(cells[i] as string[], room, level, stream(seed, 'room', day.date, room.id), a);
    }

    // 7. Now and then a sensor delivers nothing for a whole day.
    places.forEach((p, i) => {
      if (stream(seed, 'outage', day.date, p.id)() < a.sensorOutage) (cells[i] as string[]).fill('-');
    });

    const states = cells.map((c) => c.join(''));
    return day.note ? { date: day.date, label: day.label, note: day.note, states } : { date: day.date, label: day.label, states };
  });

  return {
    synthetic: true,
    version: 2,
    seed,
    source: 'tools/generate.ts – simulated data, see README',
    slots: slotStarts.map(hhmm),
    slotMinutes: a.slots.minutes,
    places: places.map((p) => p.id),
    teams: teams.map((t) => t.info),
    days,
  };
}

// --- set-up ---------------------------------------------------------------------------------------------

function buildTeams(places: Place[], a: Assumptions): Team[] {
  const byZone = new Map<string, number[]>();
  places.forEach((p, i) => {
    if (p.kind !== 'desk' || p.floor === a.guests.floor) return;
    const id = `${p.floor}-${p.zone}`;
    const list = byZone.get(id) ?? [];
    list.push(i);
    byZone.set(id, list);
  });
  const ids = [...byZone.keys()];
  return ids.map((id) => {
    const desks = byZone.get(id) ?? [];
    const first = places[desks[0] ?? 0] as Place;
    const r = stream(a.seed, 'team', id);
    const ratio = uniform(r, a.peoplePerDesk.min, a.peoplePerDesk.max);
    const anchors = new Set<Weekday>();
    const want = r() < a.anchor.twoDaysShare ? 2 : 1;
    while (anchors.size < want) anchors.add(weighted(r, a.anchor.dayWeights));
    // Other zones on the same floor: same wing first (nearest number first), then the other wings.
    const others = ids.filter((o) => o !== id && o.startsWith(`${first.floor}-`));
    const dist = (o: string) => {
      const zone = o.split('-')[1] ?? '';
      const sameWing = zone[0] === first.zone[0];
      return (sameWing ? 0 : 100) + Math.abs(Number(zone.slice(1)) - Number(first.zone.slice(1)));
    };
    others.sort((x, y) => dist(x) - dist(y) || x.localeCompare(y));
    return {
      info: {
        id, floor: first.floor, zone: first.zone, desks: desks.length,
        people: Math.round(desks.length * ratio),
        anchorDays: WEEKDAYS.filter((d) => anchors.has(d)),
      },
      desks,
      fallback: others.map((o) => byZone.get(o) ?? []),
      ratio,
      noShow: uniform(r, a.noShow.teamMin, a.noShow.teamMax),
      anchors,
    };
  });
}

function buildPeople(team: Team, pattern: DayPattern, a: Assumptions): Person[] {
  const homes = shuffle(stream(a.seed, 'homes', team.info.id), team.desks);
  const habit = Math.sqrt(a.person.habitShare);
  return Array.from({ length: team.info.people }, (_, n): Person => {
    const id = `${team.info.id}#${n}`;
    const r = stream(a.seed, 'person', id);
    const favourites = new Set<Weekday>();
    const dayWeights = WEEKDAYS.map((d) => [d, a.demand[d] * (team.anchors.has(d) ? 1.5 : 1)] as [Weekday, number]);
    while (favourites.size < a.person.favouriteDays) favourites.add(weighted(r, dayWeights));
    const kind = r();
    return {
      id,
      team,
      frequency: weighted(r, a.person.frequency),
      favourites,
      books: kind < a.booking.neverBooks ? 'never' : kind < a.booking.neverBooks + a.booking.sometimesBooks ? 'sometimes' : 'always',
      wholeDay: r() < a.booking.wholeDay,
      habitArrival: normal(r, pattern.arrival.mean, pattern.arrival.sd * habit),
      habitDeparture: normal(r, pattern.departure.mean, pattern.departure.sd * habit),
      weekOff: r() < a.leave.weekOff ? Math.floor(r() * a.calendar.weeks) : -1,
      offInSchoolHoliday: r() < a.leave.parents && r() < a.leave.parentsOffInSchoolHoliday,
      homeDesk: homes[n % homes.length] ?? team.desks[0] ?? 0,
    };
  });
}

// --- daily decisions ------------------------------------------------------------------------------------

function onLeave(p: Person, day: CalendarDay): boolean {
  return p.weekOff === day.week || (day.schoolHoliday && p.offInSchoolHoliday);
}

function chanceToCome(p: Person, day: CalendarDay, mood: number, a: Assumptions): number {
  const anchor = p.team.anchors.has(day.label) ? a.anchor.boost : a.anchor.otherDays;
  const favourite = p.favourites.has(day.label) ? a.person.favouriteBoost : a.person.otherDays;
  const chance = (a.demand[day.label] / p.team.ratio) * anchor * favourite * p.frequency * day.factor * mood;
  return Math.min(a.person.maxChance, chance);
}

function noShowChance(p: Person, day: CalendarDay, a: Assumptions): number {
  return Math.min(0.6, p.team.noShow * a.noShow.weekday[day.label] * (day.schoolHoliday ? a.noShow.schoolHoliday : 1));
}

/** Usual desk, then any desk of the team, then the nearest other zone on the floor. -1 if the floor is full. */
function findDesk(p: Person, taken: (i: number) => boolean, rng: Rng): number {
  if (!taken(p.homeDesk)) return p.homeDesk;
  for (const group of [p.team.desks, ...p.team.fallback]) {
    const start = Math.floor(rng() * group.length);
    for (let k = 0; k < group.length; k++) {
      const desk = group[(start + k) % group.length] as number;
      if (!taken(desk)) return desk;
    }
  }
  return -1;
}

function drawVisit(r: Rng, p: Person, pattern: DayPattern, dailySd: number): Visit {
  const arrive = clamp(normal(r, p.habitArrival, pattern.arrival.sd * dailySd), 6 * 60, 13 * 60);
  const early = r() < pattern.earlyLeave.share;
  const planned = early
    ? normal(r, pattern.earlyLeave.mean, pattern.earlyLeave.sd)
    : normal(r, p.habitDeparture, pattern.departure.sd * dailySd);
  const leave = Math.min(Math.max(planned, arrive + 60), 20 * 60);
  if (r() < pattern.lunch.share) {
    const lunchFrom = normal(r, pattern.lunch.mean, pattern.lunch.sd);
    const lunchTo = lunchFrom + uniform(r, pattern.lunch.minMinutes, pattern.lunch.maxMinutes);
    if (lunchFrom > arrive && lunchTo < leave) return { arrive, leave, lunchFrom, lunchTo };
  }
  return { arrive, leave, ...NO_LUNCH };
}

/** Minutes a visitor sits at the desk within [from, to). */
export function presentMinutes(v: Visit, from: number, to: number): number {
  const overlap = (x0: number, x1: number) => Math.max(0, Math.min(x1, to) - Math.max(x0, from));
  return overlap(v.arrive, v.leave) - overlap(v.lunchFrom, v.lunchTo);
}

function fillRoom(row: string[], room: Place, level: number, r: Rng, a: Assumptions): void {
  const c = a.rooms;
  const seats = room.seats ?? 4;
  const large = seats >= c.largeFrom || room.floor <= 1;
  const busy = 0.3 + level;
  for (let s = 0; s < row.length; s++) {
    if (r() >= c.startChance * (c.timeOfDay[s] ?? 0) * busy * c.sizeFactor(seats)) continue;
    const len = Math.min(weighted(r, large ? c.lengthLarge : c.lengthSmall), row.length - s);
    const ghost = r() < c.ghost;
    const endsEarly = !ghost && len >= 2 && r() < c.endsEarly;
    for (let k = 0; k < len; k++) row[s + k] = ghost || (endsEarly && k === len - 1) ? '2' : '1';
    s += len - 1;
  }
  for (let s = 0; s < row.length; s++) {
    if (row[s] !== '0' || r() >= c.adHoc * (c.timeOfDay[s] ?? 0) * busy) continue;
    const len = r() < 0.5 ? 1 : 2;
    for (let k = 0; k < len && row[s + k] === '0'; k++) row[s + k] = '3';
  }
}

function clamp(x: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, x));
}
