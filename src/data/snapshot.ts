/**
 * What the building knows at one minute of the day, per office floor: the bookings, and what the desk sensors have
 * seen so far. Whoever runs the building during the day reads only this (roadmap step 7): the fixed rule, for its evening
 * step and when something goes wrong (runs.ts), and the AI operator (tools/operator.ts). So neither can know more than the
 * other, and neither can see the future: nothing here depends on what happens after that minute (tested on every open day).
 *
 * No imports with values, so tools/ can run this file directly in Node.
 */
import type { DayChanges } from './actions';

interface Span { place_id: string; start_min: number; end_min: number }

/** The rows of a day as the simulation gives them (tools/simulate.ts › DayRows). */
export interface SnapshotRows {
  bookings: readonly Span[];
  presence: readonly Span[];
  gaps: readonly Span[];
  changes?: DayChanges;
}

/** Desks of one office floor at the minute. */
export interface FloorSnapshot {
  floor: number;
  closed: boolean;
  desks: number;
  /** Desks with a booking that is running or still to come today. */
  booked: number;
  /** Desks the sensor sees somebody at. */
  inUse: number;
  /** Desks with a booking running now that the sensor sees empty (late, at lunch, gone early or not coming). */
  bookedEmpty: number;
  /** Neither booked nor in use, as far as known: somebody at lunch, or still to come without a booking, is not visible. */
  free: number;
  /** Of the free ones: used earlier today, empty now (at lunch or gone for the day). */
  usedEarlier: number;
  /** Desks whose sensor delivers nothing today. */
  noData: number;
  /** Desks in use or with a booking running now: what has to be moved if the floor closes now. */
  busy: number;
  /** Desks in use now or with a booking running or still to come: what is needed for the rest of the day, as far as known. */
  wanted: number;
}

export interface Snapshot {
  minute: number;
  /** Lowest floor first. */
  floors: FloorSnapshot[];
  /** People sent to another desk up to now, and people who found none (or, coming in addition, never had one) and went home. */
  moved: number;
  withoutDesk: number;
}

/**
 * The building at `minute`, from the rows of a day recalculated with the actions taken before that minute.
 * `deskFloor`: every office desk with its floor.
 */
export function snapshotAt(rows: SnapshotRows, minute: number, deskFloor: ReadonlyMap<string, number>): Snapshot {
  const places = (spans: readonly Span[], keep: (s: Span) => boolean) =>
    new Set(spans.filter((s) => deskFloor.has(s.place_id) && keep(s)).map((s) => s.place_id));
  const noData = places(rows.gaps, () => true);
  const booked = places(rows.bookings, (b) => b.end_min > minute); // bookings are known in the morning
  const bookedNow = places(rows.bookings, (b) => b.start_min <= minute && b.end_min > minute);
  const inUse = places(rows.presence, (p) => p.start_min <= minute && p.end_min > minute);
  const earlier = places(rows.presence, (p) => p.end_min <= minute);

  const floors = new Map<number, FloorSnapshot>();
  for (const floor of [...new Set(deskFloor.values())].sort((a, b) => a - b)) {
    const closed = rows.changes?.closures.some((c) => c.floor === floor && c.from <= minute && minute < c.to) ?? false;
    floors.set(floor, { floor, closed, desks: 0, booked: 0, inUse: 0, bookedEmpty: 0, free: 0, usedEarlier: 0, noData: 0, busy: 0, wanted: 0 });
  }
  for (const [id, floor] of deskFloor) {
    const f = floors.get(floor) as FloorSnapshot;
    f.desks++;
    if (booked.has(id)) f.booked++;
    if (inUse.has(id)) f.inUse++;
    if (inUse.has(id) || bookedNow.has(id)) f.busy++;
    if (inUse.has(id) || booked.has(id)) f.wanted++;
    if (noData.has(id)) {
      f.noData++;
      continue;
    }
    if (bookedNow.has(id) && !inUse.has(id)) f.bookedEmpty++;
    if (!booked.has(id) && !inUse.has(id)) {
      f.free++;
      if (earlier.has(id)) f.usedEarlier++;
    }
  }

  // Everybody's last move so far says whether they have a desk.
  const last = new Map((rows.changes?.moves ?? []).filter((m) => m.minute <= minute).map((m) => [m.person_id, m.to]));
  const sentHome = [...last.values()].filter((to) => to === null).length;
  const neverSat = (rows.changes?.firstDesks ?? []).filter((d) => d.minute <= minute && d.to === null).length;
  return { minute, floors: [...floors.values()], moved: last.size - sentHome, withoutDesk: sentHome + neverSat };
}
