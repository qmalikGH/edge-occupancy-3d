/**
 * Temperature and electricity of the office floors (roadmap step 9), worked out afterwards from a finished day: which desks
 * were in use, which floors were closed, the cleaning rounds and the invented weather (weather.ts). It never changes the day,
 * and neither the fixed rule nor the AI operator knows about it.
 *
 * Every wing of every office floor is calculated by itself, in half-hour steps: one temperature that follows sun, outside
 * air, people, devices, light and fresh air. Every day starts with the same temperature everywhere; the electricity to get
 * back to it at midnight is counted, so no run gets warmth or cooling for nothing. All numbers: tools/assumptions.ts › climate;
 * the rules in words: docs/DATA_CONTRACT.md › Temperature and energy.
 *
 * Imports with values use `.ts` extensions, so tools/ can run this file directly in Node.
 */
import { ASSUMPTIONS } from '../../tools/assumptions.ts';
import { convexHull } from '../viewer/labels.ts';
import type { Closure } from './actions';
import type { Outage } from './disturbances';
import type { Manifest, Wing } from './types';
import { type ClimateAssumptions, createWeather, outsideAt, sunOnWalls, type Weather } from './weather.ts';

/** Half-hour steps of a day, as in the occupancy states. */
const STEPS = 48;
const STEP_MINUTES = 30;
const HOURS = STEP_MINUTES / 60;
/** J to warm 1 m³ of air by 1 °C, and the same in Wh. */
const AIR_J = 1200;
const AIR_WH = 0.33;
/** Two walls closer than this (m) to the same side of the building's outline are outer walls. */
const ON_OUTLINE = 0.5;

/** A part of an office floor that is calculated by itself. */
export interface ClimateWing {
  floor: number;
  wing: Wing;
  /** m² */
  area: number;
  /** Walls the sun and the wind can reach: m², and where they face (degrees from north, clockwise). */
  walls: { area: number; azimuth: number; from: Point; to: Point }[];
  /** Team zones and desks, for the light. */
  zones: number;
  desks: number;
}

/** A finished day, as far as the climate needs it. */
export interface ClimateInput {
  date: string;
  /** One string per place and one character per half hour (OccupancyDay.states). */
  states: readonly string[];
  closures?: readonly Closure[];
  /** The cleaning rounds of this date. */
  cleaning: readonly { floor: number; start_min: number; end_min: number }[];
  /** A floor without power. */
  outage?: Outage | null;
}

/** Electricity of a day, kWh. */
export interface EnergyParts {
  alwaysOn: number;
  light: number;
  devices: number;
  air: number;
  cooling: number;
  heating: number;
  /** To bring every wing back to the temperature the next day starts with. */
  backToStart: number;
}

export interface ClimateDay {
  /** °C, for every half hour from 00:00 to 24:00 (49 values) one value per wing: `[step * wings + wing]`. */
  temperatures: Float64Array;
  parts: EnergyParts;
  /** All parts, rounded to whole kWh. */
  kwh: number;
  /** Desk hours below and above the comfortable range, and all of them. */
  cold: number;
  warm: number;
  deskHours: number;
}

export interface ClimateModel {
  wings: readonly ClimateWing[];
  weather: ReadonlyMap<string, Weather>;
  day: (input: ClimateInput) => ClimateDay;
  /** Temperature per wing at a minute (0 … 1440): exact at the half hours, on a straight line in between. */
  temperaturesAt: (day: Pick<ClimateDay, 'temperatures'>, minute: number) => { floor: number; wing: Wing; celsius: number }[];
  /** Mean temperature of every office floor at a minute, by area. */
  floorsAt: (day: Pick<ClimateDay, 'temperatures'>, minute: number) => Map<number, number>;
}

type Point = readonly [number, number];
/** Twice the area, positive when the corners run anticlockwise. */
const doubleArea = (p: readonly Point[]) => p.reduce((s, [x, y], i) => {
  const [a, b] = p[(i + 1) % p.length] as Point;
  return s + x * b - a * y;
}, 0);

/**
 * The wings of the office floors. An outer wall is a side of a wing with both ends on the same side of the outline of the
 * lowest office floor; the other sides face the atrium or another wing.
 */
