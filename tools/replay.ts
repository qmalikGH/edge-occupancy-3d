/**
 * Runs of the simulated days outside the browser (roadmap step 7): the same day with a list of actions, what the
 * building knows at a minute of it, and its figures; also with a disturbance (roadmap step 8). Used by the generator (figures of all days), by the recording of
 * the AI operator and by the tests that replay the recordings. The app does the same for one day in src/data/whatIf.ts.
 */
import { deriveOccupancy, makeDayDeriver } from '../src/data/derive.ts';
import type { FloorAction } from '../src/data/actions.ts';
import type { DayFigures, FiguresFile } from '../src/data/allDays.ts';
import { type ClimateInput, type ClimateModel, createClimateModel } from '../src/data/climate.ts';
import { type Disturbance, DISTURBANCE_IDS, type DisturbanceId, disturbanceOn, openActions, withOutage } from '../src/data/disturbances.ts';
import { type DayFloorPlan, floorDemand, floorPlanForDay, officeFloors } from '../src/data/floorsNeeded.ts';
import { type RuleRun, type RunFigures, ruleRun, runFigures } from '../src/data/runs.ts';
import { type Snapshot, snapshotAt } from '../src/data/snapshot.ts';
import type { Tables } from '../src/data/tables.ts';
import type { Manifest, Occupancy, OccupancyDay } from '../src/data/types.ts';
import { ASSUMPTIONS } from './assumptions.ts';
import type { DayPattern } from './daypattern.ts';
import { buildWorld, type DayRows, drawDay, type DrawnDay, officeDeskFloors, playDay, simulate } from './simulate.ts';

export interface OpenDay {
  date: string;
  /** "Tue" */
  label: string;
  /** Something special about the day, from the calendar: "School holiday". */
  note?: string;
  plan: DayFloorPlan;
}

/** The runs of the open days, all without a disturbance or all with the same one. */
export interface Runs {
  /** What the building knows at a minute of a day, with the actions taken before that minute. */
  snapshot: (date: string, actions: readonly FloorAction[], minute: number) => Snapshot;
  figures: (date: string, actions: readonly FloorAction[]) => RunFigures;
  /** What the climate model (Replay.climate) needs to know about the run. */
  climateInput: (date: string, actions: readonly FloorAction[]) => ClimateInput;
  /** The fixed rule's run of a day. */
  rule: (date: string) => RuleRun;
  /** The actions of "All open": none, unless a floor fails. */
  open: (date: string) => FloorAction[];
  /** What goes wrong on a day. */
  disturbance: (date: string) => Disturbance | null;
  /** The rows of a day (tools/simulate.ts). */
  rows: (date: string, actions: readonly FloorAction[]) => DayRows;
}

export interface Replay extends Runs {
  occupancy: Occupancy;
  /** Office floors, lowest first. */
  office: number[];
  /** The days the building is open, in order. */
  days: OpenDay[];
  /** Temperature and electricity of a run (src/data/climate.ts). */
  climate: ClimateModel;
  /** The same days with a disturbance. */
  disturbed: (id: DisturbanceId) => Runs;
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
  // Most hours change nothing, so the same rows are asked for again and again: keep the last ones, and the day as drawn.
  const recent = new Map<string, DayRows>();
  let drawn: DrawnDay | null = null;
  const rowsOf = (date: string, actions: readonly FloorAction[], id: DisturbanceId | null): DayRows => {
    const key = `${day(date).date}|${id ?? ''}|${JSON.stringify(actions)}`;
    let rows = recent.get(key);
    if (!rows) {
      if (drawn?.date !== date) drawn = drawDay(world, date);
      rows = playDay(world, drawn, actions, id);
    }
    recent.delete(key);
    recent.set(key, rows);
    for (const old of recent.keys()) {
      if (recent.size <= 32) break;
      recent.delete(old);
    }
    return rows;
  };
  // Figures and climate of a run read the same half-hour states: keep the last ones.
  let last: { rows: DayRows; derived: OccupancyDay } | null = null;
  const derivedOf = (date: string, rows: DayRows): OccupancyDay => {
    if (last?.rows !== rows) {
      const derived = deriveDay(day(date), rows, rows.changes?.closures);
      if (rows.changes) derived.changes = rows.changes;
      last = { rows, derived };
    }
    return last.derived;
  };
  const runsWith = (id: DisturbanceId | null): Runs => {
    const disturbances = new Map(id ? days.map((d) => [d.date, disturbanceOn(id, floorDemand(occupancy, d.date, office))] as const) : []);
    const disturbance = (date: string) => disturbances.get(day(date).date) ?? null;
    const rows = (date: string, actions: readonly FloorAction[]) => rowsOf(date, withOutage(actions, disturbance(date)?.outage), id);
    const snapshot = (date: string, actions: readonly FloorAction[], minute: number) =>
      snapshotAt(rowsOf(date, withOutage(actions, disturbance(date)?.outage).filter((a) => a.minute < minute), id), minute, desks);
    return {
      rows,
      snapshot,
      disturbance,
      figures: (date, actions) => runFigures(derivedOf(date, rows(date, actions)), occupancy, manifest, office) as RunFigures, // an open day always has figures
      climateInput: (date, actions) => {
        const r = rows(date, actions);
        return { date, states: derivedOf(date, r).states ?? [], closures: r.changes?.closures ?? [], cleaning: r.cleaning, outage: disturbance(date)?.outage ?? null };
      },
      rule: (date) => ruleRun(day(date).plan, office, (actions, minute) => snapshot(date, actions, minute), disturbance(date)),
      open: (date) => openActions(disturbance(date)?.outage),
    };
  };
  return { occupancy, office, days, climate: createClimateModel(manifest, office, ids), ...runsWith(null), disturbed: runsWith };
}

/** What `npm run generate` writes to public/data/run-figures.json. */
export function figuresFile(replay: Replay): FiguresFile {
  const figures = (runs: Runs): DayFigures => Object.fromEntries(replay.days.map(({ date }) =>
    [date, { open: runs.figures(date, runs.open(date)), rule: runs.figures(date, runs.rule(date).actions) }]));
  return {
    synthetic: true,
    days: figures(replay),
    disturbances: Object.fromEntries(DISTURBANCE_IDS.map((id) => [id, figures(replay.disturbed(id))])) as Record<DisturbanceId, DayFigures>,
  };
}
