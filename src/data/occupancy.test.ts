import { describe, expect, it } from 'vitest';
import { kpis, reportSlot, stateAt, utilisationByFloor } from './occupancy';
import type { Manifest, Occupancy, Place } from './types';

const place = (id: string, kind: Place['kind'], floor: number): Place => ({
  id, kind, floor, wing: 'W', zone: 'W1', center: [0, 0], outline: [], z: 0,
});

const manifest: Manifest = {
  building: 'test', note: '', floors: [],
  places: [
    place('D1', 'desk', 2), place('D2', 'desk', 2), place('D3', 'desk', 2), place('D4', 'desk', 2),
    place('R1', 'room', 2), place('D5', 'desk', 3),
  ],
};

// Slot 0: D1 booked+used, D2 no-show, D3 walk-in, D4 no data, room busy (ignored), D5 free.
// Slot 1: D1 booked+used, D2 no-show, D3 walk-in, D4 no data, D5 walk-in.
const ids = ['D1', 'D2', 'D3', 'D4', 'R1', 'D5'];
const occ: Occupancy = {
  synthetic: true, slots: ['09:00', '09:30'], slotStarts: [540, 570], slotMinutes: 30,
  places: ids, index: new Map(ids.map((id, i) => [id, i])), teams: [], cleaning: [[], []],
  days: [
    { date: '2026-04-06', label: 'Mon', closed: 'Holiday' },
    { date: '2026-04-07', label: 'Tue', states: ['11', '22', '33', '--', '11', '03'] },
  ],
};

describe('KPIs', () => {
  it('counts desks only and skips desks without data', () => {
    const k = kpis(occ, 1, 0, manifest);
    expect(k.desks).toBe(5); // D1–D5, room excluded
    expect(k.bookingRate).toBe(2 / 4); // D1, D2 of the 4 desks with data
    expect(k.utilisation).toBe(2 / 4); // D1, D3
    expect(k.noShowRate).toBe(1 / 2); // D2 of the 2 booked
    expect(k.counts).toEqual({ known: 4, booked: 2, used: 2, noshow: 1 });
  });

  it('finds the peak of the day', () => {
    const k = kpis(occ, 1, 0, manifest);
    expect(k.peak).toBe(3 / 4);
    expect(k.peakSlot).toBe('09:30');
    expect(k.peakIndex).toBe(1);
  });

  it('can be limited to one floor', () => {
    expect(kpis(occ, 1, 0, manifest, 3).utilisation).toBe(0);
    expect(kpis(occ, 1, 1, manifest, 3).utilisation).toBe(1);
    expect(utilisationByFloor(occ, 1, 1, manifest)).toEqual(new Map([[2, 2 / 3], [3, 1]]));
  });

  it('reports on the selected half hour while anybody is booked or in', () => {
    expect(reportSlot(occ, 1, 0, manifest)).toEqual({ slot: 0, busiest: false });
  });

  it('reports on the busiest half hour when no desk is booked or used', () => {
    // Slot 0: nobody (D4 has no data, the busy room does not count). Slot 1: D1 used. Slot 2: D1, D2 used.
    const quiet: Occupancy = { ...occ, slots: ['08:00', '08:30', '09:00'], slotStarts: [480, 510, 540],
      days: [{ date: '2026-04-07', label: 'Tue', states: ['011', '001', '000', '---', '100', '000'] }] };
    expect(reportSlot(quiet, 0, 0, manifest)).toEqual({ slot: 2, busiest: true });
    expect(reportSlot(quiet, 0, 1, manifest)).toEqual({ slot: 1, busiest: false });
  });

  it('keeps the selected half hour on a day nobody comes', () => {
    expect(reportSlot(occ, 0, 0, manifest)).toEqual({ slot: 0, busiest: false });
  });

  it('counts a desk on a closed floor as a free desk with data', () => {
    // Level 2 closed in slot 1: D1–D4 and the room are 'x'.
    const closed: Occupancy = { ...occ, days: [{ date: '2026-04-07', label: 'Tue', states: ['1x', '2x', '3x', '-x', '1x', '03'] }] };
    expect(stateAt(closed, 0, 1, 'D4')).toBe('closed');
    expect(kpis(closed, 0, 1, manifest).counts).toEqual({ known: 5, booked: 0, used: 1, noshow: 0 });
    expect(utilisationByFloor(closed, 0, 1, manifest)).toEqual(new Map([[2, 0], [3, 1]]));
  });

  it('treats closed days and unknown places as no data', () => {
    expect(stateAt(occ, 0, 0, 'D1')).toBe('unknown');
    expect(stateAt(occ, 1, 0, 'nope')).toBe('unknown');
    expect(kpis(occ, 0, 0, manifest).utilisation).toBe(0);
  });
});
