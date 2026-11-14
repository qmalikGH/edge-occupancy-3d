/**
 * Checks that the generated data shows the patterns the README promises. Runs the real simulation on the
 * real catalogue, so these are statistical checks with generous margins, not exact numbers.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseManifest } from '../src/data/manifest.ts';
import { fromFile, kpis, validateOccupancy } from '../src/data/occupancy.ts';
import { ASSUMPTIONS } from './assumptions.ts';
import { buildCalendar } from './calendar.ts';
import type { DayPattern } from './daypattern.ts';
import { simulate } from './simulate.ts';

const manifest = parseManifest(JSON.parse(readFileSync('public/manifest.json', 'utf8')));
const calibration = JSON.parse(readFileSync('tools/calibration.json', 'utf8')) as { dayPattern: DayPattern; presence: number[] };
const file = simulate(manifest, calibration.dayPattern);
const occ = fromFile(file);

const slot = (label: string) => {
  const i = file.slots.indexOf(label);
  if (i < 0) throw new Error(`no slot ${label}`);
  return i;
};
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
/** Indices of open days without a special note, optionally for some weekdays only. */
const ordinary = (...labels: string[]) =>
  file.days.flatMap((d, i) => (!d.closed && !d.note && (labels.length === 0 || labels.includes(d.label)) ? [i] : []));
const util = (day: number, at: string) => kpis(occ, day, slot(at), manifest).utilisation;
const booked = (day: number, at: string) => kpis(occ, day, slot(at), manifest).bookingRate;

describe('generator output', () => {
  it('is reproducible: same seed, same file; other seed, other file', () => {
    expect(JSON.stringify(simulate(manifest, calibration.dayPattern))).toBe(JSON.stringify(file));
    const other = simulate(manifest, calibration.dayPattern, { ...ASSUMPTIONS, seed: ASSUMPTIONS.seed + 1 });
    expect(JSON.stringify(other)).not.toBe(JSON.stringify(file));
  });

  it('follows the data contract and covers every place of the catalogue', () => {
    expect(() => validateOccupancy(file)).not.toThrow();
    expect(file.synthetic).toBe(true);
    expect(file.places).toEqual(manifest.places.map((p) => p.id));
    expect(file.slots[0]).toBe('07:00');
    expect(file.slots).toHaveLength(24);
  });

  it('covers eight weeks of weekdays with Dutch holidays closed', () => {
    expect(file.days).toHaveLength(40);
    expect(file.days[0]?.date).toBe('2026-04-06');
    expect(file.days.at(-1)?.date).toBe('2026-05-29');
    expect(file.days.filter((d) => d.closed).map((d) => d.date)).toEqual(['2026-04-06', '2026-04-27', '2026-05-14', '2026-05-25']);
    const calendar = buildCalendar(ASSUMPTIONS.calendar);
    expect(calendar.filter((d) => d.schoolHoliday && !d.closed).map((d) => d.date)).toEqual(['2026-04-28', '2026-04-29', '2026-04-30', '2026-05-01']);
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
    const teamOf = new Map(manifest.places.map((p) => [p.id, `${p.floor}-${p.zone}`]));
    const anchors = new Map(file.teams.map((t) => [t.id, new Set(t.anchorDays)]));
    const on = [0, 0], off = [0, 0];
    for (const d of ordinary('Tue', 'Wed', 'Thu')) {
      const day = file.days[d];
      day?.states?.forEach((s, i) => {
        const team = anchors.get(teamOf.get(file.places[i] ?? '') ?? '');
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
    const curve = file.slots.map((s) => mean(days.map((d) => util(d, s))));
    const top = Math.max(...curve);
    const diff = curve.map((v, i) => Math.abs(v / top - (calibration.presence[i] ?? 0)));
    expect(mean(diff)).toBeLessThan(0.05);
    const lunch = curve[slot('12:30')] ?? 0;
    expect(lunch).toBeLessThan(0.85 * mean([curve[slot('10:30')] ?? 0, curve[slot('14:00')] ?? 0]));
  });

  it('dips in the school holiday and on the bridge day', () => {
    const normalMidweek = mean(ordinary('Tue', 'Wed', 'Thu').map((d) => booked(d, '10:00')));
    const holidayMidweek = mean(file.days.flatMap((d, i) => (d.note === 'School holiday' && d.label !== 'Fri' ? [booked(i, '10:00')] : [])));
    expect(holidayMidweek).toBeLessThan(0.85 * normalMidweek);
    const bridge = file.days.findIndex((d) => d.date === '2026-05-15');
    expect(booked(bridge, '10:00')).toBeLessThan(0.6 * mean(ordinary('Fri').map((d) => booked(d, '10:00'))));
  });

  it('has no-shows and walk-ins in plausible ranges', () => {
    const at10 = ordinary().map((d) => kpis(occ, d, slot('10:00'), manifest));
    expect(mean(at10.map((k) => k.noShowRate))).toBeGreaterThan(0.05);
    expect(mean(at10.map((k) => k.noShowRate))).toBeLessThan(0.35);
    // Whole-day no-shows: booked, never used.
    let bookedDays = 0, ghosts = 0, walkIns = 0, used = 0, missing = 0, cells = 0;
    for (const d of file.days) {
      d.states?.forEach((s, i) => {
        if (manifest.places[i]?.kind !== 'desk') return;
        cells++;
        if (s.includes('-')) { missing++; return; }
        if (/[12]/.test(s)) { bookedDays++; if (!/[13]/.test(s)) ghosts++; }
        const c = s[slot('10:00')];
        if (c === '1' || c === '3') used++;
        if (c === '3') walkIns++;
      });
    }
    expect(ghosts / bookedDays).toBeGreaterThan(0.05);
    expect(ghosts / bookedDays).toBeLessThan(0.2);
    expect(walkIns / used).toBeGreaterThan(0.05);
    expect(walkIns / used).toBeLessThan(0.3);
    expect(missing / cells).toBeGreaterThan(0);
    expect(missing / cells).toBeLessThan(0.01);
  });

  it('books meeting rooms mostly mid-morning and mid-afternoon, more on busy days', () => {
    const rooms = manifest.places.flatMap((p, i) => (p.kind === 'room' ? [i] : []));
    const roomShare = (labels: string[], at: string) =>
      mean(ordinary(...labels).map((d) => rooms.filter((i) => /[12]/.test(file.days[d]?.states?.[i]?.[slot(at)] ?? '')).length / rooms.length));
    expect(roomShare(['Tue'], '10:30')).toBeGreaterThan(roomShare(['Tue'], '12:30'));
    expect(roomShare(['Tue'], '10:30')).toBeGreaterThan(roomShare(['Fri'], '10:30'));
    expect(roomShare(['Tue'], '10:30')).toBeGreaterThan(0.3);
  });
});
