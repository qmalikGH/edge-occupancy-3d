import { describe, expect, it } from 'vitest';
import { clockText, countAt, curveOf, diaryOf, paceOfDay, paceOfPerson, valueAt } from './course.ts';
import { type Building, type DayFile, type DayPerson, liftAt, parseDay, type Whereabouts, whereIs } from './format.ts';

const H = 3600;
/** Comes at 8:00, desk on level 3 at 8:03, meeting on level 3 from 10:00, lunch in the canteen, lunch outside, home at 17:00. */
const person: DayPerson = {
  id: 'P1', team: 'T', desk: 'E03-W-T001',
  parts: [
    [1, 8 * H, 0, 0, 1], [2, 8 * H + 60, 0, 0], [1, 8 * H + 120, 3, 1, 1], [0, 8 * H + 180, 3, 5, 5, 0, 0, 0, 1],
    [1, 10 * H, 3, 1, -1], [0, 10 * H + 60, 3, 0, 0, 1, 1, 1, 1], [1, 11 * H, 3, 1, 1], [0, 11 * H + 60, 3, 5, 5, 0, 0, 0, 1],
    [1, 12 * H, 3, 1, -1], [2, 12 * H + 60, 0, 0], [0, 12 * H + 120, 0, 1, 1, 0, 2, -1, 0], [0, 12 * H + 180, 0, 2, 2, 0, 2, -1, 1], [3, 12 * H + 1800, 0, 0, 3], [0, 12 * H + 1860, 3, 5, 5, 0, 0, 0, 1],
    [1, 17 * H, 3, 1, -1], [4, 17 * H + 60],
  ],
};
const day: DayFile = {
  synthetic: true, version: 1, date: '2026-05-19', places: ['E03-W-T001', 'E03-W-R01'], people: [person],
  ways: [[0, 0, 30, 40, 30, 90], [0, 0, 50, 50]],
  lifts: [{ core: 0, car: 0, rides: [[8 * H + 60, 0, 8 * H + 120, 3], [12 * H + 60, 3, 12 * H + 120, 0]] }],
};
const building: Building = { cars: [[10, 10]], stairs: [[12, 12]], feet: [[12, 15]], inCar: () => [0, 0] };
const at = (t: number): Whereabouts | null => {
  const out: Whereabouts = { x: 0, y: 0, level: 0, angle: 0, doing: 'desk', sits: false, walks: false, gone: 0, core: -1, lift: -1 };
  return whereIs(day, building, person, t, out) ? out : null;
};

describe('where somebody is', () => {
  it('is nowhere before they come and after they have gone', () => {
    expect(at(8 * H - 1)).toBeNull();
    expect(at(17 * H + 60)).toBeNull();
  });
  it('walks evenly along the corners of a way, forwards and backwards', () => {
    // 5 m to the corner, 5 m on: after half the time at the corner.
    expect(at(8 * H + 30)).toMatchObject({ x: 3, y: 4, level: 0, walks: true, doing: 'moving' });
    expect(at(8 * H + 15)?.x).toBeCloseTo(1.5);
    expect(at(10 * H + 15)?.x).toBeCloseTo(3.75);
  });
  it('rides with the lift and climbs the stairs', () => {
    expect(at(8 * H + 90)).toMatchObject({ x: 10, y: 10, level: 1.5, lift: 0 });
    expect(at(12 * H + 1830)?.level).toBeCloseTo(1.5);
    // The first step is taken from in front of the lifts.
    expect(at(12 * H + 1800)).toMatchObject({ x: 12, y: 15, level: 0 });
    expect(liftAt(day.lifts[0] as DayFile['lifts'][number], 9 * H)).toBe(3);
  });
  it('sits at the desk, in the meeting and in the canteen', () => {
    expect(at(9 * H)).toMatchObject({ doing: 'desk', sits: true, x: 5 });
    expect(at(10.5 * H)).toMatchObject({ doing: 'meeting', sits: true });
    expect(at(12 * H + 600)).toMatchObject({ doing: 'lunch', level: 0 });
  });
  it('reads only its own kind of file', () => {
    expect(parseDay(day)).toBe(day);
    for (const x of [null, {}, { ...day, version: 2 }, { ...day, synthetic: false }]) expect(() => parseDay(x)).toThrow('npm run generate');
  });
});

describe('the clock', () => {
  it('counts everybody once', () => {
    expect(countAt(day, 9 * H)).toEqual({ desk: 1, meeting: 0, lunch: 0, moving: 0, cleaning: 0 });
    expect(countAt(day, 8 * H + 30).moving).toBe(1);
    expect(Object.values(countAt(day, 20 * H)).reduce((a, b) => a + b)).toBe(0);
    const c = curveOf(day);
    expect(valueAt(c, c.inside, 9 * H)).toBe(1);
    expect(valueAt(c, c.inside, 22 * H)).toBe(0);
  });
  it('runs slower the more people are on the way', () => {
    expect(paceOfDay(0)).toBeGreaterThan(paceOfDay(10));
    expect(paceOfDay(10)).toBeGreaterThan(paceOfDay(40));
    expect(paceOfDay(400)).toBe(paceOfDay(45));
  });
  it('goes step by step with somebody who walks and quickly over the time at the desk', () => {
    expect(paceOfPerson(person, 8 * H + 30)).toBeLessThan(15);
    expect(paceOfPerson(person, 9 * H)).toBeGreaterThan(400);
    expect(paceOfPerson(person, 10 * H - 5)).toBeLessThan(15);
  });
  it('never jumps over the moment somebody gets up, at sixty pictures a second', () => {
    let t = 8 * H + 200;
    while (t < 10 * H) t += paceOfPerson(person, t) / 60;
    expect(t).toBeLessThan(10 * H + 2);
  });
  it('writes a day down', () => {
    expect(diaryOf(person).map((e) => `${clockText(e.at)} ${e.what} ${e.where}`.trim())).toEqual([
      '08:00 Arrives', '08:03 At the desk level 3', '10:00 Meeting level 3', '11:00 Back at the desk level 3', '12:00 Lunch canteen', '12:30 Back at the desk level 3', '17:00 Goes home',
    ]);
  });
});
