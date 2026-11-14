/**
 * The occupancy simulation. It simulates people, not desks: every team gets a number of people, every person
 * has habits (favourite days, usual arrival, whether they book), and each day those habits turn into bookings,
 * no-shows, walk-ins and sensor readings. The result is the star schema of src/data/tables.ts, with exact
 * times in minutes. Pure function: same inputs → same output.
 */
import type {
  BookingRow, CleaningRow, DateRow, FloorRow, GapRow, PersonRow, PlaceRow, PresenceRow, SlotRow, Tables, TeamRow,
} from '../src/data/tables.ts';
import type { Manifest, Place } from '../src/data/types.ts';
import { ASSUMPTIONS, type Assumptions, WEEKDAYS, type Weekday } from './assumptions.ts';
import { buildCalendar, type CalendarDay } from './calendar.ts';
import { type DayPattern, hhmm } from './daypattern.ts';
import { normal, type Rng, shuffle, stream, uniform, weighted } from './random.ts';

interface Team {
  row: TeamRow;
  anchors: Set<Weekday>;
  desks: number[]; // indices into places
  /** Desks of the other zones on the same floor, nearest zone first. */
  fallback: number[][];
  ratio: number;
  noShow: number;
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
  lunch?: [number, number];
}

const DAY_END = 24 * 60;

