import { describe, expect, it } from 'vitest';
import { DISTURBANCE_IDS, disturbanceOn } from '../data/disturbances';
import { aiHeadline, aiReactions, answerText, comfortText, dayByDayText, degrees, disturbanceName, disturbanceText, energyText, mwh, ownText, reportText, savedText, verdictText } from './format';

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

describe('aiHeadline', () => {
  const t = (withoutDesk: number, openFloorHours: number, moved: number) => ({ withoutDesk, openFloorHours, moved });
  const run = (openFloorHours: number) => ({ figures: t(0, openFloorHours, 0) });
  /** Two days; on each the rule has 100 open floor hours. */
  const figures = Object.fromEntries(['2026-04-07', '2026-04-08'].map((date) => [date, { open: { ...t(0, 200, 0), fullest: null }, rule: { ...t(0, 100, 0), fullest: null } }]));
  const recorded = (...hours: number[]) => ({ '2026-04-07': hours.map(run), '2026-04-08': hours.map(run) });
  const start = 'An AI model ran this building for 2 simulated days, choosing which floors to open. ';

  it('counts the recordings over all days and says it whoever did better', () => {
    expect(aiHeadline(figures, recorded(110, 120, 90))).toBe(`${start}A simple fixed rule did better in 2 of 3 recordings.`);
    expect(aiHeadline(figures, recorded(90, 80, 120))).toBe(`${start}It did better than a simple fixed rule in 2 of 3 recordings.`);
    expect(aiHeadline(figures, recorded(90, 120))).toBe(`${start}Neither it nor a simple fixed rule did better more often.`);
  });

  it('is absent without recordings', () => {
    expect(aiHeadline(figures, {})).toBeNull();
  });
});

describe('dayByDayText', () => {
  it('says on how many single days who did better', () => {
    expect(dayByDayText({ days: 180, ai: 103, rule: 77, ruleByDesk: 33 }))
      .toBe('Day by day: the AI did better on 103 of 180 recorded days, the rule on 77. On 33 of those 77, the AI left more people without a desk.');
    expect(dayByDayText({ days: 10, ai: 4, rule: 4, ruleByDesk: 0 })).toBe('Day by day: the AI did better on 4 of 10 recorded days, the rule on 4; 2 were equal.');
  });
});

describe('what goes wrong, in words', () => {
  const on = (id: (typeof DISTURBANCE_IDS)[number]) => disturbanceOn(id, [{ level: 5, booked: 90 }, { level: 6, booked: 80 }]);

  it('names the entries of the list', () => {
    expect(DISTURBANCE_IDS.map(disturbanceName)).toEqual([
      'A floor fails at 11:00', 'A floor is out from 09:00 to 13:00', '150 more people from 09:00', 'Most people leave early from 14:00',
    ]);
  });

  it('says what happens on the day: which floor, when, how many', () => {
    expect(DISTURBANCE_IDS.map((id) => disturbanceText(on(id), 'Tue 21 Apr'))).toEqual([
      'Level 5, the floor with the most bookings on Tue 21 Apr, has no power from 11:00 until the end of the day. Nobody can reopen it.',
      'Level 5, the floor with the most bookings on Tue 21 Apr, has no power from 09:00 to 13:00. Nobody can reopen it before then.',
      'A neighbouring building is shut: 150 people without a booking arrive between 09:00 and 10:30. The building is told at 08:00.',
      'Storm warning at 14:00: 70% of the people go home between 14:00 and 15:30.',
    ]);
    expect(on('floor-out').reports.map(reportText)).toEqual(['Level 5 has no power', 'Level 5 has power again']);
  });

  it('says what the AI did about each report: at once, later or not at all', () => {
    const answer = (hour: number, close: number[] = [], open: number[] = []) => ({ minute: hour * 60, close, open, reason: '' });
    const { reports } = on('floor-out'); // 09:00 and 13:00
    expect(aiReactions(reports, [answer(8, [2]), answer(9, [], [11]), answer(12, [11]), answer(13), answer(14, [3], [5])])).toEqual([
      { minute: 540, text: 'Reopened Level 11' }, { minute: 780, text: 'No change, then at 14:00 closed Level 3, reopened Level 5' },
    ]);
    // Closing a floor in the afternoon is no reaction to a failure, but it is when people leave early.
    expect(aiReactions(reports, [answer(9), answer(11, [3]), answer(13), answer(16, [3])]).map((r) => r.text)).toEqual(['No change', 'No change']);
    expect(aiReactions(on('early-leave').reports, [answer(13, [2]), answer(14), answer(15, [3])])).toEqual([{ minute: 840, text: 'No change, then at 15:00 closed Level 3' }]);
    // A change after the next report belongs to that one.
    expect(aiReactions(reports, [answer(9), answer(10), answer(13, [], [5])]).map((r) => r.text)).toEqual(['No change', 'Reopened Level 5']);
  });
});

