import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseManifest } from '../src/data/manifest.ts';
import { type Building, DOING, fromOf, lastBegun, liftAt, type Part, type Whereabouts, whereIs } from '../src/day/format.ts';
import { buildingOf, canteen, coresOf } from '../src/day/plan.ts';
import { inside } from '../src/scene/placements.ts';
import { NORMAL_DAY as N } from './assumptions.ts';
import type { DayPattern } from './daypattern.ts';
import { normalDay, type NormalDay } from './normalDay.ts';
import { buildWorld, type DayRows, simulateDay } from './simulate.ts';

const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const manifest = parseManifest(read('public/manifest.json'));
const cores = coresOf(manifest);
const building: Building = buildingOf(cores);
const nobody = (): Whereabouts => ({ x: 0, y: 0, level: 0, angle: 0, doing: 'desk', sits: false, walks: false, gone: 0, core: -1, lift: -1 });

let rows: DayRows, before: string, day: NormalDay;
beforeAll(() => {
  const world = buildWorld(manifest, (read('tools/calibration.json') as { dayPattern: DayPattern }).dayPattern);
  rows = simulateDay(world, N.date);
  before = JSON.stringify(rows);
  day = normalDay(manifest, N.date, rows, new Map(world.people.map((p) => [p.id, p.team.row.team_id])));
}, 60_000);

