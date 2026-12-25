/**
 * What the normal day needs to know about the building beyond the catalogue: where the entrance is, where the lifts stop and people wait,
 * where the doors of the rooms are, how the canteen is laid out. Pure; used by the calculation (tools/normalDay.ts) and by the 3D view.
 * Model frame: x east, y north, metres; angles in radians, 0 = looking north, clockwise.
 */
import type { Manifest, Wing } from '../data/types.ts';
import { type FloorPlacements, inside, lookOf, placementsOf, type Spot, toEdge } from '../scene/placements.ts';

export type Point = [number, number];
type Building = Pick<Manifest, 'floors' | 'places' | 'cores'>;

/** The atrium between the wings (model/Skripte/layout.py › ATRIUM), up to the terraces in the north. */
export const ATRIUM: Point[] = [[-34.6, 10.8], [-3.8, -20], [22, -20], [22, 21.96]];
/** People walk on this part of the atrium floor: north of it are the terraces. */
const HALL: Point[] = [[-26.6, 2.8], [-3.8, -20], [22, -20], [22, 5.6]];

/** Where people come from and go to: the paving in front of the entrance on the south side (model/Skripte/build_edge.py, the canopy). */
export const ENTRANCE = { outside: { x: -15.5, y: -47 }, inside: { x: -15.5, y: -33.5 }, spread: 14 };

export interface Core { id: 'W' | 'S' | 'E'; outline: Point[]; levels: number[]; /** One per lift: middle of the car. */ cars: Point[]; /** In front of the doors, and the way out of the lift. */ lobby: Point; out: Point; /** Along the doors. */ along: Point; stairs: Point }
/** The side of a core with the doors: where there is room on every floor to wait. */
const DOORS: Record<Core['id'], Point> = { W: [-Math.SQRT1_2, -Math.SQRT1_2], S: [0, -1], E: [0, 1] };

const middleOf = (p: readonly Point[]): Point => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];

export function coresOf(manifest: Building): Core[] {
  const all = (manifest.cores ?? []).map((c) => ({ ...c, middle: middleOf(c.outline) }));
  return (['W', 'S', 'E'] as const).map((id): Core => {
    const near: Point = id === 'W' ? [-31.4, -10.8] : id === 'S' ? [16.8, -24.4] : [25.2, -16.5];
    const mine = all.filter((c) => Math.hypot(c.middle[0] - near[0], c.middle[1] - near[1]) < 3), first = mine[0];
    if (!first) throw new Error(`The model has no core ${id}.`);
    const out = DOORS[id], along: Point = [-out[1], out[0]], m = first.middle;
    const deep = Math.max(...first.outline.map((p) => (p[0] - m[0]) * out[0] + (p[1] - m[1]) * out[1]));
    const at = (a: number, o: number): Point => [m[0] + along[0] * a + out[0] * o, m[1] + along[1] * a + out[1] * o];
    return {
      id, outline: first.outline, levels: mine.map((c) => c.floor).sort((a, b) => a - b),
      cars: [at(-1.45, deep - 1.25), at(1.45, deep - 1.25)], lobby: at(0, deep + 1.3), out, along, stairs: at(0, deep - 3.6),
    };
  });
}
/** Where the n-th person waiting in front of the lifts stands: beside each other, then in a second row. */
export const waitingSpot = (c: Core, n: number): Spot => {
  const row = Math.floor(n / 6) % 2, k = n % 6, a = (k % 2 ? 1 : -1) * (0.45 + Math.floor(k / 2) * 0.85) + row * 0.3, o = -0.35 + row * 0.75;
  return { x: c.lobby[0] + c.along[0] * a + c.out[0] * o, y: c.lobby[1] + c.along[1] * a + c.out[1] * o, angle: Math.atan2(-c.out[0], -c.out[1]) };
};
/** Where one sets foot on the stairs of a core: in front of the lifts. */
export const stairFoot = (c: Core): Point => { const s = waitingSpot(c, 1); return [s.x, s.y]; };
/** What format.ts › whereIs needs to know about the building. */
export const buildingOf = (cores: readonly Core[]) => ({ cars: cores.flatMap((c) => c.cars), stairs: cores.map((c) => c.stairs), feet: cores.map(stairFoot), inCar });
/** Where somebody stands in the car, from its middle. */
export const inCar = (slot: number): Point => [((slot % 4) - 1.5) * 0.5, (Math.floor(slot / 4) % 4 - 1.5) * 0.5];

