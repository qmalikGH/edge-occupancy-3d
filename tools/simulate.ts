/**
 * The occupancy simulation. It simulates people, not desks: every team gets a number of people, every person
 * has habits (favourite days, usual arrival, whether they book), and each day those habits turn into bookings,
 * no-shows, walk-ins and sensor readings. The result is the star schema of src/data/tables.ts, with exact
 * times in minutes. Pure functions: same inputs → same output.
 *
 * buildWorld() makes the people once; simulateDay() runs one day, optionally with timed actions (close or open an
 * office floor, roadmap step 5) and with a disturbance (roadmap step 8); simulate() runs every open day without either
 * and builds the tables. The app runs simulateDay() in the browser to recalculate a day.
 */
import { closuresOf, DAY_MINUTES, type FirstDesk, normalizeActions, type DayChanges, type FloorAction, type Move } from '../src/data/actions.ts';
import type { DisturbanceId } from '../src/data/disturbances.ts';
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

type Booking = Omit<BookingRow, 'booking_id'>;

/** Everything about the building and its people that does not change from day to day. Made once by buildWorld. */
export interface World {
  manifest: Manifest;
  pattern: DayPattern;
  a: Assumptions;
  calendar: CalendarDay[];
  teams: Team[];
  people: Person[];
  guestDesks: number[];
  rooms: number[];
  desksOnFloor: Map<number, number>;
  officeDesks: number;
  /** Desks on the office floors (the floors with teams), in catalogue order. */
  officeDeskList: number[];
  officeFloors: Set<number>;
  teamOfDesk: Map<number, string>;
  dailySd: number;
  /** Place id → position in the catalogue, for sorting the rows. */
  order: Map<string, number>;
}

/** The rows of one day, in the order the tables keep them. */
export interface DayRows {
  bookings: Booking[];
  presence: PresenceRow[];
  gaps: GapRow[];
  cleaning: CleaningRow[];
  /** What the actions did. Only set when there were actions or a disturbance. */
  changes?: DayChanges;
}

/** A day as it would go without anybody intervening. Never changed afterwards, so it can be kept and played again. */
export interface DrawnDay {
  date: string;
  bookings: readonly Booking[];
  /** Also for places whose sensor delivers nothing today. */
  presence: readonly PresenceRow[];
  gaps: readonly GapRow[];
  cleaning: readonly CleaningRow[];
  /** Each person's desk, booking and presence rows. */
  occupants: readonly Occupant[];
}

const DAY_END = DAY_MINUTES;

export function buildWorld(manifest: Manifest, pattern: DayPattern, a: Assumptions = ASSUMPTIONS): World {
  const places = manifest.places;
  const teams = buildTeams(places, a);
  const people = teams.flatMap((t) => buildPeople(t, pattern, a));
  people.forEach((p, i) => { p.id = `P${String(i + 1).padStart(4, '0')}`; });
  const desksOnFloor = new Map<number, number>();
  for (const p of places) if (p.kind === 'desk') desksOnFloor.set(p.floor, (desksOnFloor.get(p.floor) ?? 0) + 1);
  const teamOfDesk = new Map<number, string>();
  for (const t of teams) for (const d of t.desks) teamOfDesk.set(d, t.row.team_id);
  const officeFloors = new Set(teams.map((t) => t.row.floor));
  return {
    manifest,
    pattern,
    a,
    calendar: buildCalendar(a.calendar),
    teams,
    people,
    guestDesks: places.flatMap((p, i) => (p.kind === 'desk' && p.floor === a.guests.floor ? [i] : [])),
    rooms: places.flatMap((p, i) => (p.kind === 'room' ? [i] : [])),
    desksOnFloor,
    officeDesks: teams.reduce((s, t) => s + t.desks.length, 0),
    officeDeskList: places.flatMap((p, i) => (p.kind === 'desk' && officeFloors.has(p.floor) ? [i] : [])),
    officeFloors,
    teamOfDesk,
    dailySd: Math.sqrt(1 - a.person.habitShare),
    order: new Map(places.map((p, i) => [p.id, i])),
  };
}

/** Every desk on an office floor with its floor (for snapshotAt in src/data/snapshot.ts). */
export function officeDeskFloors(w: World): Map<string, number> {
  return new Map(w.officeDeskList.map((i) => {
    const p = w.manifest.places[i] as Place;
    return [p.id, p.floor];
  }));
}