export function simulate(manifest: Manifest, pattern: DayPattern, a: Assumptions = ASSUMPTIONS): Tables {
  const seed = a.seed;
  const places = manifest.places;
  const slotFloor = (t: number) => clamp(Math.floor(t / a.slots.minutes) * a.slots.minutes, 0, DAY_END);
  const slotCeil = (t: number) => clamp(Math.ceil(t / a.slots.minutes) * a.slots.minutes, 0, DAY_END);

  const calendar = buildCalendar(a.calendar);
  const teams = buildTeams(places, a);
  const people = teams.flatMap((t) => buildPeople(t, pattern, a));
  people.forEach((p, i) => { p.id = `P${String(i + 1).padStart(4, '0')}`; });
  const guestDesks = places.flatMap((p, i) => (p.kind === 'desk' && p.floor === a.guests.floor ? [i] : []));
  const rooms = places.flatMap((p, i) => (p.kind === 'room' ? [i] : []));
  const desksOnFloor = new Map<number, number>();
  for (const p of places) if (p.kind === 'desk') desksOnFloor.set(p.floor, (desksOnFloor.get(p.floor) ?? 0) + 1);
  const officeDesks = teams.reduce((s, t) => s + t.desks.length, 0);
  const teamOfDesk = new Map<number, string>();
  for (const t of teams) for (const d of t.desks) teamOfDesk.set(d, t.row.team_id);
  const dailySd = Math.sqrt(1 - a.person.habitShare);

  const bookings: Omit<BookingRow, 'booking_id'>[] = [];
  const presence: PresenceRow[] = [];
  const gaps: GapRow[] = [];
  const cleaning: CleaningRow[] = [];

  for (const day of calendar) {
    if (day.closed) continue;
    const date = day.date;
    const dayRng = stream(seed, 'day', date);
    const dayBookings: Omit<BookingRow, 'booking_id'>[] = [];
    const dayPresence: PresenceRow[] = [];
    const sit = (place: number, visit: Visit, personId: string | null) => {
      const id = (places[place] as Place).id;
      const parts: [number, number][] = visit.lunch
        ? [[visit.arrive, visit.lunch[0]], [visit.lunch[1], visit.leave]]
        : [[visit.arrive, visit.leave]];
      for (const [s, e] of parts) {
        const start = Math.round(s), end = Math.round(e);
        if (end > start) dayPresence.push({ date, place_id: id, person_id: personId, start_min: start, end_min: end });
      }
    };
    const book = (place: number, from: number, to: number, personId: string | null) => {
      const start = slotFloor(from), end = slotCeil(to);
      if (end > start) dayBookings.push({ date, place_id: (places[place] as Place).id, person_id: personId, start_min: start, end_min: end });
    };

    // 1. Who plans to come today?
    const mood = new Map(teams.map((t) => [t.row.team_id, Math.max(0.5, normal(stream(seed, 'mood', date, t.row.team_id), 1, a.teamDayNoise))]));
    const planned = people.filter((p) => !onLeave(p, day) && stream(seed, 'plan', date, p.id)() < chanceToCome(p, day, mood.get(p.team.row.team_id) ?? 1, a));

    // 2. Bookings are made in advance, in random order; a desk holds at most one booking per day.
    const booked = new Set<number>();
    const seated = new Set<number>();
    const taken = (i: number) => booked.has(i) || seated.has(i);
    const deskOf = new Map<Person, number>();
    const wantsToBook = planned.filter((p) => p.books === 'always' || (p.books === 'sometimes' && stream(seed, 'books', date, p.id)() < 0.5));
    for (const p of shuffle(dayRng, wantsToBook)) {
      const desk = findDesk(p, taken, dayRng);
      if (desk < 0) continue;
      const from = p.wholeDay ? Math.min(a.booking.wholeDayFrom, p.habitArrival - 15) : p.habitArrival - 15;
      const to = p.wholeDay ? Math.max(a.booking.wholeDayTo, p.habitDeparture + 15) : p.habitDeparture + 15;
      booked.add(desk);
      deskOf.set(p, desk);
      book(desk, from, to, p.id);
    }

    // 3. On the day: some bookers do not turn up; everybody else gets a concrete arrival, departure and lunch.
    const showsOnFloor = new Map<number, number>();
    const walkIns: [Person, Visit][] = [];
    for (const p of planned) {
      const r = stream(seed, 'day', date, p.id);
      const desk = deskOf.get(p);
      if (desk !== undefined && r() < noShowChance(p, day, a)) continue;
      const visit = drawVisit(r, p, pattern, dailySd, a);
      const floor = p.team.row.floor;
      showsOnFloor.set(floor, (showsOnFloor.get(floor) ?? 0) + 1);
      if (desk !== undefined) {
        seated.add(desk);
        sit(desk, visit, p.id);
      } else walkIns.push([p, visit]);
    }
    // Walk-ins take a desk nobody has booked (their usual one if possible).
    for (const [p, visit] of shuffle(dayRng, walkIns)) {
      const desk = findDesk(p, taken, dayRng);
      if (desk < 0) continue;
      seated.add(desk);
      sit(desk, visit, p.id);
    }

    // 4. Guests on the conference floor.
    const guestCount = clamp(
      Math.round(guestDesks.length * a.guests.demand * (a.demand[day.label] / a.demand.Tue) * day.factor * Math.max(0, normal(dayRng, 1, 0.15))),
      0, guestDesks.length,
    );
    for (const desk of shuffle(dayRng, guestDesks).slice(0, guestCount)) {
      const arrive = clamp(normal(dayRng, a.guests.arrival.mean, a.guests.arrival.sd), 7.5 * 60, 16 * 60);
      const leave = Math.min(arrive + uniform(dayRng, a.guests.stay.min, a.guests.stay.max), 19 * 60);
      sit(desk, { arrive, leave }, null);
      if (dayRng() < a.guests.booked) book(desk, arrive - 15, leave + 15, null);
    }

    // 5. Meeting rooms follow how busy their floor is today.
    const buildingLevel = [...showsOnFloor.values()].reduce((s, n) => s + n, 0) / Math.max(1, officeDesks);
    for (const i of rooms) {
      const room = places[i] as Place;
      const level = room.floor <= 1 ? buildingLevel : (showsOnFloor.get(room.floor) ?? 0) / Math.max(1, desksOnFloor.get(room.floor) ?? 0);
      simulateRoom(room, level, stream(seed, 'room', date, room.id), a, dayBookings, dayPresence, date);
    }

    // 6. Now and then a sensor delivers nothing for a whole day: no presence is recorded for that place.
    const blind = new Set<string>();
    for (const p of places) {
      if (stream(seed, 'outage', date, p.id)() < a.sensorOutage) {
        blind.add(p.id);
        gaps.push({ date, place_id: p.id, start_min: 0, end_min: DAY_END });
      }
    }

    // 7. Evening cleaning.
    cleaning.push(...cleanFloors(manifest, date, stream(seed, 'cleaning', date), a));

    const order = new Map(places.map((p, i) => [p.id, i]));
    const byPlaceThenTime = (x: { place_id: string; start_min: number }, y: { place_id: string; start_min: number }) =>
      (order.get(x.place_id) ?? 0) - (order.get(y.place_id) ?? 0) || x.start_min - y.start_min;
    bookings.push(...dayBookings.sort(byPlaceThenTime));
    presence.push(...dayPresence.filter((r) => !blind.has(r.place_id)).sort(byPlaceThenTime));
  }

  return {
    dim_date: calendar.map((d): DateRow => ({
      date: d.date, weekday: d.label, week: d.week + 1, is_open: !d.closed,
      holiday: d.closed ?? null, note: d.note ?? null, school_holiday: d.schoolHoliday,
    })),
    dim_slot: Array.from({ length: a.slots.count }, (_, slot): SlotRow => {
      const start = a.slots.start + slot * a.slots.minutes;
      return { slot, start_min: start, label: hhmm(start), part_of_day: partOfDay(start) };
    }),
    dim_floor: manifest.floors.map((f): FloorRow => ({ floor: f.level, name: f.name, use: f.use, desks: f.desks, rooms: f.rooms })),
    dim_place: places.map((p, i): PlaceRow => ({
      place_id: p.id, kind: p.kind, floor: p.floor, wing: p.wing, zone: p.zone,
      seats: p.seats ?? null, team_id: teamOfDesk.get(i) ?? null,
    })),
    dim_team: teams.map((t) => t.row),
    dim_person: people.map((p): PersonRow => ({
      person_id: p.id, team_id: p.team.row.team_id, booking_habit: p.books,
      favourite_days: WEEKDAYS.filter((d) => p.favourites.has(d)).join(','),
      usual_arrival_min: Math.round(p.habitArrival), usual_departure_min: Math.round(p.habitDeparture),
    })),
    fact_booking: bookings.map((b, i) => ({ booking_id: i + 1, ...b })),
    fact_presence: presence,
    fact_sensor_gap: gaps,
    fact_cleaning: cleaning,
  };
}

