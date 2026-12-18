/**
 * Checks that the generated tables are consistent and show the patterns the README promises. Runs the real
 * simulation on the real catalogue, so the pattern checks are statistical with generous margins.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deriveOccupancy, makeDayDeriver } from '../src/data/derive.ts';
import { floorPlanForDay, officeFloors } from '../src/data/floorsNeeded.ts';
import { parseManifest } from '../src/data/manifest.ts';
import { kpis } from '../src/data/occupancy.ts';
import { TABLE_NAMES, type TableName } from '../src/data/tables.ts';
import { ASSUMPTIONS } from './assumptions.ts';
import type { DayPattern } from './daypattern.ts';
import { fileMetadata, tableToParquet } from './parquet.ts';
import { buildWorld, type DayRows, simulate, simulateDay } from './simulate.ts';
import type { FloorAction } from '../src/data/actions.ts';
import { ruleActions, type RunFigures, runFigures } from '../src/data/runs.ts';
import { createWhatIf } from '../src/data/whatIf.ts';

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

/**
 * SHA-256 of every Parquet file as `npm run generate` writes it. A change here means the published data changes. If
 * that is intended (new assumptions, a new column), update the hashes in the same commit and say so; otherwise the
 * simulation changed by accident (e.g. a random draw moved).
 */
const PARQUET_SHA256: Record<TableName, string> = {
  dim_date: 'd5d177fd4d558150e7208cd64cd3c4ca647b56050a6d2c86135c2a84975ded34',
  dim_slot: '12286f679ab32fdb822039e4884c4e19e2bfdf91199ee52af190dbdff25fd92d',
  dim_floor: '2eabe7cd9113de1e68dd0ddb555da5e589ec6b5f139a71ff8811833ab348bf24',
  dim_place: '3fd6bbb0f86da33aa435a17c2b87f4d254febfdf4c4ef8a64767c9b6f972ea27',
  dim_team: '031f1728af52b1964dd2817235261f63d9ad96badb0f07856b093dab7969a440',
  dim_person: '888faca8a10505a37da4328f04cd61d2ca31025829455e048538d11ac019b78f',
  fact_booking: 'c5381f83e473d75f11fe8ed3eb72e21b97828657b5f122e92fd8897e2ae16855',
  fact_presence: '0712bc04742add86c078e8fbdf4a531459f37b6e977359707cf85252e24aa5c5',
  fact_sensor_gap: '000c99e9ccb29caf1b7f6a9f1a02ba5bc6422dc6b3222cd3a18b61027c93d90e',
  fact_cleaning: 'ad42ca6c97e9bc716baf784a09d3f207227589e3f7f2ca96678a15b2f258ba85',
};

