import { describe, expect, it } from 'vitest';
import { SCENE } from '../../tools/assumptions.ts';
import { AIR_LEVELS, bandsAt, spotsAt } from './air';
import { day, REACTS, WINGS, WRONG } from './model';

describe('the air from outside', () => {
  it('is drawn in as many bands as there is air: half, the usual amount, open windows', () => {
    const storeys = (amount: number) => bandsAt(amount).flatMap((there, i) => (there > 0 ? [[AIR_LEVELS[i], there]] : []));
    expect(storeys(SCENE.decisions.air)).toEqual([[4, 1], [8, 1], [12, 1]]);
    expect(storeys(1).map(([level]) => level).sort((a = 0, b = 0) => a - b)).toEqual([2, 4, 6, 8, 10, 12]);
    expect(storeys(SCENE.decisions.windows).length).toBe(9);
    expect([...storeys(1), ...storeys(1.5)].every(([, there]) => there === 1)).toBe(true);
    expect(new Set(AIR_LEVELS).size).toBe(9);
  });

  it('comes in at one, two or three of three places on a floor seen from close by', () => {
    expect([SCENE.decisions.air, 1, SCENE.decisions.windows].map((x) => spotsAt(x).filter((there) => there === 1).length)).toEqual([1, 2, 3]);
  });

  it('comes in on storeys that have both a west and an east wing', () => {
    for (const level of AIR_LEVELS) expect(WINGS.filter((w) => w.floor === level).map((w) => w.wing)).toEqual(expect.arrayContaining(['W', 'E']));
  });

  it('is warmer than every room while the scene runs, so calling it hot air coming in is right', () => {
    for (const breaksAt of [600, 660, 720]) {
      for (const manager of [[], REACTS, WRONG]) {
        for (const m of day(breaksAt, manager).moments.filter((x) => x.minute >= 600)) expect(m.outside).toBeGreaterThan(Math.max(...m.rooms));
      }
    }
  });
});
