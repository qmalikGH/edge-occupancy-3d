/**
 * A day recalculated with actions, in the browser (roadmap step 5). It runs the same simulation that wrote the
 * tables (tools/simulate.ts) for one day and derives it like the loaded days. Without actions the simulation gives
 * exactly the loaded rows (tested), so days without actions are simply kept as loaded.
 */
import calibration from '../../tools/calibration.json';
import { ASSUMPTIONS } from '../../tools/assumptions.ts';
import type { DayPattern } from '../../tools/daypattern.ts';
import { buildWorld, simulateDay, type World } from '../../tools/simulate.ts';
import type { FloorAction } from './actions';
import type { DayDeriver } from './derive';
import type { Manifest, OccupancyDay } from './types';

/** Minutes from leaving a desk on a closed floor to sitting at the new one (an assumption, tools/assumptions.ts). */
export const WALK_MINUTES = ASSUMPTIONS.moves.walkMinutes;

/** The day with the actions applied (the same object if there are none); `changes` says what they did. */
export type WhatIf = (day: OccupancyDay, actions: readonly FloorAction[]) => OccupancyDay;

export function createWhatIf(manifest: Manifest, deriveDay: DayDeriver): WhatIf {
  let world: World | null = null; // the people, made on the first action (about 20 ms)
  const cache = new Map<string, OccupancyDay>();
  return (day, actions) => {
    if (day.closed || actions.length === 0) return day;
    const key = `${day.date}|${JSON.stringify(actions)}`;
    const known = cache.get(key);
    if (known) return known;
    world ??= buildWorld(manifest, calibration.dayPattern as DayPattern, ASSUMPTIONS);
    const rows = simulateDay(world, day.date, actions);
    const changed = deriveDay(day, rows, rows.changes?.closures);
    if (rows.changes) changed.changes = rows.changes;
    cache.set(key, changed);
    return changed;
  };
}
