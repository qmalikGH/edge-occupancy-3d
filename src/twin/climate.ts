/**
 * How warm every wing is, what of the cold water reaches its floor and what of the boiler's warmth. Sun and air outside as the visitor set them (Outdoors).
 * Numbers: tools/assumptions.ts › TWIN.climate. Pure; the page asks the same functions where the blinds are down.
 */
import { TWIN } from '../../tools/assumptions.ts';
import { climateWings } from '../data/climate.ts';
import type { Manifest } from '../data/types.ts';
import { sunOnWalls } from '../data/weather.ts';
import type { Outdoors } from './format.ts';

const A = TWIN.climate;

/**
 * `pumps`, `units`: how many run. With all pumps there is pressure everywhere, and if the cooling units make too little, every floor gets the same share
 * of its wish. With fewer pumps the water goes past the lowest floor first, and the end of the line, at the top, goes without.
 */
export function shareWater(wants: readonly number[], capacity: number, pumps: number, units: number): number[] {
  const all = A.pumps.length - 1, made = (capacity * units) / A.units;
  let left = pumps >= all ? Infinity : capacity * (A.pumps[pumps] ?? 0);
  const gets = wants.map((w) => { const g = Math.min(w, left); left -= g; return g; }), sum = gets.reduce((s, g) => s + g, 0);
  return sum > made ? gets.map((g) => (g * made) / sum) : gets;
}

export const WINGS = ['W', 'S', 'E'] as const;
/** What is known of a floor's temperature: its mean, then west, south and east. */
export const ROOMS = 1 + WINGS.length;

const skyOf = (o: Outdoors) => A.skies[o.sky];
/** The day whose sun is shown. */
export const dateOf = (o: Outdoors): string => A.seasons[o.season].date;
/** °C outside. */
export const airOutside = (o: Outdoors, t: number): number => { const s = skyOf(o).swing; return o.high - s + s * Math.cos(((t / 3600 - 16) / 24) * 2 * Math.PI); };
/** W/m² of sun on a wall that faces `azimuth`. */
export const sunAt = (o: Outdoors, t: number): ((azimuth: number) => number) => sunOnWalls({ mean: o.high, swing: 0, clear: skyOf(o).clear }, dateOf(o), t / 60);
/** Whether the blinds of a wall are down, with so much sun on it. */
export const blindDown = (o: Outdoors, onWall: number): boolean => (o.blinds === 'auto' ? onWall > A.sun.blindsAbove : o.blinds === 'down');

interface Wing { floor: number; wing: number; area: number; outer: number; walls: { area: number; azimuth: number }[] }

export class Climate {
  /** °C: ROOMS numbers per floor. A wing that is not there has the mean of its floor. */
  readonly rooms: Float64Array;
  /** Share of the water a floor asks for that it gets, 0 … 1. */
  readonly water: Float64Array;
  /** W per m² that the boiler gives a floor, incoming air included. */
  readonly heat: Float64Array;
  private wings: Wing[];
  private areas: number[];
  private all: number;
  private o: Outdoors;

  constructor(manifest: Pick<Manifest, 'floors' | 'places'>, o: Outdoors) {
    this.o = o;
    const levels = manifest.floors.map((f) => f.level);
    this.wings = climateWings(manifest, levels).map((w) => ({ floor: levels.indexOf(w.floor), wing: WINGS.indexOf(w.wing as (typeof WINGS)[number]), area: w.area, outer: w.walls.reduce((s, x) => s + x.area, 0), walls: w.walls }));
    this.areas = levels.map((_, l) => this.wings.filter((w) => w.floor === l).reduce((s, w) => s + w.area, 0));
    this.all = this.areas.reduce((s, a) => s + a, 0);
    this.rooms = new Float64Array(levels.length * ROOMS).fill(A.start);
    this.water = new Float64Array(levels.length).fill(1);
    this.heat = new Float64Array(levels.length);
  }

  /** °C in a wing (0 west, 1 south, 2 east). */
  at(floor: number, wing: number): number { return this.rooms[floor * ROOMS + 1 + wing] as number; }

  /** Five minutes from second `t` on. `sitting`: people per wing, `floor * 3 + wing`; `onFloor`: all on a floor, also those on their way. `boiler`: share of its warmth. */
  step(t: number, sitting: ArrayLike<number>, onFloor: ArrayLike<number>, pumps: number, units: number, boiler: number): void {
    const out = airOutside(this.o, t), onWall = sunAt(this.o, t), open = t >= A.hours[0] * 3600 && t < A.hours[1] * 3600, H = A.heating;
    const cold = this.wings.map((w) => Math.min(1, Math.max(0, this.at(w.floor, w.wing) - A.cooling.above)) * A.cooling.floor * w.area);
    const wants = this.areas.map((_, l) => this.wings.reduce((s, w, i) => s + (w.floor === l ? (cold[i] as number) : 0), 0)), gets = shareWater(wants, A.cooling.building * this.all, pumps, units);
    const now = this.wings.map((w) => {
      const seated = sitting[w.floor * 3 + w.wing] ?? 0, rest = Math.max(0, (onFloor[w.floor] ?? 0) - this.wings.reduce((s, x) => s + (x.floor === w.floor ? (sitting[x.floor * 3 + x.wing] ?? 0) : 0), 0));
      const people = seated + (rest * w.area) / (this.areas[w.floor] as number), byAir = open ? (A.air.perArea * w.area + A.air.perPerson * people) * 1.2 : 0;
      return { people, byAir, radiator: Math.min(1, Math.max(0, H.below - this.at(w.floor, w.wing))) * H.floor * w.area, air: byAir * Math.max(0, A.air.incoming - out) };
    });
    const asked = now.reduce((s, n) => s + n.radiator + n.air, 0), share = asked ? Math.min(1, (H.building * this.all * boiler) / asked) : 0;
    this.heat.fill(0);
    this.wings.forEach((w, i) => {
      const n = now[i] as (typeof now)[number], k = w.floor * ROOMS + 1 + w.wing, room = this.rooms[k] as number, want = wants[w.floor] as number;
      const sun = w.walls.reduce((s, x) => { const on = onWall(x.azimuth); return s + x.area * on * (blindDown(this.o, on) ? A.sun.blind : 1); }, 0) * A.sun.window * A.sun.through;
      const warmth = (n.radiator + n.air) * share, water = want ? ((cold[i] as number) * (gets[w.floor] as number)) / want : 0;
      const gains = sun + (n.people >= 1 ? A.light * w.area : 0) + (A.device + A.person) * n.people + A.alwaysOn * w.area + warmth - water;
      const all = w.outer * A.walls + A.leaks * w.area * A.height * 0.33 + n.byAir, balance = out + gains / all;
      this.rooms[k] = balance + (room - balance) * Math.exp((-all * A.step) / 3600 / (A.stores * w.area));
      this.heat[w.floor] = (this.heat[w.floor] as number) + warmth / (this.areas[w.floor] as number);
    });
    this.areas.forEach((area, l) => {
      const mine = this.wings.filter((w) => w.floor === l), mean = mine.reduce((s, w) => s + this.at(l, w.wing) * w.area, 0) / area;
      this.rooms[l * ROOMS] = mean;
      for (let w = 0; w < WINGS.length; w++) if (!mine.some((x) => x.wing === w)) this.rooms[l * ROOMS + 1 + w] = mean;
      this.water[l] = (wants[l] as number) > 1 ? (gets[l] as number) / (wants[l] as number) : pumps && units ? 1 : 0;
    });
  }
}
