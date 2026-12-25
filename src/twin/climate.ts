/** How warm every floor is, and what of the cold water reaches it. One temperature per floor; numbers: tools/assumptions.ts › TWIN.climate. Pure. */
import { TWIN } from '../../tools/assumptions.ts';
import { climateWings } from '../data/climate.ts';
import type { Manifest } from '../data/types.ts';
import { sunOnWalls } from '../data/weather.ts';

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

export class Climate {
  readonly rooms: Float64Array;
  /** Share of the water a floor asks for that it gets, 0 … 1. */
  readonly water: Float64Array;
  private floors: { area: number; walls: { area: number; azimuth: number }[] }[];
  private capacity: number;
  private date: string;

  constructor(manifest: Pick<Manifest, 'floors' | 'places'>, date: string) {
    this.date = date;
    const levels = manifest.floors.map((f) => f.level), wings = climateWings(manifest, levels);
    this.floors = levels.map((l) => { const mine = wings.filter((w) => w.floor === l); return { area: mine.reduce((s, w) => s + w.area, 0), walls: mine.flatMap((w) => w.walls) }; });
    this.capacity = A.cooling.building * this.floors.reduce((s, f) => s + f.area, 0);
    this.rooms = new Float64Array(levels.length).fill(A.start);
    this.water = new Float64Array(levels.length).fill(1);
  }

  static outside(t: number): number { return A.weather.mean + A.weather.swing * Math.cos(((t / 3600 - 16) / 24) * 2 * Math.PI); }

  /** Five minutes from second `t` on, with so many people on every floor. */
  step(t: number, people: ArrayLike<number>, pumps: number, units: number): void {
    const out = Climate.outside(t), onWall = sunOnWalls(A.weather, this.date, t / 60), open = t >= A.hours[0] * 3600 && t < A.hours[1] * 3600;
    const wants = this.floors.map((f, l) => Math.min(1, Math.max(0, (this.rooms[l] as number) - A.cooling.above)) * A.cooling.floor * f.area);
    const gets = shareWater(wants, this.capacity, pumps, units);
    this.floors.forEach((f, l) => {
      const n = people[l] ?? 0, sun = f.walls.reduce((s, w) => s + w.area * onWall(w.azimuth), 0) * A.sun.window * A.sun.through;
      const gains = sun * (sun / f.area > A.sun.blindsAbove * A.sun.window * A.sun.through ? A.sun.blind : 1) + (n ? A.light * f.area : 0) + (A.device + A.person) * n + A.alwaysOn * f.area;
      const toOutside = f.walls.reduce((s, w) => s + w.area, 0) * A.walls + A.leaks * f.area * A.height * 0.33, byAir = open ? (A.air.perArea * f.area + A.air.perPerson * n) * 1.2 : 0, all = toOutside + byAir;
      const balance = (toOutside * out + byAir * Math.max(out, A.air.incoming) + gains - (gets[l] as number)) / all;
      this.rooms[l] = balance + ((this.rooms[l] as number) - balance) * Math.exp((-all * A.step) / 3600 / (A.stores * f.area));
      this.water[l] = (wants[l] as number) > 1 ? (gets[l] as number) / (wants[l] as number) : pumps && units ? 1 : 0;
    });
  }
}
