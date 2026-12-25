/**
 * The normal day as a file (public/data/day.json): who is where at every second. Written by tools/generate.ts, read by the 3D view. Pure.
 *
 * Everybody has a list of parts in time order; a part lasts until the next one begins. Times are seconds after midnight. The list ends when
 * the person has left the building.
 */

/** What somebody is doing. The order is the one in the file. */
export const DOING = ['desk', 'meeting', 'lunch', 'moving', 'cleaning'] as const;
export type Doing = (typeof DOING)[number];

export type Part =
  /** Sits or stands at a place: kind, from, level, x, y, angle, what (index of DOING), place (index of `places`, −1 for none), sits 0/1. */
  | readonly [0, number, number, number, number, number, number, number, 0 | 1]
  /** Walks along a way: kind, from, level, index of `ways`, 1 forwards or −1 backwards. */
  | readonly [1, number, number, number, 1 | -1]
  /** In a lift: kind, from, lift, where in the car. */
  | readonly [2, number, number, number]
  /** On the stairs of a core: kind, from, core, from level, to level. */
  | readonly [3, number, number, number, number]
  /** Outside: kind, from. */
  | readonly [4, number];

export interface DayPerson { id: string; team: string; /** Place id of the desk; empty for cleaners. */ desk: string; parts: Part[] }
/** One lift: from second, level, to second, level, for every ride. Between two rides it stands. */
export interface DayLift { core: number; car: number; rides: (readonly [number, number, number, number])[] }

export interface DayFile {
  synthetic: true;
  version: 1;
  date: string;
  places: string[];
  /** x, y, x, y … in decimetres. */
  ways: number[][];
  people: DayPerson[];
  lifts: DayLift[];
}

export const fromOf = (p: Part): number => p[1];

export function parseDay(json: unknown): DayFile {
  const d = json as Partial<DayFile> | null;
  if (!d || d.synthetic !== true || d.version !== 1 || !Array.isArray(d.people) || !Array.isArray(d.ways) || !Array.isArray(d.lifts)) throw new Error('This is not a day of the building. Run npm run generate.');
  return d as DayFile;
}

/** Index of the last entry that has begun at time t; −1 before the first. */
export function lastBegun<T>(list: readonly T[], from: (x: T) => number, t: number): number {
  let a = 0, b = list.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (from(list[m] as T) <= t) a = m + 1; else b = m;
  }
  return a - 1;
}

/** The level of a lift at a time, between two floors as a fraction. */
export function liftAt(lift: DayLift, t: number): number {
  const i = lastBegun(lift.rides, (r) => r[0], t), r = lift.rides[i];
  if (!r) return lift.rides[0]?.[1] ?? 0;
  if (t >= r[2]) return r[3];
  const k = (t - r[0]) / Math.max(1, r[2] - r[0]);
  return r[1] + (r[3] - r[1]) * k * k * (3 - 2 * k);
}

/** Where somebody is. `level` can lie between two floors. */
export interface Whereabouts { x: number; y: number; level: number; angle: number; doing: Doing; sits: boolean; walks: boolean; /** Metres walked on this way: for the legs. */ gone: number; /** The core whose lift or stairs they are in; −1 elsewhere. */ core: number; lift: number }

export interface Building { cars: readonly (readonly [number, number])[]; /** Middle of the stairs in every core, and where one sets foot on them. */ stairs: readonly (readonly [number, number])[]; feet: readonly (readonly [number, number])[]; inCar: (slot: number) => readonly [number, number] }

const LENGTHS = new WeakMap<readonly number[], number[]>();
/** Metres from the beginning of a way to each of its corners. */
export function milestones(way: readonly number[]): number[] {
  let l = LENGTHS.get(way);
  if (!l) {
    l = [0];
    for (let i = 2; i < way.length; i += 2) l.push((l.at(-1) as number) + Math.hypot((way[i] as number) - (way[i - 2] as number), (way[i + 1] as number) - (way[i - 1] as number)) / 10);
    LENGTHS.set(way, l);
  }
  return l;
}

