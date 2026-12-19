/**
 * The invented weather of the simulated period (roadmap step 9): one mean temperature, cloud cover and swing per calendar
 * day, from the fixed seed with random streams of its own, so it changes no occupancy value. The sun's position is the real
 * one for the date (src/viewer/sun.ts); how strong it is, is a simple formula. All numbers: tools/assumptions.ts › climate.
 *
 * Imports with values use `.ts` extensions, so tools/ can run this file directly in Node.
 */
import { ASSUMPTIONS, type Assumptions } from '../../tools/assumptions.ts';
import { normal, stream } from '../../tools/random.ts';
import { sunPosition } from '../viewer/sun.ts';

export type ClimateAssumptions = Assumptions['climate'];

export interface Weather {
  /** °C */
  mean: number;
  /** °C above and below the mean in the afternoon and at night. */
  swing: number;
  /** 0 dull … 1 clear sky. */
  clear: number;
}

const DAY_MS = 86_400_000;
const RAD = Math.PI / 180;

/** The weather of every calendar day from the first Monday to the last Friday, weekends and holidays included. */
export function createWeather(
  a: Pick<ClimateAssumptions, 'weather'> = ASSUMPTIONS.climate, seed = ASSUMPTIONS.seed, calendar: { firstMonday: string; weeks: number } = ASSUMPTIONS.calendar,
): Map<string, Weather> {
  const w = a.weather;
  const last = calendar.weeks * 7 - 3;
  const out = new Map<string, Weather>();
  let deviation = 0;
  for (let i = 0; i <= last; i++) {
    const date = new Date(Date.parse(`${calendar.firstMonday}T00:00:00Z`) + i * DAY_MS).toISOString().slice(0, 10);
    const rng = stream(seed, 'weather', date);
    deviation = w.carriedOver * deviation + Math.sqrt(1 - w.carriedOver ** 2) * w.spread * normal(rng);
    const clear = Math.min(1, Math.max(w.clear.min, w.clear.usual + (w.clear.warmDays * deviation) / w.spread + w.clear.spread * normal(rng)));
    out.set(date, {
      mean: w.mean.first + ((w.mean.last - w.mean.first) * i) / last + deviation,
      swing: w.swing * (w.swingByClear[0] + w.swingByClear[1] * clear),
      clear,
    });
  }
  return out;
}

/** Temperature outside at a minute of the day, °C. */
export function outsideAt(weather: Weather, minute: number, a: Pick<ClimateAssumptions, 'weather'> = ASSUMPTIONS.climate): number {
  return weather.mean + weather.swing * Math.cos(((minute - a.weather.warmestAt) / 1440) * 2 * Math.PI);
}

/**
 * Sun on a vertical wall facing `azimuth` (degrees from north, clockwise), W/m²: the direct sun at its angle, half of the
 * light from the sky and a share of what the ground reflects. Nothing while the sun is down.
 */
export function sunOnWalls(
  weather: Weather, date: string, minute: number, a: Pick<ClimateAssumptions, 'sun'> = ASSUMPTIONS.climate,
): (azimuth: number) => number {
  const { elevation, azimuth: from } = sunPosition(date, minute);
  if (elevation <= 0) return () => 0;
  const sin = Math.sin(elevation * RAD), cos = Math.cos(elevation * RAD);
  const beam = a.sun.beam * Math.exp(-a.sun.haze / sin) * weather.clear;
  const sky = a.sun.sky * Math.sqrt(sin) * (a.sun.dull - (a.sun.dull - 1) * weather.clear);
  const around = sky / 2 + a.sun.ground * (beam * sin + sky);
  return (azimuth) => beam * Math.max(0, cos * Math.cos((from - azimuth) * RAD)) + around;
}
