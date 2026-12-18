import { describe, expect, it } from 'vitest';
import { closureAt, closuresOf, type FloorAction, normalizeActions } from './actions';
import { type DisturbanceId, disturbanceOn } from './disturbances';
import {
  actOnRun, type BaseActions, chooseRecording, chooseRun, dayKey, EVENING_MINUTE, eveningPlan, morningActions, OPEN_HOURS, ownChanges, resetRun, RULE_MINUTE, ruleRun, runFigures, type RunState,
  settleRun, shownRun, START, yoursActions,
} from './runs';
import type { FloorSnapshot } from './snapshot';
import type { Manifest, Occupancy, OccupancyDay, Place } from './types';

const close = (floor: number, minute: number): FloorAction => ({ kind: 'close', floor, minute });
const open = (floor: number, minute: number): FloorAction => ({ kind: 'open', floor, minute });
const H = 60;

describe('the rule at 06:00', () => {
  it('closes exactly the office floors the plan does not keep open, at 06:00', () => {
    expect(RULE_MINUTE).toBe(6 * H);
    expect(morningActions({ open: [3, 5] }, [2, 3, 4, 5])).toEqual([close(2, 6 * H), close(4, 6 * H)]);
  });

  it('does nothing on a day the plan keeps every floor', () => {
    expect(morningActions({ open: [2, 3] }, [2, 3])).toEqual([]);
  });

  it('closes every office floor when nothing is booked', () => {
    expect(morningActions({ open: [] }, [2, 3])).toEqual([close(2, 6 * H), close(3, 6 * H)]);
  });
});

const floor = (level: number, desks: number, busy: number, closed = false): FloorSnapshot =>
  ({ floor: level, desks, busy, closed, booked: busy, inUse: busy, bookedEmpty: 0, free: desks - busy, usedEarlier: 0, noData: 0, wanted: busy });

describe('the rule at 18:00', () => {
  it('keeps the fewest open floors that hold the desks still needed plus 10%, the busiest among equals', () => {
    expect(eveningPlan({ floors: [floor(2, 100, 10), floor(3, 100, 30), floor(4, 100, 20)] })).toMatchObject({ booked: 60, needed: 66, open: [3] });
    expect(eveningPlan({ floors: [floor(2, 100, 10), floor(3, 100, 60), floor(4, 100, 25)] })).toMatchObject({ booked: 95, needed: 105, open: [3, 4] });
  });

  it('never opens a floor that is closed', () => {
    expect(eveningPlan({ floors: [floor(2, 500, 0, true), floor(3, 100, 60), floor(4, 100, 55)] }).open).toEqual([3, 4]);
  });

  it('closes every floor when nobody is left', () => {
    expect(eveningPlan({ floors: [floor(2, 100, 0), floor(3, 100, 0)] }).open).toEqual([]);
  });

  it('follows the morning step and asks for 18:00, with the morning’s actions taken', () => {
    const asked: [readonly FloorAction[], number][] = [];
    const run = ruleRun({ open: [3, 4] }, [2, 3, 4], (actions, minute) => {
      asked.push([actions, minute]);
      return { floors: [floor(2, 100, 0, true), floor(3, 100, 5), floor(4, 100, 15)] };
    });
    expect(asked).toEqual([[[close(2, 6 * H)], EVENING_MINUTE]]);
    expect(run.actions).toEqual([close(2, 6 * H), close(3, 18 * H)]);
    expect(run.evening).toMatchObject({ booked: 20, needed: 22, open: [4] });
  });
});

