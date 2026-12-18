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
import { type Closure, closureAt, closuresOf, type FloorAction, normalizeActions } from './actions.ts';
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

/**
 * "Yours" of one day: the run it was built on, and the visitor's own actions only. They are kept apart from the base
 * run's, so taking one back brings back whatever it had covered (the rule's close at 06:00, an own close later on).
 */
export interface Own {
  base: BaseRun;
  actions: FloorAction[];
}

const baseActions = (base: BaseRun, rule: readonly FloorAction[]) => (base === 'rule' ? rule : []);

const combine = (base: readonly FloorAction[], own: readonly FloorAction[], office: readonly number[]) =>
  normalizeActions([...base, ...own], (f) => office.includes(f));

/** All actions of "Yours": the base run's and the visitor's. `rule`: the rule run of that day. */
export function yoursActions(own: Own, rule: readonly FloorAction[], office: readonly number[]): FloorAction[] {
  return combine(baseActions(own.base, rule), own.actions, office);
}

/**
 * The visitor's actions after one more click, "this floor is closed (or open) from this minute on". An own action on
 * the floor at the same minute goes; if that alone does it, the click was an undo, otherwise it is added. Reopening a
 * floor at the minute the rule closes it cancels the rule's close (normalizeActions).
 */
function afterClick(base: readonly FloorAction[], own: readonly FloorAction[], click: FloorAction, office: readonly number[]): FloorAction[] {
  const rest = own.filter((a) => a.floor !== click.floor || a.minute !== click.minute);
  const closed = closureAt(closuresOf(combine(base, rest, office)), click.floor, click.minute) !== undefined;
  return closed === (click.kind === 'close') ? rest : [...rest, click];
}

/** The run the visitor picked and their own changes per date (useRuns.ts keeps it in memory). */
export interface RunState {
  /** The run to show on days without own changes. */
  base: BaseRun;
  /** Show "Yours" on days that have one. */
  own: boolean;
  ownByDate: ReadonlyMap<string, Own>;
}

export const START: RunState = { base: 'open', own: false, ownByDate: new Map() };

export function shownRun(state: RunState, date: string): RunId {
  return state.own && state.ownByDate.has(date) ? 'yours' : state.base;
}

export function chooseRun(state: RunState, id: RunId): RunState {
  return id === 'yours' ? { ...state, own: true } : { ...state, base: id, own: false };
}

/** While "Yours" is shown, days without own changes fall back to the run it was built on. */
export function settleRun(state: RunState, date: string): RunState {
  const own = state.ownByDate.get(date);
  return state.own && own && own.base !== state.base ? { ...state, base: own.base } : state;
}

function withOwn(state: RunState, date: string, own: Own | null): ReadonlyMap<string, Own> {
  const map = new Map(state.ownByDate);
  if (own) map.set(date, own);
  else map.delete(date);
  return map;
}

/**
 * The visitor closes or reopens a floor on the run they look at. On "all open" or the rule this starts a new "Yours"
 * (an earlier one of that day goes). When nothing is left that differs from the base run, "Yours" goes.
 */
export function actOnRun(state: RunState, date: string, rule: readonly FloorAction[], click: FloorAction, office: readonly number[]): RunState {
  const before: Own = (shownRun(state, date) === 'yours' && state.ownByDate.get(date)) || { base: state.base, actions: [] };
  const base = baseActions(before.base, rule);
  const own: Own = { base: before.base, actions: afterClick(base, before.actions, click, office) };
  const changed = !sameActions(yoursActions(own, rule, office), base);
  return { base: own.base, own: changed, ownByDate: withOwn(state, date, changed ? own : null) };
}

/** Drop the visitor's changes of a day and show the run they were built on. */
export function resetRun(state: RunState, date: string): RunState {
  const own = state.ownByDate.get(date);
  return own ? { base: own.base, own: false, ownByDate: withOwn(state, date, null) } : state;
}

/** Something the visitor changed on a run; "kept open": they took back the rule's close, so the floor stays open. */
export interface OwnChange {
  kind: 'closed' | 'reopened' | 'kept open';
  floor: number;
  minute: number;
}

/** What "Yours" does differently from its base run, in time order. Both lists are the runs' full actions. */
export function ownChanges(base: readonly FloorAction[], yours: readonly FloorAction[]): OwnChange[] {
  const added = without(yours, base);
  const closures = closuresOf(yours);
  // A close of the base run that is gone: the floor was kept open, unless it is closed at that time anyway (the
  // visitor closed it earlier) or reopened right then, which the added actions say.
  const kept = without(base, yours).filter((b) => b.kind === 'close' && !closureAt(closures, b.floor, b.minute)
    && !added.some((a) => a.floor === b.floor && a.minute === b.minute));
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
