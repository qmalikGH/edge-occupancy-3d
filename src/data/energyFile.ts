/**
 * public/energy.json (roadmap step 9): the electricity of every run of every open day, without and with each disturbance.
 * The app works out the runs on screen itself (climate.ts); it needs the file for the spread of the AI's five recordings and
 * for the sums over all days. Written by `npm run energy` (tools/energy.ts), checked by the tests that replay the runs.
 *
 * Imports with values use `.ts` extensions, so tools/ can run this file directly in Node.
 */
import { ASSUMPTIONS } from '../../tools/assumptions.ts';
import { hash } from '../../tools/random.ts';
import { DISTURBANCE_IDS, type DisturbanceId } from './disturbances.ts';
import { RUNS_PER_DAY } from './recordings.ts';

/** One open day: whole kWh, and desk hours outside the comfortable range. */
export interface EnergyDay {
  kwh: { open: number; rule: number; ai: number[] };
  uncomfortable: { open: number; rule: number; ai: number[] };
}

/** Every open day as it is ("none") or with one disturbance. */
export type EnergyCase = 'none' | DisturbanceId;
export const ENERGY_CASES: readonly EnergyCase[] = ['none', ...DISTURBANCE_IDS];

export interface EnergyFile {
  synthetic: true;
  version: 1;
  /** fingerprint() of the assumptions the file was made with. */
  assumptions: string;
  cases: Record<EnergyCase, Record<string, EnergyDay>>;
}

/**
 * What the explanation in the app says about the saving of the fixed rule against all floors open, in percent: over all days with
 * nothing going wrong, with other assumptions (one at a time) and on single days. tools/energy.test.ts works all of it out again.
 */
export const RULE_SAVES = { usual: 16, least: 3, most: 20, days: [4, 34] } as const;

/** Changes with every climate assumption, also when no figure in the file does. */
export function fingerprint(a: Pick<typeof ASSUMPTIONS, 'climate' | 'seed' | 'earliestArrival' | 'latestDeparture'> = ASSUMPTIONS): string {
  return hash(JSON.stringify([a.climate, a.seed, a.earliestArrival, a.latestDeparture])).toString(16).padStart(8, '0');
}

function fail(what: string): never {
  throw new Error(`public/energy.json: ${what}. Run "npm run energy".`);
}
const isFigure = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const isComplete = (x: EnergyDay['kwh'] | undefined) =>
  !!x && isFigure(x.open) && isFigure(x.rule) && Array.isArray(x.ai) && x.ai.length === RUNS_PER_DAY && x.ai.every(isFigure);

/** Checks the file and returns it. Throws with what is wrong: the app then goes on without it. */
export function parseEnergy(json: unknown, dates: readonly string[]): EnergyFile {
  const file = json as Partial<EnergyFile> | null;
  if (!file || file.synthetic !== true || file.version !== 1 || !file.cases) fail('not in the expected form');
  if (file.assumptions !== fingerprint()) fail('made with other climate assumptions');
  for (const id of ENERGY_CASES) {
    const days = file.cases[id];
    if (Object.keys(days ?? {}).length !== dates.length) fail(`${id} has other days than the calendar`); // the sums take every day
    for (const date of dates) if (!isComplete(days?.[date]?.kwh) || !isComplete(days?.[date]?.uncomfortable)) fail(`${id}, ${date} is missing or not complete`);
  }
  return file as EnergyFile;
}

/** Sums over all days; the AI's per recording number. */
export function sumEnergy(days: Readonly<Record<string, EnergyDay>>): EnergyDay['kwh'] {
  const all = Object.values(days).map((d) => d.kwh);
  const sum = (values: number[]) => values.reduce((s, x) => s + x, 0);
  return {
    open: sum(all.map((d) => d.open)),
    rule: sum(all.map((d) => d.rule)),
    ai: Array.from({ length: RUNS_PER_DAY }, (_, i) => sum(all.map((d) => d.ai[i] ?? 0))),
  };
}