describe('the rule when something goes wrong', () => {
  const demand = [{ level: 2, booked: 60 }, { level: 3, booked: 50 }, { level: 4, booked: 10 }];
  /** Levels 2 to 4 have 100 desks each; the rule keeps 2 and 3 open in the morning. `busy` per floor, the same at any time. */
  const run = (id: DisturbanceId, busy: [number, number, number], evening: [number, number, number] = [5, 0, 0]) =>
    ruleRun({ open: [2, 3] }, [2, 3, 4], (actions, minute) => {
      const closures = closuresOf(normalizeActions(actions.filter((a) => a.minute < minute), () => true));
      return { floors: (minute === EVENING_MINUTE ? evening : busy).map((n, i) => floor(i + 2, 100, n, closureAt(closures, i + 2, minute) !== undefined)) };
    }, disturbanceOn(id, demand));

  it('opens what is needed instead of a failed floor, at once', () => {
    const { actions, reactions } = run('floor-fails', [60, 50, 0], [0, 0, 5]);
    // 110 desks + 20% = 132: two floors, and level 2 cannot be one of them.
    expect(reactions).toMatchObject([{ minute: 11 * H, opened: [4], closed: [], plan: { booked: 110, needed: 132, open: [3, 4] } }]);
    expect(normalizeActions(actions, () => true)).toEqual([
      close(4, 6 * H), close(2, 11 * H), open(4, 11 * H), close(3, 18 * H),
    ]);
  });

  it('plans again when the floor is back', () => {
    const { reactions } = run('floor-out', [60, 50, 0]);
    expect(reactions.map((r) => [r.report.kind, r.minute / H])).toEqual([['out', 9], ['back', 13]]);
  });

  it('adds announced people, with the same 20%', () => {
    // 110 + 150 = 260, + 20% = 312: more than all three floors have, so all of them.
    expect(run('more-people', [60, 50, 0]).reactions).toMatchObject([{ minute: 8 * H, opened: [4], closed: [], plan: { booked: 260, needed: 300 } }]);
  });

  it('takes its evening step at 16:00 when people leave early, with 10%, and once more at 18:00', () => {
    const { reactions, actions } = run('early-leave', [50, 40, 0], [0, 0, 0]);
    expect(reactions).toMatchObject([{ minute: 16 * H, opened: [], closed: [3], plan: { booked: 90, needed: 99, open: [2] } }]);
    expect(actions).toEqual([close(4, 6 * H), close(3, 16 * H), close(2, 18 * H)]);
  });
});

const A = '2026-04-21', B = '2026-04-22', C = '2026-04-23';
const offices = [2, 3, 4];
const rule = morningActions({ open: [3] }, offices); // closes 2 and 4 at 06:00
/** Recording 1 closes 2 and 4 at 06:00, reopens 4 at 10:00 and closes it again at 18:00; recording 2 does nothing. */
const recorded = [...rule, open(4, 10 * H), close(4, 18 * H)];
const bases: BaseActions = (base, recording) => (base === 'rule' ? rule : base === 'ai' && recording === 1 ? recorded : []);
const byRule = chooseRun(START, 'rule');
const byAi = chooseRun(START, 'ai');
/** The visitor's clicks on day A, one after the other. */
const click = (state: RunState, ...actions: FloorAction[]) => actions.reduce((s, a) => actOnRun(s, A, bases, a, offices), state);
/** All actions of "Yours" on day A; undefined if there is no "Yours". */
const yours = (state: RunState) => {
  const own = state.ownByDate.get(A);
  return own && yoursActions(own, bases, offices);
};

