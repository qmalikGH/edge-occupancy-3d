import { describe, expect, it } from 'vitest';
import { daylight, sunPosition, utcOffsetMinutes } from './sun';

/** First minute of the day at which the sun's upper edge is above the horizon (refraction included). */
function sunrise(date: string): number {
  for (let m = 0; m < 24 * 60; m++) if (sunPosition(date, m).elevation > -0.833) return m;
  return NaN;
}
function sunset(date: string): number {
  for (let m = 24 * 60 - 1; m >= 0; m--) if (sunPosition(date, m).elevation > -0.833) return m + 1;
  return NaN;
}
const at = (h: number, m: number) => h * 60 + m;

describe('sun over Amsterdam', () => {
  it('uses summer time in April and May', () => {
    expect(utcOffsetMinutes('2026-04-07')).toBe(120);
    expect(utcOffsetMinutes('2026-01-15')).toBe(60);
  });

  // Published times for Amsterdam (CEST): 6 April 07:04 / 20:21, 1 May 06:13 / 21:01.
  it.each([
    ['2026-04-06', at(7, 4), at(20, 21)],
    ['2026-05-01', at(6, 13), at(21, 1)],
  ])('rises and sets at the right time on %s', (date, rise, set) => {
    expect(Math.abs(sunrise(date) - rise)).toBeLessThanOrEqual(6);
    expect(Math.abs(sunset(date) - set)).toBeLessThanOrEqual(6);
  });

  it('stands in the south at about 13:40 summer time, about 53° high on 1 May', () => {
    let best = { m: 0, el: -90 };
    for (let m = at(12, 0); m < at(15, 0); m++) {
      const el = sunPosition('2026-05-01', m).elevation;
      if (el > best.el) best = { m, el };
    }
    expect(Math.abs(best.m - at(13, 37))).toBeLessThanOrEqual(5);
    expect(best.el).toBeGreaterThan(52);
    expect(best.el).toBeLessThan(54);
    expect(Math.abs(sunPosition('2026-05-01', best.m).azimuth - 180)).toBeLessThan(2);
  });

  it('comes from the east in the morning and the west in the evening', () => {
    expect(sunPosition('2026-05-01', at(8, 0)).azimuth).toBeGreaterThan(70);
    expect(sunPosition('2026-05-01', at(8, 0)).azimuth).toBeLessThan(110);
    expect(sunPosition('2026-05-01', at(19, 0)).azimuth).toBeGreaterThan(260);
  });
});

describe('daylight', () => {
  it('is full day at noon and night after dusk', () => {
    const noon = daylight(sunPosition('2026-05-01', at(13, 40)));
    expect(noon.night).toBe(0);
    expect(noon.sun).toBe(1);
    expect(noon.dir[1]).toBeLessThan(0); // light comes from the south
    const midnight = daylight(sunPosition('2026-05-01', 0));
    expect(midnight.night).toBe(1);
    expect(midnight.sun).toBe(0);
  });

  it('turns warm and then dark around sunset', () => {
    const evening = daylight(sunPosition('2026-05-01', at(20, 30)));
    expect(evening.warmth).toBeGreaterThan(0.8);
    expect(evening.night).toBe(0);
    const dusk = daylight(sunPosition('2026-05-01', at(21, 15))); // just after sunset
    expect(dusk.night).toBeGreaterThan(0);
    expect(dusk.night).toBeLessThan(1);
  });
});
