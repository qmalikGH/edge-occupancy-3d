/**
 * Checks that the generated tables are consistent and show the patterns the README promises. Runs the real
 * simulation on the real catalogue, so the pattern checks are statistical with generous margins.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deriveOccupancy } from '../src/data/derive.ts';
import { floorPlanForDay, officeFloors } from '../src/data/floorsNeeded.ts';
import { parseManifest } from '../src/data/manifest.ts';
import { kpis } from '../src/data/occupancy.ts';
import { ASSUMPTIONS } from './assumptions.ts';
import type { DayPattern } from './daypattern.ts';
import { simulate } from './simulate.ts';

const manifest = parseManifest(JSON.parse(readFileSync('public/manifest.json', 'utf8')));
const calibration = JSON.parse(readFileSync('tools/calibration.json', 'utf8')) as { dayPattern: DayPattern; slots: string[]; presence: number[] };
const tables = simulate(manifest, calibration.dayPattern);
const ids = manifest.places.map((p) => p.id);
const occ = deriveOccupancy(tables, ids, ASSUMPTIONS.slots.minutes);

const slot = (label: string) => {
  const i = occ.slots.indexOf(label);
  if (i < 0) throw new Error(`no slot ${label}`);
  return i;
};
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
/** Indices of open days without a special note, optionally for some weekdays only. */
const ordinary = (...labels: string[]) =>
  occ.days.flatMap((d, i) => (!d.closed && !d.note && (labels.length === 0 || labels.includes(d.label)) ? [i] : []));
const util = (day: number, at: string) => kpis(occ, day, slot(at), manifest).utilisation;
const booked = (day: number, at: string) => kpis(occ, day, slot(at), manifest).bookingRate;

describe('tables', () => {
  it('are reproducible: same seed, same tables; other seed, other tables', () => {
    expect(JSON.stringify(simulate(manifest, calibration.dayPattern))).toBe(JSON.stringify(tables));
    const other = simulate(manifest, calibration.dayPattern, { ...ASSUMPTIONS, seed: ASSUMPTIONS.seed + 1 });
    expect(JSON.stringify(other.fact_presence)).not.toBe(JSON.stringify(tables.fact_presence));
  });

  it('cover eight weeks of weekdays with Dutch holidays closed', () => {
    expect(tables.dim_date).toHaveLength(40);
    expect(tables.dim_date[0]?.date).toBe('2026-04-06');
    expect(tables.dim_date.at(-1)?.date).toBe('2026-05-29');
    expect(tables.dim_date.filter((d) => !d.is_open).map((d) => d.date)).toEqual(['2026-04-06', '2026-04-27', '2026-05-14', '2026-05-25']);
    expect(tables.dim_date.filter((d) => d.school_holiday && d.is_open).map((d) => d.date)).toEqual(['2026-04-28', '2026-04-29', '2026-04-30', '2026-05-01']);
    expect(tables.dim_slot).toHaveLength(48);
  });

  it('only reference existing dates, places, people and teams', () => {
    const open = new Set(tables.dim_date.filter((d) => d.is_open).map((d) => d.date));
    const places = new Set(tables.dim_place.map((p) => p.place_id));
    const people = new Set(tables.dim_person.map((p) => p.person_id));
    const teams = new Set(tables.dim_team.map((t) => t.team_id));
    const floors = new Set(tables.dim_floor.map((f) => f.floor));
    expect(tables.dim_place.map((p) => p.place_id)).toEqual(ids);
    for (const r of [...tables.fact_booking, ...tables.fact_presence]) {
      expect(open.has(r.date) && places.has(r.place_id) && (r.person_id === null || people.has(r.person_id))).toBe(true);
    }
    for (const r of tables.fact_sensor_gap) expect(open.has(r.date) && places.has(r.place_id)).toBe(true);
    for (const r of tables.fact_cleaning) expect(open.has(r.date) && floors.has(r.floor)).toBe(true);
    for (const p of tables.dim_person) expect(teams.has(p.team_id)).toBe(true);
    for (const p of tables.dim_place) expect(p.team_id === null || teams.has(p.team_id)).toBe(true);
    expect(new Set(tables.fact_booking.map((b) => b.booking_id)).size).toBe(tables.fact_booking.length);
  });

  it('have valid times and no double bookings', () => {
    for (const r of [...tables.fact_booking, ...tables.fact_presence, ...tables.fact_cleaning]) {
      expect(r.start_min).toBeGreaterThanOrEqual(0);
      expect(r.end_min).toBeLessThanOrEqual(24 * 60);
      expect(r.end_min).toBeGreaterThan(r.start_min);
    }
    const seen = new Map<string, [number, number][]>();
    for (const b of tables.fact_booking) {
      const key = `${b.date}|${b.place_id}`;
      for (const [s, e] of seen.get(key) ?? []) expect(b.start_min >= e || b.end_min <= s).toBe(true);
      seen.set(key, [...(seen.get(key) ?? []), [b.start_min, b.end_min]]);
    }
    // Nobody sits at two desks on the same day.
    const deskOf = new Map<string, string>();
    for (const p of tables.fact_presence) {
      if (!p.person_id) continue;
      const key = `${p.date}|${p.person_id}`;
      expect(deskOf.get(key) ?? p.place_id).toBe(p.place_id);
      deskOf.set(key, p.place_id);
    }
  });
});

