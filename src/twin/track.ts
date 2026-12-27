/** What is written down of a day, minute by minute: how many people pass where, wait and sit, how warm it is. Sent in pieces from the worker to the page. Pure. */

import { ROOMS } from './climate.ts';

export const FROM = 5 * 3600, END = 24 * 3600, MINUTES = (END - FROM) / 60;
export const TOTALS = ['inside', 'waiting', 'long', 'longest', 'warm', 'cold', 'moved', 'home', 'climbed', 'outside', 'canteen', 'waited', 'arrived', 'late'] as const;
/**
 * `inside`, `waiting` for a lift, `long`: for more than two minutes, `longest` wait in seconds, `warm`, `cold`: where it is above 26° or below 18°: now. The others since the
 * morning: people who `moved` to another desk or went `home` because of heat, cold or a closed floor, `climbed` more than two floors, ate `outside` although
 * they wanted to the canteen, or ate in the `canteen`; minutes `waited`; how many `arrived` at their desk and how many minutes `late`, all together.
 */
export type Total = (typeof TOTALS)[number];

/** Seats: a desk is its place; a chair in a room; a chair in the canteen. */
export const CANTEEN_SEAT = 1_000_000;
export const seatInRoom = (place: number, chair: number) => 10_000 + place * 40 + chair;
export const roomSeat = (seat: number): [place: number, chair: number] => [Math.floor((seat - 10_000) / 40), (seat - 10_000) % 40];

export interface Chunk {
  from: number; to: number;
  arrays: ArrayBuffer[];
  /** `[second, seat, 1 taken or 0 free, …]` */
  seats: number[];
  /** Per car: `[start, from level, end, to level, people]` */
  rides: number[][][];
}
const NAMES = ['level', 'queue', 'flow', 'stairs', 'lift', 'rooms', 'water', 'heat', 'totals'] as const;
type Name = (typeof NAMES)[number];

/** The arrays of a day; the simulation fills them, the page reads them. */
export class Days {
  readonly per: Record<Name, number>;
  readonly data: { level: Uint16Array; queue: Uint16Array; flow: Uint8Array; stairs: Uint8Array; lift: Uint8Array; rooms: Int16Array; water: Uint8Array; heat: Uint8Array; totals: Float32Array };
  readonly levels: number;
  constructor(levels: number, cores: number, pieces: number, _cars: number) {
    this.levels = levels;
    const gaps = cores * (levels - 1) * 2;
    this.per = { level: levels, queue: cores * levels, flow: pieces * 2, stairs: gaps, lift: gaps, rooms: levels * ROOMS, water: levels, heat: levels, totals: TOTALS.length };
    const n = (k: Name) => this.per[k] * MINUTES;
    this.data = {
      level: new Uint16Array(n('level')), queue: new Uint16Array(n('queue')), flow: new Uint8Array(n('flow')), stairs: new Uint8Array(n('stairs')), lift: new Uint8Array(n('lift')),
      rooms: new Int16Array(n('rooms')), water: new Uint8Array(n('water')), heat: new Uint8Array(n('heat')), totals: new Float32Array(n('totals')),
    };
  }
}
const minuteOf = (t: number) => Math.floor((t - FROM) / 60);

export class Track extends Days {
  /** People on every level now. */
  readonly level: Uint16Array;
  private sum = Object.fromEntries(TOTALS.map((k) => [k, 0])) as Record<Total, number>;
  private seats: number[] = [];
  private rides: number[][][];
  constructor(levels: number, cores: number, pieces: number, cars: number) {
    super(levels, cores, pieces, cars);
    this.level = new Uint16Array(levels);
    this.rides = Array.from({ length: cars }, () => []);
  }
  private count(a: Uint8Array, i: number, n = 1): void { if (i >= 0 && i < a.length) a[i] = Math.min(255, (a[i] as number) + n); }
  add(what: Total, n: number): void { this.sum[what] += n; }
  flow(t: number, piece: number, away: 0 | 1): void { this.count(this.data.flow, minuteOf(t) * this.per.flow + piece * 2 + away); }
  vertical(kind: 'stairs' | 'lift', t: number, core: number, above: number, down: 0 | 1, people: number): void { this.count(this.data[kind], minuteOf(t) * this.per[kind] + (core * (this.levels - 1) + above) * 2 + down, people); }
  queue(t: number, core: number, level: number, people: number): void { this.data.queue[minuteOf(t) * this.per.queue + core * this.levels + level] = people; }
  seat(t: number, seat: number, taken: boolean): void { this.seats.push(t, seat, taken ? 1 : 0); }
  ride(car: number, ride: number[]): void { this.rides[car]?.push(ride); }
  minute(t: number, now: Pick<Record<Total, number>, 'waiting' | 'long' | 'longest' | 'warm' | 'cold'>, climate: { rooms: ArrayLike<number>; water: ArrayLike<number>; heat: ArrayLike<number> }): void {
    const m = minuteOf(t);
    Object.assign(this.sum, now);
    this.data.level.set(this.level, m * this.levels);
    for (let i = 0; i < this.per.rooms; i++) this.data.rooms[m * this.per.rooms + i] = Math.round((climate.rooms[i] as number) * 100);
    for (let l = 0; l < this.levels; l++) { this.data.water[m * this.levels + l] = Math.round((climate.water[l] as number) * 100); this.data.heat[m * this.levels + l] = Math.round(climate.heat[l] as number); }
    TOTALS.forEach((k, i) => { this.data.totals[m * TOTALS.length + i] = this.sum[k]; });
  }
  /** Minutes `from` … `to` (not included), and the seats and rides since the last piece. */
  chunk(from: number, to: number): Chunk {
    const c: Chunk = { from, to, arrays: NAMES.map((k) => { const a = this.data[k].slice(from * this.per[k], to * this.per[k]); return a.buffer as ArrayBuffer; }), seats: this.seats, rides: this.rides };
    this.seats = [];
    this.rides = this.rides.map(() => []);
    return c;
  }
}

