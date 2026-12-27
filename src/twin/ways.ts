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

/** Pieces of a tree of ways, and for every place which pieces lead to the root, in walking order (null: no way). */
export interface Tree { edges: { line: Point[]; metres: number }[]; ways: ([edges: number[], metres: number] | null)[] }

/** Metres already walked by others count this much: so ways join, as people's do, and a tree of few lines comes out. */
const SHARED = 0.55;

/** The ways from many places to one, joined as early as is sensible. */
export function treeTo(m: Walkable, root: Point, places: readonly Point[]): Tree {
  const { nx, ny, free } = m, r = nearestFree(m, root), field = fieldTo(m, root);
  const parent = new Map<number, number>([[r, -1]]), metres = new Map<number, number>([[r, 0]]);
  const cells = places.map((p) => nearestFree(m, p)), ends = new Set<number>([r]);
  const order = cells.map((c, i) => ({ c, i, far: c < 0 ? Infinity : (field.far[c] as number) })).filter((x) => Number.isFinite(x.far)).sort((a, b) => a.far - b.far || a.i - b.i);
  for (const { c } of order) {
    ends.add(c);
    if (parent.has(c)) continue;
    const cost = new Int32Array(nx * ny).fill(-1), from = new Int32Array(nx * ny).fill(-1), buckets: [number, number][][] = [];
    for (const [k, d] of metres) (buckets[Math.round(d * 20 * SHARED)] ??= []).push([k, -1]);
    for (let b = 0; b < buckets.length && (cost[c] as number) < 0; b++) for (const [at, came] of buckets[b] ?? []) {
      if ((cost[at] as number) >= 0) continue;
      cost[at] = b;
      from[at] = came;
      const i = at % nx, j = Math.floor(at / nx);
      for (const [dx, dy, d] of STEPS) {
        const x = i + dx, y = j + dy, next = y * nx + x;
        if (x < 0 || y < 0 || x >= nx || y >= ny || !free[next] || (cost[next] as number) >= 0) continue;
        if (d === 14 && !(free[j * nx + x] && free[y * nx + i])) continue;
        (buckets[b + (free[next] === 2 ? d * TIGHT : d)] ??= []).push([next, at]);
      }
    }
    const added: number[] = [];
    let at = c;
    while (!parent.has(at) && (from[at] as number) >= 0) { added.push(at); at = from[at] as number; }
    for (const k of added.reverse()) {
      const p = at, [x, y] = pointOf(m, k), [u, v] = pointOf(m, p);
      parent.set(k, p);
      metres.set(k, (metres.get(p) as number) + Math.hypot(x - u, y - v));
      at = k;
    }
  }
  const children = new Map<number, number>();
  for (const p of parent.values()) children.set(p, (children.get(p) ?? 0) + 1);
  const cut = (k: number) => ends.has(k) || (children.get(k) ?? 0) > 1;
  const edges: Tree['edges'] = [], edgeOf = new Map<number, { edge: number; next: number }>();
  const edgeFrom = (k: number) => {
    let e = edgeOf.get(k);
    if (e) return e;
    const line = [k];
    let at = parent.get(k) as number;
    while (!cut(at)) { line.push(at); at = parent.get(at) as number; }
    line.push(at);
    const points: Point[] = [];
    for (let i = 0; i < line.length;) {
      points.push(pointOf(m, line[i] as number));
      if (i === line.length - 1) break;
      let j = line.length - 1;
      while (j > i + 1 && !clear(m, pointOf(m, line[i] as number), pointOf(m, line[j] as number))) j--;
      i = j;
    }
    edges.push({ line: points, metres: lengthOf(points) });
    edgeOf.set(k, (e = { edge: edges.length - 1, next: at }));
    return e;
  };
  const ways = cells.map((c): Tree['ways'][number] => {
    if (c < 0 || !parent.has(c)) return null;
    const list: number[] = [];
    let far = 0;
    for (let at = c; at !== r;) { const e = edgeFrom(at); list.push(e.edge); far += (edges[e.edge] as { metres: number }).metres; at = e.next; }
    return [list, Math.round(far * 10) / 10];
  });
  return { edges, ways };
}

export const lengthOf = (way: readonly Point[]): number => way.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - (way[i - 1] as Point)[0], p[1] - (way[i - 1] as Point)[1]) : 0), 0);
