import { describe, expect, it } from 'vitest';
import { better, dayByDay, spread, sumFigures, type Totals, verdict } from './allDays';

const t = (withoutDesk: number, openFloorHours: number, moved: number): Totals => ({ withoutDesk, openFloorHours, moved });

describe('all open days together', () => {
  it('adds up the days', () => {
    expect(sumFigures([t(1, 100, 10), t(0, 50.5, 3)])).toEqual(t(1, 150.5, 13));
    expect(sumFigures([])).toEqual(t(0, 0, 0));
  });

  it('shows a spread only where there is one', () => {
    expect(spread([3, 1, 2])).toEqual({ min: 1, max: 3 });
    expect(spread([2, 2])).toBeNull();
    expect(spread([])).toBeNull();
  });

  it('compares in the order of the goal: without a desk, floor hours, moves', () => {
    expect(better(t(0, 200, 900), t(1, 100, 0))).toEqual({ first: true, by: 'withoutDesk' });
    expect(better(t(0, 200, 0), t(0, 100, 900))).toEqual({ first: false, by: 'openFloorHours' });
    expect(better(t(0, 100, 5), t(0, 100, 6))).toEqual({ first: true, by: 'moved' });
    expect(better(t(0, 1, 2), t(0, 1, 2))).toBeNull();
  });

  it('says in how many recordings who did better, and what decided it', () => {
    const rule = t(0, 100, 50);
    expect(verdict(rule, [t(3, 90, 40), t(0, 110, 40), t(0, 90, 60)])).toEqual({ recordings: 3, ai: 1, rule: 2, by: ['withoutDesk', 'openFloorHours'] });
    expect(verdict(rule, [t(0, 90, 60), t(0, 95, 60)])).toEqual({ recordings: 2, ai: 2, rule: 0, by: ['openFloorHours'] });
    expect(verdict(rule, [t(0, 90, 60), t(1, 90, 60)])).toEqual({ recordings: 2, ai: 1, rule: 1, by: [] });
    expect(verdict(rule, [rule])).toEqual({ recordings: 1, ai: 0, rule: 0, by: [] });
  });

  it('counts who did better on single days, each recording against the rule on the same day', () => {
    const day = (rule: Totals) => ({ open: rule, rule });
    const file = { days: { a: day(t(0, 100, 50)), b: day(t(0, 200, 50)) } };
    const recorded = (...figures: Totals[]) => figures.map((f) => ({ figures: f }));
    // Day a: better by hours, worse by a desk, equal. Day b: better by hours, worse by hours. Day c: no figures of the rule.
    const days = { a: recorded(t(0, 90, 60), t(2, 80, 10), t(0, 100, 50)), b: recorded(t(0, 150, 60), t(0, 210, 10)), c: recorded(t(9, 1, 1)) };
    expect(dayByDay(file, days)).toEqual({ days: 5, ai: 2, rule: 2, ruleByDesk: 1 });
  });
});
