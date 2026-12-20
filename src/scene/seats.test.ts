import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseManifest } from '../data/manifest';
import { DESKS, day, isTooHot, REACTS, WINGS } from './model';
import { seats, wingOf } from './seats';
import { outerWalls } from './walls';

const manifest = parseManifest(JSON.parse(readFileSync('public/manifest.json', 'utf8')));

const inside = ([x, y]: [number, number], p: [number, number][]) => p.reduce((r, [x1, y1], i) => {
  const [x2, y2] = p[(i + 1) % p.length] as [number, number];
  return (y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !r : r;
}, false);

describe('seats', () => {
  it('finds one for every office desk, on the free side, inside the floor and on no desk', () => {
    const office = manifest.places.filter((p) => p.kind === 'desk' && p.floor >= 2);
    expect(office.length).toBe(1596);
    const bad = seats(manifest.places, office.map((p) => p.id)).filter((s) => {
      const onFloor = (manifest.floors[s.floor]?.wings ?? []).some((w) => inside([s.x, s.y], w.outline));
      return !onFloor || office.some((p) => p.floor === s.floor && inside([s.x, s.y], p.outline));
    });
    expect(bad).toEqual([]);
  });

  it('gives each of the 1,120 people a place of their own', () => {
    const list = seats(manifest.places, DESKS);
    expect(new Set(list.map((s) => `${s.floor} ${s.x.toFixed(2)} ${s.y.toFixed(2)}`)).size).toBe(1120);
  });

  it('makes exactly as many figures red as the counter says, in every step of every run', () => {
    const wings = seats(manifest.places, DESKS).map(wingOf);
    for (const breaksAt of [null, 600, 660, 720]) {
      for (const m of [...day(breaksAt).moments, ...day(breaksAt, REACTS).moments].filter((x) => x.minute >= 600)) {
        expect(wings.filter((w) => isTooHot(m.rooms[w] ?? NaN)).length).toBe(m.hot);
      }
    }
    expect([isTooHot(26), isTooHot(26.1)]).toEqual([false, true]);
  });
});

describe('outer walls', () => {
  it('are those of the calculation, and none stands inside the building', () => {
    for (const w of WINGS) {
      const floor = manifest.floors[w.floor];
      const outline = floor?.wings.find((x) => x.wing === w.wing)?.outline ?? [];
      const found = outerWalls(outline, (floor?.zTop ?? 0) - (floor?.zBottom ?? 0), w.walls);
      expect(found.map((x) => Math.round(x.azimuth)).sort()).toEqual(w.walls.map((x) => Math.round(x.azimuth)).sort());
    }
  });
});
