/**
 * What stands where on a floor in full quality: chairs, lamps, windows, railings, meeting tables, plants. Worked out from the catalogue and
 * used twice, so that both always agree: by the page and by Blender, which calculates the soft light under exactly these things
 * (tools/scene.ts writes them to model/Daten/). Pure. Model frame: x east, y north, metres; angles in radians, 0 = looking north, clockwise.
 */
import type { Manifest, Wing } from '../data/types.ts';
import { outerWalls } from './walls.ts';

type Point = [number, number];
export interface Spot { x: number; y: number; /** The way it looks: 0 north, clockwise. */ angle: number }
export interface DeskSpot extends Spot { id: string; wing: Wing }
export interface WindowBay extends Spot { width: number; wing: Wing }
export interface Railing { from: Point; to: Point }
export interface Table extends Spot { length: number; width: number; chairs: Spot[] }

export interface FloorPlacements {
  level: number;
  /** Top of the finished floor. */
  z: number;
  outlines: { wing: Wing; outline: Point[] }[];
  /** Middle of the desk; the angle is the way its person looks. */
  desks: DeskSpot[];
  chairs: Spot[];
  /** One above each group of four desks, along the desks. */
  lamps: Spot[];
  /** Carpet lies under each group of desks: middle, length along the desks, width across. */
  carpets: (Spot & { length: number; width: number })[];
  windows: WindowBay[];
  railings: Railing[];
  rooms: Point[][];
  cores: Point[][];
  tables: Table[];
  plants: Spot[];
}

/** Two desks stand back to back: from middle to middle (m). Beside each other they are 1.8 m apart. */
const BACK_TO_BACK = 0.9, BESIDE = 1.8;
/** The middle of a chair behind the middle of its desk. Its back ends 0.4 m behind the desk: further back there are walls in places. */
export const SEAT = 0.5;
const BAY = 3.6;

const TAU = Math.PI * 2;
const angleOf = ([x, y]: Point) => (Math.atan2(x, y) + TAU) % TAU;
export const lookOf = (angle: number): Point => [Math.sin(angle), Math.cos(angle)];
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const round = (v: number) => Math.round(v * 1000) / 1000;

export function inside([x, y]: Point, polygon: readonly Point[]): boolean {
  return polygon.reduce((r, [x1, y1], i) => {
    const [x2, y2] = polygon[(i + 1) % polygon.length] as Point;
    return (y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !r : r;
  }, false);
}
function toSegment(p: Point, a: Point, b: Point): number {
  const l = distance(a, b) ** 2, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l)) : 0;
  return distance(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
}
export const toEdge = (p: Point, polygon: readonly Point[]) => Math.min(...polygon.map((a, i) => toSegment(p, a, polygon[(i + 1) % polygon.length] as Point)));
const anticlockwise = (p: readonly Point[]): Point[] =>
  (p.reduce((s, [x, y], i) => { const [a, b] = p[(i + 1) % p.length] as Point; return s + x * b - a * y; }, 0) > 0 ? [...p] : [...p].reverse());

