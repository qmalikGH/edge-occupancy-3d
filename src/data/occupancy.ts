// KPIs on the per-slot view. Type-only imports, so the generator in tools/ can run this file directly in Node.
import type { DeskState, Manifest, Occupancy, Place } from './types';

const CODE: Record<string, DeskState> = { '0': 'free', '1': 'used', '2': 'noshow', '3': 'walkin', x: 'closed' };

export function stateAt(occ: Occupancy, day: number, slot: number, id: string): DeskState {
  const i = occ.index.get(id);
  const s = i === undefined ? undefined : occ.days[day]?.states?.[i];
  return (s && CODE[s[slot] ?? '-']) || 'unknown';
}

/** State of every place for one day and slot. */
export function statesAt(occ: Occupancy, day: number, slot: number, places: Place[]): Record<string, DeskState> {
  const out: Record<string, DeskState> = {};
  for (const p of places) out[p.id] = stateAt(occ, day, slot, p.id);
  return out;
}

export interface Kpis {
  desks: number;
  bookingRate: number; // booked desks / desks with data
  utilisation: number; // used desks / desks with data
  noShowRate: number; // no-shows / booked desks
  peak: number; // highest utilisation of the day
  peakSlot: string;
  peakIndex: number; // slot of the peak (the first one if several are equal)
  /** The desk counts behind the shares, for the selected half hour. */
  counts: DeskCounts;
}

export interface DeskCounts {
  known: number; // desks with data
  booked: number;
  used: number;
  noshow: number; // booked, not used
}

function count(occ: Occupancy, day: number, slot: number, desks: Place[]): DeskCounts {
  let known = 0, booked = 0, used = 0, noshow = 0;
  for (const d of desks) {
    const s = stateAt(occ, day, slot, d.id);
    if (s === 'unknown') continue;
    known++;
    if (s === 'used' || s === 'noshow') booked++;
    if (s === 'used' || s === 'walkin') used++;
    if (s === 'noshow') noshow++;
  }
  return { known, booked, used, noshow };
}

/** KPIs for a set of desks (whole building or one floor). Rooms are not mixed in. */
export function kpis(occ: Occupancy, day: number, slot: number, manifest: Manifest, floor?: number): Kpis {
  const desks = manifest.places.filter((p) => p.kind === 'desk' && (floor === undefined || p.floor === floor));
  const c = count(occ, day, slot, desks);
  let peak = 0, peakIndex = 0;
  occ.slots.forEach((_, i) => {
    const x = count(occ, day, i, desks);
    const u = x.known ? x.used / x.known : 0;
    if (u > peak) { peak = u; peakIndex = i; }
  });
  return {
    desks: desks.length,
    bookingRate: c.known ? c.booked / c.known : 0,
    utilisation: c.known ? c.used / c.known : 0,
    noShowRate: c.booked ? c.noshow / c.booked : 0,
    peak,
    peakSlot: occ.slots[peakIndex] ?? '',
    peakIndex,
    counts: c,
  };
}

/**
 * The half hour the side panel reports on. Normally the selected one. When no desk in the whole building is
 * booked or used in it (nights, early mornings), the building's busiest half hour of the day instead, so the panel
 * does not show a row of zeros; `busiest` tells the app to say so. Always the building's, also with a floor open.
 */
export function reportSlot(occ: Occupancy, day: number, slot: number, manifest: Manifest): { slot: number; busiest: boolean } {
  const now = kpis(occ, day, slot, manifest);
  if (now.bookingRate > 0 || now.utilisation > 0 || now.peak === 0) return { slot, busiest: false };
  return { slot: now.peakIndex, busiest: true };
}

/** Share of all places (desks and rooms) in use per floor – drives the window light at night. */
export function activityByFloor(occ: Occupancy, day: number, slot: number, manifest: Manifest): Map<number, number> {
  const used = new Map<number, number>(), all = new Map<number, number>();
  for (const p of manifest.places) {
    const s = stateAt(occ, day, slot, p.id);
    all.set(p.floor, (all.get(p.floor) ?? 0) + 1);
    if (s === 'used' || s === 'walkin') used.set(p.floor, (used.get(p.floor) ?? 0) + 1);
  }
  const out = new Map<number, number>();
  for (const [f, n] of all) out.set(f, (used.get(f) ?? 0) / n);
  return out;
}

/** Utilisation per floor for the floor list. */
export function utilisationByFloor(occ: Occupancy, day: number, slot: number, manifest: Manifest): Map<number, number> {
  const used = new Map<number, number>(), all = new Map<number, number>();
  for (const p of manifest.places) {
    if (p.kind !== 'desk') continue;
    const s = stateAt(occ, day, slot, p.id);
    if (s === 'unknown') continue;
    all.set(p.floor, (all.get(p.floor) ?? 0) + 1);
    if (s === 'used' || s === 'walkin') used.set(p.floor, (used.get(p.floor) ?? 0) + 1);
  }
  const out = new Map<number, number>();
  for (const [f, n] of all) out.set(f, (used.get(f) ?? 0) / n);
  return out;
}