describe('which run is shown', () => {
  it('starts with all floors open and keeps the choice on every day', () => {
    expect(shownRun(START, A)).toBe('open');
    expect([shownRun(byRule, A), shownRun(byRule, B)]).toEqual(['rule', 'rule']);
  });

  it('shows "Yours" after the first click, built on the run shown', () => {
    const onOpen = click(START, close(3, 11 * H));
    expect(shownRun(onOpen, A)).toBe('yours');
    expect(yours(onOpen)).toEqual([close(3, 11 * H)]);
    expect(yours(click(byRule, open(4, 11 * H)))).toEqual([...rule, open(4, 11 * H)]);
  });

  it('replaces an earlier "Yours" when the visitor acts on another run', () => {
    const first = click(START, close(3, 11 * H));
    expect(yours(click(chooseRun(first, 'rule'), open(4, 12 * H)))).toEqual([...rule, open(4, 12 * H)]);
    // Just looking at another run and back keeps it.
    expect(yours(chooseRun(chooseRun(first, 'rule'), 'yours'))).toEqual([close(3, 11 * H)]);
  });

  it('Reset gives the base run, on this day only', () => {
    const both = actOnRun(click(byRule, open(4, 11 * H)), B, bases, open(2, 9 * H), offices);
    const reset = resetRun(both, A);
    expect(yours(reset)).toBeUndefined();
    expect(shownRun(reset, A)).toBe('rule');
    expect(reset.ownByDate.has(B)).toBe(true);
    expect(shownRun(resetRun(click(START, close(3, 11 * H)), A), A)).toBe('open');
    // Also while another run is shown: the run "Yours" was built on.
    expect(shownRun(resetRun(chooseRun(both, 'open'), A), A)).toBe('rule');
  });

  it('falls back to the run "Yours" was built on, on days without own changes', () => {
    const onA = click(byRule, open(4, 11 * H));
    expect([shownRun(onA, B), shownRun(onA, A)]).toEqual(['rule', 'yours']);
    // Day C has a "Yours" built on "all open": after looking at it, other days fall back to "all open".
    const onC = actOnRun(chooseRun(onA, 'open'), C, bases, close(3, 9 * H), offices);
    const back = settleRun(chooseRun(onC, 'rule'), A); // at the rule, day A
    const lookedAtC = settleRun(settleRun(chooseRun(back, 'yours'), A), C);
    expect([shownRun(lookedAtC, A), shownRun(lookedAtC, B), shownRun(lookedAtC, C)]).toEqual(['yours', 'open', 'yours']);
    expect(settleRun(lookedAtC, C)).toBe(lookedAtC); // nothing to do: the same object
  });
});

describe('own changes on a day with a disturbance', () => {
  it('belong to this disturbance: not to the undisturbed day or another one, and they are still there when it is picked again', () => {
    const fails = dayKey(A, { id: 'floor-fails' }), leaves = dayKey(A, { id: 'early-leave' }), undisturbed = dayKey(A, null);
    expect(undisturbed).toBe(A);
    const state = actOnRun(byRule, fails, bases, close(3, 12 * H), offices);
    expect([fails, leaves, undisturbed].map((key) => shownRun(state, key))).toEqual(['yours', 'rule', 'rule']);
    const both = actOnRun(state, undisturbed, bases, open(2, 10 * H), offices);
    expect(both.ownByDate.get(fails)?.actions).toEqual([close(3, 12 * H)]);
    expect(both.ownByDate.get(undisturbed)?.actions).toEqual([open(2, 10 * H)]);
    expect([fails, leaves, undisturbed].map((key) => shownRun(resetRun(both, undisturbed), key))).toEqual(['rule', 'rule', 'rule']);
    expect(shownRun(chooseRun(resetRun(both, undisturbed), 'yours'), fails)).toBe('yours');
  });
});

describe('AI recordings', () => {
  it('shows the first one until the visitor picks another, on every day', () => {
    expect([byAi.recording, shownRun(byAi, A)]).toEqual([1, 'ai']);
    const second = chooseRecording(START, 2);
    expect([second.recording, shownRun(second, A), shownRun(second, B)]).toEqual([2, 'ai', 'ai']);
    expect(chooseRun(chooseRun(second, 'open'), 'ai').recording).toBe(2);
  });

  it('builds "Yours" on the recording shown and keeps its later decisions', () => {
    const state = click(byAi, close(3, 11 * H));
    expect(state.ownByDate.get(A)).toEqual({ base: 'ai', recording: 1, actions: [close(3, 11 * H)] });
    expect(yours(state)).toEqual([...rule, open(4, 10 * H), close(3, 11 * H), close(4, 18 * H)]);
  });

  it('Reset and other days go back to that recording, also after looking at another one', () => {
    const state = chooseRecording(click(byAi, close(3, 11 * H)), 2);
    expect([shownRun(state, A), state.recording]).toEqual(['ai', 2]);
    expect(resetRun(state, A)).toMatchObject({ base: 'ai', recording: 1, own: false });
    const back = settleRun(chooseRun(state, 'yours'), A);
    expect([shownRun(back, A), shownRun(back, B), back.recording]).toEqual(['yours', 'ai', 1]);
    expect(settleRun(back, A)).toBe(back);
  });
});

