import { describe, expect, it } from 'vitest';
import { facadeIsThere, simpleIsThere, storeyIsThere, type ViewState } from './views';

const levels = Array.from({ length: 13 }, (_, i) => i + 2);
const seen = (v: ViewState) => ({
  simple: levels.filter((l) => storeyIsThere(l, v) && simpleIsThere(l, v)),
  facades: levels.filter((l) => storeyIsThere(l, v) && facadeIsThere(l, v)),
});

describe('what is there in which view', () => {
  it('closed building: facades everywhere; open: rooms everywhere, no facade', () => {
    expect(seen({ floor: null, opened: 0, fine: false }).facades).toEqual(levels);
    expect(seen({ floor: null, opened: 1, fine: false })).toEqual({ simple: levels, facades: [] });
  });

  it('a simple floor: itself and the open ones below', () => {
    expect(seen({ floor: 5, opened: 1, fine: false })).toEqual({ simple: [2, 3, 4, 5], facades: [] });
  });

  it('the fine floor: a closed building below it, nothing simple, and never a storey without rooms and facade', () => {
    expect(seen({ floor: 7, opened: 0, fine: true })).toEqual({ simple: [], facades: [2, 3, 4, 5, 6] });
    for (const opened of [1, 0.6, 0.01, 0]) {
      const v = { floor: 7, opened, fine: true }, s = seen(v);
      for (const l of [2, 3, 4, 5, 6]) expect(s.simple.includes(l) || s.facades.includes(l)).toBe(true);
      expect(s.simple).not.toContain(7);
    }
  });

  it('level 7 stays simple until it is loaded', () => {
    expect(seen({ floor: 7, opened: 1, fine: false }).simple).toContain(7);
  });
});
