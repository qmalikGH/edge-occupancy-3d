/**
 * The published recordings of the AI operator (public/ai-runs.json), replayed on the simulation as it is now. If this
 * fails after a change to the simulation, the snapshot or the instruction, the recordings no longer belong to it: take the
 * change back or record again (npm run operate, costs money, Q decides). Never edit the file to make this pass.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseManifest } from '../src/data/manifest.ts';
import { parseEnergy } from '../src/data/energyFile.ts';
import { ASK_MINUTES, parseRecordings, recordingActions, RUNS_PER_DAY } from '../src/data/recordings.ts';
import type { DayPattern } from './daypattern.ts';
import { runEnergy } from './energyRuns.ts';
import { questionsOf, seenHash, shortHash } from './operator.ts';
import { createReplay } from './replay.ts';

const manifest = parseManifest(JSON.parse(readFileSync('public/manifest.json', 'utf8')));
const calibration = JSON.parse(readFileSync('tools/calibration.json', 'utf8')) as { dayPattern: DayPattern };
const replay = createReplay(manifest, calibration.dayPattern);
const dates = replay.days.map((d) => d.date);
const file = parseRecordings(JSON.parse(readFileSync('public/ai-runs.json', 'utf8')), replay.office, dates);
const energy = parseEnergy(JSON.parse(readFileSync('public/energy.json', 'utf8')), dates).cases.none;

describe('the recordings of the AI operator', () => {
  it('are complete: 36 days, 5 runs, 15 answers, every one with a reason', () => {
    expect(dates).toHaveLength(36);
    const runs = Object.values(file.days).flat();
    expect(runs).toHaveLength(36 * RUNS_PER_DAY);
    for (const r of runs) {
      expect(r.answers.map((a) => a.minute)).toEqual(ASK_MINUTES);
      expect(r.answers.every((a) => a.reason !== '' || a.invalid)).toBe(true);
    }
  });

  it('come from the model and the instruction they name', () => {
    expect([file.model, file.modelId]).toEqual(['Claude Haiku 5.5', 'claude-haiku-5-5']);
    const instruction = readFileSync('tools/operator-instruction.md', 'utf8').replaceAll('\r\n', '\n');
    expect(file.instruction).toBe(shortHash(instruction));
  });

  // In four parts, so a failure names the days and no single test runs long.
  it.each([0, 1, 2, 3])('give exactly the stored figures, and the AI would be shown exactly the same again (part %i of 0 to 3)', (part) => {
    for (const day of replay.days.filter((_, i) => i % 4 === part)) {
      (file.days[day.date] ?? []).forEach((r, n) => {
        const name = `${day.date}, recording ${n + 1}`;
        expect({ name, figures: replay.figures(day.date, recordingActions(r)) }).toEqual({ name, figures: r.figures });
        expect({ name, seen: seenHash(questionsOf(r, day, replay)) }).toEqual({ name, seen: r.seen });
        // public/energy.json; if only this differs: npm run energy (free).
        const { kwh, uncomfortable } = energy[day.date] ?? {};
        expect({ name, ...runEnergy(replay, replay, day.date, recordingActions(r)) }).toEqual({ name, kwh: kwh?.ai[n], uncomfortable: uncomfortable?.ai[n] });
      });
    }
  }, 60_000);
});
