/**
 * The runs behind public/energy.json: every open day with nothing going wrong or with one disturbance, as "All open", the
 * fixed rule and each AI recording. Used by tools/energy.ts, which writes the file, and by the tests that check it.
 */
import type { EnergyCase, EnergyDay } from '../src/data/energyFile.ts';
import { parseDisturbed, parseRecordings, type Recording, recordingActions, type Recordings } from '../src/data/recordings.ts';
import type { Disturbance } from '../src/data/disturbances.ts';
import type { FloorAction } from '../src/data/actions.ts';
import type { Replay, Runs } from './replay.ts';

/** The runs of one case and its AI recordings. `read` returns the content of a JSON file. */
export function recordedRuns(replay: Replay, id: EnergyCase, read: (file: string) => unknown): { runs: Runs; recordings: Recordings } {
  const dates = replay.days.map((d) => d.date);
  const recorded = parseRecordings(read('public/ai-runs.json'), replay.office, dates);
  if (id === 'none') return { runs: replay, recordings: recorded };
  const runs = replay.disturbed(id);
  const on = (date: string) => runs.disturbance(date) as Disturbance; // every open day has one
  return { runs, recordings: parseDisturbed(read(`public/ai-runs-${id}.json`), id, recorded, on, replay.office, dates) };
}

/** Desk hours with one decimal: enough to see them, and the same on every machine. */
export const tenth = (hours: number) => Math.round(hours * 10) / 10;

/** Electricity of one run, as it stands in the file. */
export function runEnergy(replay: Pick<Replay, 'climate'>, runs: Pick<Runs, 'climateInput'>, date: string, actions: readonly FloorAction[]) {
  const c = replay.climate.day(runs.climateInput(date, actions));
  return { kwh: c.kwh, uncomfortable: tenth(c.cold + c.warm) };
}

/** One day of the file. */
export function energyDay(replay: Pick<Replay, 'climate'>, runs: Runs, date: string, recordings: readonly Recording[]): EnergyDay {
  const open = runEnergy(replay, runs, date, runs.open(date));
  const rule = runEnergy(replay, runs, date, runs.rule(date).actions);
  const ai = recordings.map((r) => runEnergy(replay, runs, date, recordingActions(r)));
  return {
    kwh: { open: open.kwh, rule: rule.kwh, ai: ai.map((x) => x.kwh) },
    uncomfortable: { open: open.uncomfortable, rule: rule.uncomfortable, ai: ai.map((x) => x.uncomfortable) },
  };
}