// --- set-up ---------------------------------------------------------------------------------------------

function buildTeams(places: Place[], a: Assumptions): Team[] {
  const byZone = new Map<string, number[]>();
  places.forEach((p, i) => {
    if (p.kind !== 'desk' || p.floor === a.guests.floor) return;
    const id = `${p.floor}-${p.zone}`;
    byZone.set(id, [...(byZone.get(id) ?? []), i]);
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
      return (zone[0] === first.zone[0] ? 0 : 100) + Math.abs(Number(zone.slice(1)) - Number(first.zone.slice(1)));
    };
    others.sort((x, y) => dist(x) - dist(y) || x.localeCompare(y));
    return {
      row: {
        team_id: id, floor: first.floor, zone: first.zone, people: Math.round(desks.length * ratio), desks: desks.length,
        team_days: WEEKDAYS.filter((d) => anchors.has(d)).join(','),
      },
      anchors,
      desks,
      fallback: others.map((o) => byZone.get(o) ?? []),
      ratio,
      noShow: uniform(r, a.noShow.teamMin, a.noShow.teamMax),
    };
  });
}

function buildPeople(team: Team, pattern: DayPattern, a: Assumptions): Person[] {
  const homes = shuffle(stream(a.seed, 'homes', team.row.team_id), team.desks);
  const habit = Math.sqrt(a.person.habitShare);
  return Array.from({ length: team.row.people }, (_, n): Person => {
    const r = stream(a.seed, 'person', `${team.row.team_id}#${n}`);
    const favourites = new Set<Weekday>();
    const dayWeights = WEEKDAYS.map((d) => [d, a.demand[d] * (team.anchors.has(d) ? 1.5 : 1)] as [Weekday, number]);
    while (favourites.size < a.person.favouriteDays) favourites.add(weighted(r, dayWeights));
    const kind = r();
    return {
      id: '', // numbered once all teams are built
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

function drawVisit(r: Rng, p: Person, pattern: DayPattern, dailySd: number, a: Assumptions): Visit {
  const arrive = clamp(normal(r, p.habitArrival, pattern.arrival.sd * dailySd), a.earliestArrival, 13 * 60);
  const early = r() < pattern.earlyLeave.share;
  const planned = early
    ? normal(r, pattern.earlyLeave.mean, pattern.earlyLeave.sd)
    : normal(r, p.habitDeparture, pattern.departure.sd * dailySd);
  const leave = Math.min(Math.max(planned, arrive + 60), a.latestDeparture);
  if (r() < pattern.lunch.share) {
    const from = normal(r, pattern.lunch.mean, pattern.lunch.sd);
    const to = from + uniform(r, pattern.lunch.minMinutes, pattern.lunch.maxMinutes);
    if (from > arrive && to < leave) return { arrive, leave, lunch: [from, to] };
  }
  return { arrive, leave };
}

function simulateRoom(
  room: Place, level: number, r: Rng, a: Assumptions,
  bookings: Omit<BookingRow, 'booking_id'>[], presence: PresenceRow[], date: string,
): void {
  const c = a.rooms;
  const m = a.slots.minutes;
  const seats = room.seats ?? 4;
  const large = seats >= c.largeFrom || room.floor <= 1;
  const busy = 0.3 + level;
  const weight = (slot: number) => c.timeOfDay[(slot * m - c.timeOfDayFrom) / m] ?? 0;
  const free = new Array<boolean>(a.slots.count).fill(true);
  const add = (target: PresenceRow[] | Omit<BookingRow, 'booking_id'>[], start: number, end: number) =>
    target.push({ date, place_id: room.id, person_id: null, start_min: Math.round(start), end_min: Math.round(end) });

  for (let s = 0; s < a.slots.count; s++) {
    if (r() >= c.startChance * weight(s) * busy * c.sizeFactor(seats)) continue;
    const len = Math.min(weighted(r, large ? c.lengthLarge : c.lengthSmall), a.slots.count - s);
    const start = s * m, end = (s + len) * m;
    add(bookings, start, end);
    const ghost = r() < c.ghost;
    const endsEarly = !ghost && len >= 2 && r() < c.endsEarly;
    // People drift in a few minutes late and leave a few minutes early; an early end frees the last half hour.
    if (!ghost) add(presence, start + uniform(r, 0, 5), (endsEarly ? end - m : end) - uniform(r, 0, 8));
    for (let k = s; k < s + len; k++) free[k] = false;
    s += len - 1;
  }
  for (let s = 0; s < a.slots.count; s++) {
    if (!free[s] || r() >= c.adHoc * weight(s) * busy) continue;
    let len = r() < 0.5 ? 1 : 2;
    if (!free[s + 1]) len = 1;
    add(presence, s * m + uniform(r, 0, 5), (s + len) * m - uniform(r, 0, 5));
    for (let k = s; k < s + len; k++) free[k] = false;
    s += len - 1;
  }
}

function cleanFloors(manifest: Manifest, date: string, r: Rng, a: Assumptions): CleaningRow[] {
  const c = a.cleaning;
  const floors = manifest.floors.map((f) => f.level).sort((x, y) => y - x); // from the top
  const rows: CleaningRow[] = [];
  for (let crew = 0; crew < c.crews; crew++) {
    let t = c.start + uniform(r, 0, c.startJitter);
    for (const floor of floors.filter((_, i) => i % c.crews === crew)) {
      const end = t + uniform(r, c.minutesPerFloor.min, c.minutesPerFloor.max);
      rows.push({ date, floor, crew: crew + 1, start_min: Math.round(t), end_min: Math.round(end) });
      t = end + c.pause;
    }
  }
  return rows.sort((x, y) => x.start_min - y.start_min || x.floor - y.floor);
}

function partOfDay(min: number): string {
  if (min < 6 * 60) return 'night';
  if (min < 12 * 60) return 'morning';
  if (min < 14 * 60) return 'midday';
  if (min < 18 * 60) return 'afternoon';
  if (min < 22 * 60) return 'evening';
  return 'night';
}

function clamp(x: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, x));
}
