/**
 * When people are at their desk during a working day. Shared by the calibration (which fits the numbers
 * to the reference building) and the simulation (which draws each person's day from them).
 * All times are minutes after midnight.
 */
import { normalCdf } from './random.ts';

export interface DayPattern {
  /** Arrival time of the whole workforce: mean and spread (standard deviation). */
  arrival: { mean: number; sd: number };
  /** Departure time of people who stay the normal day. */
  departure: { mean: number; sd: number };
  /** Some people leave around midday or early afternoon (appointments, half days). */
  earlyLeave: { share: number; mean: number; sd: number };
  /** Share of people who leave their desk for lunch, when (mean start) and for how long. */
  lunch: { share: number; mean: number; sd: number; minMinutes: number; maxMinutes: number };
}

const cdf = (t: number, mean: number, sd: number) => normalCdf((t - mean) / sd);

/** Probability that a person is at their desk at minute t (closed form, used for fitting). */
export function presenceAt(p: DayPattern, t: number): number {
  const arrived = cdf(t, p.arrival.mean, p.arrival.sd);
  const stillThere =
    (1 - p.earlyLeave.share) * (1 - cdf(t, p.departure.mean, p.departure.sd)) +
    p.earlyLeave.share * (1 - cdf(t, p.earlyLeave.mean, p.earlyLeave.sd));
  // Lunch: start ~ Normal(mean, sd), length uniform in [min, max]. Average over a few lengths.
  let atLunch = 0;
  const lengths = [0, 1, 2, 3].map((i) => p.lunch.minMinutes + ((p.lunch.maxMinutes - p.lunch.minMinutes) * i) / 3);
  for (const len of lengths) atLunch += cdf(t, p.lunch.mean, p.lunch.sd) - cdf(t - len, p.lunch.mean, p.lunch.sd);
  atLunch /= lengths.length;
  return arrived * stillThere * (1 - p.lunch.share * atLunch);
}

/** Expected share present per slot (average over the minutes of the slot), scaled so the highest slot is 1. */
export function presenceCurve(p: DayPattern, slotStarts: number[], slotMinutes: number): number[] {
  const raw = slotStarts.map((s) => {
    let sum = 0;
    for (let m = 0; m < slotMinutes; m += 5) sum += presenceAt(p, s + m + 2.5);
    return sum / (slotMinutes / 5);
  });
  const max = Math.max(...raw);
  return raw.map((v) => (max > 0 ? v / max : 0));
}

export function hhmm(minutes: number): string {
  const m = Math.round(minutes);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
