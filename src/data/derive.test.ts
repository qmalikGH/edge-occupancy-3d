import { describe, expect, it } from 'vitest';
import { cleaningAt, deriveOccupancy, makeDayDeriver } from './derive';
import type { AppTables } from './tables';

const at = (h: number, m = 0) => h * 60 + m;
const slots = Array.from({ length: 48 }, (_, slot) => ({ slot, start_min: slot * 30, label: '', part_of_day: '' }));
slots.forEach((s) => { s.label = `${String(Math.floor(s.start_min / 60)).padStart(2, '0')}:${s.start_min % 60 ? '30' : '00'}`; });
const day = '2026-04-07';

const tables: AppTables = {
  dim_date: [
    { date: '2026-04-06', weekday: 'Mon', week: 1, is_open: false, holiday: 'Easter Monday', note: null, school_holiday: false },
    { date: day, weekday: 'Tue', week: 1, is_open: true, holiday: null, note: 'Test day', school_holiday: false },
  ],
  dim_slot: slots,
  dim_team: [{ team_id: '5-W1', floor: 5, zone: 'W1', people: 3, desks: 2, team_days: 'Tue,Thu' }],
  dim_place: [
    ...['A', 'B', 'C', 'D'].map((id) => ({ place_id: id, kind: 'desk', floor: 5, wing: 'W', zone: 'W1', seats: null, team_id: '5-W1' })),
    { place_id: 'E', kind: 'desk', floor: 6, wing: 'W', zone: 'W1', seats: null, team_id: null },
    { place_id: 'R', kind: 'room', floor: 5, wing: 'W', zone: 'W1', seats: 6, team_id: null },
  ],
  fact_booking: [
    { booking_id: 1, date: day, place_id: 'A', person_id: 'P1', start_min: at(8), end_min: at(17) },
    { booking_id: 2, date: day, place_id: 'C', person_id: 'P3', start_min: at(8), end_min: at(10) },
    { booking_id: 3, date: day, place_id: 'R', person_id: null, start_min: at(10), end_min: at(11) },
    { booking_id: 4, date: day, place_id: 'unknown', person_id: null, start_min: at(10), end_min: at(11) },
    // D: booked for the morning, nobody comes (a whole-day no-show).
    { booking_id: 5, date: day, place_id: 'D', person_id: 'P4', start_min: at(8), end_min: at(12) },
  ],
  fact_presence: [
    // A: in from 09:00, lunch 12:00–12:40, leaves 16:40.
    { date: day, place_id: 'A', person_id: 'P1', start_min: at(9), end_min: at(12) },
    { date: day, place_id: 'A', person_id: 'P1', start_min: at(12, 40), end_min: at(16, 40) },
    // B: sits down without booking, 10:00–10:50.
    { date: day, place_id: 'B', person_id: 'P2', start_min: at(10), end_min: at(10, 50) },
  ],
  fact_sensor_gap: [{ date: day, place_id: 'C', start_min: 0, end_min: 1440 }],
  fact_cleaning: [{ date: day, floor: 5, crew: 1, start_min: at(19), end_min: at(19, 45) }],
};
const occ = deriveOccupancy(tables, ['A', 'B', 'C', 'D', 'E', 'R'], 30);
const state = (place: string, h: number, m = 0) => occ.days[1]?.states?.[occ.index.get(place) ?? -1]?.[(h * 60 + m) / 30];

