/**
 * Derives the time-of-day pattern from an open dataset of a real office building and writes
 * tools/calibration.json. Only this small summary is kept in the repository, never the raw data.
 *
 * Source: LBNL Building 59, "A three-year building operational performance dataset for informing energy
 * efficiency", Hong, Luo, Blum, Wang (2022), https://doi.org/10.7941/D1N33Q – licence CC0 1.0.
 * Paper: Luo et al., Scientific Data 9, 156 (2022), https://doi.org/10.1038/s41597-022-01257-x – CC BY 4.0.
 *
 * Usage: download Building_59.zip, extract "Bldg59_clean data/occ.csv", then
 *   node tools/calibrate.ts <path/to/occ.csv> [tools/calibration.json]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { type DayPattern, hhmm, presenceCurve } from './daypattern.ts';

const SLOT_START = 7 * 60;
const SLOT_MINUTES = 30;
const SLOT_COUNT = 24; // 07:00 … 18:30
const slotStarts = Array.from({ length: SLOT_COUNT }, (_, i) => SLOT_START + i * SLOT_MINUTES);

const [input, output = 'tools/calibration.json'] = process.argv.slice(2);
if (!input) {
  console.error('Usage: node tools/calibrate.ts <path/to/occ.csv> [output.json]');
  process.exit(1);
}

// --- 1. Read the 1-minute counts (UTC timestamps) and regroup them by local day in Berkeley. -------------
const lines = readFileSync(input, 'utf8').trim().split(/\r?\n/);
const header = lines.shift();
if (header?.trim() !== 'date,occ_third_south,occ_fourth_south') throw new Error(`Unexpected header: ${header}`);

const local = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
});
const offsetCache = new Map<string, { date: string; weekday: string; hour: number }>();

interface Day { weekday: string; minutes: Float64Array; seen: number }
const days = new Map<string, Day>();
let first = '', last = '';

for (const line of lines) {
  const [stamp, a, b] = line.split(',');
  if (!stamp || a === undefined || b === undefined) continue;
  const hourKey = stamp.slice(0, 13);
  let info = offsetCache.get(hourKey);
  if (!info) {
    const parts = Object.fromEntries(local.formatToParts(new Date(`${hourKey}:00:00Z`)).map((p) => [p.type, p.value]));
    info = { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: parts.weekday ?? '', hour: Number(parts.hour) };
    offsetCache.set(hourKey, info);
  }
  const minute = info.hour * 60 + Number(stamp.slice(14, 16));
  let day = days.get(info.date);
  if (!day) {
    day = { weekday: info.weekday, minutes: new Float64Array(1440).fill(NaN), seen: 0 };
    days.set(info.date, day);
  }
  day.minutes[minute] = Number(a) + Number(b);
  day.seen++;
  if (!first) first = info.date;
  last = info.date;
}

// --- 2. Keep complete, ordinary weekdays. Holidays and shutdowns (very low days) are left out. ----------------
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / (xs.length || 1);
const slotMean = (d: Day, start: number, len: number) => {
  const xs: number[] = [];
  for (let m = start; m < start + len; m++) if (!Number.isNaN(d.minutes[m])) xs.push(d.minutes[m] as number);
  return mean(xs);
};
const coreMean = (d: Day) => slotMean(d, 9 * 60, 8 * 60); // 09:00–17:00

const weekdays = [...days.entries()].filter(([, d]) => WEEKDAYS.includes(d.weekday) && d.seen >= 1400);
const sorted = weekdays.map(([, d]) => coreMean(d)).sort((x, y) => x - y);
const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
const ordinary = weekdays.filter(([, d]) => coreMean(d) > 0.4 * median);
const excluded = weekdays.filter(([, d]) => coreMean(d) <= 0.4 * median).map(([date]) => date);

// --- 3. Average presence per half hour, scaled so the busiest half hour is 1. ------------------------------
const rawCurve = slotStarts.map((s) => mean(ordinary.map(([, d]) => slotMean(d, s, SLOT_MINUTES))));
const peak = Math.max(...rawCurve);
const curve = rawCurve.map((v) => v / peak);

const overall = mean(ordinary.map(([, d]) => coreMean(d)));
const weekdayRelative = Object.fromEntries(
  WEEKDAYS.map((w) => [w, round(mean(ordinary.filter(([, d]) => d.weekday === w).map(([, d]) => coreMean(d))) / overall, 2)]),
);

// --- 4. Fit the person-level day pattern to the curve (coordinate search, deterministic). ----------------
let p: DayPattern = {
  arrival: { mean: 8.75 * 60, sd: 45 },
  departure: { mean: 16.5 * 60, sd: 45 },
  earlyLeave: { share: 0.15, mean: 13.5 * 60, sd: 60 },
  lunch: { share: 0.4, mean: 12 * 60, sd: 20, minMinutes: 30, maxMinutes: 60 },
};
const error = (q: DayPattern) => presenceCurve(q, slotStarts, SLOT_MINUTES).reduce((s, v, i) => s + (v - (curve[i] ?? 0)) ** 2, 0);

type Knob = { get: (q: DayPattern) => number; set: (q: DayPattern, v: number) => DayPattern; min: number; max: number; step: number };
const knob = (path: [keyof DayPattern, string], min: number, max: number, step: number): Knob => ({
  get: (q) => (q[path[0]] as unknown as Record<string, number>)[path[1]] as number,
  set: (q, v) => ({ ...q, [path[0]]: { ...q[path[0]], [path[1]]: v } }),
  min, max, step,
});
const knobs: Knob[] = [
  knob(['arrival', 'mean'], 7 * 60, 10 * 60, 1),
  knob(['arrival', 'sd'], 15, 120, 1),
  knob(['departure', 'mean'], 15 * 60, 18 * 60, 1),
  knob(['departure', 'sd'], 15, 120, 1),
  knob(['earlyLeave', 'share'], 0, 0.4, 0.01),
  knob(['earlyLeave', 'mean'], 11 * 60, 15 * 60, 5),
  knob(['lunch', 'share'], 0, 0.9, 0.01),
  knob(['lunch', 'mean'], 11 * 60, 13.5 * 60, 1),
];
let best = error(p);
for (let round = 0; round < 12; round++) {
  for (const k of knobs) {
    for (let v = k.min; v <= k.max + 1e-9; v += k.step) {
      const q = k.set(p, v);
      const e = error(q);
      if (e < best - 1e-12) { best = e; p = q; }
    }
  }
}
const fitted = presenceCurve(p, slotStarts, SLOT_MINUTES);
const absErr = fitted.map((v, i) => Math.abs(v - (curve[i] ?? 0)));

function round(x: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}
const roundPattern = (q: DayPattern): DayPattern => ({
  arrival: { mean: Math.round(q.arrival.mean), sd: Math.round(q.arrival.sd) },
  departure: { mean: Math.round(q.departure.mean), sd: Math.round(q.departure.sd) },
  earlyLeave: { share: round(q.earlyLeave.share, 2), mean: Math.round(q.earlyLeave.mean), sd: Math.round(q.earlyLeave.sd) },
  lunch: { ...q.lunch, share: round(q.lunch.share, 2), mean: Math.round(q.lunch.mean) },
});

const result = {
  source: {
    dataset: 'LBNL Building 59 – A three-year building operational performance dataset for informing energy efficiency',
    doi: 'https://doi.org/10.7941/D1N33Q',
    licence: 'CC0 1.0',
    paper: 'Luo et al. (2022), Scientific Data 9, 156, https://doi.org/10.1038/s41597-022-01257-x (CC BY 4.0)',
    file: 'Bldg59_clean data/occ.csv – camera-based people counts, south wing of floors 3 and 4, 1-minute steps',
    period: `${first} to ${last} (local time, America/Los_Angeles)`,
  },
  method: [
    'Timestamps converted from UTC to local time; only complete weekdays used.',
    'Days whose 09:00–17:00 mean is below 40% of the median weekday are treated as holidays or shutdowns and left out.',
    'Presence averaged per half hour over the remaining weekdays and scaled so the busiest half hour is 1.',
    'A simple person-level day pattern (arrival, departure, early leavers, lunch away) is fitted to that curve by least squares.',
  ],
  weekdaysUsed: ordinary.length,
  weekdaysLeftOut: excluded,
  slots: slotStarts.map(hhmm),
  presence: curve.map((v) => round(v, 3)),
  /** Minutes after midnight. */
  dayPattern: roundPattern(p),
  dayPatternReadable: {
    arrival: `${hhmm(p.arrival.mean)} ± ${Math.round(p.arrival.sd)} min`,
    departure: `${hhmm(p.departure.mean)} ± ${Math.round(p.departure.sd)} min`,
    earlyLeave: `${Math.round(p.earlyLeave.share * 100)}% leave around ${hhmm(p.earlyLeave.mean)}`,
    lunch: `${Math.round(p.lunch.share * 100)}% away from about ${hhmm(p.lunch.mean)} for ${p.lunch.minMinutes}–${p.lunch.maxMinutes} min`,
  },
  fit: { meanAbsError: round(mean(absErr), 3), maxAbsError: round(Math.max(...absErr), 3) },
  /** For information only – not used by the generator (pre-pandemic five-day office week). */
  weekdayRelativeToAverage: weekdayRelative,
};

writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
console.log(`Wrote ${output}: ${ordinary.length} weekdays used, ${excluded.length} left out, fit mean error ${result.fit.meanAbsError}`);
console.log(result.dayPatternReadable);