/** A day as the page has it: grows piece by piece. */
export class Run extends Days {
  /** Minutes that are there. */
  upto = 0;
  readonly seats: number[] = [];
  readonly rides: number[][][];
  constructor(levels: number, cores: number, pieces: number, cars: number) {
    super(levels, cores, pieces, cars);
    this.rides = Array.from({ length: cars }, () => []);
  }
  take(c: Chunk): void {
    NAMES.forEach((k, i) => { const a = this.data[k], b = c.arrays[i] as ArrayBuffer; (a as Uint8Array).set(new (a.constructor as Uint8ArrayConstructor)(b), c.from * this.per[k]); });
    for (const v of c.seats) this.seats.push(v);
    c.rides.forEach((r, i) => this.rides[i]?.push(...r));
    this.upto = c.to;
  }
  /** Until which second the day is there. */
  get ready(): number { return FROM + this.upto * 60; }
  private row(t: number): number { return Math.min(Math.max(0, this.upto - 1), Math.max(0, minuteOf(t))); }
  total(k: Total, t: number): number { return this.data.totals[this.row(t) * TOTALS.length + TOTALS.indexOf(k)] as number; }
  at(k: Exclude<Name, 'totals' | 'flow'>, t: number, i: number): number { return this.data[k][this.row(t) * this.per[k] + i] as number; }
  /** °C of a floor, or of its west (0), south (1) or east (2) wing, gliding between two minutes. */
  room(level: number, t: number, wing = -1): number {
    const r = this.row(t), n = this.per.rooms, i = level * ROOMS + 1 + wing, a = this.data.rooms[r * n + i] as number, b = this.data.rooms[Math.min(this.upto - 1, r + 1) * n + i] as number;
    return (a + (b - a) * Math.min(1, Math.max(0, (t - FROM) / 60 - r))) / 100;
  }
  /** People per minute, smoothed over a few minutes before and after. */
  smooth(k: 'flow' | 'stairs' | 'lift', t: number, into: Float32Array): void {
    const m = (t - FROM) / 60 - 0.5, a = this.data[k], n = this.per[k];
    into.fill(0);
    let all = 0;
    for (let i = Math.floor(m) - 3; i <= Math.floor(m) + 4; i++) {
      const w = Math.max(0, 1 - Math.abs(i - m) / 4);
      all += w;
      if (i < 0 || i >= this.upto || !w) continue;
      for (let j = 0, o = i * n; j < n; j++) into[j] = (into[j] as number) + (a[o + j] as number) * w;
    }
    for (let j = 0; j < n; j++) into[j] = (into[j] as number) / all;
  }
}
/** Which level a car is at, between two while it moves, how many are in it, and since and until when it stands or moves. */
export function carAt(rides: readonly number[][], t: number): { level: number; people: number; moves: number; since: number; until: number } {
  let lo = 0, hi = rides.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (((rides[m] as number[])[0] as number) <= t) lo = m + 1; else hi = m; }
  const r = rides[lo - 1], next = rides[lo];
  if (!r) return { level: 0, people: 0, moves: 0, since: 0, until: next?.[0] ?? Infinity };
  const [t0, a, t1, b, people] = r as [number, number, number, number, number];
  if (t >= t1) { const soon = next && (next[0] as number) - t < 5; return { level: b, people: soon ? (next[4] as number) : t - t1 < 3 ? people : 0, moves: 0, since: t1, until: next && (next[0] as number) - t1 < 60 ? (next[0] as number) : t1 + 12 }; }
  return { level: a + ((b - a) * (t - t0)) / (t1 - t0), people, moves: Math.sign(b - a), since: t0, until: t1 };
}