describe('a normal day', () => {
  it('leaves the rows of the tables as they are', () => {
    expect(JSON.stringify(rows)).toBe(before);
  });

  it('has everybody of the tables, and three cleaners per crew; all of them go home', () => {
    const desks = new Set(rows.presence.filter((p) => manifest.places.find((x) => x.id === p.place_id)?.kind === 'desk').map((p) => p.place_id));
    const staff = day.file.people.filter((p) => p.desk);
    expect(new Set(staff.map((p) => p.desk))).toEqual(desks);
    expect(new Set(staff.map((p) => p.id)).size).toBe(staff.length);
    expect(day.file.people.length - staff.length).toBe(new Set(rows.cleaning.map((c) => c.crew)).size * N.cleaning.perCrew);
    for (const p of day.file.people) expect(p.parts.at(-1)?.[0]).toBe(4);
  });

  it('keeps every list in time order', () => {
    for (const p of day.file.people) p.parts.forEach((x, i) => { if (i) expect(x[1]).toBeGreaterThan((p.parts[i - 1] as Part)[1]); });
  });

  it('lets nobody jump, or walk through a core or into a room they have nothing to do in', () => {
    const roomsOn = manifest.floors.map((f) => manifest.places.filter((p) => p.kind === 'room' && p.floor === f.level)), a = nobody(), b = nobody();
    let through = 0, steps = 0;
    // Every seventh person, every second in which they do not sit.
    day.file.people.filter((_, i) => i % 7 === 0).forEach((p) => {
      p.parts.forEach((x, i) => {
        const next = p.parts[i + 1];
        if (!next || x[0] === 4 || (x[0] === 0 && next[1] - x[1] > 60)) return;
        for (let t = x[1]; t < next[1]; t++) {
          whereIs(day.file, building, p, t, a);
          if (!whereIs(day.file, building, p, t + 1, b)) continue;
          steps++;
          expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(2.4);
          expect(Math.abs(b.level - a.level)).toBeLessThan(1);
          if (x[0] !== 1) continue;
          if (cores.some((c) => c.levels.includes(a.level) && inside([a.x, a.y], c.outline))) through++;
          const room = roomsOn[a.level]?.find((r) => inside([a.x, a.y], r.outline));
          if (room) {
            const ends = [p.parts[i - 1], next].map((s) => (s?.[0] === 0 ? day.file.places[s[7]] : ''));
            expect(ends).toContain(room.id);
          }
        }
      });
    });
    expect(steps).toBeGreaterThan(20_000);
    // People get out of a lift inside the core's outline: a step or two each.
    expect(through / steps).toBeLessThan(0.02);
  });

  it('has lifts that stand at the right floor when somebody gets in or out, and never carry too many', () => {
    const riding = day.file.lifts.map(() => [] as [number, number][]), a = nobody();
    let rides = 0;
    for (const p of day.file.people) p.parts.forEach((x, i) => {
      if (x[0] !== 2) return;
      const lift = day.file.lifts[x[2]] as (typeof day.file.lifts)[number], out = (p.parts[i + 1] as Part)[1];
      whereIs(day.file, building, p, x[1] - 1, a);
      expect(liftAt(lift, x[1])).toBe(a.level);
      whereIs(day.file, building, p, out + 1, a);
      expect(liftAt(lift, out)).toBe(a.level);
      riding[x[2]]?.push([x[1], 1], [out, -1]);
      rides++;
    });
    expect(rides).toBe(day.waits.length);
    for (const r of riding) {
      let n = 0;
      for (const [, d] of r.sort((x, y) => x[0] - y[0] || x[1] - y[1])) expect((n += d)).toBeLessThanOrEqual(N.lifts.holds);
      expect(n).toBe(0);
    }
    // Six lifts are enough for a normal day.
    const waits = [...day.waits].sort((x, y) => x - y);
    expect(waits[Math.floor(waits.length * 0.9)]).toBeLessThan(60);
    expect(waits.at(-1)).toBeLessThan(180);
  });

  it('gives every chair to one person at a time', () => {
    const a = nobody();
    for (let t = 6 * 3600; t < 24 * 3600; t += 300) {
      const taken = new Set<string>();
      let eating = 0;
      for (const p of day.file.people) {
        if (!whereIs(day.file, building, p, t, a) || !a.sits) continue;
        const key = `${a.level} ${a.x} ${a.y}`;
        expect(taken.has(key), `${key} at ${t}`).toBe(false);
        taken.add(key);
        if (a.doing === 'lunch') eating++;
      }
      expect(eating).toBeLessThanOrEqual(canteen().tables.length * 4);
    }
  });

  it('fills the meetings with at least two people who are free', () => {
    const empty = day.meetings.filter((m) => !m.with.length);
    expect(empty.length / day.meetings.length).toBeLessThan(0.02);
    for (const m of day.meetings) {
      expect(m.with.length).not.toBe(1);
      expect(m.with.length).toBeLessThanOrEqual(m.room.seats ?? 0);
      expect(new Set(m.with).size).toBe(m.with.length);
    }
    const mine = new Map<string, [number, number][]>();
    for (const m of day.meetings) for (const id of m.with) mine.set(id, [...(mine.get(id) ?? []), [m.from, m.to]]);
    for (const list of mine.values()) list.sort((a, b) => a[0] - b[0]).forEach(([from], i) => { if (i) expect(from).toBeGreaterThan((list[i - 1] as [number, number])[1]); });
  });

  it('has people at their desk when the tables say so, within a few minutes', () => {
    const byDesk = new Map(day.file.people.map((p) => [p.desk, p]));
    let late = 0, n = 0;
    for (const r of rows.presence) {
      const p = byDesk.get(r.place_id);
      if (!p) continue;
      n++;
      const sits = p.parts.find((x, i) => x[0] === 0 && x[8] === 1 && x[6] !== DOING.indexOf('lunch') && (p.parts[i + 1]?.[1] ?? 0) > r.start_min * 60 + 60);
      if (Math.abs((sits?.[1] ?? 0) - r.start_min * 60) > 4 * 60 && (sits?.[1] ?? 0) > r.start_min * 60) late++;
      // At the end they get up, unless a meeting has just ended.
      const at = p.parts[lastBegun(p.parts, fromOf, r.end_min * 60 + 300)];
      expect(at?.[0] === 0 && at[6] === 0 && at[8] === 1 && !rows.presence.some((q) => q !== r && q.place_id === r.place_id && q.start_min * 60 <= r.end_min * 60 + 300 && q.end_min > r.end_min)).toBe(false);
    }
    expect(late / n).toBeLessThan(0.01);
  });

  it('is the same every time', () => {
    const world = buildWorld(manifest, (read('tools/calibration.json') as { dayPattern: DayPattern }).dayPattern);
    const again = normalDay(manifest, N.date, rows, new Map(world.people.map((p) => [p.id, p.team.row.team_id])));
    expect(JSON.stringify(again.file) === JSON.stringify(day.file)).toBe(true);
  }, 60_000);
});