/** `wings`: the wings of the calculation, which know the outer walls. */
export function placementsOf(
  manifest: Pick<Manifest, 'floors' | 'places' | 'cores'>, level: number,
  wings: readonly { floor: number; wing: string; walls: readonly { area: number; azimuth: number }[] }[],
): FloorPlacements {
  const floor = manifest.floors[level];
  if (!floor) throw new Error(`No level ${level}.`);
  const outer = (wing: Wing, a: Point, b: Point) =>
    outerWalls([...(outlines.find((o) => o.wing === wing)?.outline ?? [])], floor.zTop - floor.zBottom, wings.find((w) => w.floor === level && w.wing === wing)?.walls ?? [])
      .some((w) => distance(w.from, a) < 0.01 && distance(w.to, b) < 0.01);
  const outlines = floor.wings.map((w) => ({ wing: w.wing, outline: anticlockwise(w.outline) }));
  const places = manifest.places.filter((p) => p.floor === level);
  const catalogue = places.filter((p) => p.kind === 'desk');

  const desks = catalogue.map((p): DeskSpot => {
    const other = catalogue.find((q) => q !== p && Math.abs(distance(p.center, q.center) - BACK_TO_BACK) < 0.02);
    if (!other) throw new Error(`Desk ${p.id} has no desk back to back.`);
    return { id: p.id, wing: p.wing, x: p.center[0], y: p.center[1], angle: angleOf([other.center[0] - p.center[0], other.center[1] - p.center[1]]) };
  });
  const behind = (d: Spot): Spot => ({ x: d.x - lookOf(d.angle)[0] * SEAT, y: d.y - lookOf(d.angle)[1] * SEAT, angle: d.angle });

  // Groups of four: two beside each other, two opposite.
  const groups: DeskSpot[][] = [];
  const left = new Set(desks);
  for (const d of desks) {
    if (!left.has(d)) continue;
    const group = [...left].filter((q) => distance([d.x, d.y], [q.x, q.y]) < Math.hypot(BACK_TO_BACK, BESIDE) + 0.05);
    group.forEach((q) => left.delete(q));
    groups.push(group);
  }
  const middle = (g: DeskSpot[]): Spot => ({ x: g.reduce((s, d) => s + d.x, 0) / g.length, y: g.reduce((s, d) => s + d.y, 0) / g.length, angle: g[0]?.angle ?? 0 });

  const windows: WindowBay[] = [], railings: Railing[] = [];
  const shared = (a: Point, b: Point, wing: Wing) => outlines.some((o) => o.wing !== wing && [a, b].every((p) => toEdge(p, o.outline) < 0.05));
  for (const { wing, outline } of outlines) {
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length] as Point, length = distance(a, b);
      if (outer(wing, a, b)) {
        const n = Math.max(1, Math.round(length / BAY)), angle = angleOf([b[1] - a[1], a[0] - b[0]]); // outwards: on the right
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          windows.push({ wing, x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, angle, width: length / n });
        }
      } else if (!shared(a, b, wing)) railings.push({ from: a, to: b });
    });
  }

  const rooms = places.filter((p) => p.kind === 'room').map((p) => p.outline);
  const cores = (manifest.cores ?? []).filter((c) => c.floor === level).map((c) => c.outline);
  const tables = rooms.map((r): Table => {
    const [p0, p1, , p3] = r as [Point, Point, Point, Point];
    const u = distance(p0, p1), v = distance(p0, p3), along: Point = u >= v ? [(p1[0] - p0[0]) / u, (p1[1] - p0[1]) / u] : [(p3[0] - p0[0]) / v, (p3[1] - p0[1]) / v];
    const x = r.reduce((s, p) => s + p[0], 0) / 4, y = r.reduce((s, p) => s + p[1], 0) / 4;
    const length = Math.max(1.2, Math.max(u, v) - 2.6), width = 1.1, n = Math.max(1, Math.floor(length / 0.85)), angle = angleOf(along), across: Point = [along[1], -along[0]];
    const chairs = [1, -1].flatMap((side) => Array.from({ length: n }, (_, k): Spot => {
      const t = (k - (n - 1) / 2) * (length / n), off = side * (width / 2 + 0.28);
      return { x: x + along[0] * t + across[0] * off, y: y + along[1] * t + across[1] * off, angle: angleOf([-across[0] * side, -across[1] * side]) };
    }));
    return { x, y, angle, length, width, chairs };
  });

  // Plants along the railing to the atrium, where nothing else stands.
  const plants = railings.flatMap(({ from, to }) => {
    const l = distance(from, to), n = Math.floor(l / 5.4), along: Point = [(to[0] - from[0]) / l, (to[1] - from[1]) / l];
    return Array.from({ length: n }, (_, k): Spot => {
      const t = ((k + 0.5) / n) * l;
      return { x: from[0] + along[0] * t - along[1] * 0.55, y: from[1] + along[1] * t + along[0] * 0.55, angle: (k * 2.4) % TAU };
    });
  }).filter((p) => desks.every((d) => distance([d.x, d.y], [p.x, p.y]) > 1.7) && [...rooms, ...cores].every((r) => !inside([p.x, p.y], r) && toEdge([p.x, p.y], r) > 0.6));

  const spot = <T extends Spot>(s: T): T => ({ ...s, x: round(s.x), y: round(s.y), angle: round(s.angle) });
  return {
    level, z: floor.zFloor, outlines,
    desks: desks.map(spot),
    chairs: desks.map(behind).map(spot),
    lamps: groups.map(middle).map(spot),
    carpets: groups.map((g) => ({ ...spot(middle(g)), length: BESIDE * 2 + 1.1, width: BACK_TO_BACK * 2 + 2 })),
    windows: windows.map((w) => ({ ...spot(w), width: round(w.width) })),
    railings, rooms, cores,
    tables: tables.map((t) => ({ ...spot(t), length: round(t.length), chairs: t.chairs.map(spot) })),
    plants: plants.map(spot),
  };
}
