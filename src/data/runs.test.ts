import { describe, expect, it } from 'vitest';
import { closuresOf, type FloorAction } from './actions';
import { actOn, OPEN_HOURS, ownChanges, ruleActions, RULE_MINUTE, runFigures, sameActions } from './runs';
import type { Manifest, Occupancy, OccupancyDay, Place } from './types';

const close = (floor: number, minute: number): FloorAction => ({ kind: 'close', floor, minute });
const open = (floor: number, minute: number): FloorAction => ({ kind: 'open', floor, minute });
const H = 60;
const isOffice = (f: number) => f >= 2;

describe('ruleActions', () => {
  it('closes exactly the office floors the plan does not keep open, at 06:00', () => {
    expect(RULE_MINUTE).toBe(6 * H);
    expect(ruleActions({ open: [3, 5] }, [2, 3, 4, 5])).toEqual([close(2, 6 * H), close(4, 6 * H)]);
  });

  it('does nothing on a day the plan keeps every floor', () => {
    expect(ruleActions({ open: [2, 3] }, [2, 3])).toEqual([]);
  });

  it('closes every office floor when nothing is booked', () => {
    expect(ruleActions({ open: [] }, [2, 3])).toEqual([close(2, 6 * H), close(3, 6 * H)]);
  });
});

describe('own actions on a run', () => {
  const rule = ruleActions({ open: [3] }, [2, 3, 4]); // closes 2 and 4 at 06:00

  it('adds an action to the run shown', () => {
    expect(actOn([], close(3, 11 * H), isOffice)).toEqual([close(3, 11 * H)]);
    expect(actOn(rule, open(4, 11 * H), isOffice)).toEqual([...rule, open(4, 11 * H)]);
  });

  it('takes back the rule’s own close when a floor is reopened at 06:00', () => {
    expect(actOn(rule, open(4, 6 * H), isOffice)).toEqual([close(2, 6 * H)]);
  });

  it('gives the run back when an action is undone at the same minute', () => {
    const yours = actOn(rule, open(4, 11 * H), isOffice);
    expect(sameActions(yours, rule)).toBe(false);
    expect(sameActions(actOn(yours, close(4, 11 * H), isOffice), rule)).toBe(true);
    const kept = actOn(rule, open(4, 6 * H), isOffice);
    expect(sameActions(actOn(kept, close(4, 6 * H), isOffice), rule)).toBe(true); // whatever the order of the list
    expect(sameActions(actOn(actOn([], close(3, 11 * H), isOffice), open(3, 11 * H), isOffice), [])).toBe(true);
  });

  it('names what the visitor changed, in time order', () => {
    expect(ownChanges(rule, rule)).toEqual([]);
    const yours = [open(4, 11 * H), close(3, 14 * H)].reduce((list, a) => actOn(list, a, isOffice), rule);
    expect(ownChanges(rule, yours)).toEqual([
      { kind: 'reopened', floor: 4, minute: 11 * H },
      { kind: 'closed', floor: 3, minute: 14 * H },
    ]);
    // On the "all open" run.
    expect(ownChanges([], [close(3, 9 * H), open(3, 10 * H)])).toEqual([
      { kind: 'closed', floor: 3, minute: 9 * H },
      { kind: 'reopened', floor: 3, minute: 10 * H },
    ]);
  });

  it('says "kept open" for a floor whose close by the rule was taken back', () => {
    const kept = actOn(rule, open(4, 6 * H), isOffice);
    expect(ownChanges(rule, kept)).toEqual([{ kind: 'kept open', floor: 4, minute: 6 * H }]);
    expect(ownChanges(rule, actOn(kept, close(4, 14 * H), isOffice))).toEqual([
      { kind: 'kept open', floor: 4, minute: 6 * H },
      { kind: 'closed', floor: 4, minute: 14 * H },
    ]);
  });

  it('does not say "kept open" when the visitor closed the floor before the rule did', () => {
    const earlier = actOn(rule, close(4, 5 * H), isOffice); // the close at 06:00 changes nothing any more and goes
    expect(earlier).toEqual([close(4, 5 * H), close(2, 6 * H)]);
    expect(ownChanges(rule, earlier)).toEqual([{ kind: 'closed', floor: 4, minute: 5 * H }]);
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
