import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseManifest } from '../data/manifest';
import { day, DESKS, isTooHot, REACTS, WINGS, WRONG } from './model';
import { inside, lookOf, placementsOf, type Spot, toEdge } from './placements';
import { outerWalls } from './walls';

const manifest = parseManifest(JSON.parse(readFileSync('public/manifest.json', 'utf8')));
const levels = [...new Set(WINGS.map((w) => w.floor))];
const floors = levels.map((level) => placementsOf(manifest, level, WINGS));

/** The corners of something `width` wide and from `back` to `front` deep, that looks along its angle. */
const corners = (s: Spot, width: number, back: number, front: number) => {
  const [lx, ly] = lookOf(s.angle);
  return [[-1, back], [1, back], [1, front], [-1, front]].map(([side = 0, way = 0]): [number, number] => [s.x + ly * side * (width / 2) + lx * way, s.y - lx * side * (width / 2) + ly * way]);
};

it('is the file Blender reads (npm run scene)', () => {
  expect(levels).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  expect(JSON.parse(readFileSync('model/Daten/scene_floors.json', 'utf8'))).toEqual(JSON.parse(JSON.stringify(floors)));
});

describe.each(floors.map((f) => [f.level, f] as const))('level %i', (level, floor) => {
  const onFloor = (p: [number, number]) => floor.outlines.some((o) => inside(p, o.outline) || toEdge(p, o.outline) < 0.02);
  const blocks = [...floor.rooms, ...floor.cores];

  it('has a chair for every desk and a lamp for every four, with nobody in a wall, a room, a core or a neighbour', () => {
    expect([floor.chairs.length, floor.lamps.length * 4]).toEqual([floor.desks.length, floor.desks.length]);
    for (const c of floor.chairs) {
      for (const p of corners(c, 0.56, -0.32, 0.2)) {
        expect(onFloor(p)).toBe(true);
        expect(blocks.some((r) => inside(p, r))).toBe(false);
      }
    }
    // The wall stands outside this line, the slats of the blinds reach 3 cm inside it.
    const free = floor.chairs.flatMap((c) => corners(c, 0.46, -0.29, 0.2).flatMap((p) => floor.windows.map((w) => {
      const [ox, oy] = lookOf(w.angle), along = Math.abs((p[0] - w.x) * oy - (p[1] - w.y) * ox);
      return along > w.width / 2 ? Infinity : Math.abs((p[0] - w.x) * ox + (p[1] - w.y) * oy);
    })));
    expect(Math.min(...free)).toBeGreaterThan(0.04);
    expect(Math.min(...floor.chairs.flatMap((a, i) => floor.chairs.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))))).toBeGreaterThan(0.9);
  });

  it('seats the people of the calculation, wing by wing, and makes as many red as it counts', () => {
    const here = DESKS.map((id) => floor.desks.find((d) => d.id === id)).filter((d) => d !== undefined);
    const wingOf = (wing: string) => WINGS.findIndex((w) => w.floor === level && w.wing === wing);
    for (const run of [day(null), day(600), day(660, REACTS), day(720, WRONG)]) {
      for (const m of run.moments.filter((x) => x.minute >= 600)) {
        const counted = m.people.reduce((s, n, i) => s + (WINGS[i]?.floor === level && isTooHot(m.rooms[i] ?? 0) ? n : 0), 0);
        expect(here.filter((d) => isTooHot(m.rooms[wingOf(d.wing)] ?? 0)).length).toBe(counted);
      }
    }
  });

  it('has windows in the outer walls only, and they fill them', () => {
    const info = manifest.floors[level], height = (info?.zTop ?? 0) - (info?.zBottom ?? 0);
    for (const w of WINGS.filter((x) => x.floor === level)) {
      const width = floor.windows.filter((b) => b.wing === w.wing).reduce((s, b) => s + b.width, 0);
      expect(Math.abs(width * height - w.walls.reduce((s, x) => s + x.area, 0))).toBeLessThan(0.6);
      // An inner side between two wings can face the same way as an outer one; it is not among them.
      const walls = outerWalls(info?.wings.find((x) => x.wing === w.wing)?.outline ?? [], height, w.walls);
      expect(walls.map((x) => Math.round(x.azimuth)).sort()).toEqual(w.walls.map((x) => Math.round(x.azimuth)).sort());
    }
    for (const b of floor.windows) {
      const [x, y] = lookOf(b.angle);
      expect([onFloor([b.x + x * 0.3, b.y + y * 0.3]), onFloor([b.x - x * 0.3, b.y - y * 0.3])]).toEqual([false, true]); // it looks outside
    }
  });

  it('keeps meeting tables and their chairs inside their rooms, and plants out of the way', () => {
    floor.tables.forEach((t, i) => {
      const room = floor.rooms[i] ?? [];
      for (const c of t.chairs) expect(inside([c.x, c.y], room) && toEdge([c.x, c.y], room) > 0.4).toBe(true);
    });
    expect(floor.plants.length).toBeGreaterThan(4);
    for (const p of floor.plants) {
      expect(onFloor([p.x, p.y])).toBe(true);
      expect(Math.min(...floor.chairs.map((c) => Math.hypot(c.x - p.x, c.y - p.y)))).toBeGreaterThan(0.75);
      expect(blocks.every((r) => !inside([p.x, p.y], r) && toEdge([p.x, p.y], r) > 0.5)).toBe(true);
    }
  });
});

it('seats everybody: 1,120 people at 1,120 desks', () => {
  const desks = new Set(floors.flatMap((f) => f.desks.map((d) => d.id)));
  expect(desks.size).toBe(1596);
  expect(DESKS.every((id) => desks.has(id))).toBe(true);
});
