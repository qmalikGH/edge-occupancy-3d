import { describe, expect, it } from 'vitest';
import { against, BREAKS_AT, COURSE, Course, END, MEASURES, outcome, procedure, REST, toggle } from './choices';
import { day, type Decision, momentAt } from './model';

const set = (...m: Decision[]) => new Set<Decision>(m);
/** Every combination the switches allow. */
const ALL = MEASURES.reduce<ReadonlySet<Decision>[]>((sets, m) => [...sets, ...sets.map((s) => toggle(s, m))], [set()])
  .filter((s, i, list) => list.findIndex((t) => [...t].sort().join() === [...s].sort().join()) === i);
const hot = (on: ReadonlySet<Decision>, minute: number) => momentAt(outcome(on), minute).hot;
/** Seconds in small steps, as the page does it. */
const run = (course: Course, seconds: number) => { for (let t = 0; t < seconds - 1e-9; t += 0.05) course.advance(0.05); };

describe('the switches of the cooling failure', () => {
  it('never has less air and open windows at once, and switching twice undoes', () => {
    expect(toggle(set('air'), 'windows')).toEqual(set('windows'));
    expect(toggle(set('windows', 'light'), 'air')).toEqual(set('air', 'light'));
    expect(toggle(set('blinds', 'air'), 'air')).toEqual(set('blinds'));
    expect(ALL).toHaveLength(12);
  });

  it('makes everything that is on five minutes after the failure', () => {
    expect(procedure(set('light', 'blinds'))).toEqual([{ after: 5, what: 'blinds' }, { after: 5, what: 'light' }]);
  });

  it('shows the calculation of the model for every combination, in whatever order it was switched on', () => {
    for (const on of ALL) expect(outcome(on)).toEqual(day(BREAKS_AT, [...on].reverse().map((what) => ({ after: 5, what }))));
  });

  it('gives the figures of the spec: people too hot at 14:00 and 16:00, and time above 26° against nothing', () => {
    const rows = [set(), set('blinds'), set('light'), set('air'), set('blinds', 'air', 'light'), set('windows')]
      .map((s) => [hot(s, REST), hot(s, END), against(outcome(s), outcome(set()))]);
    expect(rows).toEqual([[1095, 1120, 0], [451, 1120, -37], [657, 1095, -29], [753, 1095, -25], [0, 235, -95], [1120, 1120, 11]]);
  });

  it('never gets worse by a good measure, and never better by opening the windows', () => {
    for (const on of ALL) {
      const before = outcome(on).hours;
      for (const m of ['blinds', 'air', 'light'] as const) if (!on.has(m) && !(m === 'air' && on.has('windows'))) expect(outcome(toggle(on, m)).hours).toBeLessThanOrEqual(before);
      if (!on.has('windows') && !on.has('air')) expect(outcome(toggle(on, 'windows')).hours).toBeGreaterThanOrEqual(before);
    }
  });
});

describe('the clock before anybody touches anything', () => {
  it('runs from 10:00 to 14:00 in a few seconds and rests there', () => {
    const c = new Course();
    expect([c.phase, c.minute]).toEqual(['intro', BREAKS_AT]);
    run(c, COURSE.settle + COURSE.intro / 2);
    expect(c.minute).toBeGreaterThan((BREAKS_AT + REST) / 2); // fast at first
    run(c, COURSE.intro / 2 + 0.1);
    expect([c.phase, c.minute, c.on.size]).toEqual(['rest', REST, 0]);
  });

  it('switches on what a manager would do, one after the other, when nobody does anything', () => {
    const c = new Course();
    run(c, COURSE.settle + COURSE.intro + COURSE.idle - 0.2);
    expect(c.on.size).toBe(0);
    run(c, 0.4);
    expect([c.phase, [...c.on], c.demonstrated]).toEqual(['demo', ['blinds'], true]);
    run(c, 2 * COURSE.between);
    expect([c.phase, [...c.on], c.demonstrated]).toEqual(['yours', ['blinds', 'air', 'light'], true]);
    run(c, 3 * COURSE.idle);
    expect(c.on.size).toBe(3);
  });

  it('stops at the first touch and keeps what is on', () => {
    const c = new Course();
    run(c, COURSE.settle + COURSE.intro + COURSE.idle + 0.2);
    c.touch();
    run(c, 10);
    expect([c.phase, [...c.on]]).toEqual(['yours', ['blinds']]);
    const early = new Course();
    run(early, COURSE.settle + COURSE.intro + 1);
    early.touch();
    run(early, 2 * COURSE.idle);
    expect(early.on.size).toBe(0);
  });

  it('shows nothing by itself either after a touch while the clock is still running, or before it has started', () => {
    for (const at of [0, COURSE.settle + 1]) {
      const c = new Course();
      run(c, at);
      c.touch();
      run(c, COURSE.settle + COURSE.intro + 3 * COURSE.idle);
      expect([c.minute, c.on.size]).toEqual([REST, 0]);
    }
  });

  it('can start at rest, and then still shows what a manager would do', () => {
    const c = new Course();
    c.skipIntro();
    expect([c.phase, c.minute]).toEqual(['rest', REST]);
    run(c, COURSE.idle + 0.2);
    expect([...c.on]).toEqual(['blinds']);
    c.skipIntro();
    expect(c.phase).toBe('demo');
  });

  it('jumps to 14:00 when somebody switches while it is still running', () => {
    const c = new Course();
    run(c, 1);
    c.switch('light');
    expect([c.phase, c.minute, [...c.on], c.demonstrated]).toEqual(['yours', REST, ['light'], false]);
  });

  it('runs the whole day again, also while something is switched', () => {
    const c = new Course();
    c.switch('blinds');
    c.replay();
    expect(c.minute).toBe(BREAKS_AT);
    run(c, COURSE.replay / 2);
    c.switch('light');
    expect([c.phase, c.playing]).toEqual(['replay', true]);
    run(c, COURSE.replay / 2 + 0.1);
    expect([c.phase, c.minute, [...c.on]]).toEqual(['yours', END, ['blinds', 'light']]);
    c.reset();
    c.seek(3000);
    expect([c.on.size, c.minute]).toEqual([0, END]);
  });

  it('moves nothing by itself for somebody who wants no movement', () => {
    const c = new Course(true);
    expect([c.phase, c.minute]).toEqual(['rest', REST]);
    run(c, 3 * COURSE.idle);
    expect(c.on.size).toBe(0);
    c.replay();
    expect([c.minute, c.playing]).toEqual([END, false]);
  });
});
