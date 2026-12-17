/**
 * Timed actions on the simulated building (roadmap step 5): close or open an office floor at a minute of the day.
 * The simulation (tools/simulate.ts) applies them to one day; the app keeps them per day in memory.
 *
 * No imports with values, so the generator in tools/ can run this file directly in Node.
 */

export interface FloorAction {
  kind: 'close' | 'open';
  floor: number;
  /** Minutes after midnight, 0 … 1439. */
  minute: number;
}

/** A floor closed from `from` until `to` (exclusive; the end of the day if it is not reopened). */
export interface Closure {
  floor: number;
  from: number;
  to: number;
}

/** One person sent to another desk (or to none) by a closure. Place ids as in the catalogue. */
export interface Move {
  person_id: string;
  from: string;
  /** Null: no free desk, the person went home. */
  to: string | null;
  minute: number;
}

/** What the actions did to one day. */
export interface DayChanges {
  /** The actions that took effect, in time order (see normalizeActions). */
  actions: FloorAction[];
  closures: Closure[];
  moves: Move[];
  /** People whose booking or seat moved to another desk and who kept one. */
  moved: number;
  /** People who had a desk or booking on a closed floor and found no free desk. */
  withoutDesk: number;
}

export const DAY_MINUTES = 24 * 60;

/**
 * The actions in time order (stable for equal minutes), without those that cannot or do not change anything:
 * floors that are not office floors, minutes outside the day, closing a closed floor, opening an open one, and two
 * opposite actions on the same floor at the same minute (both go).
 */
export function normalizeActions(actions: readonly FloorAction[], isOfficeFloor: (floor: number) => boolean): FloorAction[] {
  const sorted = actions
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => isOfficeFloor(a.floor) && Number.isInteger(a.minute) && a.minute >= 0 && a.minute < DAY_MINUTES)
    .sort((x, y) => x.a.minute - y.a.minute || x.i - y.i);
  const kept = new Map<number, { a: FloorAction; i: number }[]>(); // per floor, in time order
  for (const { a, i } of sorted) {
    const list = kept.get(a.floor) ?? [];
    kept.set(a.floor, list);
    const last = list.at(-1);
    if ((a.kind === 'close') === (last?.a.kind === 'close')) continue;
    if (last && last.a.minute === a.minute) list.pop();
    else list.push({ a: { kind: a.kind, floor: a.floor, minute: a.minute }, i });
  }
  return [...kept.values()].flat().sort((x, y) => x.a.minute - y.a.minute || x.i - y.i).map(({ a }) => a);
}

/** Closed intervals per floor from normalised actions, ordered by floor, then time. */
export function closuresOf(normalized: readonly FloorAction[]): Closure[] {
  const open = new Map<number, Closure>();
  const out: Closure[] = [];
  for (const a of normalized) {
    if (a.kind === 'close') {
      const c = { floor: a.floor, from: a.minute, to: DAY_MINUTES };
      open.set(a.floor, c);
      out.push(c);
    } else {
      const c = open.get(a.floor);
      if (c) c.to = a.minute;
      open.delete(a.floor);
    }
  }
  return out.sort((x, y) => x.floor - y.floor || x.from - y.from);
}

/** The closure of a floor that covers a minute, if any. */
export function closureAt(closures: readonly Closure[] | undefined, floor: number, minute: number): Closure | undefined {
  return closures?.find((c) => c.floor === floor && c.from <= minute && minute < c.to);
}

/**
 * Adds an action from the UI. If the floor already has the opposite action at the same minute, that one is taken
 * back instead: closing and reopening without moving the clock gives the unchanged day back.
 */
export function toggleAction(actions: readonly FloorAction[], action: FloorAction): FloorAction[] {
  const undo = actions.find((a) => a.floor === action.floor && a.minute === action.minute && a.kind !== action.kind);
  return undo ? actions.filter((a) => a !== undo) : [...actions, action];
}
