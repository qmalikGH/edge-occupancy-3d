import { describe, expect, it } from 'vitest';
import { coolingLeft, day, REACTS, shareOut, TOO_HOT, tooHot, WINGS, WRONG } from './model';

const H = 60;
const figures = (hour: number, manager?: typeof REACTS) => {
  const d = day(hour * H, manager);
  return [Math.round(d.hours), Math.round(d.kwh)];
};

describe('a hot day on which two of five cooling units stop', () => {
  it.each([
    [10, [3358, 4455], [191, 3769], [3739, 4522]],
    [11, [2856, 4470], [261, 3898], [3337, 4538]],
    [12, [1838, 4492], [238, 4045], [2396, 4559]],
  ])('at %i:00: hours in the heat and kWh when nobody reacts, somebody reacts, and with the windows open', (hour, nobody, somebody, wrong) => {
    expect([figures(hour), figures(hour, REACTS), figures(hour, WRONG)]).toEqual([nobody, somebody, wrong]);
  });

  it('hurts nobody without the failure', () => {
    expect(day(null).hours).toBe(0);
    expect(day(null, REACTS)).toEqual(day(null)); // nothing to react to
  });

  it('gives both buildings the same people and weather, and the same morning', () => {
    const a = day(11 * H), b = day(11 * H, REACTS);
    const same = (d: typeof a) => d.moments.map((m) => [m.minute, m.outside, m.people]);
    expect(same(a)).toEqual(same(b));
    const before = (d: typeof a) => d.moments.filter((m) => m.minute < 11 * H);
    expect(before(a)).toEqual(before(b));
    expect(before(a)).toEqual(before(day(null)));
  });

  it('calls exactly the people in wings above 26° too hot', () => {
    for (const m of day(10 * H).moments) {
      expect(m.hot).toBe(m.people.reduce((s, n, i) => s + ((m.rooms[i] ?? 0) > TOO_HOT ? n : 0), 0));
      expect(m.hot).toBeLessThanOrEqual(m.inside);
    }
  });

  it('adds up the hours from what is shown', () => {
    const d = day(11 * H);
    expect(d.hours).toBeCloseTo(d.moments.slice(0, -1).reduce((s, m) => s + m.hot / 12, 0), 6);
  });

  it('counts 26° as fine and a little more as too hot', () => {
    expect(tooHot([26], [12])).toBe(0);
    expect(tooHot([26.1], [12])).toBe(12);
    expect(tooHot([25, 27, 28], [10, 20, 30])).toBe(50);
  });

  it('leaves three fifths of the cooling, shared in proportion to what each wing wants', () => {
    expect(coolingLeft(false)).toBeCloseTo(30768 * 28, 3);
    expect(coolingLeft(true)).toBeCloseTo(516_902.4, 3);
    const [a = 0, b = 0, c] = shareOut([300_000, 600_000, 0], coolingLeft(true));
    expect([a, b, c]).toEqual([expect.closeTo(172_300.8, 3), expect.closeTo(344_601.6, 3), 0]);
    expect(shareOut([100, 200], 1000)).toEqual([100, 200]);
  });

  it('shows no effect of a decision before it is made', () => {
    for (const manager of [REACTS, WRONG]) {
      const a = day(11 * H, manager), b = day(11 * H), first = manager[0]?.after ?? 0;
      const until = (d: typeof a) => d.moments.filter((m) => m.minute <= 11 * H + first).map((m) => m.rooms);
      expect(until(a)).toEqual(until(b));
    }
    const at = (d: ReturnType<typeof day>, minute: number) => d.moments.find((m) => m.minute === minute)?.rooms;
    expect(at(day(11 * H), 11 * H)).toEqual(at(day(null), 11 * H)); // and none of the failure itself
  });

  it('needs every one of the three decisions, at any time of the failure', () => {
    for (const hour of [10, 11, 12]) {
      const all = day(hour * H, REACTS).hours;
      for (const left of REACTS) expect(day(hour * H, REACTS.filter((d) => d !== left)).hours).toBeGreaterThan(all);
    }
  });

  it('moves blinds in the west, and only there, when the manager lowers them', () => {
    for (let minute = 10 * H; minute <= 12 * H; minute += 5) {
      const then = (d: ReturnType<typeof day>) => d.moments.find((m) => m.minute === minute + 5)?.blinds ?? [];
      const before = then(day(minute)), after = then(day(minute, REACTS));
      expect(after.every(Boolean)).toBe(true);
      expect(WINGS.filter((_, i) => !before[i]).map((w) => w.wing)).toEqual(WINGS.filter((w) => w.wing === 'W').map((w) => w.wing));
    }
  });

  it('keeps everybody at their desk, and ends with a picture that fits the result', () => {
    for (const hour of [10, 11, 12]) {
      const good = day(hour * H, REACTS).moments, bad = day(hour * H).moments;
      for (const m of good.filter((x) => x.minute >= 10 * H)) expect(m.inside).toBe(1120);
      expect(good.at(-1)?.minute).toBe(16 * H);
      expect(good.at(-1)?.hot).toBeLessThan(1120 / 4);
      expect(bad.at(-1)?.hot).toBe(1120);
    }
  });

  it('is warmer outside than in every wing when somebody says so', () => {
    const says = [[REACTS, 'air'], [WRONG, 'windows']] as const;
    for (let minute = 10 * H; minute <= 12 * H; minute += 5) {
      for (const [manager, what] of says) {
        const after = manager.find((d) => d.what === what)?.after ?? 0;
        const then = day(minute, manager).moments.find((m) => m.minute === minute + after);
        if (!then) throw new Error('no moment');
        expect(then.outside).toBeGreaterThan(Math.max(...then.rooms));
      }
    }
  });
});
