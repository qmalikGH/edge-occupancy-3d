/** The clock of the page: how fast the day runs, and what is worth looking at. Pure. */
import type { Run } from './track.ts';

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

/** Seconds of the day per second: slow while many people are on the way, quick while little happens. */
const SLOW = 26, QUICK = 150, MANY = 60;
export function paceOfDay(run: Run, t: number): number {
  let n = 0;
  for (let m = -2; m <= 2; m++) for (const k of ['stairs', 'lift'] as const) { const from = t + m * 60; for (let i = 0; i < run.per[k]; i += 2) n += run.at(k, from, i) + run.at(k, from, i + 1); }
  return QUICK * (SLOW / QUICK) ** Math.min(1, n / 5 / 3 / MANY);
}
/** Beside a machine: slow enough to see a lift stop, and a pump run on its broken bearing. */
export const PACE_OF = { lift: 4, pump: 60, unit: 60, boiler: 110 } as const;

export const clockText = (t: number): string => `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;