describe('the picked AI recording', () => {
  const picked = chooseRecording(START, 3);

  it('stays picked when "Yours" was built on another run: going back to it, Reset and more clicks', () => {
    for (const base of ['open', 'rule'] as const) {
      const state = chooseRecording(click(chooseRun(START, base), close(3, 11 * H)), 3);
      const back = settleRun(chooseRun(state, 'yours'), A);
      expect([shownRun(back, A), back.base, back.recording]).toEqual(['yours', base, 3]);
      expect(resetRun(state, A)).toMatchObject({ base, recording: 3 });
      expect(click(back, close(3, 12 * H)).recording).toBe(3);
      expect(click(chooseRun(picked, base), close(3, 11 * H)).recording).toBe(3);
    }
  });

  it('stays picked when only the day changes to one whose "Yours" was built on the rule', () => {
    const onB = actOnRun(byRule, B, bases, close(3, 9 * H), offices); // built while recording 1 was picked
    const onA = click(chooseRecording(onB, 3), close(3, 11 * H)); // "Yours" of day A, built on recording 3
    const atB = settleRun(settleRun(onA, A), B);
    expect([shownRun(atB, B), atB.base, atB.recording]).toEqual(['yours', 'rule', 3]);
  });
});

describe('own actions on a run', () => {
  it('takes back the rule’s own close when a floor is reopened at 06:00', () => {
    expect(yours(click(byRule, open(4, 6 * H)))).toEqual([close(2, 6 * H)]);
  });

  it('gives the run back when the last action is undone at the same minute, at any time of day', () => {
    for (const minute of [0, 5 * H, 5.5 * H]) {
      const undone = click(byRule, close(4, minute), open(4, minute)); // before the rule acts
      expect([shownRun(undone, A), yours(undone)]).toEqual(['rule', undefined]);
    }
    for (const minute of [6 * H, 11 * H]) {
      const undone = click(byRule, open(4, minute), close(4, minute));
      expect([shownRun(undone, A), yours(undone)]).toEqual(['rule', undefined]);
    }
    const undone = click(START, close(3, 11 * H), open(3, 11 * H));
    expect([shownRun(undone, A), yours(undone)]).toEqual(['open', undefined]);
  });

  it('brings back what an earlier action had covered, when that one is undone', () => {
    expect(yours(click(byRule, open(4, 11 * H), close(4, 5 * H), open(4, 5 * H)))).toEqual([...rule, open(4, 11 * H)]);
    expect(yours(click(START, close(3, 14 * H), close(3, 11 * H), open(3, 11 * H)))).toEqual([close(3, 14 * H)]);
  });

  it('acts at every click, also where a covered action lies', () => {
    expect(yours(click(START, close(3, 14 * H), close(3, 11 * H), open(3, 14 * H)))).toEqual([close(3, 11 * H), open(3, 14 * H)]);
  });

  it('leaves the rule its close at 06:00 when a floor is closed and reopened before that', () => {
    expect(yours(click(byRule, close(4, 5 * H), open(4, 5.5 * H)))).toEqual([close(4, 5 * H), open(4, 5.5 * H), close(2, 6 * H), close(4, 6 * H)]);
    // Undoing the first of the two leaves a reopening of an open floor: nothing changed, the rule is back.
    expect(shownRun(click(byRule, close(4, 5 * H), open(4, 5.5 * H), open(4, 5 * H)), A)).toBe('rule');
  });
});

