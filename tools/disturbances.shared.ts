/**
 * Shared by the tests of the disturbances (roadmap step 8): what happens in disturbances.<id>.test.ts, the AI's recordings in
 * recordings.<id>.test.ts. There is a file of each per disturbance, so they run side by side.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { FloorAction } from '../src/data/actions.ts';
import type { Disturbance, DisturbanceId } from '../src/data/disturbances.ts';
import { parseEnergy } from '../src/data/energyFile.ts';
import { parseManifest } from '../src/data/manifest.ts';
import { ASK_MINUTES, type DisturbedRecordings, parseDisturbed, parseRecordings, recordingActions, RUNS_PER_DAY } from '../src/data/recordings.ts';
import { ruleRun } from '../src/data/runs.ts';
import { type SnapshotRows, snapshotAt } from '../src/data/snapshot.ts';
import type { DayPattern } from './daypattern.ts';
import { runEnergy } from './energyRuns.ts';
import { questionsOf, seenHash } from './operator.ts';
import { createReplay } from './replay.ts';
import { buildWorld, type DayRows, officeDeskFloors, simulateDay } from './simulate.ts';

// Every check goes through all 36 days; with several files side by side that can take longer than the usual 5 seconds.
vi.setConfig({ testTimeout: 60_000 });

export const manifest = parseManifest(JSON.parse(readFileSync('public/manifest.json', 'utf8')));
const calibration = JSON.parse(readFileSync('tools/calibration.json', 'utf8')) as { dayPattern: DayPattern };
export const pattern = calibration.dayPattern;
export const replay = createReplay(manifest, pattern);
export const dates = replay.days.map((d) => d.date);
const recorded = parseRecordings(JSON.parse(readFileSync('public/ai-runs.json', 'utf8')), replay.office, dates);
const world = buildWorld(manifest, pattern);
const desks = officeDeskFloors(world);
const floorOf = new Map(manifest.places.map((p) => [p.id, p.floor]));
export const H = 60;
export const TUESDAY = '2026-04-21';

export type Span = { place_id: string; person_id: string | null; start_min: number; end_min: number };
/** Rows with the same `key` that overlap. */
function clashes(rows: readonly Span[], key: 'place_id' | 'person_id'): [Span, Span][] {
  const lists = new Map<string, Span[]>();
  for (const r of rows) if (r.person_id) lists.set(r[key] as string, [...(lists.get(r[key] as string) ?? []), r]);
  return [...lists.values()].flatMap((list) => {
    list.sort((x, y) => x.start_min - y.start_min);
    return list.slice(1).flatMap((r, i): [Span, Span][] => ((list[i] as Span).end_min > r.start_min ? [[list[i] as Span, r]] : []));
  });
}

/** What has to hold for every disturbance, on all 36 days. */
export function checkDisturbance(id: DisturbanceId): void {
  describe(id, () => {
    const runs = replay.disturbed(id);
    const first = runs.disturbance(TUESDAY)?.reports[0].minute ?? 0;

    it('changes nothing before it is reported: every day, the rule and all five recordings', () => {
      let compared = 0;
      for (const date of dates) {
        for (const actions of [replay.rule(date).actions, ...(recorded.days[date] ?? []).map(recordingActions)]) {
          for (let t = 6 * H; t < first; t += H / 2) {
            expect(runs.snapshot(date, actions, t)).toEqual(replay.snapshot(date, actions, t));
            compared++;
          }
        }
      }
      expect(compared).toBe(36 * 6 * ((first - 6 * H) / 30));
    });

    it('gives the same day for the same input', () => {
      const actions = runs.rule(TUESDAY).actions;
      const again = createReplay(manifest, pattern).disturbed(id);
      expect(again.rule(TUESDAY)).toEqual(runs.rule(TUESDAY));
      expect(JSON.stringify(again.rows(TUESDAY, actions))).toBe(JSON.stringify(runs.rows(TUESDAY, actions)));
    });

    it('shows at a minute only what is known then, and the rule reacts to nothing else', () => {
      /** Everything after `t` cut off; nobody knows whether a booking that is still running will end early. */
      const cutAt = (rows: DayRows, t: number): SnapshotRows => ({
        bookings: rows.bookings.map((b) => (b.end_min > t ? { ...b, end_min: Infinity } : b)),
        presence: rows.presence.filter((r) => r.start_min <= t).map((r) => (r.end_min > t ? { ...r, end_min: Infinity } : r)),
        gaps: rows.gaps,
        ...(rows.changes && { changes: {
          ...rows.changes,
          moves: rows.changes.moves.filter((m) => m.minute <= t),
          firstDesks: (rows.changes.firstDesks ?? []).filter((d) => d.minute <= t),
        } }),
      });
      for (const { date, plan } of replay.days) {
        const rule = runs.rule(date);
        const rows = runs.rows(date, rule.actions);
        for (let t = 6 * H; t <= 20 * H; t += H) expect(snapshotAt(rows, t, desks)).toEqual(snapshotAt(cutAt(rows, t), t, desks));
        const blindfolded = ruleRun(plan, replay.office, (actions, t) =>
          snapshotAt(cutAt(simulateDay(world, date, actions.filter((a) => a.minute < t), id), t), t, desks), runs.disturbance(date));
        expect(blindfolded).toEqual(rule);
      }
    });

    it('never has two people at one desk, or one person at two, on every day', () => {
      for (const date of dates) {
        for (const actions of [runs.open(date), runs.rule(date).actions, recordingActions(recorded.days[date]?.[0] ?? { answers: [] })]) {
          const { bookings, presence } = runs.rows(date, actions);
          for (const rows of [bookings, presence]) {
            expect(clashes(rows, 'place_id')).toEqual([]);
            expect(clashes(rows, 'person_id')).toEqual([]);
          }
        }
      }
    });
  });
}

