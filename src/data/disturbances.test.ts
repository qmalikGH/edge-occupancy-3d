import { describe, expect, it } from 'vitest';
import { closuresOf, type FloorAction, normalizeActions } from './actions.ts';
import { DISTURBANCE_IDS, disturbanceOn, isOut, openActions, type Outage, withOutage } from './disturbances.ts';

const H = 60;
const close = (floor: number, minute: number): FloorAction => ({ kind: 'close', floor, minute });
const open = (floor: number, minute: number): FloorAction => ({ kind: 'open', floor, minute });
const closures = (actions: FloorAction[]) => closuresOf(normalizeActions(actions, () => true));
const demand = [{ level: 4, booked: 80 }, { level: 2, booked: 90 }, { level: 3, booked: 90 }];

describe('the list of disturbances', () => {
  it('has the four entries with what is reported when', () => {
    const reports = DISTURBANCE_IDS.map((id) => disturbanceOn(id, demand).reports.map((r) => `${r.kind} ${r.minute / H}`));
    expect(reports).toEqual([['out 11'], ['out 9', 'back 13'], ['more-people 8'], ['early-leave 14']]);
  });

  it('fails the floor with the most bookings, the lower one on a tie', () => {
    expect(disturbanceOn('floor-fails', demand).outage).toEqual({ floor: 2, from: 11 * H, to: 24 * H });
    expect(disturbanceOn('floor-out', demand).outage).toEqual({ floor: 2, from: 9 * H, to: 13 * H });
    expect(disturbanceOn('more-people', demand).outage).toBeNull();
    expect(disturbanceOn('early-leave', demand).outage).toBeNull();
  });

  it('is never visible before it is reported', () => {
    for (const id of DISTURBANCE_IDS) {
      const d = disturbanceOn(id, demand);
      expect(d.visibleFrom).toBeGreaterThanOrEqual(d.reports[0].minute);
    }
  });
});

describe('a failed floor', () => {
  const outage: Outage = { floor: 5, from: 9 * H, to: 13 * H };

  it('is closed from the failure on, and stays closed when the power is back', () => {
    expect(closures(withOutage([], outage))).toEqual([{ floor: 5, from: 9 * H, to: 24 * H }]);
    expect(closures(withOutage([close(5, 6 * H)], outage))).toEqual([{ floor: 5, from: 6 * H, to: 24 * H }]);
  });

  it('cannot be opened or closed while it is out; everything else goes on', () => {
    const actions = [close(5, 9 * H), open(5, 9 * H), open(5, 12 * H), close(6, 12 * H), open(5, 13 * H)];
    expect(closures(withOutage(actions, outage))).toEqual([{ floor: 5, from: 9 * H, to: 13 * H }, { floor: 6, from: 12 * H, to: 24 * H }]);
  });

  it('can be applied twice, and does nothing without a failure', () => {
    const once = withOutage([open(5, 12 * H), close(6, 12 * H)], outage);
    expect(withOutage(once, outage)).toEqual(once);
    expect(withOutage([open(5, 12 * H)], null)).toEqual([open(5, 12 * H)]);
  });

  it('opens again at once in "All open", if it comes back', () => {
    expect(closures(openActions(outage))).toEqual([{ floor: 5, from: 9 * H, to: 13 * H }]);
    expect(closures(openActions({ floor: 5, from: 11 * H, to: 24 * H }))).toEqual([{ floor: 5, from: 11 * H, to: 24 * H }]);
    expect(openActions(null)).toEqual([]);
  });

  it('says when it is out', () => {
    expect([8, 9, 12, 13].map((h) => isOut(outage, 5, h * H))).toEqual([false, true, true, false]);
    expect(isOut(outage, 6, 10 * H)).toBe(false);
    expect(isOut(null, 5, 10 * H)).toBe(false);
  });
});