describe('ownChanges: what the visitor changed', () => {
  const changes = (...actions: FloorAction[]) => ownChanges(rule, yours(click(byRule, ...actions)) ?? rule);

  it('is in time order', () => {
    expect(ownChanges(rule, rule)).toEqual([]);
    expect(changes(close(3, 14 * H), open(4, 11 * H))).toEqual([
      { kind: 'reopened', floor: 4, minute: 11 * H },
      { kind: 'closed', floor: 3, minute: 14 * H },
    ]);
    expect(changes(open(4, 6 * H), close(3, 5 * H))).toEqual([
      { kind: 'closed', floor: 3, minute: 5 * H },
      { kind: 'kept open', floor: 4, minute: 6 * H },
    ]);
  });

  it('says "kept open" for a floor whose close by the rule was taken back', () => {
    expect(changes(open(4, 6 * H))).toEqual([{ kind: 'kept open', floor: 4, minute: 6 * H }]);
    expect(changes(open(4, 6 * H), close(4, 14 * H))).toEqual([
      { kind: 'kept open', floor: 4, minute: 6 * H },
      { kind: 'closed', floor: 4, minute: 14 * H },
    ]);
    expect(changes(close(4, 5 * H), open(4, 5.5 * H), open(4, 6 * H))).toEqual([
      { kind: 'closed', floor: 4, minute: 5 * H },
      { kind: 'reopened', floor: 4, minute: 5.5 * H },
      { kind: 'kept open', floor: 4, minute: 6 * H },
    ]);
  });

  it('says "kept closed" for a floor whose reopening by the AI was taken back', () => {
    const ai = (...actions: FloorAction[]) => ownChanges(recorded, yours(click(byAi, ...actions)) ?? recorded);
    expect(yours(click(byAi, close(4, 10 * H)))).toEqual(rule); // closed all day: the AI's close at 18:00 has nothing to do
    expect(ai(close(4, 10 * H))).toEqual([{ kind: 'kept closed', floor: 4, minute: 10 * H }]);
    expect(ai(open(4, 18 * H))).toEqual([{ kind: 'kept open', floor: 4, minute: 18 * H }]);
    expect(ai(open(4, 8 * H))).toEqual([{ kind: 'reopened', floor: 4, minute: 8 * H }]);
  });

  it('does not say "kept open" when the visitor closed the floor before the rule did', () => {
    expect(changes(close(4, 5 * H))).toEqual([{ kind: 'closed', floor: 4, minute: 5 * H }]);
    expect(changes(close(4, 5 * H), open(4, 6 * H))).toEqual([
      { kind: 'closed', floor: 4, minute: 5 * H },
      { kind: 'reopened', floor: 4, minute: 6 * H },
    ]);
  });
});

/** A tiny building: levels 1 to 3 (office: 2 and 3), half-hour slots over the whole day. */
const SLOTS = 48;
const at = (hour: number) => hour * 2; // slot of a full or half hour
const desk = (id: string, floor: number, kind: Place['kind'] = 'desk') => ({ id, kind, floor }) as Place;
const places = [desk('1-a', 1), desk('2-a', 2), desk('2-b', 2), desk('2-room', 2, 'room'), desk('3-a', 3), desk('3-b', 3)];
const manifest = { places } as Manifest;
const occ = {
  slotStarts: Array.from({ length: SLOTS }, (_, k) => k * 30),
  slotMinutes: 30,
  index: new Map(places.map((p, i) => [p.id, i])),
} as Occupancy;
const office = [2, 3];

/** A day from "state from hour to hour" spans per place; everything else is free ('0'). */
function dayOf(spans: [id: string, state: string, from: number, to: number][], actions: FloorAction[] = [], counts = { moved: 0, withoutDesk: 0 }): OccupancyDay {
  const rows = places.map(() => new Array<string>(SLOTS).fill('0'));
  const put = (id: string, state: string, from: number, to: number) => rows[occ.index.get(id) ?? -1]?.fill(state, at(from), at(to));
  for (const s of spans) put(...s);
  const closures = closuresOf(actions);
  for (const c of closures) for (const p of places) if (p.floor === c.floor) put(p.id, 'x', c.from / H, c.to / H);
  const day: OccupancyDay = { date: '2026-04-21', label: 'Tue', states: rows.map((r) => r.join('')) };
  if (actions.length > 0) day.changes = { actions, closures, moves: [], ...counts };
  return day;
}
const figures = (day: OccupancyDay) => {
  const f = runFigures(day, occ, manifest, office);
  if (!f) throw new Error('no figures');
  return f;
};

