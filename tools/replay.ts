/**
 * Runs of the simulated days outside the browser (roadmap step 7): the same day with a list of actions, what the
 * building knows at a minute of it, and its figures. Used by the generator (figures of all days), by the recording of
 * the AI operator and by the tests that replay the recordings. The app does the same for one day in src/data/whatIf.ts.
 */
import { deriveOccupancy, makeDayDeriver } from '../src/data/derive.ts';
import type { FloorAction } from '../src/data/actions.ts';
import type { FiguresFile } from '../src/data/allDays.ts';
import { type DayFloorPlan, floorPlanForDay, officeFloors } from '../src/data/floorsNeeded.ts';
import { type RuleRun, type RunFigures, ruleRun, runFigures } from '../src/data/runs.ts';
import { type Snapshot, snapshotAt } from '../src/data/snapshot.ts';
import type { Tables } from '../src/data/tables.ts';
import type { Manifest, Occupancy } from '../src/data/types.ts';
import { ASSUMPTIONS } from './assumptions.ts';
import type { DayPattern } from './daypattern.ts';
import { buildWorld, type DayRows, officeDeskFloors, simulate, simulateDay } from './simulate.ts';

export interface OpenDay {
  date: string;
  /** "Tue" */
  label: string;
  /** Something special about the day, from the calendar: "School holiday". */
  note?: string;
  plan: DayFloorPlan;
}

export interface Replay {
  occupancy: Occupancy;
  /** Office floors, lowest first. */
  office: number[];
  /** The days the building is open, in order. */
  days: OpenDay[];
  /** What the building knows at a minute of a day, with the actions taken before that minute. */
  snapshot: (date: string, actions: readonly FloorAction[], minute: number) => Snapshot;
  figures: (date: string, actions: readonly FloorAction[]) => RunFigures;
  /** The fixed rule's run of a day. */
  rule: (date: string) => RuleRun;
}

export function createReplay(manifest: Manifest, pattern: DayPattern, tables: Tables = simulate(manifest, pattern, ASSUMPTIONS)): Replay {
  const ids = manifest.places.map((p) => p.id);
  const occupancy = deriveOccupancy(tables, ids, ASSUMPTIONS.slots.minutes);
  const deriveDay = makeDayDeriver(tables.dim_slot, tables.dim_place, ids, ASSUMPTIONS.slots.minutes);
  const world = buildWorld(manifest, pattern, ASSUMPTIONS);
  const desks = officeDeskFloors(world);
  const office = officeFloors(occupancy);
  const days = occupancy.days.flatMap((d, i): OpenDay[] => {
    const plan = floorPlanForDay(occupancy, i, manifest);
    if (!plan) return [];
    return [{ date: d.date, label: d.label, plan, ...(d.note ? { note: d.note } : {}) }];
  });
  const day = (date: string) => {
    const found = days.find((d) => d.date === date);
    if (!found) throw new Error(`${date} is not an open day of the simulated period.`);
    return found;
  };
  // Most hours change nothing, so the same rows are asked for again and again: keep the last ones.
  const recent = new Map<string, DayRows>();
  const rowsOf = (date: string, actions: readonly FloorAction[]): DayRows => {
    const key = `${day(date).date}|${JSON.stringify(actions)}`;
    const rows = recent.get(key) ?? simulateDay(world, date, actions);
    recent.delete(key);
    recent.set(key, rows);
    for (const old of recent.keys()) {
      if (recent.size <= 32) break;
      recent.delete(old);
    }
    return rows;
  };
  const snapshot = (date: string, actions: readonly FloorAction[], minute: number) =>
    snapshotAt(rowsOf(date, actions.filter((a) => a.minute < minute)), minute, desks);
  return {
    occupancy,
    office,
    days,
    snapshot,
    figures: (date, actions) => {
      const rows = rowsOf(date, actions);
      const derived = deriveDay(day(date), rows, rows.changes?.closures);
      if (rows.changes) derived.changes = rows.changes;
      return runFigures(derived, occupancy, manifest, office) as RunFigures; // an open day always has figures
    },
    rule: (date) => ruleRun(day(date).plan, office, (actions, minute) => snapshot(date, actions, minute)),
  };
}

/** What `npm run generate` writes to public/data/run-figures.json. */
export function figuresFile(replay: Replay): FiguresFile {
  return {
    synthetic: true,
    days: Object.fromEntries(replay.days.map(({ date }) => [date, { open: replay.figures(date, []), rule: replay.figures(date, replay.rule(date).actions) }])),
  };
}
