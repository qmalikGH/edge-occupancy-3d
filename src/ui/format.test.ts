import { describe, expect, it } from 'vitest';
import { ownText } from './format';

describe('ownText', () => {
  it('names the run and the visitor’s changes in time order', () => {
    expect(ownText({ base: 'rule', changes: [{ kind: 'reopened', floor: 11, minute: 660 }] })).toBe('fixed rule, then Level 11 reopened from 11:00');
    expect(ownText({ base: 'open', changes: [{ kind: 'closed', floor: 8, minute: 660 }, { kind: 'reopened', floor: 8, minute: 840 }] }))
      .toBe('all open, then Level 8 closed from 11:00, then Level 8 reopened from 14:00');
  });

  it('puts the same change to several floors at the same time together', () => {
    const changes = [
      { kind: 'kept open', floor: 14, minute: 360 }, { kind: 'reopened', floor: 13, minute: 660 }, { kind: 'reopened', floor: 11, minute: 660 },
    ] as const;
    expect(ownText({ base: 'rule', changes: [...changes] })).toBe('fixed rule, then Level 14 kept open, then Levels 11 and 13 reopened from 11:00');
  });
});
