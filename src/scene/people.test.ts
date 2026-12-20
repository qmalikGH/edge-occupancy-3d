import { describe, expect, it } from 'vitest';
import { day, DESKS, onFloor, WINGS } from './model';
import { lookOfPerson, poseOf } from './people';

const level7 = DESKS.filter((id) => id.startsWith('E07-'));

describe('the people of a floor from close by', () => {
  it('are not all alike, and the same person at a desk in every version of the page', () => {
    expect(lookOfPerson('E07-W-T001')).toMatchObject({ shirt: expect.stringMatching(/^#/), cut: expect.stringMatching(/Short|Long|Bun/) });
    expect(level7.slice(0, 6).map((d) => lookOfPerson(d).cut)).toMatchInlineSnapshot(`
      [
        "Short",
        "Long",
        "Long",
        "Long",
        "Short",
        "Bun",
      ]
    `);
    for (const key of ['shirt', 'skin', 'hair', 'cut'] as const) expect(new Set(level7.map((d) => lookOfPerson(d)[key])).size).toBeGreaterThanOrEqual(3);
    const fans = level7.filter((d) => lookOfPerson(d).fans).length;
    expect(fans).toBeGreaterThan(98 * 0.5);
    expect(fans).toBeLessThan(98 * 0.8);
  });

  it('show by what they do whether it is too hot, also without movement', () => {
    for (const d of level7) {
      const look = lookOfPerson(d), calm = poseOf(look, 3, 0, true), hot = poseOf(look, 3, 1, true);
      expect(calm.fan).toBe(false);
      expect(Math.abs(calm.right.raise)).toBeLessThan(0.1); // hands on the keyboard
      expect(hot.fan).toBe(look.fans);
      expect(hot.lean).toBeGreaterThan(calm.lean + 0.04);
      expect(Math.abs(hot.right.raise - calm.right.raise)).toBeGreaterThan(0.3);
      expect(poseOf(look, 99, 0, true)).toEqual(calm);
    }
  });

  it('are counted per floor as in the calculation', () => {
    for (const m of day(600).moments.filter((x) => x.minute >= 600)) {
      const floors = [...new Set(WINGS.map((w) => w.floor))].map((l) => onFloor(m, l));
      expect(floors.reduce((s, f) => s + f.hot, 0)).toBe(m.hot);
      expect(onFloor(m, 7).inside).toBe(98);
    }
  });
});
