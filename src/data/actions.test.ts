import { describe, expect, it } from 'vitest';
import { closureAt, closuresOf, type FloorAction, normalizeActions, toggleAction } from './actions';

const office = (floor: number) => floor >= 2 && floor <= 14;
const close = (floor: number, minute: number): FloorAction => ({ kind: 'close', floor, minute });
const open = (floor: number, minute: number): FloorAction => ({ kind: 'open', floor, minute });

describe('normalizeActions', () => {
  it('sorts by time and keeps the given order for equal minutes', () => {
    expect(normalizeActions([close(9, 700), close(8, 660), close(3, 660)], office)).toEqual([close(8, 660), close(3, 660), close(9, 700)]);
  });

  it('drops what changes nothing or is not allowed', () => {
    expect(normalizeActions([
      close(1, 600), // level 1 is not an office floor
      close(0, 600),
      open(8, 500), // already open
      close(8, 660),
      close(8, 700), // already closed
      close(9, 1440), // outside the day
      close(9, 10.5),
      open(8, 840),
    ], office)).toEqual([close(8, 660), open(8, 840)]);
  });

  it('drops opposite actions on the same floor at the same minute', () => {
    expect(normalizeActions([close(8, 660), open(8, 660)], office)).toEqual([]);
    expect(normalizeActions([close(8, 600), open(8, 660), close(8, 660)], office)).toEqual([close(8, 600)]);
    expect(normalizeActions([close(8, 660), open(8, 660), close(8, 660)], office)).toEqual([close(8, 660)]);
  });
});

describe('closures', () => {
  it('turns actions into closed intervals per floor', () => {
    const c = closuresOf(normalizeActions([close(8, 660), close(3, 600), open(8, 840), close(8, 900)], office));
    expect(c).toEqual([
      { floor: 3, from: 600, to: 1440 },
      { floor: 8, from: 660, to: 840 },
      { floor: 8, from: 900, to: 1440 },
    ]);
    expect(closureAt(c, 8, 659)).toBeUndefined();
    expect(closureAt(c, 8, 660)).toEqual({ floor: 8, from: 660, to: 840 });
    expect(closureAt(c, 8, 840)).toBeUndefined();
    expect(closureAt(c, 8, 1439)?.from).toBe(900);
    expect(closureAt(undefined, 8, 700)).toBeUndefined();
  });
});

describe('toggleAction', () => {
  it('adds an action, or takes back the opposite one at the same minute', () => {
    expect(toggleAction([], close(8, 660))).toEqual([close(8, 660)]);
    expect(toggleAction([close(8, 660)], open(8, 840))).toEqual([close(8, 660), open(8, 840)]);
    expect(toggleAction([close(8, 660)], open(8, 660))).toEqual([]);
    expect(toggleAction([close(8, 660), open(8, 840)], close(8, 840))).toEqual([close(8, 660)]);
    expect(toggleAction([close(9, 660)], open(8, 660))).toEqual([close(9, 660), open(8, 660)]);
  });
});
