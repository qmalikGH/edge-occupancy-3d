import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseManifest } from '../src/data/manifest.ts';
import { readTable, TABLE_NAMES } from '../src/data/tables.ts';
import type { DayPattern } from './daypattern.ts';
import { tableToParquet } from './parquet.ts';
import { simulate } from './simulate.ts';

const manifest = parseManifest(JSON.parse(readFileSync('public/manifest.json', 'utf8')));
const calibration = JSON.parse(readFileSync('tools/calibration.json', 'utf8')) as { dayPattern: DayPattern };
const tables = simulate(manifest, calibration.dayPattern);

describe('Parquet files', () => {
  it.each(TABLE_NAMES)('%s reads back exactly what was written', async (name) => {
    const bytes = tableToParquet(name, tables[name], { synthetic: 'true' });
    expect(await readTable(name, bytes)).toEqual(tables[name]);
  });

  it('are byte-identical when written twice', () => {
    const a = new Uint8Array(tableToParquet('fact_presence', tables.fact_presence, {}));
    const b = new Uint8Array(tableToParquet('fact_presence', tables.fact_presence, {}));
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it('give a clear message when a file is not Parquet (e.g. a dev server answering with index.html)', async () => {
    const html = new TextEncoder().encode('<!doctype html><html></html>').buffer as ArrayBuffer;
    await expect(readTable('dim_date', html)).rejects.toThrow(/npm run generate/);
  });
});
