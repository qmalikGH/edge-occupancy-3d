/**
 * The calculation behind the scene: a hot day on which two of five cooling units stop, with and without a manager who
 * reacts. One temperature per wing in five-minute steps, one cooling machine for the whole building. All numbers:
 * tools/assumptions.ts › SCENE. What acts is a written procedure, not an AI.
 */
import { ASSUMPTIONS, SCENE as A } from '../../tools/assumptions.ts';
import { sunOnWalls } from '../data/weather.ts';
import day_ from './day.json';

/** What the manager can do. "windows" is the wrong idea: more air from outside. */
export type Decision = 'blinds' | 'air' | 'light' | 'windows';
export type Procedure = readonly { after: number; what: Decision }[];
/** Minutes after the failure at which the manager acts, one thing at a time. */
export const REACTS: Procedure = [{ after: 5, what: 'blinds' }, { after: 15, what: 'air' }, { after: 25, what: 'light' }];
export const WRONG: Procedure = [{ after: 5, what: 'windows' }];

export const { wings: WINGS, desks: DESKS, date: DATE } = day_;
export const { from: FROM, to: TO, step: STEP, tooHot: TOO_HOT, units: UNITS } = A;
const AREA = WINGS.reduce((s, w) => s + w.area, 0);

/** Exactly 26° is still fine. Rooms, figures, counter and hours all ask this one function. */
export const isTooHot = (celsius: number) => celsius > TOO_HOT;

/** People in wings above 26°. */
export const tooHot = (rooms: readonly number[], people: readonly number[]) =>
  people.reduce((s, n, i) => s + (isTooHot(rooms[i] ?? 0) ? n : 0), 0);

/** The people of one floor, and how many of them it is too hot for. */
export function onFloor(m: Pick<Moment, 'rooms' | 'people'>, level: number): { hot: number; inside: number } {
  const people = m.people.map((n, i) => (WINGS[i]?.floor === level ? n : 0));
  return { hot: tooHot(m.rooms, people), inside: people.reduce((s, n) => s + n, 0) };
}

/** W of cooling the whole building has. */
export const coolingLeft = (broken: boolean) => A.cooling.building * AREA * (broken ? UNITS.left / UNITS.all : 1);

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
  people: readonly number[];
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
  /** Hours above 26° at a desk until the scene ends, all people added up. */
  hours: number;
  kwh: number;
}

/** The day until 16:00. `breaksAt`: the minute the cooling units stop; null: never. */
export function day(breaksAt: number | null, manager: Procedure = []): Day {
  const temperature = WINGS.map(() => A.start);
  const moments: Moment[] = [];
  let hours = 0, wh = 0;
  for (let minute = FROM; minute <= TO; minute += STEP) {
    const people = day_.people[Math.min(day_.people.length - 1, Math.floor(minute / ASSUMPTIONS.slots.minutes))] ?? [];
    const outside = A.weather.mean + A.weather.swing * Math.cos(((minute - 16 * 60) / 1440) * 2 * Math.PI);
    const onWall = sunOnWalls(A.weather, DATE, minute);
    const done = new Set(breaksAt === null ? [] : manager.filter((d) => minute >= breaksAt + d.after).map((d) => d.what));
    const light = done.has('light') ? A.decisions.light : 1;
    const usualAir = done.has('windows') ? A.decisions.windows : done.has('air') ? A.decisions.air : 1;

    const wings = WINGS.map((w, i) => {
      const n = people[i] ?? 0, sun = w.walls.reduce((s, x) => s + x.area * onWall(x.azimuth), 0);
      const down = done.has('blinds') || sun / w.area > A.sun.blindsAbove; // both buildings: blinds that come down in strong sun
      const usual = A.air.perArea * w.area + A.air.perPerson * n; // l/s
      const lamps = n > 0 ? light * A.light * w.area : 0;
      return {
        down, air: usualAir * usual,
        toOutside: w.walls.reduce((s, x) => s + x.area, 0) * A.walls + A.leaks * w.area * A.height * 0.33,
        gains: sun * A.sun.window * A.sun.through * (down ? A.sun.blind : 1) + lamps + (A.device + A.person) * n + A.alwaysOn * w.area,
        power: lamps + A.device * n + A.alwaysOn * w.area + Math.min(1, usualAir) * usual * A.air.fan, // an open window needs no fan
        wants: Math.min(1, Math.max(0, (temperature[i] ?? A.start) - A.cooling.above)) * A.cooling.wing * w.area,
      };
    });
    const cooled = shareOut(wings.map((w) => w.wants), coolingLeft(breaksAt !== null && minute >= breaksAt));

    const inside = people.reduce((s, n) => s + n, 0), hot = tooHot(temperature, people);
    moments.push({ minute, outside, rooms: [...temperature], people, inside, hot, blinds: wings.map((w) => w.down), air: usualAir, light });
    if (minute === TO) break;
    hours += (hot * STEP) / 60;
    wings.forEach((w, i) => {
      const area = WINGS[i]?.area ?? 0, byAir = w.air * 1.2, all = w.toOutside + byAir, cooling = cooled[i] ?? 0;
      const balance = (w.toOutside * outside + byAir * Math.max(outside, A.air.incoming) + w.gains - cooling) / all;
      temperature[i] = balance + ((temperature[i] ?? A.start) - balance) * Math.exp((-all * STEP) / 60 / (A.stores * area));
      wh += ((w.power + cooling / A.cooling.perKwh) * STEP) / 60;
    });
  }
  const back = temperature.reduce((s, t, i) => s + (Math.max(0, t - A.start) * A.stores * (WINGS[i]?.area ?? 0)) / A.cooling.perKwh, 0);
  return { moments, hours, kwh: (wh + back) / 1000 };
}

/** The moment of the calculation that is shown at a minute: rooms, figures, counter and hours all follow these steps. */
export const momentAt = (d: Day, minute: number): Moment =>
  d.moments[Math.min(d.moments.length - 1, Math.max(0, Math.floor((minute - FROM) / STEP)))] as Moment;

/** Mean temperature where people are. */
export const mean = (m: Moment) => (m.inside ? m.rooms.reduce((s, t, i) => s + t * (m.people[i] ?? 0), 0) / m.inside : A.start);
/** The same, gliding between two steps (only the thermometer does that). */
export function averageAt(d: Day, minute: number): number {
  const a = momentAt(d, minute), b = momentAt(d, a.minute + STEP);
  return mean(a) + (mean(b) - mean(a)) * Math.min(1, (minute - a.minute) / STEP);
}
