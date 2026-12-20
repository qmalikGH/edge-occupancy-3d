import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseManifest } from '../src/data/manifest.ts';
import type { DayPattern } from './daypattern.ts';
import { createReplay } from './replay.ts';
import { sceneDay } from './sceneDay.ts';

const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

describe('the day of the scene', () => {
  const manifest = parseManifest(read('public/manifest.json'));
  const day = sceneDay(manifest, createReplay(manifest, (read('tools/calibration.json') as { dayPattern: DayPattern }).dayPattern));

  it('is the committed file (npm run scene)', () => {
    expect(read('src/scene/day.json')).toEqual(day);
  });

  it('has everybody at a desk of their own, as many per wing as the calculation uses', () => {
    expect(new Set(day.desks).size).toBe(1120);
    const places = new Map(manifest.places.map((p) => [p.id, p]));
    const perWing = day.wings.map((w) => day.desks.filter((id) => places.get(id)?.floor === w.floor && places.get(id)?.wing === w.wing).length);
    expect(perWing).toEqual(day.people.at(-1));
  });
});
