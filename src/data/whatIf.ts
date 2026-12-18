/**
 * A day recalculated with actions (roadmap step 5) and with a disturbance (step 8), in the browser. It runs the same
 * simulation that wrote the tables (tools/simulate.ts) for one day and derives it like the loaded days. Without either
 * the simulation gives exactly the loaded rows (tested), so such days are simply kept as loaded. Also says what the
 * building knows at a minute of such a day (snapshot.ts), which the fixed rule needs.
 */
import calibration from '../../tools/calibration.json';
import { ASSUMPTIONS } from '../../tools/assumptions.ts';
import type { DayPattern } from '../../tools/daypattern.ts';
import { buildWorld, type DayRows, drawDay, type DrawnDay, officeDeskFloors, playDay, type World } from '../../tools/simulate.ts';
import type { FloorAction } from './actions';
import type { DayDeriver } from './derive';
import { type Disturbance, withOutage } from './disturbances';
import { type Snapshot, snapshotAt } from './snapshot';
import type { Manifest, OccupancyDay } from './types';

/** Minutes from leaving a desk on a closed floor to sitting at the new one (an assumption, tools/assumptions.ts). */
export const WALK_MINUTES = ASSUMPTIONS.moves.walkMinutes;

export interface WhatIf {
  /** The day with the actions and the disturbance (the same object if there is neither); `changes` says what they did. */
  recalculate: (day: OccupancyDay, actions: readonly FloorAction[], disturbance?: Disturbance | null) => OccupancyDay;
  /** What the building knows at a minute of an open day, with the actions taken before that minute. */
  snapshot: (date: string, actions: readonly FloorAction[], minute: number, disturbance?: Disturbance | null) => Snapshot;
}

export function createWhatIf(manifest: Manifest, deriveDay: DayDeriver): WhatIf {
  let world: World | null = null; // the people, made on the first action (about 20 ms)
  let desks: Map<string, number> | null = null;
  const days = new Map<string, OccupancyDay>();
  const rowsOfDay = new Map<string, DayRows>();
  let drawn: DrawnDay | null = null;
  const key = (date: string, actions: readonly FloorAction[], disturbance: Disturbance | null) => `${date}|${disturbance?.id ?? ''}|${JSON.stringify(actions)}`;
  const people = () => (world ??= buildWorld(manifest, calibration.dayPattern as DayPattern, ASSUMPTIONS));
  const rowsOf = (date: string, actions: readonly FloorAction[], disturbance: Disturbance | null): DayRows => {
    const k = key(date, actions, disturbance);
    let rows = rowsOfDay.get(k);
    if (!rows) {
      if (drawn?.date !== date) drawn = drawDay(people(), date);
      rows = playDay(people(), drawn, actions, disturbance?.id);
    }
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
    recalculate: (day, given, disturbance = null) => {
      if (day.closed || (given.length === 0 && !disturbance)) return day;
      const actions = withOutage(given, disturbance?.outage);
      const k = key(day.date, actions, disturbance);
      const known = days.get(k);
      if (known) return known;
      const rows = rowsOf(day.date, actions, disturbance);
      const changed = deriveDay(day, rows, rows.changes?.closures);
      if (rows.changes) changed.changes = rows.changes;
      days.set(k, changed);
      return changed;
    },
    snapshot: (date, actions, minute, disturbance = null) => {
      desks ??= officeDeskFloors(people());
      return snapshotAt(rowsOf(date, withOutage(actions, disturbance?.outage).filter((a) => a.minute < minute), disturbance), minute, desks);
    },
  };
}
