/**
 * Writes public/energy.json: the electricity of "All open", the fixed rule and the five AI recordings on every open day,
 * without and with each disturbance (1,260 runs). Replays the recordings, asks no model and costs nothing; about half a
 * minute. Run it after every change of the climate assumptions (tools/assumptions.ts › climate) or of the recordings.
 * Usage: npm run energy
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { ENERGY_CASES, type EnergyDay, type EnergyFile, fingerprint, sumEnergy } from '../src/data/energyFile.ts';
import { parseManifest } from '../src/data/manifest.ts';
import type { DayPattern } from './daypattern.ts';
import { energyDay, recordedRuns } from './energyRuns.ts';
import { createReplay } from './replay.ts';

const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const replay = createReplay(parseManifest(read('public/manifest.json')), (read('tools/calibration.json') as { dayPattern: DayPattern }).dayPattern);

const cases = Object.fromEntries(ENERGY_CASES.map((id) => {
  const { runs, recordings } = recordedRuns(replay, id, read);
  return [id, Object.fromEntries(replay.days.map(({ date }): [string, EnergyDay] => [date, energyDay(replay, runs, date, recordings.days[date] ?? [])]))];
})) as EnergyFile['cases'];

const file: EnergyFile = { synthetic: true, version: 1, assumptions: fingerprint(), cases };
// One line per day, so a change is readable in a diff.
const text = JSON.stringify(file).replaceAll(/"(\d{4}-\d\d-\d\d|none|[a-z-]+)":\{"(?=kwh|\d)/g, '\n$&');
writeFileSync('public/energy.json', `${text}\n`);

console.log('Wrote public/energy.json. Sums over all open days, MWh:');
const mwh = (x: number) => (x / 1000).toFixed(1);
for (const id of ENERGY_CASES) {
  const s = sumEnergy(cases[id]);
  console.log(`  ${id}: all open ${mwh(s.open)} · fixed rule ${mwh(s.rule)} · AI ${s.ai.map(mwh).join(' ')}`);
}
