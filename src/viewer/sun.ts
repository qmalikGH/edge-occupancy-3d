/**
 * Where the sun is over the building for a date and local time, and what that means for the light.
 * Solar position: the low-precision formulas of the Astronomical Almanac (error well below 1°), enough for
 * shadows and the day–night cycle. Pure functions, no three.js.
 */

/** The building, from the registered footprint origin (RD New 119201.693 / 483376.477). */
export const SITE = { lat: 52.3372, lon: 4.862, timeZone: 'Europe/Amsterdam' };

const RAD = Math.PI / 180;

const offsets = new Map<string, number>();

/** Minutes to add to UTC to get local time on that date (60 in winter, 120 in summer for Amsterdam). Asked once per date: it is slow. */
export function utcOffsetMinutes(isoDate: string, timeZone = SITE.timeZone): number {
  const key = `${isoDate} ${timeZone}`;
  let offset = offsets.get(key);
  if (offset === undefined) offsets.set(key, offset = offsetAtNoon(isoDate, timeZone));
  return offset;
}

function offsetAtNoon(isoDate: string, timeZone: string): number {
  const noon = new Date(`${isoDate}T12:00:00Z`);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(noon);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get('hour') * 60 + get('minute') - 12 * 60;
}

export interface SunPosition {
  /** Degrees above the horizon (negative: below). */
  elevation: number;
  /** Degrees from north, clockwise (90 = east, 180 = south). */
  azimuth: number;
}

export function sunPosition(isoDate: string, localMinutes: number, site = SITE): SunPosition {
  const utcMs = Date.parse(`${isoDate}T00:00:00Z`) + (localMinutes - utcOffsetMinutes(isoDate, site.timeZone)) * 60_000;
  const n = utcMs / 86_400_000 + 2440587.5 - 2451545.0; // days since J2000.0
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * RAD;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD; // ecliptic longitude
  const eps = (23.439 - 0.0000004 * n) * RAD;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24; // hours
  const hourAngle = (gmst * 15 + site.lon) * RAD - ra;
  const lat = site.lat * RAD;
  const elevation = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle));
  const azimuth = Math.atan2(-Math.sin(hourAngle), Math.tan(dec) * Math.cos(lat) - Math.sin(lat) * Math.cos(hourAngle));
  return { elevation: elevation / RAD, azimuth: ((azimuth / RAD) % 360 + 360) % 360 };
}

export interface Daylight {
  /** Direction towards the sun in the model frame (x east, y north, z up), unit length. */
  dir: [number, number, number];
  /** 0 when the sun is down, 1 in full daylight. */
  sun: number;
  /** 0 for white midday light, 1 for warm light near the horizon. */
  warmth: number;
  /** 0 by day, 1 at night (after civil twilight). */
  night: number;
}

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export function daylight(sun: SunPosition): Daylight {
  // Keep the light coming from slightly above the horizon so shadows stay readable at dawn and dusk.
  const el = Math.max(sun.elevation, 4) * RAD;
  const az = sun.azimuth * RAD;
  return {
    dir: [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)],
    sun: smoothstep(-1, 10, sun.elevation),
    warmth: 1 - smoothstep(3, 25, sun.elevation),
    night: smoothstep(4, -8, sun.elevation),
  };
}
