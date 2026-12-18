/**
 * Who runs the building (roadmap steps 6 and 7): the same day run in different ways, side by side. A run is a list of
 * actions (actions.ts) applied to the unchanged day by the simulation (whatIf.ts):
 *
 * - "open":  no actions, all floors stay open. The day as loaded.
 * - "rule":  at 06:00, before anybody can arrive, closes the office floors the floors-needed plan does not keep open
 *            (floorsNeeded.ts, bookings only). At 18:00 it keeps only as many of them as the people still in and the
 *            bookings still running need. Nothing more during the day.
 * - "ai":    one of the recorded runs of the AI operator (recordings.ts, roadmap step 7).
 * - "yours": the run the visitor was looking at, plus their own actions.
 *
 * A day can also run with a disturbance (disturbances.ts, roadmap step 8), the same in every run. The rule then takes one of
 * its two steps once more when it is told; a failed floor is part of every run's actions.
 *
 * Four figures per run: open floor hours, moved, without a desk, fullest half hour.
 *
 * Imports with values use `.ts` extensions, so tools/ can run this file directly in Node.
 */
import { ASSUMPTIONS } from '../../tools/assumptions.ts';
import { type Closure, closureAt, closuresOf, type FloorAction, normalizeActions } from './actions.ts';
import { type Disturbance, isOut, type Report, withOutage } from './disturbances.ts';
import { FLOOR_BUFFER, type FloorPlan, floorsNeeded } from './floorsNeeded.ts';
import type { Snapshot } from './snapshot';
import type { Manifest, Occupancy, OccupancyDay } from './types';

export type BaseRun = 'open' | 'rule' | 'ai';
export type RunId = BaseRun | 'yours';

/** When people can be in the building, in minutes after midnight; the figures of a run cover these hours. */
export const OPEN_HOURS = { from: ASSUMPTIONS.earliestArrival, to: ASSUMPTIONS.latestDeparture };

/** The rule's first step, before the first arrival. */
export const RULE_MINUTE = OPEN_HOURS.from;

/**
 * The rule's second step, when the building empties, and the share it adds to the desks still needed then. Settings of
 * the rule, not occupancy values. Tried on the same 36 days the app shows: 18:00 gives fewer floor hours than 17:00,
 * 18:30 or 19:00 and moves fewer people than 17:30; 10% leaves nobody without a desk.
 */
export const EVENING_MINUTE = 18 * 60;
export const EVENING_BUFFER = 0.1;

const closeAt = (minute: number, floors: readonly number[]): FloorAction[] => floors.map((floor) => ({ kind: 'close', floor, minute }));

/** The rule at 06:00: close every office floor the floors-needed plan does not keep open. */
export function morningActions(plan: Pick<FloorPlan, 'open'>, office: readonly number[]): FloorAction[] {
  return closeAt(RULE_MINUTE, office.filter((floor) => !plan.open.includes(floor)));
}

/** The rule at 18:00: the floors-needed rule once more, for the open floors and the desks still needed at that minute. */
export function eveningPlan(now: Pick<Snapshot, 'floors'>): FloorPlan {
  return floorsNeeded(now.floors.filter((f) => !f.closed).map((f) => ({ level: f.floor, desks: f.desks, booked: f.busy })), EVENING_BUFFER);
}

/**
 * When the rule acts on a report: at once. Only when people leave early it waits for the first full hour after the last of
 * them is gone.
 */
export function reactionMinute(report: Report): number {
  return report.kind === 'early-leave' ? Math.ceil(report.to / 60) * 60 : report.minute;
}

/**
 * What the rule works out then: one of its two steps once more, with the numbers of that minute.
 *
 * - People leave early: the evening step.
 * - Anything else: the morning step. Instead of the day's bookings it takes the desks in use now or with a booking running
 *   or still to come, plus announced people. A failed floor (`out`) cannot be chosen; its people need desks elsewhere.
 */