/** Writes where somebody is at time t into `out`. False: not in the building. */
export function whereIs(day: DayFile, b: Building, person: DayPerson, t: number, out: Whereabouts): boolean {
  const i = lastBegun(person.parts, fromOf, t), p = person.parts[i];
  if (!p) return false;
  const until = (person.parts[i + 1]?.[1] ?? p[1]);
  out.core = out.lift = -1;
  out.walks = out.sits = false;
  out.gone = 0;
  out.doing = person.desk ? 'moving' : 'cleaning';
  switch (p[0]) {
    case 0:
      [, , out.level, out.x, out.y, out.angle] = p;
      out.doing = DOING[p[6]] as Doing;
      out.sits = p[8] === 1;
      return true;
    case 1: {
      const way = day.ways[p[3]] as number[], miles = milestones(way), all = miles.at(-1) as number;
      const k = Math.min(1, Math.max(0, (t - p[1]) / Math.max(1, until - p[1]))), gone = k * all, at = p[4] === 1 ? gone : all - gone;
      const j = Math.min(miles.length - 2, Math.max(0, lastBegun(miles, (m) => m, at)));
      const l = (miles[j + 1] as number) - (miles[j] as number), s = l > 0 ? (at - (miles[j] as number)) / l : 0;
      const x0 = (way[j * 2] as number) / 10, y0 = (way[j * 2 + 1] as number) / 10, x1 = (way[j * 2 + 2] as number) / 10, y1 = (way[j * 2 + 3] as number) / 10;
      out.level = p[2];
      out.x = x0 + (x1 - x0) * s;
      out.y = y0 + (y1 - y0) * s;
      if (l > 0) out.angle = Math.atan2((x1 - x0) * p[4], (y1 - y0) * p[4]);
      out.walks = true;
      out.gone = gone;
      return true;
    }
    case 2: {
      const lift = day.lifts[p[2]] as DayLift, car = b.cars[p[2]] as readonly [number, number], [dx, dy] = b.inCar(p[3]);
      out.x = car[0] + dx;
      out.y = car[1] + dy;
      // The doors are open: in from where they waited, out to where their way begins.
      const before = person.parts[i - 1], after = person.parts[i + 1], way = after?.[0] === 1 ? (day.ways[after[3]] as number[]) : null;
      const into = 1 - (t - p[1]) / 3, off = 1 - (until - t) / 2;
      if (into > 0 && before?.[0] === 0) { out.x += (before[3] - out.x) * into; out.y += (before[4] - out.y) * into; }
      if (off > 0 && way && after?.[0] === 1) {
        const k = after[4] === 1 ? 0 : way.length - 2;
        out.x += ((way[k] as number) / 10 - out.x) * off;
        out.y += ((way[k + 1] as number) / 10 - out.y) * off;
      }
      out.level = liftAt(lift, t);
      out.core = lift.core;
      out.lift = p[2];
      return true;
    }
    case 3: {
      const k = Math.min(1, (t - p[1]) / Math.max(1, until - p[1])), at = b.stairs[p[2]] as readonly [number, number];
      // Round and round, half a turn per flight.
      const turn = (p[4] - p[3]) * k * Math.PI * 2;
      const foot = b.feet[p[2]] as readonly [number, number], beside = Math.max(0, 1 - Math.min(t - p[1], until - t) / 5); // the first and the last steps lead to them
      out.x = (at[0] + Math.sin(turn) * 0.6) * (1 - beside) + foot[0] * beside;
      out.y = (at[1] + Math.cos(turn) * 0.6) * (1 - beside) + foot[1] * beside;
      out.angle = turn + Math.PI / 2;
      out.level = p[3] + (p[4] - p[3]) * k;
      out.core = p[2];
      out.walks = true;
      out.gone = (t - p[1]) * 0.7;
      return true;
    }
    default:
      return false;
  }
}