describe('tables', () => {
  it('give exactly the published Parquet files (pinned checksums)', () => {
    const sha = (name: TableName) =>
      createHash('sha256').update(new Uint8Array(tableToParquet(name, tables[name], fileMetadata(ASSUMPTIONS.seed)))).digest('hex');
    expect(Object.fromEntries(TABLE_NAMES.map((n) => [n, sha(n)]))).toEqual(PARQUET_SHA256);
  });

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

describe('actions: a day recalculated after closing a floor', () => {
  const world = buildWorld(manifest, calibration.dayPattern);
  const DATE = '2026-04-21'; // an ordinary Tuesday
  const T = 11 * 60;
  const close = (floor: number, minute = T): FloorAction => ({ kind: 'close', floor, minute });
  const open = (floor: number, minute: number): FloorAction => ({ kind: 'open', floor, minute });
  const base = simulateDay(world, DATE);
  const closed = simulateDay(world, DATE, [close(8)]);
  const floorOf = new Map(manifest.places.map((p) => [p.id, p.floor]));
  const isDesk = new Set(manifest.places.filter((p) => p.kind === 'desk').map((p) => p.id));
  const office = new Set(tables.dim_team.map((t) => t.floor));
  const blind = new Set(base.gaps.map((g) => g.place_id));
  type Row = { place_id: string; person_id?: string | null; start_min: number; end_min: number };
  const factRows = (d: DayRows): Row[] => [...d.bookings, ...d.presence, ...d.gaps, ...d.cleaning.map((c) => ({ ...c, place_id: `floor ${c.floor}` }))];
  /** Every row cut off at minute t, as sorted JSON. */
  const before = (rows: Row[], t: number) => rows.filter((r) => r.start_min < t).map((r) => JSON.stringify({ ...r, end_min: Math.min(r.end_min, t) })).sort();
  const people = (rows: Row[], keep: (r: Row) => boolean) => new Set(rows.filter(keep).map((r) => r.person_id).filter((p): p is string => !!p));
  const json = (d: DayRows) => JSON.stringify([d.bookings, d.presence, d.gaps, d.cleaning]);

  it('gives exactly the tables’ rows for every open day without actions', () => {
    const open = tables.dim_date.filter((d) => d.is_open).map((d) => d.date);
    expect(open).toHaveLength(36);
    for (const date of open) {
      const day = simulateDay(world, date);
      const of = <R extends { date: string }>(rows: R[]) => rows.filter((r) => r.date === date);
      expect(JSON.stringify(day.bookings)).toBe(JSON.stringify(of(tables.fact_booking).map(({ booking_id: _, ...b }) => b)));
      expect(JSON.stringify(day.presence)).toBe(JSON.stringify(of(tables.fact_presence)));
      expect(JSON.stringify(day.gaps)).toBe(JSON.stringify(of(tables.fact_sensor_gap)));
      expect(JSON.stringify(day.cleaning)).toBe(JSON.stringify(of(tables.fact_cleaning)));
      expect(day.changes).toBeUndefined();
    }
  });

  it('changes nothing with actions that do nothing, or at night', () => {
    for (const actions of [[open(8, 600)], [close(1)], [close(8), open(8, T)], [close(8, 22 * 60)]]) {
      const day = simulateDay(world, DATE, actions);
      expect(json(day)).toBe(json(base));
      expect(day.changes?.moves).toEqual([]);
    }
    expect(simulateDay(world, DATE, [close(8, 22 * 60)]).changes?.closures).toEqual([{ floor: 8, from: 22 * 60, to: 24 * 60 }]);
  });

  it('gives the same day for the same actions', () => {
    const actions = [close(8), close(5, 700), open(8, 840)];
    expect(json(simulateDay(world, DATE, actions))).toBe(json(simulateDay(world, DATE, actions)));
    expect(simulateDay(world, DATE, actions).changes).toEqual(simulateDay(world, DATE, actions).changes);
  });

  it('changes nothing before the closing time', () => {
    expect(before(factRows(closed), T)).toEqual(before(factRows(base), T));
    const later = simulateDay(world, DATE, [close(8), close(5, 14 * 60)]);
    expect(before(factRows(later), 14 * 60)).toEqual(before(factRows(closed), 14 * 60));
  });

  it('leaves nobody and no booking on the closed floor', () => {
    const on8 = [...closed.bookings, ...closed.presence].filter((r) => floorOf.get(r.place_id) === 8);
    expect(on8.length).toBeGreaterThan(0);
    expect(on8.every((r) => r.end_min <= T)).toBe(true);
    // Meetings on the floor: the ones running at 11:00 end then, later ones do not take place.
    const rooms = base.bookings.filter((r) => floorOf.get(r.place_id) === 8 && !isDesk.has(r.place_id));
    expect(rooms.some((r) => r.start_min < T && r.end_min > T)).toBe(true);
    for (const r of rooms.filter((r) => r.start_min < T && r.end_min > T)) {
      expect(closed.bookings).toContainEqual({ ...r, end_min: T });
    }
  });

  it('keeps one person per desk and nobody at two desks at once', () => {
    const userOf = new Map<string, string>();
    const spans = new Map<string, Row[]>();
    for (const r of [...closed.bookings, ...closed.presence]) {
      if (!r.person_id) continue;
      expect(userOf.get(r.place_id) ?? r.person_id).toBe(r.person_id);
      userOf.set(r.place_id, r.person_id);
    }
    for (const rows of [closed.bookings, closed.presence]) {
      spans.clear();
      for (const r of rows) if (r.person_id) spans.set(r.person_id, [...(spans.get(r.person_id) ?? []), r]);
      for (const list of spans.values()) {
        list.sort((x, y) => x.start_min - y.start_min);
        for (let i = 1; i < list.length; i++) expect((list[i - 1] as Row).end_min).toBeLessThanOrEqual((list[i] as Row).start_min);
      }
    }
  });

  it('moves everybody with a desk or booking on the floor after the closing time, or sends them home', () => {
    const c = closed.changes;
    if (!c) throw new Error('no changes');
    const expected = people([...base.bookings, ...base.presence], (r) => floorOf.get(r.place_id) === 8 && isDesk.has(r.place_id) && r.end_min > T);
    const movedPeople = new Set(c.moves.map((m) => m.person_id));
    for (const p of expected) expect(movedPeople.has(p)).toBe(true);
    // People at a desk without sensor data are not in the presence rows; the moves still name them.
    for (const m of c.moves) expect(expected.has(m.person_id) || blind.has(m.from)).toBe(true);
    expect(c.moves.every((m) => floorOf.get(m.from) === 8 && m.minute >= T)).toBe(true);
    expect(c.moved + c.withoutDesk).toBe(movedPeople.size);
    expect(c.moved).toBeGreaterThan(50); // a busy Tuesday: Level 8 is well used at 11:00 …
    expect(c.withoutDesk).toBe(0); // … and the other floors have room
    // New desks are on open office floors, were unused that day, and nobody gets two.
    const usedBefore = new Set([...base.bookings, ...base.presence].map((r) => r.place_id));
    const targets = c.moves.flatMap((m) => (m.to ? [m.to] : []));
    expect(new Set(targets).size).toBe(targets.length);
    for (const to of targets) {
      expect(office.has(floorOf.get(to) ?? -1) && floorOf.get(to) !== 8 && isDesk.has(to) && !usedBefore.has(to)).toBe(true);
    }
  });

  it('lets people who are in at the closing time sit down after the walk', () => {
    const walk = ASSUMPTIONS.moves.walkMinutes;
    const inAt11 = closed.changes?.moves.filter((m) => m.minute === T && m.to && base.presence.some((r) => r.person_id === m.person_id && r.start_min < T && r.end_min > T + walk)) ?? [];
    expect(inAt11.length).toBeGreaterThan(20);
    for (const m of inAt11) {
      const first = closed.presence.filter((r) => r.place_id === m.to && r.person_id === m.person_id).sort((x, y) => x.start_min - y.start_min)[0];
      expect(first?.start_min).toBe(T + walk);
    }
    // Bookings move with them: the old one ends at 11:00, a new one on the new desk covers the rest.
    const booked = closed.changes?.moves.find((m) => m.to && base.bookings.some((b) => b.person_id === m.person_id && b.start_min < T && b.end_min > T));
    const old = base.bookings.find((b) => b.person_id === booked?.person_id);
    expect(closed.bookings).toContainEqual({ ...old, end_min: T });
    expect(closed.bookings).toContainEqual({ ...old, place_id: booked?.to, start_min: T });
  });

  it('lets later walk-ins use a reopened floor again', () => {
    const [from, to] = [8 * 60, 9 * 60]; // walk-ins on Level 8 arrive before 09:30 that day
    const reopened = simulateDay(world, DATE, [close(8, from), open(8, to)]);
    const onFloor = [...reopened.bookings, ...reopened.presence].filter((r) => floorOf.get(r.place_id) === 8);
    expect(onFloor.some((r) => r.start_min < to && r.end_min > from)).toBe(false);
    const bookers = people(base.bookings, () => true);
    const lateWalkIns = base.presence.filter((r) => floorOf.get(r.place_id) === 8 && isDesk.has(r.place_id) && r.person_id && !bookers.has(r.person_id)
      && Math.min(...base.presence.filter((x) => x.person_id === r.person_id).map((x) => x.start_min)) >= to);
    expect(lateWalkIns.length).toBeGreaterThan(0);
    for (const r of lateWalkIns) expect(reopened.presence).toContainEqual(r);
    // Nobody moves back: bookings moved at 08:00 stay on their new desks.
    expect(reopened.bookings.filter((r) => floorOf.get(r.place_id) === 8 && isDesk.has(r.place_id) && r.end_min > from)).toEqual([]);
  });

  it('leaves everybody arriving later without a desk when all office floors close', () => {
    const all = simulateDay(world, DATE, [...office].map((f) => close(f)));
    expect(all.changes?.moved).toBe(0);
    // Actions at the same minute act together: everybody is sent home once, nobody first to another closing floor.
    expect(all.changes?.withoutDesk).toBe(all.changes?.moves.length);
    expect(all.changes?.moves.every((m) => m.to === null)).toBe(true);
    const deskRows = [...all.bookings, ...all.presence].filter((r) => office.has(floorOf.get(r.place_id) ?? -1));
    expect(deskRows.every((r) => r.end_min <= T)).toBe(true);
    const arrivingLater = people(base.presence, (r) => office.has(floorOf.get(r.place_id) ?? -1) && isDesk.has(r.place_id) && r.start_min >= T);
    const home = new Set(all.changes?.moves.filter((m) => m.to === null).map((m) => m.person_id));
    for (const p of arrivingLater) expect(home.has(p)).toBe(true);
    expect(arrivingLater.size).toBeGreaterThan(50);
  });
});

describe('the day recalculated in the browser (src/data/whatIf.ts)', () => {
  const whatIf = createWhatIf(manifest, makeDayDeriver(tables.dim_slot, tables.dim_place, ids, ASSUMPTIONS.slots.minutes));
  const day = occ.days.findIndex((d) => d.date === '2026-04-21');
  const base = occ.days[day];
  if (!base) throw new Error('no day');

  it('derives exactly the loaded day when the actions change nothing, on every open day', () => {
    for (const d of occ.days) {
      if (d.closed) continue;
      expect(whatIf(d, [])).toBe(d);
      const same = whatIf(d, [{ kind: 'open', floor: 8, minute: 600 }]); // opening an open floor: simulated, no effect
      expect(same).not.toBe(d);
      expect(same.states).toEqual(d.states);
      expect(same.floorCounts).toEqual(d.floorCounts);
      expect(same.changes).toEqual({ actions: [], closures: [], moves: [], moved: 0, withoutDesk: 0 });
    }
  });

  it('greys Level 8 from 11:00 and fills other floors, nothing changes before', () => {
    const changed = whatIf(base, [{ kind: 'close', floor: 8, minute: 11 * 60 }]);
    const at11 = slot('11:00'), at12 = slot('12:00');
    const changedOcc = { ...occ, days: occ.days.map((d, i) => (i === day ? changed : d)) };
    manifest.places.forEach((p, i) => {
      const s = changed.states?.[i] ?? '', b = base.states?.[i] ?? '';
      expect(s.slice(0, at11)).toBe(b.slice(0, at11));
      if (p.floor === 8) expect(s.slice(at11)).toBe('x'.repeat(48 - at11));
    });
    expect(kpis(changedOcc, day, at12, manifest, 8).utilisation).toBe(0);
    expect(kpis(changedOcc, day, at12, manifest, 7).utilisation).toBeGreaterThan(kpis(occ, day, at12, manifest, 7).utilisation);
    expect(kpis(changedOcc, day, at12, manifest).utilisation).toBeCloseTo(kpis(occ, day, at12, manifest).utilisation, 1);
    expect(whatIf(base, [{ kind: 'close', floor: 8, minute: 11 * 60 }])).toBe(changed); // cached
  });
});

describe('the fixed rule runs the day (src/data/runs.ts)', () => {
  const world = buildWorld(manifest, calibration.dayPattern);
  const whatIf = createWhatIf(manifest, makeDayDeriver(tables.dim_slot, tables.dim_place, ids, ASSUMPTIONS.slots.minutes));
  const office = officeFloors(occ);
  const SIX = 6 * 60;
  const figures = (day: Parameters<typeof runFigures>[0]): RunFigures => {
    const f = runFigures(day, occ, manifest, office);
    if (!f) throw new Error('closed day');
    return f;
  };
  /** Both runs of every open day. */
  const days = occ.days.flatMap((day, i) => {
    const plan = floorPlanForDay(occ, i, manifest);
    if (!plan) return [];
    const actions = ruleActions(plan, office);
    const ruled = whatIf(day, actions);
    return [{ day, plan, actions, ruled, open: figures(day), rule: figures(ruled) }];
  });
  const on = (date: string) => {
    const d = days.find((x) => x.day.date === date);
    if (!d) throw new Error(`no day ${date}`);
    return d;
  };
  const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
  /** Figures as the table shows them. */
  const shown = (f: RunFigures) => [f.openFloorHours, f.moved, f.withoutDesk, Math.round((f.fullest?.share ?? 0) * 100), occ.slots[f.fullest?.slot ?? -1]];

  it('closes the floors the plan does not keep for the whole day, 15 hours each', () => {
    expect(days).toHaveLength(36);
    for (const d of days) {
      expect(d.open).toMatchObject({ openFloorHours: 13 * 15, moved: 0, withoutDesk: 0 });
      expect(d.rule.openFloorHours).toBe(d.plan.open.length * 15);
      expect((d.ruled.changes?.closures ?? []).map((c) => c.floor)).toEqual(office.filter((f) => !d.plan.open.includes(f)));
      expect((d.ruled.changes?.closures ?? []).every((c) => c.from === SIX && c.to === 24 * 60)).toBe(true);
    }
  });

  it('gives the figures shown in the app', () => {
    expect(on('2026-04-21').actions.map((a) => a.floor)).toEqual([11, 13, 14]);
    expect(shown(on('2026-04-21').open)).toEqual([195, 0, 0, 83, '10:30']);
    expect(shown(on('2026-04-21').rule)).toEqual([150, 204, 0, 97, '10:30']);
    expect(on('2026-04-21').rule.fullest).toMatchObject({ taken: 1311, desks: 1358 });
    expect(shown(on('2026-04-24').open)).toEqual([195, 0, 0, 24, '10:00']);
    expect(shown(on('2026-04-24').rule)).toEqual([45, 271, 0, 89, '10:00']);
    expect(shown(on('2026-04-20').rule)).toEqual([90, 386, 7, 98, '11:00']);
  });

  it('leaves people without a desk on one day only, Monday 20 April', () => {
    expect(days.filter((d) => d.rule.withoutDesk > 0).map((d) => d.day.date)).toEqual(['2026-04-20']);
    expect(sum(days.map((d) => d.rule.withoutDesk))).toBe(7);
    expect(sum(days.map((d) => d.rule.moved))).toBe(9379);
    expect(sum(days.map((d) => d.rule.openFloorHours))).toBe(3915);
    expect(sum(days.map((d) => d.open.openFloorHours))).toBe(7020);
  });

  it('leaves people without a desk only when every open desk has somebody that day', () => {
    const d = on('2026-04-20');
    const rows = simulateDay(world, d.day.date, d.actions);
    const floorOf = new Map(manifest.places.filter((p) => p.kind === 'desk').map((p) => [p.id, p.floor]));
    const had = new Set([...rows.bookings, ...rows.presence].map((r) => r.place_id).filter((id) => d.plan.open.includes(floorOf.get(id) ?? -1)));
    expect(had.size).toBe(d.plan.openDesks); // "How this is calculated" adds up the people from this
  });

  it('moves the bookings of the plan and, as they arrive, people without a booking; nobody gets up from a desk', () => {
    for (const d of days) {
      const base = simulateDay(world, d.day.date);
      const rows = simulateDay(world, d.day.date, d.actions);
      const moves = rows.changes?.moves ?? [];
      const bookers = new Set(base.bookings.map((b) => b.person_id).filter((p) => p !== null));
      expect(moves.filter((m) => bookers.has(m.person_id))).toHaveLength(d.plan.moved);
      expect(moves).toHaveLength(d.rule.moved + d.rule.withoutDesk); // everybody once
      expect(moves.every((m) => m.minute >= SIX)).toBe(true);
      const deskOf = new Map<string, string>();
      for (const p of rows.presence) {
        if (!p.person_id) continue;
        expect(deskOf.get(p.person_id) ?? p.place_id).toBe(p.place_id);
        deskOf.set(p.person_id, p.place_id);
      }
    }
  });

  it('changes nothing before 06:00', () => {
    for (const d of days) {
      d.ruled.states?.forEach((s, i) => expect(s.slice(0, slot('06:00'))).toBe(d.day.states?.[i]?.slice(0, slot('06:00'))));
    }
  });
});
