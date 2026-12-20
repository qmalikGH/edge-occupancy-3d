/** Where people sit. The catalogue gives only the desks; which side the chair is on follows from the desk behind. Pure. */
import type { Place, Wing } from '../data/types';
import { WINGS } from './model';

export interface Seat {
  id: string;
  floor: number;
  wing: Wing;
  /** Middle of the person, model frame (x east, y north), and the top of the finished floor. */
  x: number;
  y: number;
  z: number;
  /** Where the person looks: towards the desk, unit length. */
  look: [number, number];
}

/** Two desks standing back to back are this far apart (m, middle to middle). */
const BACK_TO_BACK = 0.9;
/** Half a desk's depth, and how far behind its edge the middle of the person is (the knees are under the desk). */
const HALF_DESK = 0.42, BEHIND = 0.15;

/** The seats of the desks `ids`, in their order. Every desk of the catalogue has exactly one other back to back with it. */
export function seats(places: readonly Place[], ids: readonly string[]): Seat[] {
  const desks = places.filter((p) => p.kind === 'desk');
  const byId = new Map(desks.map((p) => [p.id, p]));
  const groups = new Map<string, Place[]>();
  for (const p of desks) {
    const key = `${p.floor}${p.wing}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return ids.map((id) => {
    const p = byId.get(id);
    if (!p) throw new Error(`No desk ${id} in the catalogue.`);
    const [x, y] = p.center;
    const behind = (groups.get(`${p.floor}${p.wing}`) ?? []).filter((q) => q !== p && Math.abs(Math.hypot(q.center[0] - x, q.center[1] - y) - BACK_TO_BACK) < 0.02);
    const other = behind[0];
    if (!other || behind.length > 1) throw new Error(`Desk ${id}: ${behind.length} desks back to back.`);
    const look: [number, number] = [(other.center[0] - x) / BACK_TO_BACK, (other.center[1] - y) / BACK_TO_BACK];
    const back = HALF_DESK + BEHIND;
    return { id, floor: p.floor, wing: p.wing, x: x - look[0] * back, y: y - look[1] * back, z: p.z, look };
  });
}

/** The wing of the calculation somebody sits in. */
export const wingOf = (s: Pick<Seat, 'floor' | 'wing'>): number => WINGS.findIndex((w) => w.floor === s.floor && w.wing === s.wing);
