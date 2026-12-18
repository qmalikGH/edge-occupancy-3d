/**
 * The fixed rule on days on which something goes wrong (roadmap step 8), on the real simulation. What happens on such a day and
 * what the building knows is tested per disturbance in disturbances.<id>.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { sumFigures } from '../src/data/allDays.ts';
import { makeDayDeriver } from '../src/data/derive.ts';
import { DISTURBANCE_IDS, type DisturbanceId, disturbanceOn, isOut, openActions } from '../src/data/disturbances.ts';
import { floorDemand } from '../src/data/floorsNeeded.ts';
import { RUNS_PER_DAY } from '../src/data/recordings.ts';
import { runFigures, ruleRun } from '../src/data/runs.ts';
import { createWhatIf } from '../src/data/whatIf.ts';
import { ASSUMPTIONS } from './assumptions.ts';
import { dates, H, manifest, pattern, recordingsOf, replay, TUESDAY } from './disturbances.shared.ts';
import { figuresFile } from './replay.ts';
import { simulate } from './simulate.ts';

describe('the list of disturbances', () => {
  it('has a run of the rule and five recorded AI runs for every entry, on every open day', () => {
    expect(dates).toHaveLength(36);
    const file = figuresFile(replay);
    for (const id of DISTURBANCE_IDS) {
      const recordings = recordingsOf(id);
      for (const date of dates) {
        expect(file.disturbances[id][date]?.rule, `${id}, ${date}, rule`).toBeDefined();
        expect(recordings.days[date], `${id}, ${date}, AI`).toHaveLength(RUNS_PER_DAY);
      }
    }
  });
});

describe('the fixed rule with a disturbance', () => {
  const steps = (id: DisturbanceId, date: string) => replay.disturbed(id).rule(date).reactions.map((r) => [r.minute / H, r.opened, r.closed]);
  const figures = (id: DisturbanceId, date: string) => {
    const runs = replay.disturbed(id);
    const f = runs.figures(date, runs.rule(date).actions);
    return [f.openFloorHours, f.moved, f.withoutDesk];
  };

  it('plans again when it is told, and early in the evening when people leave early', () => {
    expect(steps('floor-fails', TUESDAY)).toEqual([[11, [11, 13, 14], []]]);
    expect(steps('floor-out', TUESDAY)).toEqual([[9, [11, 13, 14], []], [13, [5], [14]]]);
    expect(steps('more-people', TUESDAY)).toEqual([[8, [11, 13, 14], []]]);
    expect(steps('early-leave', TUESDAY)).toEqual([[16, [], [2, 3, 4, 8, 10]]]);
    expect(replay.rule(TUESDAY).reactions).toEqual([]);
  });

  it('gives the figures of the spec on three days', () => {
    const days = ['2026-04-20', TUESDAY, '2026-04-24'];
    expect(Object.fromEntries(DISTURBANCE_IDS.map((id) => [id, days.map((d) => figures(id, d))]))).toEqual({
      'floor-fails': [[89, 528, 0], [140, 447, 0], [46, 313, 0]],
      'floor-out': [[84, 520, 0], [144, 437, 0], [39, 313, 0]],
      'more-people': [[95, 437, 0], [156, 317, 0], [49, 320, 0]],
      'early-leave': [[69, 501, 0], [113, 467, 0], [37, 297, 0]],
    });
  });

  it('leaves nobody without a desk on any day; the sums of run-figures.json', () => {
    const file = figuresFile(replay);
    const sums = DISTURBANCE_IDS.map((id) => {
      const days = file.disturbances[id];
      expect(Object.keys(days)).toEqual(dates);
      return [id, sumFigures(Object.values(days).map((d) => d.open)), sumFigures(Object.values(days).map((d) => d.rule))];
    });
    expect(sums).toEqual([
      ['floor-fails', { openFloorHours: 6660, moved: 3495, withoutDesk: 0 }, { openFloorHours: 3695, moved: 15134, withoutDesk: 0 }],
      ['floor-out', { openFloorHours: 6876, moved: 3542, withoutDesk: 0 }, { openFloorHours: 3670, moved: 15005, withoutDesk: 0 }],
      ['more-people', { openFloorHours: 7020, moved: 0, withoutDesk: 0 }, { openFloorHours: 4002, moved: 12247, withoutDesk: 0 }],
      ['early-leave', { openFloorHours: 7020, moved: 0, withoutDesk: 0 }, { openFloorHours: 2980, moved: 15420, withoutDesk: 0 }],
    ]);
  });

  it('never chooses the failed floor while it is out, and keeps at least the desks it worked out', () => {
    for (const id of DISTURBANCE_IDS) {
      const runs = replay.disturbed(id);
      for (const date of dates) {
        for (const r of runs.rule(date).reactions) {
          expect(r.plan.open.some((floor) => isOut(runs.disturbance(date)?.outage, floor, r.minute))).toBe(false);
          expect(r.plan.openDesks).toBeGreaterThanOrEqual(r.plan.needed);
        }
      }
    }
  });
});

describe('the app (src/data/whatIf.ts)', () => {
  it('works out the same runs in the browser as npm run generate', () => {
    const tables = simulate(manifest, pattern);
    const whatIf = createWhatIf(manifest, makeDayDeriver(tables.dim_slot, tables.dim_place, manifest.places.map((p) => p.id), ASSUMPTIONS.slots.minutes));
    for (const date of ['2026-04-20', TUESDAY, '2026-04-24', '2026-05-26']) {
      const day = replay.occupancy.days.find((d) => d.date === date);
      const plan = replay.days.find((d) => d.date === date)?.plan;
      if (!day || !plan) throw new Error(`no day ${date}`);
      for (const id of DISTURBANCE_IDS) {
        const runs = replay.disturbed(id);
        const disturbance = disturbanceOn(id, floorDemand(replay.occupancy, date, replay.office));
        expect(disturbance).toEqual(runs.disturbance(date));
        const rule = ruleRun(plan, replay.office, (actions, minute) => whatIf.snapshot(date, actions, minute, disturbance), disturbance);
        expect(rule).toEqual(runs.rule(date));
        for (const actions of [openActions(disturbance.outage), rule.actions]) {
          const changed = whatIf.recalculate(day, actions, disturbance);
          expect(runFigures(changed, replay.occupancy, manifest, replay.office)).toEqual(runs.figures(date, actions));
        }
        // The same day without the disturbance is still the loaded one.
        expect(whatIf.recalculate(day, [])).toBe(day);
      }
    }
  });
});