export function climateWings(manifest: Pick<Manifest, 'floors' | 'places'>, office: readonly number[]): ClimateWing[] {
  const floors = manifest.floors.filter((f) => office.includes(f.level));
  const outline = convexHull((floors[0]?.wings ?? []).flatMap((w) => w.outline.map(([x, y]) => ({ x, y })))).map(({ x, y }): Point => [x, y]);
  const isOuter = (p: Point, q: Point) => outline.some((a, i) => {
    const b = outline[(i + 1) % outline.length] as Point;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const distance = ([x, y]: Point) => Math.abs((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / length;
    return distance(p) < ON_OUTLINE && distance(q) < ON_OUTLINE;
  });
  return floors.flatMap((f) => f.wings.map(({ wing, outline: corners }): ClimateWing => {
    const area = doubleArea(corners) / 2;
    const places = manifest.places.filter((p) => p.floor === f.level && p.wing === wing);
    return {
      floor: f.level,
      wing,
      area: Math.abs(area),
      walls: corners.flatMap((p, i) => {
        const q = corners[(i + 1) % corners.length] as Point;
        if (!isOuter(p, q)) return [];
        const out = area > 0 ? 1 : -1; // the outside is on the right when the corners run anticlockwise
        const azimuth = (Math.atan2(out * (q[1] - p[1]), out * (p[0] - q[0])) * 180) / Math.PI;
        return [{ area: Math.hypot(q[0] - p[0], q[1] - p[1]) * (f.zTop - f.zBottom), azimuth: (azimuth + 360) % 360, from: p, to: q }];
      }),
      zones: new Set(places.map((p) => p.zone)).size,
      desks: places.filter((p) => p.kind === 'desk').length,
    };
  }));
}

export interface ClimateOptions {
  assumptions?: ClimateAssumptions;
  weather?: ReadonlyMap<string, Weather>;
}

/** The model for the places in the order of `places` (Occupancy.places), which is the order of the states. */
export function createClimateModel(
  manifest: Pick<Manifest, 'floors' | 'places'>, office: readonly number[], places: readonly string[], options: ClimateOptions = {},
): ClimateModel {
  const a = options.assumptions ?? ASSUMPTIONS.climate;
  const weather = options.weather ?? createWeather(a);
  const wings = climateWings(manifest, office);
  const n = wings.length;

  // For every place in the order of the states: its wing, its zone in the wing, and whether it is a desk.
  const byId = new Map(manifest.places.map((p) => [p.id, p]));
  const zoneNames = wings.map((): string[] => []);
  const seats = places.map((id) => {
    const p = byId.get(id);
    const wing = p ? wings.findIndex((w) => w.floor === p.floor && w.wing === p.wing) : -1;
    const names = zoneNames[wing];
    if (!p || !names) return null;
    if (!names.includes(p.zone)) names.push(p.zone);
    return { wing, zone: 1 << names.indexOf(p.zone), desk: p.kind === 'desk' };
  });

  // Sun through the windows of every wing (W) and the outside temperature, per date: the same for every run of the day.
  const outdoors = new Map<string, { sun: Float64Array; outside: Float64Array }>();
  const outdoorsOn = (date: string) => {
    const known = outdoors.get(date);
    if (known) return known;
    const w = weather.get(date);
    if (!w) throw new Error(`No weather for ${date}.`);
    const sun = new Float64Array(STEPS * n), outside = new Float64Array(STEPS);
    for (let k = 0; k < STEPS; k++) {
      const middle = (k + 0.5) * STEP_MINUTES;
      const onWall = sunOnWalls(w, date, middle, a);
      outside[k] = outsideAt(w, middle, a);
      wings.forEach((x, i) => {
        sun[k * n + i] = x.walls.reduce((s, wall) => s + wall.area * onWall(wall.azimuth), 0) * a.building.windowShare * a.building.sunThroughWindow;
      });
    }
    const made = { sun, outside };
    outdoors.set(date, made);
    return made;
  };

  /** Adds the share of every half hour that [from, to) covers to all wings of a floor. */
  const cover = (target: Float64Array, floor: number, from: number, to: number) => {
    for (let k = Math.max(0, Math.floor(from / STEP_MINUTES)); k < STEPS && k * STEP_MINUTES < to; k++) {
      const share = (Math.min(to, (k + 1) * STEP_MINUTES) - Math.max(from, k * STEP_MINUTES)) / STEP_MINUTES;
      if (share > 0) for (let i = 0; i < n; i++) if (wings[i]?.floor === floor) target[k * n + i] = (target[k * n + i] ?? 0) + share;
    }
  };

  const day = ({ date, states, closures = [], cleaning, outage }: ClimateInput): ClimateDay => {
    const { sun, outside } = outdoorsOn(date);
    const people = new Float64Array(STEPS * n), zonesInUse = new Int32Array(STEPS * n);
    states.forEach((row, p) => {
      const seat = seats[p];
      if (!seat) return;
      for (let k = 0; k < STEPS; k++) {
        const s = row[k];
        if (s !== '1' && s !== '3') continue;
        const j = k * n + seat.wing;
        if (seat.desk) people[j] = (people[j] ?? 0) + 1;
        zonesInUse[j] = (zonesInUse[j] ?? 0) | seat.zone;
      }
    });
    const closed = new Float64Array(STEPS * n), cleaned = new Float64Array(STEPS * n), dead = new Float64Array(STEPS * n);
    for (const c of closures) cover(closed, c.floor, c.from, c.to);
    if (outage) cover(dead, outage.floor, outage.from, outage.to);
    for (const c of cleaning) {
      if (outage?.floor !== c.floor) cover(cleaned, c.floor, c.start_min, c.end_min);
      else { // no light without power
        cover(cleaned, c.floor, c.start_min, Math.min(c.end_min, outage.from));
        cover(cleaned, c.floor, Math.max(c.start_min, outage.to), c.end_min);
      }
    }

    const temperatures = new Float64Array((STEPS + 1) * n).fill(a.start);
    const parts: EnergyParts = { alwaysOn: 0, light: 0, devices: 0, air: 0, cooling: 0, heating: 0, backToStart: 0 };
    let cold = 0, warm = 0, deskHours = 0;
    const { building: b, control: c } = a;
    wings.forEach((w, i) => {
      const wall = w.walls.reduce((s, x) => s + x.area, 0);
      // W per °C to the outside: windows, walls and leaks.
      const toOutside = wall * (b.windowShare * b.window + (1 - b.windowShare) * b.wall) + b.leaks * w.area * b.height * AIR_WH;
      const stored = b.stores * w.area;
      for (let k = 0; k < STEPS; k++) {
        const j = k * n + i;
        const before = temperatures[j] ?? a.start;
        const persons = people[j] ?? 0, power = 1 - (dead[j] ?? 0), out = outside[k] ?? 0;
        const openHours = k * STEP_MINUTES >= ASSUMPTIONS.earliestArrival && k * STEP_MINUTES < ASSUMPTIONS.latestDeparture;
        const open = openHours ? Math.max(0, Math.min(1 - (closed[j] ?? 0), power)) : 0;

        const litByPeople = a.light.switched === 'desk' ? persons / w.desks
          : a.light.switched === 'wing' ? (zonesInUse[j] ? 1 : 0)
          : bits(zonesInUse[j] ?? 0) / w.zones;
        const light = Math.max(litByPeople * power, cleaned[j] ?? 0) * a.light.power * w.area;
        const devices = persons * a.device * power;
        const alwaysOn = power * a.alwaysOn * w.area;
        const air = open * (a.air.perArea * w.area + a.air.perPerson * persons); // l/s

        let heat = 0; // W into the wing; negative: cooling
        if (open > 0 && before > c.coolAbove) heat = -open * Math.min(1, (before - c.coolAbove) / c.fullPowerAfter) * c.cooling * w.area;
        const heatBelow = open > 0 ? c.heatBelow : c.closedHeatBelow;
        if (before < heatBelow) heat = power * Math.min(1, (heatBelow - before) / c.fullPowerAfter) * c.heating * w.area;

        // Towards the temperature at which everything would be in balance, as fast as the building lets it.
        const byAir = (air / 1000) * AIR_J, all = toOutside + byAir;
        const gains = (sun[j] ?? 0) + light + devices + alwaysOn + persons * a.person + heat;
        const balance = (toOutside * out + byAir * Math.max(out, a.air.incoming) + gains) / all;
        const after = balance + (before - balance) * Math.exp((-all * HOURS) / stored);
        temperatures[j + n] = after;

        const kwh = HOURS / 1000;
        parts.alwaysOn += alwaysOn * kwh;
        parts.light += light * kwh;
        parts.devices += devices * kwh;
        parts.air += air * a.air.fan * kwh;
        if (heat < 0) parts.cooling -= (heat * kwh) / a.heatPump.cooling;
        else parts.heating += (heat * kwh) / a.heatPump.heating;
        deskHours += persons * HOURS;
        if (after < a.comfort.from) cold += persons * HOURS;
        if (after > a.comfort.to) warm += persons * HOURS;
      }
      const off = (temperatures[STEPS * n + i] ?? a.start) - a.start;
      parts.backToStart += (Math.abs(off) * stored) / 1000 / (off > 0 ? a.heatPump.cooling : a.heatPump.heating);
    });
    const kwh = Math.round(Object.values(parts).reduce((s: number, x: number) => s + x, 0));
    return { temperatures, parts, kwh, cold, warm, deskHours };
  };

  const temperaturesAt: ClimateModel['temperaturesAt'] = ({ temperatures }, minute) => {
    const at = Math.min(STEPS, Math.max(0, minute / STEP_MINUTES));
    const k = Math.min(STEPS - 1, Math.floor(at));
    return wings.map((w, i) => {
      const from = temperatures[k * n + i] ?? a.start, to = temperatures[(k + 1) * n + i] ?? a.start;
      return { floor: w.floor, wing: w.wing, celsius: from + (to - from) * (at - k) };
    });
  };

  return {
    wings,
    weather,
    day,
    temperaturesAt,
    floorsAt: (d, minute) => {
      const sums = new Map<number, { degrees: number; area: number }>();
      temperaturesAt(d, minute).forEach(({ floor, celsius }, i) => {
        const s = sums.get(floor) ?? { degrees: 0, area: 0 }, area = wings[i]?.area ?? 0;
        sums.set(floor, { degrees: s.degrees + celsius * area, area: s.area + area });
      });
      return new Map([...sums].map(([floor, s]) => [floor, s.degrees / s.area]));
    },
  };
}

/** How many zones are marked. */
function bits(x: number): number {
  let count = 0;
  for (let rest = x; rest; rest &= rest - 1) count++;
  return count;
}