describe('electricity and temperature, in words', () => {
  it('says how much less than with all floors open, for one run or for the recordings', () => {
    expect(savedText([4451], 4811)).toBe('7% less');
    expect(savedText([4369, 4493, 4498, 4468, 4459], 4811)).toBe('7–9% less');
    expect(savedText([900, 900], 1000)).toBe('10% less');
    expect(savedText([1000], 1000)).toBe('the same');
    // Less than half a percent is still not the same: the numbers above the text differ.
    expect(savedText([4796], 4811)).toBe('under 1% less');
    expect(savedText([1001], 1000)).toBe('under 1% more');
    expect(savedText([999, 1001], 1000)).toBe('about the same');
    expect(savedText([1100], 1000)).toBe('10% more');
    expect(savedText([1100, 1200], 1000)).toBe('10–20% more');
    expect(savedText([1100, 800], 1000)).toBe('10% more to 20% less');
    expect(savedText([1000, 800], 1000)).toBe('0–20% less');
    expect(savedText([], 1000)).toBeNull();
    expect(savedText([5], 0)).toBeNull();
  });

  it('says who needed less over all days, and that it does not count', () => {
    const sum = { open: 162600, rule: 136983, ai: [135700, 135000, 135400, 135500, 135500] };
    expect(energyText(sum)).toBe('The AI needed less electricity than the rule in 5 of 5 recordings (135.0 to 135.7 against 137.0 MWh). Neither of them knew about energy, so it does not count here.');
    expect(energyText({ ...sum, rule: 135450 })).toMatch(/^The rule needed less electricity than the AI in 3 of 5 recordings/);
    expect(energyText({ ...sum, rule: 135450, ai: [1, 2, 200000, 200000] })).toMatch(/^Neither the AI nor the rule needed less electricity more often/);
    // Equal is nobody's advantage.
    expect(energyText({ open: 500, rule: 100, ai: [100, 100, 100, 100, 100] })).toMatch(/^Neither the AI nor the rule needed less electricity more often/);
    expect(energyText({ open: 500, rule: 100, ai: [100, 100, 100, 100, 101] })).toMatch(/^The rule needed less electricity than the AI in 1 of 5 recordings/);
    expect(mwh(4811)).toBe('4.8');
  });

  it('says whether it was too cold or too warm at the desks', () => {
    expect(comfortText({ cold: 0, warm: 0, deskHours: 5000 })).toBe('All day between 20° and 26° at the desks in use.');
    expect(comfortText({ cold: 0, warm: 12.5, deskHours: 5000 })).toBe('At the desks in use it was above 26° for 13 of 5,000 hours today (all desks added up).');
    expect(comfortText({ cold: 3, warm: 0.5, deskHours: 5000 })).toBe('At the desks in use it was below 20° for 3 and above 26° for less than 1 of 5,000 hours today (all desks added up).');
    expect(comfortText({ cold: 0, warm: 0, deskHours: 0 })).toBe('No desk on the office floors is in use today.');
    expect(degrees(24)).toBe('24.0°');
  });
});