export function simulate(manifest: Manifest, pattern: DayPattern, a: Assumptions = ASSUMPTIONS): Tables {
  const w = buildWorld(manifest, pattern, a);
  const places = manifest.places;
  const bookings: Booking[] = [];
  const presence: PresenceRow[] = [];
  const gaps: GapRow[] = [];
  const cleaning: CleaningRow[] = [];

  for (const day of w.calendar) {
    if (day.closed) continue;
    const rows = simulateDay(w, day.date);
    bookings.push(...rows.bookings);
    presence.push(...rows.presence);
    gaps.push(...rows.gaps);
    cleaning.push(...rows.cleaning);
  }

  return {
    dim_date: w.calendar.map((d): DateRow => ({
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
      seats: p.seats ?? null, team_id: w.teamOfDesk.get(i) ?? null,
    })),
    dim_team: w.teams.map((t) => t.row),
    dim_person: w.people.map((p): PersonRow => ({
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

/**
 * One day of the simulation. Without actions and disturbance these are exactly the day's rows in the tables. With
 * actions (see src/data/actions.ts) the day is drawn the same way first; then the actions are applied in time order by
 * a step that uses no random numbers (react), so nothing before an action changes. A disturbance is added to the drawn day
 * with random numbers of its own, so nothing before it changes either. A failed floor is an action (disturbances.ts).
 */
export function simulateDay(w: World, date: string, actions: readonly FloorAction[] = [], disturbance: DisturbanceId | null = null): DayRows {
  return playDay(w, drawDay(w, date), actions, disturbance);
}

/** The first part of simulateDay, the same for every run of the day: who comes when, who sits where. */
export function drawDay(w: World, date: string): DrawnDay {
  const day = w.calendar.find((d) => d.date === date);
  if (!day) throw new Error(`${date} is not a day of the simulated period.`);
  if (day.closed) return { date, bookings: [], presence: [], gaps: [], cleaning: [], occupants: [] };
  const { a, pattern, people, teams, manifest } = w;
  const seed = a.seed;
  const places = manifest.places;
  const slotFloor = (t: number) => clamp(Math.floor(t / a.slots.minutes) * a.slots.minutes, 0, DAY_END);
  const slotCeil = (t: number) => clamp(Math.ceil(t / a.slots.minutes) * a.slots.minutes, 0, DAY_END);

  const dayRng = stream(seed, 'day', date);
  const dayBookings: Booking[] = [];
  const dayPresence: PresenceRow[] = [];
  const gaps: GapRow[] = [];
  // Each person's desk, booking and presence rows today (for the actions).
  const occupants = new Map<string, Occupant>();
  const occupant = (personId: string, desk: number): Occupant => {
    let o = occupants.get(personId);
    if (!o) occupants.set(personId, (o = { person: personId, desk, booking: null, parts: [] }));
    return o;
  };
  const sit = (place: number, visit: Visit, personId: string | null) => {
    const id = (places[place] as Place).id;
    const parts: [number, number][] = visit.lunch
      ? [[visit.arrive, visit.lunch[0]], [visit.lunch[1], visit.leave]]
      : [[visit.arrive, visit.leave]];
    for (const [s, e] of parts) {
      const start = Math.round(s), end = Math.round(e);
      if (end <= start) continue;
      const row: PresenceRow = { date, place_id: id, person_id: personId, start_min: start, end_min: end };
      dayPresence.push(row);
      if (personId) occupant(personId, place).parts.push(row);
    }
  };
  const book = (place: number, from: number, to: number, personId: string | null) => {
    const start = slotFloor(from), end = slotCeil(to);
    if (end <= start) return;
    const row: Booking = { date, place_id: (places[place] as Place).id, person_id: personId, start_min: start, end_min: end };
    dayBookings.push(row);
    if (personId) occupant(personId, place).booking = row;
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
    const visit = drawVisit(r, p, pattern, w.dailySd, a);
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
    Math.round(w.guestDesks.length * a.guests.demand * (a.demand[day.label] / a.demand.Tue) * day.factor * Math.max(0, normal(dayRng, 1, 0.15))),
    0, w.guestDesks.length,
  );
  for (const desk of shuffle(dayRng, w.guestDesks).slice(0, guestCount)) {
    const arrive = clamp(normal(dayRng, a.guests.arrival.mean, a.guests.arrival.sd), 7.5 * 60, 16 * 60);
    const leave = Math.min(arrive + uniform(dayRng, a.guests.stay.min, a.guests.stay.max), 19 * 60);
    sit(desk, { arrive, leave }, null);
    if (dayRng() < a.guests.booked) book(desk, arrive - 15, leave + 15, null);
  }

  // 5. Meeting rooms follow how busy their floor is today.
  const buildingLevel = [...showsOnFloor.values()].reduce((s, n) => s + n, 0) / Math.max(1, w.officeDesks);
  for (const i of w.rooms) {
    const room = places[i] as Place;
    const level = room.floor <= 1 ? buildingLevel : (showsOnFloor.get(room.floor) ?? 0) / Math.max(1, w.desksOnFloor.get(room.floor) ?? 0);
    simulateRoom(room, level, stream(seed, 'room', date, room.id), a, dayBookings, dayPresence, date);
  }

  // 6. Now and then a sensor delivers nothing for a whole day: no presence is recorded for that place (playDay).
  for (const p of places) {
    if (stream(seed, 'outage', date, p.id)() < a.sensorOutage) gaps.push({ date, place_id: p.id, start_min: 0, end_min: DAY_END });
  }

  // 7. Evening cleaning.
  const cleaning = cleanFloors(manifest, date, stream(seed, 'cleaning', date), a);
  return { date, bookings: dayBookings, presence: dayPresence, gaps, cleaning, occupants: [...occupants.values()] };
}

/** The second part of simulateDay: the drawn day with a disturbance and actions, if any, as the sensors see it. */
export function playDay(w: World, drawn: DrawnDay, actions: readonly FloorAction[] = [], disturbance: DisturbanceId | null = null): DayRows {
  const { date } = drawn;
  let { bookings, presence, occupants } = drawn;
  if (disturbance === 'early-leave') ({ bookings, presence, occupants } = leaveEarly(w, drawn));
  if (disturbance === 'more-people') occupants = [...occupants, ...morePeople(w, date)];

  // Closed floors, people moving, additional people looking for a desk: no random numbers from here on.
  let changes: DayChanges | undefined;
  if (drawn.occupants.length > 0 && (actions.length > 0 || disturbance)) {
    const reacted = react(w, date, bookings, presence, occupants, actions);
    bookings = reacted.bookings;
    presence = reacted.presence;
    changes = reacted.changes;
  }

  const blind = new Set(drawn.gaps.map((g) => g.place_id));
  const byPlaceThenTime = (x: { place_id: string; start_min: number }, y: { place_id: string; start_min: number }) =>
    (w.order.get(x.place_id) ?? 0) - (w.order.get(y.place_id) ?? 0) || x.start_min - y.start_min;
  const rows: DayRows = {
    bookings: [...bookings].sort(byPlaceThenTime),
    presence: presence.filter((r) => !blind.has(r.place_id)).sort(byPlaceThenTime),
    gaps: [...drawn.gaps],
    cleaning: [...drawn.cleaning],
  };
  if (changes) rows.changes = changes;
  return rows;
}

// --- disturbances ---------------------------------------------------------------------------------------

/** Additional people without a booking (assumptions: disturbances.morePeople). They stay and eat like everybody else. */
function morePeople(w: World, date: string): Occupant[] {
  const { a, pattern } = w;
  const c = a.disturbances.morePeople;
  const r = stream(a.seed, 'event-extra', date);
  return Array.from({ length: c.people }, (_, n): Occupant => {
    const arrive = Math.round(uniform(r, c.from, c.to));
    const leave = Math.round(Math.min(Math.max(normal(r, pattern.departure.mean, pattern.departure.sd), arrive + 60), a.latestDeparture));
    const from = normal(r, pattern.lunch.mean, pattern.lunch.sd);
    const to = from + uniform(r, pattern.lunch.minMinutes, pattern.lunch.maxMinutes);
    const lunch = r() < pattern.lunch.share && from > arrive && to < leave;
    // Where they begin to look for a free desk.
    const desk = w.officeDeskList[Math.floor(r() * w.officeDeskList.length)] as number;
    const person = `X${String(n + 1).padStart(4, '0')}`;
    const at = { date, place_id: (w.manifest.places[desk] as Place).id, person_id: person };
    const spans: [number, number][] = lunch ? [[arrive, Math.round(from)], [Math.round(to), leave]] : [[arrive, leave]];
    return { person, desk, additional: true, booking: null, parts: spans.map(([start_min, end_min]) => ({ ...at, start_min, end_min })) };
  });
}

/**
 * Part of the people go home early (assumptions: disturbances.earlyLeave), and their booking ends with the half hour. Who
 * is at lunch at that time comes back first, so nothing changes before the first one leaves. Bookings of people who never
 * came stay: the building cannot know.
 */
function leaveEarly(w: World, drawn: DrawnDay): Pick<DrawnDay, 'bookings' | 'presence' | 'occupants'> {
  const { a } = w;
  const c = a.disturbances.earlyLeave;
  const r = stream(a.seed, 'event-leave', drawn.date);
  const changed = new Map<object, Booking | PresenceRow>();
  const ending = <T extends Booking | PresenceRow>(row: T, end: number): T => {
    if (row.end_min <= end) return row;
    const shorter = { ...row, end_min: end };
    changed.set(row, shorter);
    return shorter;
  };
  const occupants = drawn.occupants.map((o): Occupant => {
    const goes = r() < c.share, minute = Math.round(uniform(r, c.from, c.to));
    const last = o.parts.at(-1);
    if (!goes || !last) return o;
    const leaves = Math.max(minute, last.start_min + c.minutesAfterLunch);
    if (last.end_min <= leaves) return o;
    const end = Math.ceil(leaves / a.slots.minutes) * a.slots.minutes;
    return { ...o, booking: o.booking && ending(o.booking, end), parts: [...o.parts.slice(0, -1), ending(last, leaves)] };
  });
  return {
    occupants,
    bookings: drawn.bookings.map((b) => (changed.get(b) as Booking | undefined) ?? b),
    presence: drawn.presence.map((p) => (changed.get(p) as PresenceRow | undefined) ?? p),
  };
}

// --- actions --------------------------------------------------------------------------------------------

/** A person's desk today with their booking and presence rows (as drawn, before sensor gaps are applied). */
interface Occupant {
  person: string;
  desk: number;
  /** One of the additional people of a disturbance: `desk` is only where they begin to look for one when they arrive. */
  additional?: true;
  booking: Booking | null;
  /** Presence rows in time order: one, or two around a lunch break; none for a no-show. */
  parts: PresenceRow[];
}

/** Where a person's booking and presence go from a minute on. place null: no desk, gone home. */
interface Step {
  place: number | null;
  from: number;
  /** The presence running at `from` continues only after the walk to the new desk. */
  walk: boolean;
}

/**
 * Applies the actions to a drawn day (rules in docs/DATA_CONTRACT.md › Actions). Actions and arrivals are handled
 * in time order; people are placed in the order of their desks, new desks are searched in a fixed order. Returns
 * new booking and presence rows; rows that end before an action are the same as before.
 */
function react(
  w: World, date: string, bookings: readonly Booking[], presence: readonly PresenceRow[], occupants: readonly Occupant[], actions: readonly FloorAction[],
): { bookings: Booking[]; presence: PresenceRow[]; changes: DayChanges } {
  const places = w.manifest.places;
  const place = (i: number) => places[i] as Place;
  const normalized = normalizeActions(actions, (f) => w.officeFloors.has(f));
  const closures = closuresOf(normalized);

  const closed = new Set<number>();
  const paths = new Map<Occupant, Step[]>(occupants.map((o) => [o, [{ place: o.desk, from: 0, walk: false }]]));
  const moves: Move[] = [];
  const firstDesks: FirstDesk[] = [];
  const now = (o: Occupant) => (paths.get(o)?.at(-1) as Step).place;
  const arrives = (o: Occupant) => o.parts[0]?.start_min ?? Infinity;
  const leaves = (o: Occupant) => o.parts.at(-1)?.end_min ?? -Infinity;

  // Everybody who has each desk at some time today: the person it was drawn for, then people who moved there.
  const users = new Map<number, Occupant[]>(occupants.filter((o) => !o.additional).map((o) => [o.desk, [o]]));
  /** The minute from which a person no longer needs a desk: gone for the day and the booking over. */
  const doneAt = (o: Occupant) => Math.max(leaves(o), o.booking?.end_min ?? -Infinity);
  /** Nobody is there, at lunch or still to come, and no booking is running or still to come. */
  const isFree = (i: number, minute: number) => !users.get(i)?.some((o) => now(o) === i && doneAt(o) > minute);

  /** Same wing first, then the nearest floor (the lower one on a tie), then the lowest desk number. */
  const freeDesk = (from: Place, minute: number): number => {
    let best = -1, bestWing = 2, bestDistance = Infinity;
    for (const i of w.officeDeskList) {
      const p = place(i);
      if (closed.has(p.floor)) continue;
      const wing = p.wing === from.wing ? 0 : 1;
      const distance = Math.abs(p.floor - from.floor);
      if ((wing < bestWing || (wing === bestWing && distance < bestDistance)) && isFree(i, minute)) {
        best = i;
        bestWing = wing;
        bestDistance = distance;
      }
    }
    return best;
  };
  const relocate = (o: Occupant, minute: number, walk: boolean) => {
    const from = now(o) as number;
    const to = freeDesk(place(from), minute);
    if (to >= 0) users.set(to, [...(users.get(to) ?? []), o]);
    const first = o.additional && paths.get(o)?.length === 1;
    paths.get(o)?.push({ place: to >= 0 ? to : null, from: minute, walk: walk && to >= 0 });
    if (first) firstDesks.push({ person_id: o.person, to: to >= 0 ? place(to).id : null, minute });
    else moves.push({ person_id: o.person, from: place(from).id, to: to >= 0 ? place(to).id : null, minute });
  };

  // People who arrive while their floor is closed look for a desk when they arrive, and so do additional people.
  const arrivals = occupants.filter((o) => o.parts.length > 0).sort((x, y) => arrives(x) - arrives(y) || x.desk - y.desk);
  let next = 0;
  const arriveBefore = (minute: number) => {
    for (; next < arrivals.length && arrives(arrivals[next] as Occupant) < minute; next++) {
      const o = arrivals[next] as Occupant;
      const at = now(o);
      if (o.additional || (at !== null && closed.has(place(at).floor))) relocate(o, arrives(o), false);
    }
  };
  for (let i = 0; i < normalized.length;) {
    // Actions at the same minute take effect together, so nobody is sent to a floor that closes at the same time.
    const t = (normalized[i] as FloorAction).minute;
    arriveBefore(t);
    const closing = new Set<number>();
    for (; i < normalized.length && (normalized[i] as FloorAction).minute === t; i++) {
      const act = normalized[i] as FloorAction;
      if (act.kind === 'open') closed.delete(act.floor);
      else {
        closed.add(act.floor);
        closing.add(act.floor);
      }
    }
    // Bookings that have not ended move now, and so does everybody who is in (or at lunch) at t.
    const affected = occupants.filter((o) => {
      const at = now(o);
      if (o.additional && arrives(o) >= t) return false; // has no desk yet
      if (at === null || !closing.has(place(at).floor)) return false;
      return (o.booking !== null && o.booking.end_min > t) || (arrives(o) < t && leaves(o) > t);
    });
    for (const o of affected.sort((x, y) => (now(x) as number) - (now(y) as number))) relocate(o, t, true);
  }
  arriveBefore(Infinity);

  // Rewrite the rows of everybody who moved: each step of their path gets the part of the booking and presence
  // from its minute to the next step's.
  const walkMinutes = w.a.moves.walkMinutes;
  const moved = occupants.filter((o) => (paths.get(o)?.length ?? 0) > 1);
  const replaced = new Set<object>();
  for (const o of moved) {
    if (o.booking) replaced.add(o.booking);
    for (const r of o.parts) replaced.add(r);
  }
  const newBookings = bookings.filter((r) => !replaced.has(r));
  const newPresence = presence.filter((r) => !replaced.has(r));
  for (const o of moved) {
    const steps = paths.get(o) ?? [];
    steps.forEach((s, k) => {
      if (s.place === null) return;
      const id = place(s.place).id;
      const until = steps[k + 1]?.from ?? DAY_END;
      if (o.booking) {
        const start = Math.max(o.booking.start_min, s.from), end = Math.min(o.booking.end_min, until);
        if (end > start) newBookings.push({ date, place_id: id, person_id: o.person, start_min: start, end_min: end });
      }
      for (const r of o.parts) {
        const start = s.walk && r.start_min < s.from ? s.from + walkMinutes : Math.max(r.start_min, s.from);
        const end = Math.min(r.end_min, until);
        if (end > start) newPresence.push({ date, place_id: id, person_id: o.person, start_min: start, end_min: end });
      }
    });
  }

  // Meeting rooms on a closed floor are empty: a row running at the closing time ends then, rows that would start
  // while the floor is closed are dropped.
  const roomRows = <T extends { place_id: string; start_min: number; end_min: number }>(rows: T[]): T[] => {
    if (closures.length === 0) return rows;
    return rows.flatMap((r) => {
      const i = w.order.get(r.place_id);
      const p = i === undefined ? undefined : place(i);
      if (!p || p.kind !== 'room') return [r];
      let end = r.end_min;
      for (const c of closures) {
        if (c.floor !== p.floor) continue;
        if (r.start_min >= c.from && r.start_min < c.to) return [];
        if (r.start_min < c.from && c.from < end) end = c.from;
      }
      return end === r.end_min ? [r] : [{ ...r, end_min: end }];
    });
  };

  const gone = moved.filter((o) => now(o) === null).length;
  const settled = firstDesks.filter((d) => d.to !== null && !moves.some((m) => m.person_id === d.person_id)).length;
  const changes: DayChanges = { actions: normalized, closures, moves, moved: moved.length - gone - settled, withoutDesk: gone };
  if (firstDesks.length > 0) changes.firstDesks = firstDesks;
  return { bookings: roomRows(newBookings), presence: roomRows(newPresence), changes };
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
