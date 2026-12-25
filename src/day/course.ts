/** The clock of the normal day: how fast it runs, what is worth looking at, who is doing what. Pure. */
import { DOING, type DayFile, type DayPerson, type Doing, fromOf, lastBegun, type Part } from './format.ts';

export const DAY = { from: 6 * 3600, to: 23 * 3600 };
/** Where the page begins: in the middle of the morning rush. */
export const START = 8 * 3600 + 22 * 60;

/** What the time line names. `at`: a little before most of it happens. */
export const MOMENTS = [
  { name: 'Arriving', at: 8 * 3600 + 22 * 60 },
  { name: 'Meetings', at: 10 * 3600 + 25 * 60 },
  { name: 'Lunch', at: 12 * 3600 + 5 * 60 },
  { name: 'Going home', at: 16 * 3600 + 55 * 60 },
  { name: 'Cleaning', at: 20 * 3600 },
] as const;

export type Counts = Record<Doing, number>;
const DESK = DOING.indexOf('desk'), CLEANING = DOING.indexOf('cleaning');

const doingOf = (person: DayPerson, p: Part | undefined): number => {
  if (!p || p[0] === 4) return -1;
  if (p[0] === 0) return p[6];
  return person.desk ? DOING.indexOf('moving') : CLEANING;
};

/** How many people are doing what at a time, in the whole building. */
export function countAt(day: DayFile, t: number): Counts {
  const n = DOING.map(() => 0);
  for (const w of day.people) {
    const d = doingOf(w, w.parts[lastBegun(w.parts, fromOf, t)]);
    if (d >= 0) n[d] = (n[d] as number) + 1;
  }
  return Object.fromEntries(DOING.map((d, i) => [d, n[i]])) as Counts;
}

export interface Curve { step: number; from: number; /** People in the building, without cleaners. */ inside: number[]; /** People on the way. */ moving: number[] }
/** The day in steps of some minutes, for the time line and the pace. */
export function curveOf(day: DayFile, step = 300): Curve {
  const inside: number[] = [], moving: number[] = [];
  for (let t = DAY.from; t <= DAY.to; t += step) {
    const c = countAt(day, t);
    inside.push(c.desk + c.meeting + c.lunch + c.moving);
    moving.push(c.moving + c.cleaning / 3);
  }
  return { step, from: DAY.from, inside, moving };
}
export function valueAt(c: Curve, list: readonly number[], t: number): number {
  const x = Math.max(0, Math.min(list.length - 1, (t - c.from) / c.step)), i = Math.min(list.length - 2, Math.floor(x)), a = list[i] ?? 0, b = list[i + 1] ?? a;
  return a + (b - a) * (x - i);
}

/** Seconds of the day per second: slow while many people move, so that one can follow them, quick while little happens. */
const SLOW = 24, QUICK = 150, MANY = 45;
export const paceOfDay = (moving: number): number => QUICK * (SLOW / QUICK) ** Math.min(1, moving / MANY);

/** Following one person: slow while they are on the way, and quickly over the time at the desk. */
const STEP_BY_STEP = 9, OVER = 700;
export function paceOfPerson(person: DayPerson, t: number): number {
  const i = lastBegun(person.parts, fromOf, t), p = person.parts[i], next = person.parts[i + 1];
  if (i < 0) return next && next[1] - t < 40 ? STEP_BY_STEP : OVER;
  if (!p || !next) return STEP_BY_STEP * 4;
  if (p[0] !== 0 && p[0] !== 4) return STEP_BY_STEP;
  // Sitting: a moment to look, then faster and faster, and slower again before they get up.
  const edge = Math.min(t - p[1], next[1] - t);
  return STEP_BY_STEP + (OVER - STEP_BY_STEP) * Math.min(1, Math.max(0, (edge - 15) / 900)) ** 0.7;
}

export interface Entry { at: number; what: string; where: string }
const minutesApart = 60;

/** A person's day in words: what one can jump to. */
export function diaryOf(person: DayPerson): Entry[] {
  const list: Entry[] = [], levelName = (l: number) => (l === 0 ? 'ground floor' : `level ${l}`);
  let sat = false, out = false;
  person.parts.forEach((p, i) => {
    /** When they set out for it. */
    let from = i;
    while (from > 0 && [1, 2, 3].includes((person.parts[from - 1] as Part)[0])) from--;
    const before = person.parts[from - 1], left = from < i ? (person.parts[from] as Part)[1] : p[1];
    if (i === 0) list.push({ at: p[1], what: 'Arrives', where: '' });
    if (p[0] === 0) {
      const what = DOING[p[6]];
      if (what === 'desk' && (!sat || out || (before && before[0] === 0 && before[6] !== DESK))) { list.push({ at: sat ? left : p[1], what: sat ? 'Back at the desk' : 'At the desk', where: levelName(p[2]) }); sat = true; out = false; }
      else if (what === 'meeting') list.push({ at: left, what: 'Meeting', where: levelName(p[2]) });
      else if (what === 'lunch' && p[8] === 1) list.push({ at: walkBegan(person.parts, i), what: 'Lunch', where: 'canteen' });
      else if (what === 'cleaning' && list.at(-1)?.where !== levelName(p[2])) list.push({ at: left, what: 'Cleans', where: levelName(p[2]) });
    }
    if (p[0] === 4) {
      out = true;
      const last = i === person.parts.length - 1;
      list.push({ at: walkBegan(person.parts, i), what: last ? 'Goes home' : 'Lunch', where: last ? '' : 'outside' });
    }
  });
  return list.filter((e, i) => i === 0 || e.at - (list[i - 1] as Entry).at > minutesApart || e.what !== (list[i - 1] as Entry).what);
}
/** When somebody left the last chair before part i. */
function walkBegan(parts: readonly Part[], i: number): number {
  let k = i;
  while (k > 0) {
    const b = parts[k - 1] as Part;
    if (b[0] === 4 || (b[0] === 0 && b[8] === 1)) break;
    k--;
  }
  return (parts[k] as Part)[1];
}

export const clockText = (t: number): string => `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;