function reactionPlan(report: Report, now: Pick<Snapshot, 'floors'>, out: (floor: number) => boolean): FloorPlan {
  if (report.kind === 'early-leave') return eveningPlan(now);
  const homeless = now.floors.filter((f) => out(f.floor)).reduce((s, f) => s + f.wanted, 0);
  return floorsNeeded(
    now.floors.filter((f) => !out(f.floor)).map((f) => ({ level: f.floor, desks: f.desks, booked: f.wanted })),
    FLOOR_BUFFER, homeless + (report.kind === 'more-people' ? report.people : 0),
  );
}

/** What the rule did about a report. */
export interface Reaction {
  report: Report;
  minute: number;
  /** What it worked out: `booked` are the desks needed, before the buffer. */
  plan: FloorPlan;
  opened: number[];
  closed: number[];
}

export interface RuleRun {
  /** With the failure of a floor, if there is one (withOutage). */
  actions: FloorAction[];
  /** What the second step worked out: `booked` are the desks in use or with a booking running at 18:00. */
  evening: FloorPlan;
  /** One per report of the disturbance, in time order. */
  reactions: Reaction[];
}

/** The whole rule run of a day. `snapshot`: what the building knows at a minute, with the actions taken before. */
export function ruleRun(
  plan: Pick<FloorPlan, 'open'>, office: readonly number[], snapshot: (actions: readonly FloorAction[], minute: number) => Pick<Snapshot, 'floors'>,
  disturbance: Disturbance | null = null,
): RuleRun {
  const outage = disturbance?.outage;
  let actions = withOutage(morningActions(plan, office), outage);
  /** Opens and closes at `minute` what is needed for the planned floors to be the open ones. */
  const follow = (minute: number, now: Pick<Snapshot, 'floors'>, wanted: FloorPlan) => {
    const usable = now.floors.filter((f) => !isOut(outage, f.floor, minute));
    const opened = usable.filter((f) => f.closed && wanted.open.includes(f.floor)).map((f) => f.floor);
    const closed = usable.filter((f) => !f.closed && !wanted.open.includes(f.floor)).map((f) => f.floor);
    actions = [...actions, ...opened.map((floor): FloorAction => ({ kind: 'open', floor, minute })), ...closeAt(minute, closed)];
    return { opened, closed };
  };
  const reactions = (disturbance?.reports ?? []).map((report): Reaction => {
    const minute = reactionMinute(report);
    const now = snapshot(actions, minute);
    const wanted = reactionPlan(report, now, (floor) => isOut(outage, floor, minute));
    return { report, minute, plan: wanted, ...follow(minute, now, wanted) };
  });
  const now = snapshot(actions, EVENING_MINUTE);
  const evening = eveningPlan(now);
  follow(EVENING_MINUTE, now, evening);
  return { actions, evening, reactions };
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
 * The base run does not react to them: the rule's step at 18:00 and an AI recording stay as they were.
 */
export interface Own {
  base: BaseRun;
  /** Which of the day's AI recordings (1, 2, …); only means something when the base is "ai". */
  recording: number;
  actions: FloorAction[];
}

/** The actions of the runs "Yours" can be built on, for one day. */
export type BaseActions = (base: BaseRun, recording: number) => readonly FloorAction[];

const combine = (base: readonly FloorAction[], own: readonly FloorAction[], office: readonly number[]) =>
  normalizeActions([...base, ...own], (f) => office.includes(f));

/** All actions of "Yours": the base run's and the visitor's. */
export function yoursActions(own: Own, baseActions: BaseActions, office: readonly number[]): FloorAction[] {
  return combine(baseActions(own.base, own.recording), own.actions, office);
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

/**
 * The run the visitor picked and their own changes per day (useRuns.ts keeps it in memory). The functions below take the day
 * as a key, see dayKey.
 */
export interface RunState {
  /** The run to show on days without own changes. */
  base: BaseRun;
  /** The AI recording in the "AI" column (1, 2, …): the first one until the visitor picks another, never the best one. */
  recording: number;
  /** Show "Yours" on days that have one. */
  own: boolean;
  ownByDate: ReadonlyMap<string, Own>;
}

/** Own changes belong to a day with one disturbance, or without any. */
export const dayKey = (date: string, disturbance: Pick<Disturbance, 'id'> | null) => (disturbance ? `${date} ${disturbance.id}` : date);

export const START: RunState = { base: 'open', recording: 1, own: false, ownByDate: new Map() };

export function shownRun(state: RunState, date: string): RunId {
  return state.own && state.ownByDate.has(date) ? 'yours' : state.base;
}

export function chooseRun(state: RunState, id: RunId): RunState {
  return id === 'yours' ? { ...state, own: true } : { ...state, base: id, own: false };
}

/** Picks one of the AI recordings and shows it. */
export function chooseRecording(state: RunState, recording: number): RunState {
  return { ...state, base: 'ai', recording, own: false };
}

const sameBase = (a: Pick<Own, 'base' | 'recording'>, b: Pick<Own, 'base' | 'recording'>) =>
  a.base === b.base && (a.base !== 'ai' || a.recording === b.recording);
/** The base run to go back to. The picked recording only changes when "Yours" was built on one. */
const baseOf = (own: Own): Partial<RunState> => (own.base === 'ai' ? { base: own.base, recording: own.recording } : { base: own.base });

/** While "Yours" is shown, days without own changes fall back to the run it was built on. */
export function settleRun(state: RunState, date: string): RunState {
  const own = state.ownByDate.get(date);
  return state.own && own && !sameBase(own, state) ? { ...state, ...baseOf(own) } : state;
}

function withOwn(state: RunState, date: string, own: Own | null): ReadonlyMap<string, Own> {
  const map = new Map(state.ownByDate);
  if (own) map.set(date, own);
  else map.delete(date);
  return map;
}

/**
 * The visitor closes or reopens a floor on the run they look at. On any other run this starts a new "Yours" (an earlier
 * one of that day goes). When nothing is left that differs from the base run, "Yours" goes.
 */
export function actOnRun(state: RunState, date: string, baseActions: BaseActions, click: FloorAction, office: readonly number[]): RunState {
  const before: Own = (shownRun(state, date) === 'yours' && state.ownByDate.get(date)) || { base: state.base, recording: state.recording, actions: [] };
  const base = baseActions(before.base, before.recording);
  const own: Own = { ...before, actions: afterClick(base, before.actions, click, office) };
  const changed = !sameActions(yoursActions(own, baseActions, office), combine(base, [], office));
  return { ...state, ...baseOf(own), own: changed, ownByDate: withOwn(state, date, changed ? own : null) };
}

/** Drop the visitor's changes of a day and show the run they were built on. */
export function resetRun(state: RunState, date: string): RunState {
  const own = state.ownByDate.get(date);
  return own ? { ...state, ...baseOf(own), own: false, ownByDate: withOwn(state, date, null) } : state;
}

/** Something the visitor changed on a run; "kept open" / "kept closed": they took back a step of the base run. */
export interface OwnChange {
  kind: 'closed' | 'reopened' | 'kept open' | 'kept closed';
  floor: number;
  minute: number;
}

/** What "Yours" does differently from its base run, in time order. Both lists are the runs' full actions. */
export function ownChanges(base: readonly FloorAction[], yours: readonly FloorAction[]): OwnChange[] {
  const added = without(yours, base);
  const closures = closuresOf(yours);
  // A step of the base run that is gone: the floor was kept as it was before, unless it is in the state of that step
  // anyway (the visitor did it earlier) or the visitor did something right then, which the added actions say.
  const kept = without(base, yours).filter((b) => (closureAt(closures, b.floor, b.minute) !== undefined) !== (b.kind === 'close')
    && !added.some((a) => a.floor === b.floor && a.minute === b.minute));
  return [
    ...kept.map((a): OwnChange => ({ kind: a.kind === 'close' ? 'kept open' : 'kept closed', floor: a.floor, minute: a.minute })),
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