/** The canteen: tables for four in the atrium, a counter at its south side. */
export interface Canteen { tables: { x: number; y: number; chairs: Spot[] }[]; counters: Spot[]; bar: { from: Point; to: Point } }
export function canteen(): Canteen {
  const tables: Canteen['tables'] = [];
  for (let y = -13.4; y < 3; y += 2.9) for (let x = 19.6; x > -9; x -= 2.75) {
    if (!inside([x, y], HALL) || toEdge([x, y], HALL) < 1.5) continue;
    const chairs = [0, 1, 2, 3].map((k): Spot => {
      const side = k < 2 ? 1 : -1, across = k % 2 ? 0.42 : -0.42;
      return { x: x + across, y: y + side * 0.86, angle: side > 0 ? Math.PI : 0 };
    });
    tables.push({ x, y, chairs });
  }
  return { tables, counters: [6, 9.5, 13].map((x) => ({ x, y: -17.2, angle: Math.PI })), bar: { from: [4, -18.6], to: [15, -18.6] } };
}

/** The outer walls for placementsOf: every side of a wing that does not look into the atrium and does not touch another wing. */
export function dayFloor(manifest: Building, level: number): FloorPlacements {
  const floor = manifest.floors[level];
  if (!floor) throw new Error(`No level ${level}.`);
  const height = floor.zTop - floor.zBottom;
  const wings = floor.wings.map(({ wing, outline }: { wing: Wing; outline: Point[] }) => {
    const turn = outline.reduce((s, [x, y], i) => { const [a, b] = outline[(i + 1) % outline.length] as Point; return s + x * b - a * y; }, 0) > 0 ? outline : [...outline].reverse();
    const walls = turn.flatMap((a, i) => {
      const b = turn[(i + 1) % turn.length] as Point, l = Math.hypot(b[0] - a[0], b[1] - a[1]), out: Point = [(b[1] - a[1]) / l, (a[0] - b[0]) / l];
      const beyond: Point = [(a[0] + b[0]) / 2 + out[0] * 0.5, (a[1] + b[1]) / 2 + out[1] * 0.5];
      if (inside(beyond, ATRIUM) || floor.wings.some((o) => o.wing !== wing && inside(beyond, o.outline))) return [];
      return [{ area: l * height, azimuth: ((Math.atan2(out[0], out[1]) * 180) / Math.PI + 360) % 360 }];
    });
    return { floor: level, wing, walls };
  });
  return placementsOf(manifest, level, wings);
}

/** What people can walk on, as a grid of half metres: 1 free, 2 a narrow gap between two rooms (on levels 4 and 8 the only way into the east wing). */
export interface Walkable { level: number; x0: number; y0: number; nx: number; ny: number; free: Uint8Array }
export const CELL = 0.5;

export function walkable(level: number, floor: FloorPlacements): Walkable {
  const x0 = -47.5, y0 = -37, nx = 175, ny = 126, free = new Uint8Array(nx * ny);
  const floors = [...floor.outlines.map((o) => o.outline), ...(level === 0 ? [HALL] : [])];
  const tables = level === 0 ? canteen().tables : [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p: Point = [x0 + i * CELL, y0 + j * CELL];
    // Inside, and not at an edge that is not shared with the next wing.
    const on = [[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]].every(([dx = 0, dy = 0]) => floors.some((f) => inside([p[0] + dx, p[1] + dy], f)));
    if (!on || floor.cores.some((r) => inside(p, r) || toEdge(p, r) < 0.3) || floor.rooms.some((r) => inside(p, r))) continue;
    const near = Math.min(Infinity, ...floor.rooms.map((r) => toEdge(p, r)));
    if (near < 0.04) continue;
    if (tables.some((t) => Math.abs(t.x - p[0]) < 0.9 && Math.abs(t.y - p[1]) < 0.6)) continue;
    if (level === 0 && p[1] < -17.9 && p[1] > -19.4 && p[0] > 3.6 && p[0] < 15.4) continue; // the counter
    if (floor.desks.some((d) => {
      const dx = p[0] - d.x, dy = p[1] - d.y, [sx, sy] = lookOf(d.angle);
      return Math.abs(dx * sx + dy * sy) < 0.5 && Math.abs(dx * sy - dy * sx) < 1.05;
    })) continue;
    free[j * nx + i] = near < 0.3 ? 2 : 1;
  }
  return { level, x0, y0, nx, ny, free };
}
