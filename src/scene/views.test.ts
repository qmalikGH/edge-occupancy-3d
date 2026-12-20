import { describe, expect, it } from 'vitest';
import { facadeIsThere, simpleIsThere, storeyIsThere, type ViewState } from './views';

const levels = Array.from({ length: 13 }, (_, i) => i + 2);
const seen = (v: ViewState) => ({
  simple: levels.filter((l) => storeyIsThere(l, v) && simpleIsThere(l, v)),
  facades: levels.filter((l) => storeyIsThere(l, v) && facadeIsThere(l, v)),
});

describe('what is there in which view', () => {
  it('closed building: facades everywhere; open: rooms everywhere, no facade', () => {
    expect(seen({ floor: null, opened: 0, close: false })).toEqual({ simple: [], facades: levels });
    expect(seen({ floor: null, opened: 1, close: false })).toEqual({ simple: levels, facades: [] });
  });

  it.each(levels)('level %i looked at: a closed building below it, and never a storey without rooms and facade', (floor) => {
    const below = levels.filter((l) => l < floor);
    expect(seen({ floor, opened: 0, close: true })).toEqual({ simple: [], facades: below });
    expect(seen({ floor, opened: 0, close: false })).toEqual({ simple: [floor], facades: below }); // until its light is loaded
    for (const opened of [1, 0.6, 0.01, 0]) {
      for (const close of [true, false]) {
        const s = seen({ floor, opened, close });
        for (const l of below) expect(s.simple.includes(l) !== s.facades.includes(l)).toBe(true);
        expect(s.simple.includes(floor)).toBe(!close);
      }
    }
  });
});
