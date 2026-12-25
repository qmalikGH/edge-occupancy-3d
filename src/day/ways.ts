/** Ways over a floor: around desks, rooms and cores. Pure. */
import { CELL, type Point, type Walkable } from './plan.ts';

/** Metres from everywhere on a floor to one place. */
export interface Field { map: Walkable; to: Point; far: Float32Array }

const cellOf = (m: Walkable, [x, y]: Point) => [Math.round((x - m.x0) / CELL), Math.round((y - m.y0) / CELL)] as const;
const pointOf = (m: Walkable, i: number): Point => [m.x0 + (i % m.nx) * CELL, m.y0 + Math.floor(i / m.nx) * CELL];

/** The free cell next to a place, as an index; -1 if there is none within two metres. */
export function nearestFree(m: Walkable, p: Point): number {
  const [i, j] = cellOf(m, p);
  let best = -1, least = Infinity;
  for (let r = 0; r <= 4; r++) {
    for (let b = j - r; b <= j + r; b++) for (let a = i - r; a <= i + r; a++) {
      if (a < 0 || b < 0 || a >= m.nx || b >= m.ny || m.free[b * m.nx + a] !== 1) continue;
      const [x, y] = pointOf(m, b * m.nx + a), d = Math.hypot(x - p[0], y - p[1]);
      if (d < least) { least = d; best = b * m.nx + a; }
    }
    if (best >= 0 && least <= r * CELL) break;
  }
  return best;
}

const STEPS = [[1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10], [1, 1, 14], [1, -1, 14], [-1, 1, 14], [-1, -1, 14]] as const;

/** Nobody squeezes through a narrow gap if there is another way. */
const TIGHT = 6;

/** Dijkstra with buckets: steps cost 10 or 14 twentieths of a metre. */
export function fieldTo(map: Walkable, to: Point): Field {
  const { nx, ny, free } = map, cost = new Int32Array(nx * ny).fill(-1), buckets: number[][] = [];
  const start = nearestFree(map, to);
  if (start >= 0) buckets[0] = [start];
  for (let c = 0; c < buckets.length; c++) {
    for (const at of buckets[c] ?? []) {
      if ((cost[at] as number) >= 0) continue;
      cost[at] = c;
      const i = at % nx, j = Math.floor(at / nx);
      for (const [dx, dy, d] of STEPS) {
        const a = i + dx, b = j + dy, next = b * nx + a;
        if (a < 0 || b < 0 || a >= nx || b >= ny || !free[next] || (cost[next] as number) >= 0) continue;
        if (d === 14 && !(free[j * nx + a] && free[b * nx + i])) continue; // not around a corner
        const cost_ = free[next] === 2 ? d * TIGHT : d;
        (buckets[c + cost_] ??= []).push(next);
      }
    }
  }
  const far = new Float32Array(nx * ny);
  for (let i = 0; i < far.length; i++) far[i] = (cost[i] as number) < 0 ? Infinity : (cost[i] as number) / 20;
  return { map, to, far };
}

export const distanceTo = (f: Field, from: Point): number => { const c = nearestFree(f.map, from); return c < 0 ? Infinity : (f.far[c] as number); };

/** Whether one can walk straight from a to b, without a narrow gap. */
export function clear(m: Walkable, a: Point, b: Point): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2));
  for (let k = 0; k <= n; k++) {
    const [i, j] = cellOf(m, [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    if (i < 0 || j < 0 || i >= m.nx || j >= m.ny || m.free[j * m.nx + i] !== 1) return false;
  }
  return true;
}

/** The way from a place to the one of the field: corners only. Null if there is none. */
export function wayTo(f: Field, from: Point): Point[] | null {
  const m = f.map;
  let at = nearestFree(m, from);
  if (at < 0 || !Number.isFinite(f.far[at] as number)) return null;
  const cells = [pointOf(m, at)];
  while ((f.far[at] as number) > 0) {
    let next = at;
    for (const [dx, dy, d] of STEPS) {
      const i = (at % m.nx) + dx, j = Math.floor(at / m.nx) + dy, k = j * m.nx + i;
      if (i < 0 || j < 0 || i >= m.nx || j >= m.ny || !((f.far[k] as number) < (f.far[next] as number))) continue;
      if (d === 14 && !(m.free[j * m.nx + (at % m.nx)] && m.free[Math.floor(at / m.nx) * m.nx + i])) continue;
      next = k;
    }
    if (next === at) return null;
    at = next;
    cells.push(pointOf(m, at));
  }
  const way: Point[] = [from];
  for (let i = 0; i < cells.length;) {
    way.push(cells[i] as Point);
    let j = Math.min(cells.length - 1, i + 60);
    while (j > i + 1 && !clear(m, cells[i] as Point, cells[j] as Point)) j--;
    if (i === cells.length - 1) break;
    i = j;
  }
  way.push(f.to);
  return way;
}

export const lengthOf = (way: readonly Point[]): number => way.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - (way[i - 1] as Point)[0], p[1] - (way[i - 1] as Point)[1]) : 0), 0);
