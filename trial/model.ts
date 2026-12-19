/**
 * The trial of docs/specs/2026-12-19-building-manager.md: a hot day on which two of five cooling units stop, with and
 * without somebody who reacts. A small calculation of its own, faster than src/data/climate.ts (the air and what it warms quickly, not
 * the concrete), with one cooling machine for the whole building. Invented numbers; thrown away after the trial.
 */
import { sunOnWalls } from '../src/data/weather.ts';
import data from './people.json';

/** What the manager can do. "windows" is the wrong idea: more air from outside. */
export type Decision = 'blinds' | 'air' | 'light' | 'windows';
/** Minutes after the failure at which the manager acts, one thing at a time. */
export const REACTS: readonly { after: number; what: Decision }[] = [
  { after: 5, what: 'blinds' }, { after: 15, what: 'air' }, { after: 25, what: 'light' },
];
export const WRONG: typeof REACTS = [{ after: 5, what: 'windows' }];

export const WINGS = data.wings;
/** The scene ends at 16:00, and nothing after it counts. */
export const FROM = 6 * 60, TO = 16 * 60, STEP = 5;
/** From this half hour on everybody stays at their desk, so that a falling number never looks like an effect of the heat. */
const STAY = 20;
export const TOO_HOT = 26;
/** Cooling units on the roof, and how many keep running after the failure. */
export const UNITS = { all: 5, left: 3 };

const START = 23; // °C in the morning, and the way back to it counts as electricity
const WEATHER = { mean: 25, swing: 7, clear: 1 }; // 18° at 04:00, 32° at 16:00
const COOLING = { above: 24, power: 45, plant: 28, perKwh: 4 }; // W per m² a wing can take, W per m² the machine has for all
const STORES = 15; // Wh per m² and °C
const AREA = WINGS.reduce((s, w) => s + w.area, 0);

/** People in wings above 26°; exactly 26° is still fine. */
export const tooHot = (rooms: readonly number[], people: readonly number[]) =>
  people.reduce((s, n, i) => s + ((rooms[i] ?? 0) > TOO_HOT ? n : 0), 0);

/** W of cooling the whole building has. */
export const coolingLeft = (broken: boolean) => COOLING.plant * AREA * (broken ? UNITS.left / UNITS.all : 1);

/** If all together want more than there is, each gets the same share of its wish. */
export function shareOut(wants: readonly number[], has: number): number[] {
  const wanted = wants.reduce((s, w) => s + w, 0);
  return wants.map((w) => (wanted > has ? (w * has) / wanted : w));
}

/** The building at one minute, before what happens in the five minutes after it. */
export interface Moment {
  minute: number;
  outside: number;
  /** °C and people per wing. */
  rooms: number[];
  people: number[];
  /** People at a desk, and how many of them are in a wing above 26°. */
  inside: number;
  hot: number;
  blinds: boolean[];
  /** Share of the usual outside air and light. */
  air: number;
  light: number;
}

export interface Day {
  moments: Moment[];
  /** Hours above 26° at a desk until 16:00, all people added up. */
  hours: number;
  kwh: number;
}

/** The day until 16:00. `breaksAt`: the minute the cooling units stop; null: never. */
export function day(breaksAt: number | null, manager: typeof REACTS = []): Day {
  const temperature = WINGS.map(() => START);
  const moments: Moment[] = [];
  let hours = 0, wh = 0;
  for (let minute = FROM; minute <= TO; minute += STEP) {
    const people = data.people[Math.min(STAY, Math.floor(minute / 30))] ?? [];
    const outside = WEATHER.mean + WEATHER.swing * Math.cos(((minute - 16 * 60) / 1440) * 2 * Math.PI);
    const onWall = sunOnWalls(WEATHER, data.date, minute);
    const done = new Set(breaksAt === null ? [] : manager.filter((d) => minute >= breaksAt + d.after).map((d) => d.what));
    const light = done.has('light') ? 0.6 : 1;
    const usualAir = done.has('windows') ? 1.5 : done.has('air') ? 0.5 : 1;

    const wings = WINGS.map((w, i) => {
      const n = people[i] ?? 0, sun = w.walls.reduce((s, x) => s + x.area * onWall(x.azimuth), 0);
      const down = done.has('blinds') || sun / w.area > 60; // both buildings: blinds that come down in strong sun
      const air = usualAir * (0.7 * w.area + 7 * n); // l/s
      const lamps = n > 0 ? light * 5 * w.area : 0;
      const before = temperature[i] ?? START;
      return {
        down, air,
        toOutside: w.walls.reduce((s, x) => s + x.area, 0) * 0.7 + 0.1 * w.area * 2.8 * 0.33,
        gains: sun * 0.6 * 0.4 * (down ? 0.25 : 1) + lamps + (60 + 75) * n + 2 * w.area,
        power: lamps + 60 * n + 2 * w.area + Math.min(air, 0.7 * w.area + 7 * n) * 1.5, // an open window needs no fan
        wants: Math.min(1, Math.max(0, before - COOLING.above)) * COOLING.power * w.area,
      };
    });
    const cooled = shareOut(wings.map((w) => w.wants), coolingLeft(breaksAt !== null && minute >= breaksAt));

    const inside = people.reduce((s, n) => s + n, 0), hot = tooHot(temperature, people);
    moments.push({ minute, outside, rooms: [...temperature], people, inside, hot, blinds: wings.map((w) => w.down), air: usualAir, light });
    if (minute === TO) break;
    hours += (hot * STEP) / 60;
    wings.forEach((w, i) => {
      const area = WINGS[i]?.area ?? 0, byAir = w.air * 1.2, all = w.toOutside + byAir, cooling = cooled[i] ?? 0;
      const balance = (w.toOutside * outside + byAir * Math.max(outside, 18) + w.gains - cooling) / all;
      temperature[i] = balance + ((temperature[i] ?? START) - balance) * Math.exp((-all * STEP) / 60 / (STORES * area));
      wh += ((w.power + cooling / COOLING.perKwh) * STEP) / 60;
    });
  }
  const back = temperature.reduce((s, t, i) => s + (Math.max(0, t - START) * STORES * (WINGS[i]?.area ?? 0)) / COOLING.perKwh, 0);
  return { moments, hours, kwh: (wh + back) / 1000 };
}
