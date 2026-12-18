import { describe, expect, it } from 'vitest';
import { answerText, dayByDayText, ownText, verdictText } from './format';

describe('ownText', () => {
  it('names the run and the visitor’s changes in time order', () => {
    expect(ownText({ base: 'rule', recording: 1, changes: [{ kind: 'reopened', floor: 11, minute: 660 }] })).toBe('fixed rule, then Level 11 reopened from 11:00');
    expect(ownText({ base: 'open', recording: 1, changes: [{ kind: 'closed', floor: 8, minute: 660 }, { kind: 'reopened', floor: 8, minute: 840 }] }))
      .toBe('all open, then Level 8 closed from 11:00, then Level 8 reopened from 14:00');
  });

  it('puts the same change to several floors at the same time together', () => {
    const changes = [
      { kind: 'kept open', floor: 14, minute: 360 }, { kind: 'reopened', floor: 13, minute: 660 }, { kind: 'reopened', floor: 11, minute: 660 },
    ] as const;
    expect(ownText({ base: 'rule', recording: 1, changes: [...changes] })).toBe('fixed rule, then Level 14 kept open from 06:00, then Levels 11 and 13 reopened from 11:00');
  });

  it('names the AI recording', () => {
    expect(ownText({ base: 'ai', recording: 3, changes: [{ kind: 'kept closed', floor: 4, minute: 600 }] })).toBe('AI recording 3, then Level 4 kept closed from 10:00');
  });
});

describe('answerText', () => {
  it('says what changed', () => {
    expect(answerText({ close: [11, 13], open: [4] })).toBe('Closed Levels 11 and 13, reopened Level 4');
    expect(answerText({ close: [], open: [4] })).toBe('Reopened Level 4');
    expect(answerText({ close: [], open: [] })).toBe('No change');
    expect(answerText({ close: [], open: [], invalid: true })).toBe('No valid answer, nothing changed');
  });
});

describe('verdictText', () => {
  const t = (withoutDesk: number, openFloorHours: number, moved: number) => ({ withoutDesk, openFloorHours, moved });

  it('names the winner whoever it is, and the figures', () => {
    expect(verdictText(t(0, 3303, 12143), [t(6, 3350, 100), t(31, 3520, 200)]))
      .toBe('The fixed rule did better than the AI in 2 of 2 recordings, with fewer people without a desk. Without a desk: rule 0, AI 6 to 31. Open floor hours: rule 3,303, AI 3,350 to 3,520. Moved: rule 12,143, AI 100 to 200.');
    expect(verdictText(t(0, 3303, 1), [t(0, 3200, 1), t(0, 3400, 1), t(0, 3200, 1)])).toMatch(/^The AI did better than the fixed rule in 2 of 3 recordings, with fewer open floor hours\. Without a desk: rule 0, AI 0\./);
    expect(verdictText(t(0, 3303, 1), [t(0, 3200, 1), t(0, 3400, 1)])).toMatch(/^Neither the AI nor the fixed rule did better more often\./);
  });

  it('names every figure that decided', () => {
    expect(verdictText(t(0, 100, 1), [t(3, 90, 1), t(0, 110, 1), t(0, 100, 2)])).toMatch(/^The fixed rule did better than the AI in 3 of 3 recordings, with fewer people without a desk, fewer open floor hours or fewer moves\./);
  });
});

describe('dayByDayText', () => {
  it('says on how many single days who did better', () => {
    expect(dayByDayText({ days: 180, ai: 103, rule: 77, ruleByDesk: 33 }))
      .toBe('Day by day: the AI did better on 103 of 180 recorded days, the rule on 77. On 33 of those 77, the AI left more people without a desk.');
    expect(dayByDayText({ days: 10, ai: 4, rule: 4, ruleByDesk: 0 })).toBe('Day by day: the AI did better on 4 of 10 recorded days, the rule on 4; 2 were equal.');
  });
});
