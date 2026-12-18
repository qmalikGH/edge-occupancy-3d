/**
 * A day recalculated with actions, in the browser (roadmap step 5). It runs the same simulation that wrote the
 * tables (tools/simulate.ts) for one day and derives it like the loaded days. Without actions the simulation gives
 * exactly the loaded rows (tested), so days without actions are simply kept as loaded. Also says what the building
 * knows at a minute of such a day (snapshot.ts), which the fixed rule needs for its evening step.
 */
import calibration from '../../tools/calibration.json';
import { ASSUMPTIONS } from '../../tools/assumptions.ts';
import type { DayPattern } from '../../tools/daypattern.ts';
import { buildWorld, type DayRows, officeDeskFloors, simulateDay, type World } from '../../tools/simulate.ts';
import type { FloorAction } from './actions';
import type { DayDeriver } from './derive';
import { type Snapshot, snapshotAt } from './snapshot';
import type { Manifest, OccupancyDay } from './types';

/** Minutes from leaving a desk on a closed floor to sitting at the new one (an assumption, tools/assumptions.ts). */
export const WALK_MINUTES = ASSUMPTIONS.moves.walkMinutes;

export interface WhatIf {
  /** The day with the actions applied (the same object if there are none); `changes` says what they did. */
  recalculate: (day: OccupancyDay, actions: readonly FloorAction[]) => OccupancyDay;
  /** What the building knows at a minute of an open day, with the actions taken before that minute. */
  snapshot: (date: string, actions: readonly FloorAction[], minute: number) => Snapshot;
}

export function createWhatIf(manifest: Manifest, deriveDay: DayDeriver): WhatIf {
  let world: World | null = null; // the people, made on the first action (about 20 ms)
  let desks: Map<string, number> | null = null;
  const days = new Map<string, OccupancyDay>();
  const rowsOfDay = new Map<string, DayRows>();
  const key = (date: string, actions: readonly FloorAction[]) => `${date}|${JSON.stringify(actions)}`;
  const people = () => (world ??= buildWorld(manifest, calibration.dayPattern as DayPattern, ASSUMPTIONS));
  const rowsOf = (date: string, actions: readonly FloorAction[]): DayRows => {
    const k = key(date, actions);
    const rows = rowsOfDay.get(k) ?? simulateDay(people(), date, actions);
    // Keep the last few only: the rows are needed again for the snapshot or the day right after.
    rowsOfDay.delete(k);
    rowsOfDay.set(k, rows);
    for (const old of rowsOfDay.keys()) {
      if (rowsOfDay.size <= 4) break;
      rowsOfDay.delete(old);
    }
    return rows;
  };
  return {
    recalculate: (day, actions) => {
      if (day.closed || actions.length === 0) return day;
      const k = key(day.date, actions);
      const known = days.get(k);
      if (known) return known;
      const rows = rowsOf(day.date, actions);
      const changed = deriveDay(day, rows, rows.changes?.closures);
      if (rows.changes) changed.changes = rows.changes;
      days.set(k, changed);
      return changed;
    },
    snapshot: (date, actions, minute) => {
      desks ??= officeDeskFloors(people());
      return snapshotAt(rowsOf(date, actions.filter((a) => a.minute < minute)), minute, desks);
    },
  };
}
