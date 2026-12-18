/**
 * How many office floors would be enough on a day (roadmap step 3). Later the opponent of the AI operator, so it
 * uses only what is known in the morning: the bookings. Sensor data of the day never goes in.
 *
 * 1. Booked = office desks with a booking on that day.
 * 2. Needed = booked × (1 + buffer), rounded up, at most all office desks.
 * 3. Open floors = the fewest floors that together have at least that many desks. If several combinations qualify:
 *    the one with the most bookings on it (so the fewest bookings have to move), then the one with more desks, then
 *    the lower floors (compared from the lowest floor up).
 *
 * Type-only imports, so the generator and its tests in tools/ can run this file directly in Node.
 */
import type { Manifest, Occupancy } from './types';

/**
 * Share added to the booked desks for people who come without booking. A setting of the rule, not an occupancy
 * value. Tried on all 36 open days: 0% leaves too few desks on 20 of them, 10% is above 95% full on 7, 20% on none.
 */
export const FLOOR_BUFFER = 0.2;

/** Trying every combination is fine for the 13 office floors (8,191 combinations, about 2 ms). */
const MAX_FLOORS = 20;

export interface FloorDemand {
  level: number;
  desks: number;
  /** Desks with a booking on the day. */
  booked: number;
}

export interface FloorPlan {
  /** Booked desks on all floors considered, plus the desks needed for others (see floorsNeeded). */
  booked: number;
  /** Desks the open floors must have together. */
  needed: number;
  /** Floors that stay open, lowest first. */
  open: number[];
  openDesks: number;
  /** Bookings on floors that could stay closed: these people would sit on another floor. */
  moved: number;
  /** Floors considered and their desks. */
  floors: number;
  desks: number;
}

/** `others`: desks needed for people who are on none of these floors yet (a floor that fails, announced people). */
export function floorsNeeded(input: FloorDemand[], buffer = FLOOR_BUFFER, others = 0): FloorPlan {
  if (input.length > MAX_FLOORS) throw new Error(`floorsNeeded tries every combination; ${input.length} floors are too many.`);
  const floors = [...input].sort((a, b) => a.level - b.level);
  const desks = floors.reduce((s, f) => s + f.desks, 0);
  const onFloors = floors.reduce((s, f) => s + f.booked, 0);
  const booked = onFloors + others;
  // The small subtraction keeps 5 × 1.2 at 6: in floating point it is 6.000000000000001.
  const needed = booked > 0 ? Math.min(desks, Math.ceil(booked * (1 + buffer) - 1e-9)) : 0;

  let best: { mask: number; count: number; booked: number; desks: number } | null = null;
  for (let mask = 0; mask < 1 << floors.length; mask++) {
    let count = 0, b = 0, d = 0;
    floors.forEach((f, i) => {
      if (!(mask & (1 << i))) return;
      count++;
      b += f.booked;
      d += f.desks;
    });
    if (d < needed) continue;
    const better = !best
      || count < best.count
      || (count === best.count && (b > best.booked
      || (b === best.booked && (d > best.desks
      || (d === best.desks && lowerFloors(mask, best.mask))))));
    if (better) best = { mask, count, booked: b, desks: d };
  }
  // The mask with every floor always qualifies (needed is at most all desks), so best is set.
  const chosen = best ?? { mask: 0, count: 0, booked: 0, desks: 0 };
  return {
    booked,
    needed,
    open: floors.filter((_, i) => chosen.mask & (1 << i)).map((f) => f.level),
    openDesks: chosen.desks,
    moved: onFloors - chosen.booked,
    floors: floors.length,
    desks,
  };
}

/** True if mask a uses lower floors than mask b (same number of floors): the lowest floor where they differ is in a. */
function lowerFloors(a: number, b: number): boolean {
  const diff = a ^ b;
  return (a & diff & -diff) !== 0;
}

export interface DayFloorPlan extends FloorPlan {
  /** Office desks somebody really used that day: the check afterwards, not an input. */
  used: number;
}

/** Office floors are the floors with teams (levels 2–14 in the model); the others always stay open. */
export function officeFloors(occ: Occupancy): number[] {
  return [...new Set(occ.teams.map((t) => t.floor))].sort((a, b) => a - b);
}

/** The bookings of an open day per office floor, for the floor that fails (disturbances.ts). Empty for a closed day. */
export function floorDemand(occ: Pick<Occupancy, 'days'>, date: string, office: readonly number[]): { level: number; booked: number }[] {
  const counts = occ.days.find((d) => d.date === date)?.floorCounts ?? [];
  return counts.filter((c) => office.includes(c.floor)).map((c) => ({ level: c.floor, booked: c.booked }));
}

/** The rule for one day of the data. Null for a closed day. */
export function floorPlanForDay(occ: Occupancy, day: number, manifest: Manifest, buffer = FLOOR_BUFFER): DayFloorPlan | null {
  const counts = occ.days[day]?.floorCounts;
  if (!counts) return null;
  const desksOn = new Map<number, number>();
  for (const p of manifest.places) if (p.kind === 'desk') desksOn.set(p.floor, (desksOn.get(p.floor) ?? 0) + 1);
  const office = officeFloors(occ);
  const byFloor = new Map(counts.map((c) => [c.floor, c]));
  const plan = floorsNeeded(office.map((level) => ({ level, desks: desksOn.get(level) ?? 0, booked: byFloor.get(level)?.booked ?? 0 })), buffer);
  return { ...plan, used: office.reduce((s, level) => s + (byFloor.get(level)?.used ?? 0), 0) };
}
