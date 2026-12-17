/**
 * Turns the fact tables into the per-slot view the app shows: for every place, day and half hour one state.
 * The rules live here and nowhere else (the generator's tests use the same code):
 *
 * - A slot is "booked" when a booking covers at least half of it.
 * - A slot is "used" when sensor presence adds up to at least half of it.
 * - Any sensor gap in a slot makes it "no data".
 * - A slot is "closed" when the place's floor is closed (an action, see actions.ts) for at least half of it.
 */
import type { Closure } from './actions';
import type { CleaningRow, AppTables, SlotRow } from './tables';
import type { FloorDayCounts, Occupancy, OccupancyDay, TeamInfo } from './types';

export function slotLabel(startMin: number): string {
  return `${String(Math.floor(startMin / 60)).padStart(2, '0')}:${String(startMin % 60).padStart(2, '0')}`;
}

function groupByDate<T extends { date: string }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const list = out.get(r.date);
    if (list) list.push(r);
    else out.set(r.date, [r]);
  }
  return out;
}

/** Something with a place and a time span: a booking, a presence or a gap row. */
interface Span { place_id: string; start_min: number; end_min: number }

/** The events of one day. */
export interface DayEvents {
  bookings: readonly Span[];
  presence: readonly Span[];
  gaps: readonly Span[];
}

/** Derives one open day; closures (from actions) turn the slots of closed floors into "closed". */
export type DayDeriver = (day: { date: string; label: string; note?: string }, events: DayEvents, closures?: readonly Closure[]) => OccupancyDay;

/** A deriver for single days, for the places of the catalogue (the app uses it to swap in a recalculated day). */
export function makeDayDeriver(
  slotRows: readonly SlotRow[], placeRows: readonly { place_id: string; kind: string; floor: number }[], placeIds: string[], slotMinutes: number,
): DayDeriver {
  const slots = [...slotRows].sort((a, b) => a.slot - b.slot);
  const n = slots.length;
  const origin = slots[0]?.start_min ?? 0; // slot k covers [origin + k·slotMinutes, … + slotMinutes)
  const half = slotMinutes / 2;
  const index = new Map(placeIds.map((id, i) => [id, i]));
  const floorOf = new Map(placeRows.map((p) => [p.place_id, p.floor]));
  const placeFloor = placeIds.map((id) => floorOf.get(id));

  // Floor of every desk in the catalogue, for the whole-day counts per floor.
  const deskFloor = new Map<string, number>();
  for (const p of placeRows) if (p.kind === 'desk' && index.has(p.place_id)) deskFloor.set(p.place_id, p.floor);
  const deskFloors = [...new Set(deskFloor.values())].sort((a, b) => a - b);

  const booked = new Float32Array(placeIds.length * n);
  const used = new Float32Array(placeIds.length * n);
  const missing = new Uint8Array(placeIds.length * n);
  /** Minutes of [start, end) in slot k. */
  const overlap = (k: number, start: number, end: number) => {
    const s0 = origin + k * slotMinutes;
    return Math.min(end, s0 + slotMinutes) - Math.max(start, s0);
  };
  /** Adds the minutes of [start, end) that fall into each slot. */
  const spread = (target: Float32Array, place: number, start: number, end: number) => {
    const first = Math.max(0, Math.floor((start - origin) / slotMinutes));
    const last = Math.min(n - 1, Math.ceil((end - origin) / slotMinutes) - 1);
    for (let k = first; k <= last; k++) {
      const o = overlap(k, start, end);
      if (o > 0) target[place * n + k] = (target[place * n + k] ?? 0) + o;
    }
  };

  /** Whole-day desk counts per floor, straight from the events (see FloorDayCounts). */
  const countFloors = (events: DayEvents): FloorDayCounts[] => {
    const deskSet = (rows: readonly Span[]) => new Set(rows.map((r) => r.place_id).filter((id) => deskFloor.has(id)));
    const isBooked = deskSet(events.bookings);
    const isUsed = deskSet(events.presence);
    const noData = deskSet(events.gaps);
    const out = new Map<number, FloorDayCounts>(deskFloors.map((floor) => [floor, { floor, booked: 0, used: 0, bookedUnused: 0, bookedNoData: 0 }]));
    for (const id of isBooked) {
      const c = out.get(deskFloor.get(id) ?? -1);
      if (!c) continue;
      c.booked++;
      if (noData.has(id)) c.bookedNoData++;
      else if (!isUsed.has(id)) c.bookedUnused++;
    }
    for (const id of isUsed) {
      const c = out.get(deskFloor.get(id) ?? -1);
      if (c) c.used++;
    }
    return [...out.values()];
  };

  return (d, events, closures = []) => {
    booked.fill(0);
    used.fill(0);
    missing.fill(0);
    for (const b of events.bookings) {
      const i = index.get(b.place_id);
      if (i !== undefined) spread(booked, i, b.start_min, b.end_min);
    }
    for (const p of events.presence) {
      const i = index.get(p.place_id);
      if (i !== undefined) spread(used, i, p.start_min, p.end_min);
    }
    for (const g of events.gaps) {
      const i = index.get(g.place_id);
      if (i === undefined) continue;
      for (let k = 0; k < n; k++) if (overlap(k, g.start_min, g.end_min) > 0) missing[i * n + k] = 1;
    }
    // Closed minutes per floor and slot; a slot is closed when its floor is closed for at least half of it.
    const closedMinutes = new Map<number, number[]>();
    for (const c of closures) {
      const m = closedMinutes.get(c.floor) ?? new Array<number>(n).fill(0);
      for (let k = 0; k < n; k++) m[k] = (m[k] ?? 0) + Math.max(0, overlap(k, c.from, c.to));
      closedMinutes.set(c.floor, m);
    }
    const closedSlots = new Map([...closedMinutes].map(([floor, m]) => [floor, m.map((x) => x >= half)]));
    const states = placeIds.map((_, i) => {
      const closed = closedSlots.get(placeFloor[i] ?? -1);
      let s = '';
      for (let k = 0; k < n; k++) {
        const j = i * n + k;
        const b = (booked[j] ?? 0) >= half;
        const u = (used[j] ?? 0) >= half;
        s += closed?.[k] ? 'x' : missing[j] ? '-' : b ? (u ? '1' : '2') : u ? '3' : '0';
      }
      return s;
    });
    const day: OccupancyDay = { date: d.date, label: d.label, states, floorCounts: countFloors(events) };
    if (d.note) day.note = d.note;
    return day;
  };
}

