import { describe, expect, it } from 'vitest';
import { ASSUMPTIONS } from '../../tools/assumptions.ts';
import { createWeather, outsideAt, sunOnWalls } from './weather';

const weather = createWeather();
const days = [...weather];

describe('the invented weather', () => {
  it('covers every calendar day from 6 April to 29 May 2026 and is the same for the same seed', () => {
    expect(days).toHaveLength(54);
    expect([days[0]?.[0], days[53]?.[0]]).toEqual(['2026-04-06', '2026-05-29']);
    expect([...createWeather()]).toEqual(days);
    expect([...createWeather(ASSUMPTIONS.climate, 1)]).not.toEqual(days);
  });

  it('is an ordinary spring: afternoons between 8 and 26 °C, warmer at the end, no frost', () => {
    const highs = days.map(([, w]) => outsideAt(w, 16 * 60)), lows = days.map(([, w]) => outsideAt(w, 4 * 60));
    expect(Math.min(...highs)).toBeGreaterThan(8);
    expect(Math.max(...highs)).toBeLessThan(26);
    expect(Math.min(...lows)).toBeGreaterThan(0);
    const mean = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length;
    expect(mean(highs.slice(27))).toBeGreaterThan(mean(highs.slice(0, 27)) + 2);
  });

  it('is warmest at 16:00 and coldest at 04:00, with a bigger difference on clear days', () => {
    const clear = { mean: 12, swing: 4.5 * 1.3, clear: 1 };
    expect(outsideAt(clear, 16 * 60)).toBeCloseTo(17.85);
    expect(outsideAt(clear, 4 * 60)).toBeCloseTo(6.15);
    for (const [, w] of days) expect(w.swing).toBeCloseTo(4.5 * (0.5 + 0.8 * w.clear));
    expect(days.every(([, w]) => w.clear >= 0.1 && w.clear <= 1)).toBe(true);
  });
});

describe('the sun on a wall', () => {
  const clear = { mean: 12, swing: 5, clear: 1 }, dull = { ...clear, clear: 0.1 };
  const on = (w: typeof clear, minute: number, azimuth: number) => sunOnWalls(w, '2026-04-24', minute)(azimuth);

  it('is nothing at night', () => {
    for (const minute of [0, 4 * 60, 23 * 60]) for (const azimuth of [0, 90, 180, 270]) expect(on(clear, minute, azimuth)).toBe(0);
  });

  it('comes from the east in the morning, from the south at noon and from the west in the evening', () => {
    expect(on(clear, 9 * 60, 90)).toBeGreaterThan(on(clear, 9 * 60, 270) * 3);
    expect(on(clear, 13 * 60 + 40, 180)).toBeGreaterThan(on(clear, 13 * 60 + 40, 90) * 2);
    expect(on(clear, 18 * 60, 270)).toBeGreaterThan(on(clear, 18 * 60, 90) * 3);
  });

  it('has about the strength of a clear spring day in the Netherlands, and little of it under clouds', () => {
    const peak = (w: typeof clear, azimuth: number) => Math.max(...Array.from({ length: 48 }, (_, k) => on(w, k * 30 + 15, azimuth)));
    expect(peak(clear, 180)).toBeGreaterThan(650);
    expect(peak(clear, 180)).toBeLessThan(800);
    expect(peak(clear, 90)).toBeGreaterThan(700);
    expect(peak(clear, 90)).toBeLessThan(850);
    expect(peak(dull, 180)).toBeLessThan(peak(clear, 180) / 3);
  });
});
