/**
 * What can go wrong on a simulated day (roadmap step 8). The visitor picks one from this fixed list; the day then runs with
 * it in every run (runs.ts). Every entry needs a run of the fixed rule and recorded AI runs, so nothing can be set freely.
 *
 * - A failed floor is a closed floor that nobody can reopen: an action (actions.ts), see withOutage.
 * - More people and people leaving early change who is there: tools/simulate.ts › simulateDay.
 *
 * Whoever runs the building is told with a report, at its minute and not before. The rule and the AI get the same reports.
 * The numbers are in tools/assumptions.ts. Imports with values use `.ts` extensions, so tools/ can run this file in Node.
 */
import { ASSUMPTIONS } from '../../tools/assumptions.ts';
import { DAY_MINUTES, type FloorAction } from './actions.ts';

export const DISTURBANCE_IDS = ['floor-fails', 'floor-out', 'more-people', 'early-leave'] as const;
export type DisturbanceId = (typeof DISTURBANCE_IDS)[number];

/** An office floor nobody can use from `from` until `to` (exclusive; the end of the day if the power does not come back). */
export interface Outage {
  floor: number;
  from: number;
  to: number;
}

/** What the building is told at a minute of the day. */
export type Report =
  | { kind: 'out'; minute: number; floor: number; /** Null: not today any more. */ until: number | null }
  | { kind: 'back'; minute: number; floor: number }
  | { kind: 'more-people'; minute: number; people: number; from: number; to: number }
  | { kind: 'early-leave'; minute: number; share: number; from: number; to: number };

/** One disturbance on one day. */
export interface Disturbance {
  id: DisturbanceId;
  /** In time order. Nothing differs from the undisturbed day before the first one. */
  reports: readonly [Report, ...Report[]];
  outage: Outage | null;
  /** When there is something to see: the failure, the first additional people, the first ones leaving. */
  visibleFrom: number;
}

/**
 * The disturbance on a day with these bookings per office floor. The floor that fails is the one with the most bookings (the
 * lower one on a tie), so it is the same for every run of the day.
 */
export function disturbanceOn(id: DisturbanceId, demand: readonly { level: number; booked: number }[]): Disturbance {
  const { floorFails, floorOut, morePeople, earlyLeave } = ASSUMPTIONS.disturbances;
  const busiest = () => [...demand].sort((a, b) => b.booked - a.booked || a.level - b.level)[0]?.level ?? 0;
  switch (id) {
    case 'floor-fails': {
      const floor = busiest(), { from } = floorFails;
      return { id, reports: [{ kind: 'out', minute: from, floor, until: null }], outage: { floor, from, to: DAY_MINUTES }, visibleFrom: from };
    }
    case 'floor-out': {
      const floor = busiest(), { from, to } = floorOut;
      return {
        id, reports: [{ kind: 'out', minute: from, floor, until: to }, { kind: 'back', minute: to, floor }], outage: { floor, from, to }, visibleFrom: from,
      };
    }
    case 'more-people': {
      const { reported, people, from, to } = morePeople;
      return { id, reports: [{ kind: 'more-people', minute: reported, people, from, to }], outage: null, visibleFrom: from };
    }
    case 'early-leave': {
      const { share, from, to } = earlyLeave;
      return { id, reports: [{ kind: 'early-leave', minute: from, share, from, to }], outage: null, visibleFrom: from };
    }
  }
}

/** True while the floor is out of order. */
export function isOut(outage: Outage | null | undefined, floor: number, minute: number): boolean {
  return !!outage && outage.floor === floor && outage.from <= minute && minute < outage.to;
}

/**
 * The actions with the failure: the floor closes at its start, whatever was decided for it while it is out has no effect, and
 * afterwards it stays closed until somebody reopens it. Applying it twice changes nothing.
 */
export function withOutage(actions: readonly FloorAction[], outage: Outage | null | undefined): FloorAction[] {
  if (!outage) return [...actions];
  return [...actions.filter((a) => !isOut(outage, a.floor, a.minute)), { kind: 'close', floor: outage.floor, minute: outage.from }];
}

/** The actions of "All open" on a day with the disturbance: the failed floor opens again as soon as it can be used. */
export function openActions(outage: Outage | null | undefined): FloorAction[] {
  if (!outage) return [];
  return withOutage(outage.to < DAY_MINUTES ? [{ kind: 'open', floor: outage.floor, minute: outage.to }] : [], outage);
}