export function deriveOccupancy(t: AppTables, placeIds: string[], slotMinutes: number): Occupancy {
  const slots = [...t.dim_slot].sort((a, b) => a.slot - b.slot);
  const bookings = groupByDate(t.fact_booking);
  const presence = groupByDate(t.fact_presence);
  const gaps = groupByDate(t.fact_sensor_gap);
  const cleaning = groupByDate(t.fact_cleaning);
  const deriveDay = makeDayDeriver(slots, t.dim_place, placeIds, slotMinutes);

  const days: OccupancyDay[] = [...t.dim_date].sort((a, b) => a.date.localeCompare(b.date)).map((d) => {
    if (!d.is_open) return { date: d.date, label: d.weekday, closed: d.holiday ?? 'Closed' };
    const day: { date: string; label: string; note?: string } = { date: d.date, label: d.weekday };
    if (d.note) day.note = d.note;
    return deriveDay(day, { bookings: bookings.get(d.date) ?? [], presence: presence.get(d.date) ?? [], gaps: gaps.get(d.date) ?? [] });
  });

  const teams: TeamInfo[] = t.dim_team.map((r) => ({
    id: r.team_id, floor: r.floor, zone: r.zone, people: r.people, desks: r.desks,
    anchorDays: r.team_days ? r.team_days.split(',') : [],
  }));

  return {
    synthetic: true,
    slots: slots.map((s) => s.label),
    slotStarts: slots.map((s) => s.start_min),
    slotMinutes,
    places: placeIds,
    index: new Map(placeIds.map((id, i) => [id, i])),
    teams,
    days,
    cleaning: days.map((d) => cleaning.get(d.date) ?? []),
  };
}

/** Floors being cleaned at a given minute of a day. */
export function cleaningAt(cleaning: Pick<CleaningRow, 'floor' | 'start_min' | 'end_min'>[], minute: number): Set<number> {
  return new Set(cleaning.filter((c) => c.start_min <= minute && minute < c.end_min).map((c) => c.floor));
}
