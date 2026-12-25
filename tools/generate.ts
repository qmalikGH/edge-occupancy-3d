/**
 * Writes the occupancy tables to public/data/ (one Parquet file per table, plus meta.json), and run-figures.json: what
 * "all floors open" and the fixed rule come to on every open day, for the app's view over all days; and twin.json, what the twin on the start page starts from (twinPlan.ts).
 * Inputs: public/manifest.json, tools/calibration.json and the seed in tools/assumptions.ts.
 * Usage: npm run generate   (or: node tools/generate.ts [output-folder])
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseManifest } from '../src/data/manifest.ts';
import { kpis } from '../src/data/occupancy.ts';
import { type DataMeta, DATA_VERSION, TABLE_NAMES, type TableName } from '../src/data/tables.ts';
import { ASSUMPTIONS, TWIN } from './assumptions.ts';
import type { DayPattern } from './daypattern.ts';
import { fileMetadata, tableToParquet } from './parquet.ts';
import { createReplay, figuresFile } from './replay.ts';
import { twinPlan } from './twinPlan.ts';
import { buildWorld, simulate } from './simulate.ts';

const out = process.argv[2] ?? 'public/data';
const manifest = parseManifest(JSON.parse(readFileSync('public/manifest.json', 'utf8')));
const calibration = JSON.parse(readFileSync('tools/calibration.json', 'utf8')) as { dayPattern: DayPattern };

const tables = simulate(manifest, calibration.dayPattern, ASSUMPTIONS);

mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (f.endsWith('.parquet') || f === 'meta.json' || f === 'run-figures.json' || f === 'day.json' || f === 'twin.json') rmSync(join(out, f));

const metadata = fileMetadata(ASSUMPTIONS.seed);
let bytes = 0;
for (const name of TABLE_NAMES) {
  const buffer = tableToParquet(name, tables[name], metadata);
  writeFileSync(join(out, `${name}.parquet`), new Uint8Array(buffer));
  bytes += buffer.byteLength;
}
const meta: DataMeta = {
  synthetic: true,
  version: DATA_VERSION,
  seed: ASSUMPTIONS.seed,
  source: 'tools/generate.ts – simulated data, see README',
  slotMinutes: ASSUMPTIONS.slots.minutes,
  usedRule: 'A slot is booked / used when bookings / sensor presence cover at least half of it.',
  rows: Object.fromEntries(TABLE_NAMES.map((n) => [n, tables[n].length])) as Record<TableName, number>,
};
writeFileSync(join(out, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);

const replay = createReplay(manifest, calibration.dayPattern, tables);
writeFileSync(join(out, 'run-figures.json'), `${JSON.stringify(figuresFile(replay))}\n`);

// What the twin on the start page starts from: ways, and who comes when.
const teams = new Map(buildWorld(manifest, calibration.dayPattern).people.map((p) => [p.id, p.team.row.team_id]));
const plan = twinPlan(manifest, TWIN.date, replay.rows(TWIN.date, []), teams);
writeFileSync(join(out, 'twin.json'), `${JSON.stringify(plan)}\n`);
console.log(`Wrote ${out}/twin.json: ${plan.people.length} people, ${plan.meetings.length} meetings and ${plan.edges.length} pieces of ways on ${plan.date}.`);

// A short summary, so a change of assumptions is visible at a glance.
const occ = replay.occupancy;
console.log(`Wrote ${TABLE_NAMES.length} tables to ${out}/ (${(bytes / 1e6).toFixed(2)} MB):`);
console.log('  ' + TABLE_NAMES.map((n) => `${n} ${tables[n].length}`).join(' · '));
const byWeekday = new Map<string, number[]>();
occ.days.forEach((d, i) => {
  if (d.closed || d.note) return;
  byWeekday.set(d.label, [...(byWeekday.get(d.label) ?? []), kpis(occ, i, 0, manifest).peak]);
});
console.log(
  'Average peak desk utilisation on ordinary days:',
  [...byWeekday].map(([w, xs]) => `${w} ${Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 100)}%`).join(' · '),
);