describe('patterns', () => {
  const peakBy = (label: string) => mean(ordinary(label).map((d) => kpis(occ, d, 0, manifest).peak));

  it('is busiest Tuesday to Thursday and quiet on Friday', () => {
    const [mon, tue, wed, thu, fri] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map(peakBy) as number[];
    for (const midweek of [tue, wed, thu]) expect(midweek).toBeGreaterThan((mon as number) + 0.1);
    expect(mon).toBeGreaterThan((fri as number) + 0.1);
    expect(tue).toBeGreaterThan(0.55);
    expect(fri).toBeLessThan(0.3);
  });

  it('fills a team’s zone on its team days', () => {
    const teamOf = new Map(tables.dim_place.map((p) => [p.place_id, p.team_id]));
    const anchors = new Map(tables.dim_team.map((t) => [t.team_id, new Set(t.team_days.split(','))]));
    const on = [0, 0], off = [0, 0];
    for (const d of ordinary('Tue', 'Wed', 'Thu')) {
      const day = occ.days[d];
      day?.states?.forEach((s, i) => {
        const team = anchors.get(teamOf.get(ids[i] ?? '') ?? '');
        if (!team) return;
        const c = s[slot('10:30')];
        const bucket = team.has(day.label) ? on : off;
        bucket[0] = (bucket[0] ?? 0) + (c === '1' || c === '3' ? 1 : 0);
        bucket[1] = (bucket[1] ?? 0) + 1;
      });
    }
    expect((on[0] ?? 0) / (on[1] ?? 1)).toBeGreaterThan((off[0] ?? 0) / (off[1] ?? 1) + 0.1);
  });

  it('follows the time-of-day curve of the reference building, including the lunch dip', () => {
    const days = ordinary('Tue', 'Wed', 'Thu');
    const curve = calibration.slots.map((s) => mean(days.map((d) => util(d, s))));
    const top = Math.max(...curve);
    const diff = curve.map((v, i) => Math.abs(v / top - (calibration.presence[i] ?? 0)));
    expect(mean(diff)).toBeLessThan(0.05);
    const lunch = mean(days.map((d) => util(d, '12:30')));
    expect(lunch).toBeLessThan(0.85 * mean([...days.map((d) => util(d, '10:30')), ...days.map((d) => util(d, '14:00'))]));
  });

  it('is empty at night, apart from the cleaning rounds in the evening', () => {
    for (const d of ordinary()) {
      for (const at of ['00:00', '03:00', '05:30', '21:30', '23:30']) expect(util(d, at)).toBe(0);
      const rounds = occ.cleaning[d] ?? [];
      expect(new Set(rounds.map((r) => r.floor)).size).toBe(manifest.floors.length);
      expect(Math.min(...rounds.map((r) => r.start_min))).toBeGreaterThanOrEqual(18 * 60 + 30);
      expect(Math.max(...rounds.map((r) => r.end_min))).toBeLessThan(24 * 60);
    }
  });

  it('dips in the school holiday and on the bridge day', () => {
    const normalMidweek = mean(ordinary('Tue', 'Wed', 'Thu').map((d) => booked(d, '10:00')));
    const holidayMidweek = mean(occ.days.flatMap((d, i) => (d.note === 'School holiday' && d.label !== 'Fri' ? [booked(i, '10:00')] : [])));
    expect(holidayMidweek).toBeLessThan(0.85 * normalMidweek);
    const bridge = occ.days.findIndex((d) => d.date === '2026-05-15');
    expect(booked(bridge, '10:00')).toBeLessThan(0.6 * mean(ordinary('Fri').map((d) => booked(d, '10:00'))));
  });

  it('has no-shows and walk-ins in plausible ranges', () => {
    const at10 = ordinary().map((d) => kpis(occ, d, slot('10:00'), manifest));
    expect(mean(at10.map((k) => k.noShowRate))).toBeGreaterThan(0.05);
    expect(mean(at10.map((k) => k.noShowRate))).toBeLessThan(0.35);
    // Whole-day no-shows: a desk booking without any presence at that desk that day.
    const desks = new Set(manifest.places.filter((p) => p.kind === 'desk').map((p) => p.id));
    const blind = new Set(tables.fact_sensor_gap.map((g) => `${g.date}|${g.place_id}`));
    const present = new Set(tables.fact_presence.map((p) => `${p.date}|${p.place_id}`));
    const deskBookings = tables.fact_booking.filter((b) => desks.has(b.place_id) && !blind.has(`${b.date}|${b.place_id}`));
    const ghosts = deskBookings.filter((b) => !present.has(`${b.date}|${b.place_id}`)).length;
    expect(ghosts / deskBookings.length).toBeGreaterThan(0.05);
    expect(ghosts / deskBookings.length).toBeLessThan(0.2);
    let walkIns = 0, used = 0;
    for (const d of ordinary()) {
      occ.days[d]?.states?.forEach((s, i) => {
        if (!desks.has(ids[i] ?? '')) return;
        const c = s[slot('10:00')];
        if (c === '1' || c === '3') used++;
        if (c === '3') walkIns++;
      });
    }
    expect(walkIns / used).toBeGreaterThan(0.05);
    expect(walkIns / used).toBeLessThan(0.3);
    const deskDays = desks.size * ordinary().length;
    expect(tables.fact_sensor_gap.length).toBeGreaterThan(0);
    expect(tables.fact_sensor_gap.length / deskDays).toBeLessThan(0.01);
  });

  it('books meeting rooms mostly mid-morning and mid-afternoon, more on busy days', () => {
    const rooms = manifest.places.flatMap((p, i) => (p.kind === 'room' ? [i] : []));
    const roomShare = (labels: string[], at: string) =>
      mean(ordinary(...labels).map((d) => rooms.filter((i) => /[12]/.test(occ.days[d]?.states?.[i]?.[slot(at)] ?? '')).length / rooms.length));
    expect(roomShare(['Tue'], '10:30')).toBeGreaterThan(roomShare(['Tue'], '12:30'));
    expect(roomShare(['Tue'], '10:30')).toBeGreaterThan(roomShare(['Fri'], '10:30'));
    expect(roomShare(['Tue'], '10:30')).toBeGreaterThan(0.3);
  });
});

describe('floors needed', () => {
  const dayOf = (date: string) => occ.days.findIndex((d) => d.date === date);

  it('counts levels 2 to 14 as office floors', () => {
    expect(officeFloors(occ)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  });

  it('keeps three floors open on Friday 24 April', () => {
    expect(floorPlanForDay(occ, dayOf('2026-04-24'), manifest)).toEqual({
      booked: 327, needed: 393, open: [3, 7, 12], openDesks: 428, moved: 225, floors: 13, desks: 1596, used: 320,
    });
  });

  it('never has more desks in use than the open floors hold', () => {
    const open = occ.days.flatMap((d, i) => (d.closed ? [] : [i]));
    expect(open).toHaveLength(36);
    for (const i of open) {
      const plan = floorPlanForDay(occ, i, manifest);
      expect(plan && plan.used <= plan.openDesks).toBe(true);
    }
  });

  it('has nothing to say about a closed day', () => {
    expect(floorPlanForDay(occ, dayOf('2026-04-27'), manifest)).toBeNull();
  });
});
