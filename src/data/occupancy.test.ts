import { describe, expect, it } from 'vitest';
import { fromFile, kpis, stateAt, utilisationByFloor, validateOccupancy } from './occupancy';
import type { Manifest, OccupancyFile, Place } from './types';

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
const file: OccupancyFile = {
  synthetic: true, version: 2, seed: 1, source: 'test', slots: ['09:00', '09:30'], slotMinutes: 30,
  places: ['D1', 'D2', 'D3', 'D4', 'R1', 'D5'],
  teams: [],
  days: [
    { date: '2026-04-06', label: 'Mon', closed: 'Holiday' },
    { date: '2026-04-07', label: 'Tue', states: ['11', '22', '33', '--', '11', '03'] },
  ],
};
const occ = fromFile(file);

describe('KPIs', () => {
  it('counts desks only and skips desks without data', () => {
    const k = kpis(occ, 1, 0, manifest);
    expect(k.desks).toBe(5); // D1–D5, room excluded
    expect(k.bookingRate).toBe(2 / 4); // D1, D2 of the 4 desks with data
    expect(k.utilisation).toBe(2 / 4); // D1, D3
    expect(k.noShowRate).toBe(1 / 2); // D2 of the 2 booked
  });

  it('finds the peak of the day', () => {
    const k = kpis(occ, 1, 0, manifest);
    expect(k.peak).toBe(3 / 4);
    expect(k.peakSlot).toBe('09:30');
  });

  it('can be limited to one floor', () => {
    expect(kpis(occ, 1, 0, manifest, 3).utilisation).toBe(0);
    expect(kpis(occ, 1, 1, manifest, 3).utilisation).toBe(1);
    expect(utilisationByFloor(occ, 1, 1, manifest)).toEqual(new Map([[2, 2 / 3], [3, 1]]));
  });

  it('treats closed days and unknown places as no data', () => {
    expect(stateAt(occ, 0, 0, 'D1')).toBe('unknown');
    expect(stateAt(occ, 1, 0, 'nope')).toBe('unknown');
    expect(kpis(occ, 0, 0, manifest).utilisation).toBe(0);
  });
});

describe('validateOccupancy', () => {
  it('accepts a correct file', () => {
    expect(validateOccupancy(file)).toBe(file);
  });

  it('rejects files that break the contract', () => {
    expect(() => validateOccupancy({ ...file, version: 1 })).toThrow(/version 2/);
    expect(() => validateOccupancy({ ...file, synthetic: false })).toThrow(/synthetic/);
    const short = { ...file, days: [{ date: '2026-04-07', label: 'Tue', states: ['11'] }] };
    expect(() => validateOccupancy(short)).toThrow(/expected 6 state strings/);
    const badChar = { ...file, days: [{ date: '2026-04-07', label: 'Tue', states: ['1x', '22', '33', '--', '11', '03'] }] };
    expect(() => validateOccupancy(badChar)).toThrow(/bad state string/);
  });
});