describe('runFigures: open floor hours', () => {
  const hours = (...actions: FloorAction[]) => figures(dayOf([], actions)).openFloorHours;

  it('counts every office floor from 06:00 to 21:00', () => {
    expect(OPEN_HOURS).toEqual({ from: 6 * H, to: 21 * H });
    expect(hours()).toBe(30);
  });

  it('takes off closures inside, across and outside these hours', () => {
    expect(hours(close(2, 11 * H))).toBe(15 + 5); // closed for the rest of the day
    expect(hours(close(2, 11 * H), open(2, 12 * H + 30))).toBe(30 - 1.5);
    expect(hours(close(2, 4 * H), open(2, 7 * H))).toBe(30 - 1); // two of the three hours are before 06:00
    expect(hours(close(2, 20 * H))).toBe(30 - 1);
    expect(hours(close(2, 22 * H))).toBe(30);
    expect(hours(close(2, 3 * H), open(2, 5 * H))).toBe(30);
    expect(hours(close(2, 0), close(3, 6 * H))).toBe(0);
  });
});

describe('runFigures: moved and without a desk', () => {
  it('takes the counts of the simulation, none without actions', () => {
    expect(figures(dayOf([]))).toMatchObject({ moved: 0, withoutDesk: 0 });
    expect(figures(dayOf([], [close(2, 6 * H)], { moved: 12, withoutDesk: 3 }))).toMatchObject({ moved: 12, withoutDesk: 3 });
  });
});

describe('runFigures: fullest half hour', () => {
  const fullest = (day: OccupancyDay) => figures(day).fullest;

  it('counts booked desks, also empty ones, and desks used without a booking; only desks on office floors', () => {
    const day = dayOf([['2-a', '1', 9, 12], ['2-b', '2', 10, 11], ['3-a', '3', 10, 10.5], ['1-a', '1', 8, 18], ['2-room', '1', 8, 18]]);
    expect(fullest(day)).toEqual({ share: 3 / 4, taken: 3, desks: 4, slot: at(10) });
  });

  it('leaves out desks on closed floors and desks without sensor data', () => {
    const day = dayOf([['2-a', '1', 9, 12], ['2-b', '-', 0, 24], ['3-a', '1', 9, 12]], [close(3, 10 * H)]);
    // Until 10:00 two of three known desks are taken, after that the only known open desk is.
    expect(fullest(day)).toEqual({ share: 1, taken: 1, desks: 1, slot: at(10) });
  });

  it('takes the first half hour if several are equally full', () => {
    expect(fullest(dayOf([['2-a', '1', 9, 10], ['3-a', '1', 14, 15]]))?.slot).toBe(at(9));
  });

  it('only looks at the half hours from 06:00 to 21:00', () => {
    const day = dayOf([['2-a', '1', 4, 6], ['2-b', '1', 4, 6], ['3-a', '1', 21, 23], ['3-b', '1', 20.5, 24]]);
    expect(fullest(day)).toEqual({ share: 1 / 4, taken: 1, desks: 4, slot: at(20.5) });
  });

  it('has none when every office floor is closed', () => {
    expect(fullest(dayOf([['2-a', '1', 5, 6]], [close(2, 6 * H), close(3, 6 * H)]))).toBeNull();
  });
});

describe('runFigures', () => {
  it('has nothing to say about a day the building is closed', () => {
    expect(runFigures({ date: '2026-04-27', label: 'Mon', closed: 'King’s Day' }, occ, manifest, office)).toBeNull();
  });
});