describe('deriveOccupancy', () => {
  it('builds 48 half-hour slots and keeps closed days without states', () => {
    expect(occ.slots).toHaveLength(48);
    expect(occ.slots[21]).toBe('10:30');
    expect(occ.days[0]).toEqual({ date: '2026-04-06', label: 'Mon', closed: 'Easter Monday' });
    expect(occ.days[1]?.note).toBe('Test day');
    expect(occ.days[1]?.states?.every((s) => s.length === 48)).toBe(true);
  });

  it('compares booking and sensor per half hour (at least half the slot counts)', () => {
    expect(state('A', 7, 30)).toBe('0'); // before the booking
    expect(state('A', 8)).toBe('2'); // booked, not there yet
    expect(state('A', 9)).toBe('1');
    expect(state('A', 12)).toBe('2'); // lunch: 0 minutes present
    expect(state('A', 12, 30)).toBe('1'); // back at 12:40: 20 of 30 minutes
    expect(state('A', 16, 30)).toBe('2'); // left at 16:40: only 10 minutes
    expect(state('A', 17)).toBe('0');
  });

  it('marks walk-ins, empty room bookings and sensor gaps', () => {
    expect(state('B', 10)).toBe('3');
    expect(state('B', 10, 30)).toBe('3'); // 20 minutes
    expect(state('R', 10)).toBe('2');
    expect(state('R', 11)).toBe('0');
    expect(occ.days[1]?.states?.[occ.index.get('C') ?? -1]).toBe('-'.repeat(48));
  });

  it('counts desks per floor for the whole day from the events', () => {
    expect(occ.days[1]?.floorCounts).toEqual([
      // A booked and used, B used without booking, C booked with a sensor gap, D booked and never used; room R not counted.
      { floor: 5, booked: 3, used: 2, bookedUnused: 1, bookedNoData: 1 },
      { floor: 6, booked: 0, used: 0, bookedUnused: 0, bookedNoData: 0 },
    ]);
    expect(occ.days[0]?.floorCounts).toBeUndefined(); // closed day
  });

  it('counts a booked desk with a sensor gap as booked, although its half hours say "no data"', () => {
    expect(occ.days[1]?.states?.[occ.index.get('C') ?? -1]).toBe('-'.repeat(48));
    expect(occ.days[1]?.floorCounts?.[0]?.booked).toBe(3);
  });

  it('carries teams and cleaning rounds', () => {
    expect(occ.teams).toEqual([{ id: '5-W1', floor: 5, zone: 'W1', people: 3, desks: 2, anchorDays: ['Tue', 'Thu'] }]);
    expect(cleaningAt(occ.cleaning[1] ?? [], at(19, 30))).toEqual(new Set([5]));
    expect(cleaningAt(occ.cleaning[1] ?? [], at(20))).toEqual(new Set());
  });
});

describe('a day with a closed floor', () => {
  const deriveDay = makeDayDeriver(tables.dim_slot, tables.dim_place, ['A', 'B', 'C', 'D', 'E', 'R'], 30);
  const events = {
    bookings: tables.fact_booking.filter((r) => r.date === day),
    presence: tables.fact_presence.filter((r) => r.date === day),
    gaps: tables.fact_sensor_gap.filter((r) => r.date === day),
  };
  const of = (d: ReturnType<typeof deriveDay>, place: string) => d.states?.[['A', 'B', 'C', 'D', 'E', 'R'].indexOf(place)] ?? '';

  it('gives the same day as deriveOccupancy without closures', () => {
    expect(deriveDay({ date: day, label: 'Tue', note: 'Test day' }, events)).toEqual(occ.days[1]);
  });

  it('marks the half hours of the closed floor as closed, also over sensor gaps', () => {
    const d = deriveDay({ date: day, label: 'Tue' }, events, [{ floor: 5, from: at(11), to: at(14) }]);
    const base = occ.days[1]?.states ?? [];
    for (const place of ['A', 'B', 'C', 'D', 'R']) {
      const s = of(d, place), b = base[['A', 'B', 'C', 'D', 'E', 'R'].indexOf(place)] ?? '';
      expect(s.slice(22, 28)).toBe('x'.repeat(6));
      expect(s.slice(0, 22)).toBe(b.slice(0, 22));
      expect(s.slice(28)).toBe(b.slice(28));
    }
    expect(of(d, 'E')).toBe('0'.repeat(48)); // level 6 stays open
  });

  it('uses the half rule: closed for at least half of the slot', () => {
    expect(of(deriveDay({ date: day, label: 'Tue' }, events, [{ floor: 5, from: at(11, 10), to: 1440 }]), 'A')[22]).toBe('x');
    expect(of(deriveDay({ date: day, label: 'Tue' }, events, [{ floor: 5, from: at(11, 20), to: 1440 }]), 'A')[22]).toBe('1');
  });
});
