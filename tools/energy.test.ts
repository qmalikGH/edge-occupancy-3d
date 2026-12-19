/**
 * Electricity and temperature of the simulated runs (roadmap step 9): the figures the spec and the README name, and
 * public/energy.json for "All open" and the fixed rule. The AI recordings are checked where they are replayed
 * (recordings.test.ts, recordings.<disturbance>.test.ts). If this fails after a change of the assumptions: npm run energy.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type ClimateInput, createClimateModel } from '../src/data/climate.ts';
import { ENERGY_CASES, parseEnergy, RULE_SAVES, sumEnergy } from '../src/data/energyFile.ts';
import { parseManifest } from '../src/data/manifest.ts';
import { recordingActions } from '../src/data/recordings.ts';
import { type ClimateAssumptions, createWeather } from '../src/data/weather.ts';
import { ASSUMPTIONS } from './assumptions.ts';
import type { DayPattern } from './daypattern.ts';
import { recordedRuns, runEnergy } from './energyRuns.ts';
import { createReplay } from './replay.ts';

const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const manifest = parseManifest(read('public/manifest.json'));
const replay = createReplay(manifest, (read('tools/calibration.json') as { dayPattern: DayPattern }).dayPattern);
const dates = replay.days.map((d) => d.date);
const file = parseEnergy(read('public/energy.json'), dates);
const mwh = (x: number) => Math.round(x / 100) / 10;
const less = (x: number, than: number) => Math.round((1 - x / than) * 100);

describe('the electricity of single days', () => {
  it.each([
    ['2026-04-20', 4550, 3612, [3737, 3636, 3667, 3791, 3708]],
    ['2026-04-21', 4811, 4451, [4369, 4493, 4498, 4468, 4459]],
    ['2026-04-24', 4186, 3021, [3051, 3074, 3006, 3173, 3001]],
  ])('%s: all open, fixed rule and the five recordings', (date, open, rule, ai) => {
    expect(file.cases.none[date]?.kwh).toEqual({ open, rule, ai });
  });

  it('has the parts the explanation shows (Tue 21 April)', () => {
    const parts = (actions: Parameters<typeof replay.climateInput>[1]) =>
      Object.fromEntries(Object.entries(replay.climate.day(replay.climateInput('2026-04-21', actions)).parts).map(([k, v]) => [k, Math.round(v)]));
    expect(parts([])).toEqual({ alwaysOn: 1477, light: 1802, devices: 482, air: 569, cooling: 273, heating: 0, backToStart: 209 });
    expect(parts(replay.rule('2026-04-21').actions)).toEqual({ alwaysOn: 1477, light: 1525, devices: 482, air: 425, cooling: 207, heating: 0, backToStart: 335 });
  });
});

describe('public/energy.json', () => {
  it.each(ENERGY_CASES)('has what "All open" and the fixed rule need on every day (%s)', (id) => {
    const runs = id === 'none' ? replay : replay.disturbed(id);
    for (const date of dates) {
      const { kwh, uncomfortable } = file.cases[id][date] ?? {};
      // The app says that no floor needs heating during the day.
      for (const actions of [runs.open(date), runs.rule(date).actions]) expect(replay.climate.day(runs.climateInput(date, actions)).parts.heating).toBe(0);
      expect({ date, ...runEnergy(replay, runs, date, runs.open(date)) }).toEqual({ date, kwh: kwh?.open, uncomfortable: uncomfortable?.open });
      expect({ date, ...runEnergy(replay, runs, date, runs.rule(date).actions) }).toEqual({ date, kwh: kwh?.rule, uncomfortable: uncomfortable?.rule });
    }
  }, 60_000);

  it.each([
    ['none', 162.6, 137, RULE_SAVES.usual, [135, 135.7], [17, 17], 131],
    ['floor-fails', 155.8, 135.4, 13, [132.2, 132.8], [15, 15], 157],
    ['floor-out', 158.2, 138.6, 12, [134.5, 135.3], [14, 15], 158],
    ['more-people', 166.9, 148.1, 11, [142.6, 143.4], [14, 15], 167],
    ['early-leave', 154.5, 129.4, 16, [127.9, 128.7], [17, 17], 127],
  ] as const)('adds up to the sums in the README (%s)', (id, open, rule, saved, ai, aiSaved, days) => {
    const s = sumEnergy(file.cases[id]);
    expect([mwh(s.open), mwh(s.rule), less(s.rule, s.open)]).toEqual([open, rule, saved]);
    expect([Math.min(...s.ai), Math.max(...s.ai)].map(mwh)).toEqual(ai);
    expect([Math.max(...s.ai), Math.min(...s.ai)].map((x) => less(x, s.open))).toEqual(aiSaved);
    expect(s.ai.every((x) => x < s.rule)).toBe(true);
    expect(Object.values(file.cases[id]).flatMap((d) => d.kwh.ai.filter((x) => x < d.kwh.rule))).toHaveLength(days);
  });

  it('has nobody at a desk below 20 or above 26 °C in any of the 1,260 runs', () => {
    const hours = ENERGY_CASES.flatMap((id) => Object.values(file.cases[id]).flatMap((d) => [d.uncomfortable.open, d.uncomfortable.rule, ...d.uncomfortable.ai]));
    expect(hours).toHaveLength(1260);
    expect(Math.max(...hours)).toBe(0);
  });

  it('shows the saving of the rule on single days as the app says it', () => {
    const saved = Object.values(file.cases.none).map((d) => less(d.kwh.rule, d.kwh.open));
    expect([Math.min(...saved), Math.max(...saved)]).toEqual(RULE_SAVES.days);
    expect(RULE_SAVES).toEqual({ usual: 16, least: 3, most: 20, days: [4, 34] }); // also in the README
  });
});

describe('how much the assumptions matter', () => {
  // The list of the spec, section 2: one assumption at a time, both ways.
  type Change = (a: ClimateAssumptions) => void;
  const VARIANTS: [string, Change, number?][] = [
    ['always on 1 W', (a) => { a.alwaysOn = 1; }], ['always on 4 W', (a) => { a.alwaysOn = 4; }],
    ['light 3 W', (a) => { a.light.power = 3; }], ['light 8 W', (a) => { a.light.power = 8; }],
    ['light per desk', (a) => { a.light.switched = 'desk'; }], ['light per wing', (a) => { a.light.switched = 'wing'; }],
    ['devices 40 W', (a) => { a.device = 40; }], ['devices 120 W', (a) => { a.device = 120; }],
    ['air 0.35 l/s per m²', (a) => { a.air.perArea = 0.35; }], ['air 1.4 l/s per m²', (a) => { a.air.perArea = 1.4; }],
    ['fans 1 W', (a) => { a.air.fan = 1; }], ['fans 2.5 W', (a) => { a.air.fan = 2.5; }],
    ['cooling 1 to 3', (a) => { a.heatPump.cooling = 3; }], ['cooling 1 to 20', (a) => { a.heatPump.cooling = 20; }],
    ['sun 20%', (a) => { a.building.sunThroughWindow = 0.2; }], ['sun 50%', (a) => { a.building.sunThroughWindow = 0.5; }],
    ['stores 30 Wh', (a) => { a.building.stores = 30; }], ['stores 72 Wh', (a) => { a.building.stores = 72; }],
    ['start 22 °C', (a) => { a.start = 22; }], ['start 24 °C', (a) => { a.start = 24; }],
    ['8 °C warmer', () => {}, 8], ['8 °C colder', () => {}, -8],
  ];

  it('the rule saves as much as the app says, and all five recordings need less than the rule every time', () => {
    const { recordings } = recordedRuns(replay, 'none', read);
    const inputs = dates.map((date): ClimateInput[] =>
      [[], replay.rule(date).actions, ...(recordings.days[date] ?? []).map(recordingActions)].map((actions) => replay.climateInput(date, actions)));
    const saved = VARIANTS.map(([name, change, warmer = 0]) => {
      const assumptions = structuredClone(ASSUMPTIONS.climate);
      change(assumptions);
      const weather = new Map([...createWeather(assumptions)].map(([date, w]) => [date, { ...w, mean: w.mean + warmer }]));
      const model = createClimateModel(manifest, replay.office, replay.occupancy.places, { assumptions, weather });
      const [open = 0, rule = 0, ...ai] = Array.from({ length: 7 }, (_, run) => inputs.reduce((s, day) => s + model.day(day[run] as ClimateInput).kwh, 0));
      expect(ai.every((x) => x < rule), name).toBe(true);
      return { name, saved: less(rule, open) };
    });
    const sorted = [...saved].sort((a, b) => a.saved - b.saved);
    expect(sorted[0]).toEqual({ name: 'light per desk', saved: RULE_SAVES.least });
    expect(sorted[sorted.length - 1]?.saved).toBe(RULE_SAVES.most);
  }, 60_000);
});
