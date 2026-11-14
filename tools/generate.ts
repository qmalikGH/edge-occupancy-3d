/**
 * Writes public/occupancy.json from public/manifest.json and tools/calibration.json.
 * Usage: npm run generate   (or: node tools/generate.ts [output.json])
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseManifest } from '../src/data/manifest.ts';
import { fromFile, kpis } from '../src/data/occupancy.ts';
import type { OccupancyFile } from '../src/data/types.ts';
import { ASSUMPTIONS } from './assumptions.ts';
import type { DayPattern } from './daypattern.ts';
import { simulate } from './simulate.ts';

const output = process.argv[2] ?? 'public/occupancy.json';
const manifest = parseManifest(JSON.parse(readFileSync('public/manifest.json', 'utf8')));
const calibration = JSON.parse(readFileSync('tools/calibration.json', 'utf8')) as { dayPattern: DayPattern };

const file = simulate(manifest, calibration.dayPattern, ASSUMPTIONS);
const text = serialise(file);
writeFileSync(output, text);

// A short summary, so a change of assumptions is visible at a glance.
const occ = fromFile(file);
const open = file.days.filter((d) => !d.closed);
console.log(`Wrote ${output}: ${file.days.length} weekdays (${open.length} open), ${file.places.length} places, ${(text.length / 1e6).toFixed(1)} MB`);
const byWeekday = new Map<string, number[]>();
file.days.forEach((d, i) => {
  if (d.closed || d.note) return;
  const list = byWeekday.get(d.label) ?? [];
  list.push(kpis(occ, i, 0, manifest).peak);
  byWeekday.set(d.label, list);
});
console.log(
  'Average peak desk utilisation on ordinary days:',
  [...byWeekday].map(([w, xs]) => `${w} ${Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 100)}%`).join(' · '),
);

/** Readable JSON: header fields pretty-printed, one line per team and per day. */
function serialise(f: OccupancyFile): string {
  const { places, teams, days, ...head } = f;
  const lines = Object.entries(head).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  lines.push(`  "places": ${JSON.stringify(places)}`);
  lines.push(`  "teams": [\n${teams.map((t) => `    ${JSON.stringify(t)}`).join(',\n')}\n  ]`);
  lines.push(`  "days": [\n${days.map((d) => `    ${JSON.stringify(d)}`).join(',\n')}\n  ]`);
  return `{\n${lines.join(',\n')}\n}\n`;
}
