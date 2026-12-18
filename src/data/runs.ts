/**
 * Who runs the building (roadmap step 6): the same day run in different ways, side by side. A run is a list of
 * actions (actions.ts) applied to the unchanged day by the simulation (whatIf.ts):
 *
 * - "open":  no actions, all floors stay open. The day as loaded.
 * - "rule":  at 06:00, before anybody can arrive, closes the office floors the floors-needed plan does not keep open
 *            (floorsNeeded.ts, bookings only). Nothing more during the day.
 * - "yours": the run the visitor was looking at, plus their own actions.
 *
 * Four figures per run: open floor hours, moved, without a desk, fullest half hour.
 *
 * Imports with values use `.ts` extensions, so tools/ can run this file directly in Node.
 */
import { ASSUMPTIONS } from '../../tools/assumptions.ts';
import { type Closure, type FloorAction, normalizeActions, toggleAction } from './actions.ts';
import type { FloorPlan } from './floorsNeeded';
import type { Manifest, Occupancy, OccupancyDay } from './types';

export type BaseRun = 'open' | 'rule';
export type RunId = BaseRun | 'yours';

/** When people can be in the building, in minutes after midnight; the figures of a run cover these hours. */
export const OPEN_HOURS = { from: ASSUMPTIONS.earliestArrival, to: ASSUMPTIONS.latestDeparture };

/** The rule acts once, before the first arrival. */
export const RULE_MINUTE = OPEN_HOURS.from;

/** The rule run: close every office floor the plan does not keep open. */
export function ruleActions(plan: Pick<FloorPlan, 'open'>, office: readonly number[]): FloorAction[] {
  return office.filter((floor) => !plan.open.includes(floor)).map((floor) => ({ kind: 'close', floor, minute: RULE_MINUTE }));
}

/**
 * The visitor acts on the run they look at: its actions plus the new one. The opposite action on the same floor at
 * the same minute is taken back instead, also if it is the rule's (reopening a floor at 06:00 keeps it open).
 */
export function actOn(shown: readonly FloorAction[], action: FloorAction, isOfficeFloor: (floor: number) => boolean): FloorAction[] {
  return normalizeActions(toggleAction(shown, action), isOfficeFloor);
}

const key = (a: FloorAction) => `${a.kind} ${a.floor} ${a.minute}`;

/** The actions of `a` that are not in `b`. */
function without(a: readonly FloorAction[], b: readonly FloorAction[]): FloorAction[] {
  const keys = new Set(b.map(key));
  return a.filter((x) => !keys.has(key(x)));
}

/** True if both lists hold the same actions, in any order. */
export function sameActions(a: readonly FloorAction[], b: readonly FloorAction[]): boolean {
  return a.length === b.length && without(a, b).length === 0;
}

/** Something the visitor changed on a run; "kept open": they took back the rule's close, so the floor never closed. */
export interface OwnChange {
  kind: 'closed' | 'reopened' | 'kept open';
  floor: number;
  minute: number;
}

/** What the visitor changed compared with the run "Yours" was built on, in time order. */
export function ownChanges(base: readonly FloorAction[], yours: readonly FloorAction[]): OwnChange[] {
  const added = without(yours, base);
  // A close of the base run that is gone although the visitor did nothing on that floor before it was taken back. If
  // they did (closed it even earlier), their own actions already say what happens on that floor.
  const kept = without(base, yours).filter((b) => b.kind === 'close' && !added.some((a) => a.floor === b.floor && a.minute < b.minute));
  return [
    ...kept.map((a): OwnChange => ({ kind: 'kept open', floor: a.floor, minute: a.minute })),
    ...added.map((a): OwnChange => ({ kind: a.kind === 'close' ? 'closed' : 'reopened', floor: a.floor, minute: a.minute })),
  ].sort((a, b) => a.minute - b.minute);
}

/** The fullest half hour of a run. */
export interface Fullest {
  /** taken ÷ desks. */
  share: number;
  /** Open office desks booked or in use. */
  taken: number;
  /** Open office desks with sensor data. */
  desks: number;
  slot: number;
}

export interface RunFigures {
  /** Hours each office floor is open within OPEN_HOURS, added up. */
  openFloorHours: number;
  /** People sent to a desk on another floor, and people who found none (DayChanges). */
  moved: number;
  withoutDesk: number;
  /** Null when no office desk is open in any half hour of OPEN_HOURS. */
  fullest: Fullest | null;
}

/** The figures of one run of a day, from the recalculated day. Null for a day the building is closed. */
export function runFigures(
  day: OccupancyDay, occ: Pick<Occupancy, 'index' | 'slotStarts' | 'slotMinutes'>, manifest: Pick<Manifest, 'places'>, office: readonly number[],
): RunFigures | null {
  if (!day.states) return null;
  return {
    openFloorHours: openFloorHours(day.changes?.closures ?? [], office),
    moved: day.changes?.moved ?? 0,
    withoutDesk: day.changes?.withoutDesk ?? 0,
    fullest: fullestHalfHour(day.states, occ, manifest, office),
  };
}

function openFloorHours(closures: readonly Closure[], office: readonly number[]): number {
  const { from, to } = OPEN_HOURS;
  const closed = closures.filter((c) => office.includes(c.floor)).reduce((s, c) => s + Math.max(0, Math.min(to, c.to) - Math.max(from, c.from)), 0);
  return (office.length * (to - from) - closed) / 60;
}

/** A booked desk counts even when nobody sits at it: it is not free for anybody else. The first one if several tie. */
function fullestHalfHour(
  states: readonly string[], occ: Pick<Occupancy, 'index' | 'slotStarts' | 'slotMinutes'>, manifest: Pick<Manifest, 'places'>, office: readonly number[],
): Fullest | null {
  const rows = manifest.places
    .filter((p) => p.kind === 'desk' && office.includes(p.floor))
    .map((p) => states[occ.index.get(p.id) ?? -1] ?? '');
  let best: Fullest | null = null;
  occ.slotStarts.forEach((start, slot) => {
    if (start < OPEN_HOURS.from || start + occ.slotMinutes > OPEN_HOURS.to) return;
    let desks = 0, taken = 0;
    for (const row of rows) {
      const s = row[slot] ?? '-';
      if (s === '-' || s === 'x') continue; // no sensor data, or the floor is closed
      desks++;
      if (s !== '0') taken++;
    }
    if (desks === 0) return;
    const share = taken / desks;
    if (!best || share > best.share) best = { share, taken, desks, slot };
  });
  return best;
}