/** A floor that fails, with or without coming back. */
export function checkFailedFloor(id: 'floor-fails' | 'floor-out'): void {
  describe('the failed floor', () => {
    const runs = replay.disturbed(id);

    it('is the one with the most bookings', () => {
      for (const date of dates) {
        const floors = replay.snapshot(date, [], 6 * H).floors;
        const most = Math.max(...floors.map((f) => f.booked));
        expect(runs.disturbance(date)?.outage?.floor).toBe(floors.find((f) => f.booked === most)?.floor);
      }
      expect(['2026-04-20', TUESDAY, '2026-04-24'].map((d) => runs.disturbance(d)?.outage?.floor)).toEqual([7, 5, 7]);
    });

    it('has nobody on it while it is out, whatever is decided; everybody there moves or is counted as without a desk', () => {
      for (const date of dates) {
        const outage = runs.disturbance(date)?.outage;
        if (!outage) throw new Error('no failure');
        const reopening: FloorAction[] = [{ kind: 'open', floor: outage.floor, minute: outage.from }, { kind: 'open', floor: outage.floor, minute: outage.from + H }];
        for (const actions of [runs.open(date), runs.rule(date).actions, reopening]) {
          const rows = runs.rows(date, actions);
          const there = [...rows.bookings, ...rows.presence].filter((r) => floorOf.get(r.place_id) === outage.floor);
          expect(there.filter((r) => r.start_min < outage.to && r.end_min > outage.from)).toEqual([]);
          const c = rows.changes;
          expect((c?.moved ?? 0) + (c?.withoutDesk ?? 0)).toBe(new Set(c?.moves.map((m) => m.person_id)).size);
        }
      }
    });

    it('opens again by itself only in "All open", and only if the power comes back', () => {
      const figures = runs.figures(TUESDAY, runs.open(TUESDAY));
      expect(figures).toMatchObject(id === 'floor-fails' ? { openFloorHours: 185, moved: 138, withoutDesk: 0 } : { openFloorHours: 191, moved: 141, withoutDesk: 0 });
      expect(runs.figures(TUESDAY, []).openFloorHours).toBe(id === 'floor-fails' ? 185 : 183);
    });
  });
}

/** The published recordings of the AI with a disturbance (public/ai-runs-<id>.json). Throws when the file is missing or damaged. */
export function recordingsOf(id: DisturbanceId): DisturbedRecordings {
  const json = JSON.parse(readFileSync(`public/ai-runs-${id}.json`, 'utf8')) as unknown;
  return parseDisturbed(json, id, recorded, (date) => replay.disturbed(id).disturbance(date) as Disturbance, replay.office, dates);
}

/**
 * These recordings, replayed on the simulation as it is now.
 * As in recordings.test.ts: if this fails, take the change back or record again (costs money, Q decides). Never edit the file.
 */
export function checkRecordings(id: DisturbanceId): void {
  describe('the recordings of the AI operator', () => {
    const runs = replay.disturbed(id);
    const file = recordingsOf(id);
    const energy = parseEnergy(JSON.parse(readFileSync('public/energy.json', 'utf8')), dates).cases[id];

    it('are complete: 36 days, 5 runs, 15 answers, every one with a reason', () => {
      expect(dates).toHaveLength(36);
      for (const date of dates) {
        expect(file.days[date]).toHaveLength(RUNS_PER_DAY);
        file.days[date]?.forEach((r) => {
          expect(r.answers.map((a) => a.minute)).toEqual(ASK_MINUTES);
          expect(r.answers.every((a) => a.reason !== '' || a.invalid)).toBe(true);
        });
      }
    });

    it('come from the same model and instruction as the ones they go on from', () => {
      expect([file.model, file.modelId, file.instruction]).toEqual([recorded.model, recorded.modelId, recorded.instruction]);
    });

    it.each([0, 1, 2, 3])('give exactly the stored figures, and the AI would be shown exactly the same again (part %i of 0 to 3)', (part) => {
      for (const day of replay.days.filter((_, i) => i % 4 === part)) {
        file.days[day.date]?.forEach((r, n) => {
          const name = `${day.date}, recording ${n + 1}`;
          expect({ name, figures: runs.figures(day.date, recordingActions(r)) }).toEqual({ name, figures: r.figures });
          expect({ name, seen: seenHash(questionsOf(r, day, runs)) }).toEqual({ name, seen: r.seen });
          // public/energy.json; if only this differs: npm run energy (free).
          const { kwh, uncomfortable } = energy[day.date] ?? {};
          expect({ name, ...runEnergy(replay, runs, day.date, recordingActions(r)) }).toEqual({ name, kwh: kwh?.ai[n], uncomfortable: uncomfortable?.ai[n] });
        });
      }
    });
  });
}
