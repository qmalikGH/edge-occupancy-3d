import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseManifest } from '../src/data/manifest.ts';
import { airOutside, blindDown, shareWater, sunAt } from '../src/twin/climate.ts';
import { boilerAt, type Change, type Outdoors, parseTwin, pumpAt, stateOf, type Thing, TODAY, type TwinFile } from '../src/twin/format.ts';
import { Sim } from '../src/twin/sim.ts';
import { shorten, story, trouble } from '../src/twin/story.ts';
import { carAt, type Chunk, MINUTES, Run, TOTALS } from '../src/twin/track.ts';
import { TWIN } from './assumptions.ts';
import { buildWorld, simulateDay } from './simulate.ts';
import { twinPlan } from './twinPlan.ts';

const manifest = parseManifest(JSON.parse(readFileSync('public/manifest.json', 'utf8')));
let file: TwinFile;
const h = (hours: number, minutes = 0) => hours * 3600 + minutes * 60;
const at = (t: number, thing: Thing, to: Change['to'], ...which: number[]): Change[] => which.map((w) => ({ at: t, thing, which: w, to }));

interface Day { sim: Sim; run: Run; /** The whole record of the day, every number in it. */ bytes: string }
const bytesOf = (c: Chunk): string => createHash('sha256').update(JSON.stringify([c.from, c.to, c.seats, c.rides, c.arrays.map((a) => Buffer.from(a).toString('base64'))])).digest('hex');
const days = new Map<string, Day>();
function day(changes: Change[], weather: Partial<Outdoors> = {}): Day {
  const key = JSON.stringify([changes, weather]), known = days.get(key);
  if (known) return known;
  const sim = new Sim(manifest, file, changes, { ...TODAY, ...weather }), run = new Run(manifest.floors.length, 3, file.edges.length, 6);
  sim.run(h(24));
  const chunk = sim.chunk(0, MINUTES), bytes = bytesOf(chunk); // it hands out lists only once
  run.take(chunk);
  const d = { sim, run, bytes };
  days.set(key, d);
  return d;
}
const lifts = (n: number) => Array.from({ length: n }, (_, i) => i);
const SCENARIOS: Record<string, () => Change[]> = {
  'the normal day': () => [],
  'one lift stopped': () => at(h(8, 30), 'lift', 'off', 0),
  'all lifts stopped': () => at(h(8, 40), 'lift', 'off', ...lifts(6)),
  'one pump stopped': () => at(h(9), 'pump', 'off', 0),
  'both pumps broken': () => at(h(9), 'pump', 'broken', 0, 1),
  'three cooling units stopped': () => at(h(10), 'unit', 'off', 0, 1, 2),
  'one floor closed': () => at(h(10), 'floor', 'off', 9),
  'the boiler leaks': () => at(h(6, 30), 'boiler', 'broken', 0),
  'canteen closed': () => at(h(12, 10), 'canteen', 'off', 0),
};

let plan = '';
const planned = (): string => {
  const world = buildWorld(manifest, JSON.parse(readFileSync('tools/calibration.json', 'utf8')).dayPattern), teams = new Map(world.people.map((p) => [p.id, p.team.row.team_id]));
  return JSON.stringify(twinPlan(manifest, TWIN.date, simulateDay(world, TWIN.date), teams));
};
beforeAll(() => { plan = planned(); file = parseTwin(JSON.parse(plan)); }, 60_000);

it('plans the same day every time, from the seed', () => { expect(planned() === plan).toBe(true); }, 60_000);

describe.each(Object.entries(SCENARIOS))('%s', (_, changes) => {
  it('brings everybody home, with at most 13 in a lift', () => {
    const { sim, run } = day(changes());
    expect(sim.people.filter((p) => p.state !== 'home')).toHaveLength(0);
    expect(run.total('inside', h(23, 50))).toBe(0);
    expect(sim.fullest).toBeLessThanOrEqual(TWIN.lifts.holds);
  });
  it('leaves everything before the change as it was', () => {
    const list = changes(), normal = day([]).run, { run } = day(list), first = Math.min(h(23), ...list.map((c) => c.at));
    for (let t = h(5); t < first; t += 300) {
      for (const k of TOTALS) expect(run.total(k, t)).toBe(normal.total(k, t));
      for (let l = 0; l < run.levels; l++) { expect(run.at('level', t, l)).toBe(normal.at('level', t, l)); expect(run.room(l, t)).toBe(normal.room(l, t)); }
    }
  });
  it('is another day than the normal one, unless nothing was changed', () => {
    expect(day(changes()).bytes === day([]).bytes).toBe(changes().length === 0);
  });
  it('gives the same day for the same changes', () => {
    const again = new Sim(manifest, file, changes());
    again.run(h(24));
    expect(bytesOf(again.chunk(0, MINUTES))).toBe(day(changes()).bytes);
  });
});

describe('what a change does', () => {
  it('normally nobody is too warm, moves, climbs or eats outside for want of a canteen', () => {
    const { run } = day([]);
    for (const k of ['warm', 'cold', 'moved', 'home', 'climbed'] as const) for (let t = h(6); t < h(22); t += 600) expect(run.total(k, t)).toBe(0);
  });
  it('without lifts people climb, and arrive later', () => {
    const run = day(SCENARIOS['all lifts stopped']!()).run, normal = day([]).run;
    expect(run.total('climbed', h(10, 30))).toBeGreaterThan(400);
    expect(run.total('late', h(10, 30))).toBeGreaterThan(normal.total('late', h(10, 30)));
  });
  it('a stopped lift carries nobody any more', () => {
    const { run } = day(SCENARIOS['all lifts stopped']!());
    for (const rides of run.rides) expect(rides.filter((r) => (r[0] as number) > h(8, 42) && (r[4] as number) > 0)).toHaveLength(0);
  });
  it('one pump leaves the top without water, and the top gets warm first', () => {
    const { run } = day(SCENARIOS['one pump stopped']!());
    expect(run.at('water', h(12), 14)).toBeLessThan(10);
    expect(run.at('water', h(12), 1)).toBeGreaterThan(90);
    expect(run.room(14, h(14))).toBeGreaterThan(run.room(3, h(14)) + 2);
    expect(run.total('moved', h(16))).toBeGreaterThan(100);
  });
  it('no pump is worse than one', () => {
    expect(day(SCENARIOS['both pumps broken']!()).run.total('home', h(16))).toBeGreaterThan(day(SCENARIOS['one pump stopped']!()).run.total('home', h(16)) + 100);
  });
  it('fewer cooling units warm every floor, not only the top', () => {
    const run = day(SCENARIOS['three cooling units stopped']!()).run, normal = day([]).run;
    for (let l = 1; l < run.levels; l++) expect(run.room(l, h(15))).toBeGreaterThan(normal.room(l, h(15)) + 0.5);
  });
  it('nobody is on a closed floor once its people have left, and they find desks elsewhere', () => {
    const { run } = day(SCENARIOS['one floor closed']!());
    for (let t = h(10, 45); t < h(18); t += 300) expect(run.at('level', t, 9)).toBeLessThanOrEqual(3); // on the way through
    expect(run.total('moved', h(12))).toBeGreaterThan(60);
  });
  it('without a canteen people eat outside', () => {
    expect(day(SCENARIOS['canteen closed']!()).run.total('outside', h(14))).toBeGreaterThan(day([]).run.total('outside', h(14)) + 100);
  });
  it('a pump that stands does not start again when it breaks', () => {
    const run = day([...at(h(9), 'pump', 'off', 0, 1), ...at(h(12), 'pump', 'broken', 0, 1)]).run;
    for (let t = h(9, 10); t < h(17); t += 300) for (let l = 0; l < run.levels; l++) expect(run.at('water', t, l)).toBe(0);
  });
  it('counts everybody who moves once, however often they do', () => {
    const { sim, run } = day(SCENARIOS['one pump stopped']!());
    expect(run.total('moved', h(23))).toBe(sim.people.filter((p) => p.moved).length);
  });
  it('a repaired pump cools again', () => {
    const run = day([...at(h(9), 'pump', 'off', 0), ...at(h(12), 'pump', 'on', 0)]).run, worse = day(SCENARIOS['one pump stopped']!()).run;
    expect(run.room(14, h(15))).toBeLessThan(worse.room(14, h(15)) - 2);
  });
});

describe('what is switched on again', () => {
  it('a lift carries people again', () => {
    const { run } = day([...at(h(8, 40), 'lift', 'off', ...lifts(6)), ...at(h(9, 30), 'lift', 'on', ...lifts(6))]);
    for (const rides of run.rides) {
      expect(rides.filter((r) => (r[0] as number) > h(8, 42) && (r[0] as number) < h(9, 30) && (r[4] as number) > 0)).toHaveLength(0);
      expect(rides.filter((r) => (r[0] as number) > h(9, 30) && (r[4] as number) > 0).length).toBeGreaterThan(20);
    }
  });
  it('cooling units make cold water again', () => {
    const run = day([...at(h(10), 'unit', 'off', 0, 1, 2), ...at(h(13), 'unit', 'on', 0, 1, 2)]).run, worse = day(SCENARIOS['three cooling units stopped']!()).run;
    for (let l = 1; l < run.levels; l++) expect(run.room(l, h(16))).toBeLessThan(worse.room(l, h(16)) - 0.5);
  });
  it('people eat in the canteen again', () => {
    const { run } = day([...at(h(11), 'canteen', 'off', 0), ...at(h(12, 30), 'canteen', 'on', 0)]);
    expect(run.total('canteen', h(12, 30))).toBe(run.total('canteen', h(11, 5)));
    expect(run.total('canteen', h(15))).toBeGreaterThan(run.total('canteen', h(12, 30)) + 15);
  });
  it('people come back to a floor', () => {
    const shut = at(h(7), 'floor', 'off', 9), { run } = day([...shut, ...at(h(8, 30), 'floor', 'on', 9)]);
    expect(day(shut).run.at('level', h(11), 9)).toBeLessThanOrEqual(3);
    expect(run.at('level', h(11), 9)).toBeGreaterThan(20);
  });
});

const HOT: Partial<Outdoors> = { high: 35, season: 'summer' }, COLD: Partial<Outdoors> = { high: -10, season: 'winter' };
const noBoiler = () => at(h(7), 'boiler', 'off', 0), onePump = () => at(h(9), 'pump', 'off', 0);

describe.each<[string, Partial<Outdoors>, () => Change[]]>([
  ['heat', HOT, () => []], ['heat and one pump', HOT, onePump], ['heat with the blinds up', { ...HOT, blinds: 'up' }, () => []], ['frost', COLD, () => []], ['frost without a boiler', COLD, noBoiler], ['rain', { sky: 'rain' }, () => []],
])('weather: %s', (_, weather, changes) => {
  it('brings everybody home, with at most 13 in a lift, the same way every time', () => {
    const { sim, run, bytes } = day(changes(), weather);
    expect(sim.people.filter((p) => p.state !== 'home')).toHaveLength(0);
    expect(run.total('inside', h(23, 50))).toBe(0);
    expect(sim.fullest).toBeLessThanOrEqual(TWIN.lifts.holds);
    const again = new Sim(manifest, file, changes(), { ...TODAY, ...weather });
    again.run(h(24));
    expect(bytesOf(again.chunk(0, MINUTES))).toBe(bytes);
  });
});

describe('what the weather does', () => {
  const side = (run: Run, t: number, wing: number) => { let s = 0; for (let l = 1; l <= 12; l++) s += run.room(l, t, wing) / 12; return s; };
  it('heat and a broken pump together are worse than either alone', () => {
    const home = (d: Day) => d.run.total('home', h(20)), both = home(day(onePump(), HOT));
    expect(both).toBeGreaterThan(home(day([], HOT)) + 200);
    expect(both).toBeGreaterThan(home(day(onePump())) + 200);
  });
  it('with the blinds up the sun warms the east in the morning, the south in the afternoon and the west more than the east in the evening', () => {
    const { run } = day([], { high: 30, season: 'summer', blinds: 'up' });
    expect(side(run, h(10), 2)).toBeGreaterThan(side(run, h(10), 0) + 0.5);
    for (const w of [0, 2]) expect(side(run, h(15), 1)).toBeGreaterThan(side(run, h(15), w) + 0.5);
    expect(side(run, h(18), 0)).toBeGreaterThan(side(run, h(18), 2) + 0.5);
    const auto = day([], { high: 30, season: 'summer' }).run;
    for (const w of [0, 1, 2]) expect(side(auto, h(16), w)).toBeLessThan(side(run, h(16), w) - 2);
  });
  it('the boiler keeps the frost out, and without it everybody goes home', () => {
    const warm = day([], COLD).run, cold = day(noBoiler(), COLD).run;
    for (let t = h(9); t < h(18); t += 600) { expect(warm.total('cold', t)).toBe(0); expect(warm.total('home', t)).toBe(0); }
    expect(cold.room(5, h(12))).toBeLessThan(10);
    expect(cold.total('home', h(14))).toBeGreaterThan(1000);
  });
  it('in summer nobody misses the boiler', () => {
    const run = day(noBoiler(), HOT).run, usual = day([], HOT).run;
    for (let l = 0; l < run.levels; l++) expect(run.room(l, h(15))).toBe(usual.room(l, h(15)));
  });
  it('in the rain more people eat in the canteen', () => {
    expect(day([], { sky: 'rain' }).run.total('canteen', h(15))).toBeGreaterThan(day([]).run.total('canteen', h(15)) + 50);
  });
  it('is told in words', () => {
    const normal = day([]).run, told = (changes: Change[], weather: Partial<Outdoors>, t: number) => story(day(changes, weather).run, normal, changes, t, { ...TODAY, ...weather }).map((s) => s.text).join(' | ');
    expect(told([], HOT, h(16))).toMatch(/More heat than all five cooling units.* \| (Level \d+|The ground floor).* is at \d\d\.\d°/);
    expect(told([], { ...HOT, blinds: 'up' }, h(11))).toMatch(/the east is \d\.\d° warmer than the west/);
    expect(told(noBoiler(), COLD, h(10))).toMatch(/No heating.* \| (Level \d+|The ground floor).* is at -?\d+\.\d°.* \| .*people went home/);
    expect(told([], COLD, h(9))).toBe('The boiler keeps it warm inside');
    expect(told(noBoiler(), HOT, h(8))).toMatch(/Nobody needs the boiler/);
    expect(told([], { sky: 'rain' }, h(14))).toMatch(/more people eat in the canteen/);
  });
  it('blames a lift only for what comes after it', () => {
    const normal = day([]).run, stop = (t: number) => at(t, 'lift', 'off', 0);
    for (const [changes, weather, t] of [[stop(h(18)), { high: 40, season: 'summer' }, h(18, 18)], [[...noBoiler(), ...stop(h(15))], COLD, h(15, 18)], [[...onePump(), ...stop(h(16))], {}, h(17)]] as [Change[], Partial<Outdoors>, number][])
      for (const s of story(day(changes, weather).run, normal, changes, t, { ...TODAY, ...weather })) expect(Number(/wait ([\d,]+)% longer/.exec(s.text)?.[1]?.replace(',', '') ?? 0)).toBeLessThan(300);
  });
  it('speaks of the sun only where it shines, and of cold air only while the ventilation runs', () => {
    const normal = day([]).run, told = (changes: Change[], weather: Partial<Outdoors>, t: number) => story(day(changes, weather).run, normal, changes, t, { ...TODAY, ...weather }).map((s) => s.text).join(' | ');
    expect(told([], { ...HOT, blinds: 'up' }, h(22, 30))).not.toMatch(/shines in/);
    expect(told([], { ...COLD, sky: 'rain', blinds: 'up' }, h(16))).not.toMatch(/The sun/);
    expect(told(noBoiler(), COLD, h(22, 30))).toMatch(/^No heating \|/);
    for (let t = h(8); t < h(23); t += 1200) expect(told(noBoiler(), COLD, t)).not.toMatch(/-0\.0/);
  });
  it('counts only those as turned away who had planned to eat in the canteen', () => {
    const shut = () => at(h(11), 'canteen', 'off', 0);
    expect(day(shut(), { sky: 'rain' }).run.total('outside', h(15))).toBe(day(shut()).run.total('outside', h(15)));
  });
  it('is warmest at four, and as warm as one set it', () => {
    for (const high of [-10, 25, 40]) for (const sky of ['clear', 'clouds', 'rain'] as const) {
      const o = { ...TODAY, high, sky };
      expect(airOutside(o, h(16))).toBeCloseTo(high);
      expect(airOutside(o, h(5))).toBeLessThan(high - 3);
    }
  });
  it('lowers the blinds where the sun is, and nowhere under clouds', () => {
    const down = (o: Outdoors, hour: number, azimuth: number) => blindDown(o, sunAt(o, h(hour))(azimuth));
    expect([down(TODAY, 9, 90), down(TODAY, 9, 247)]).toEqual([true, false]);
    expect([down(TODAY, 18, 90), down(TODAY, 18, 247)]).toEqual([false, true]);
    expect(down(TODAY, 13, 180)).toBe(true);
    for (const a of [90, 180, 247]) { expect(down({ ...TODAY, sky: 'clouds' }, 13, a)).toBe(false); expect(down({ ...TODAY, blinds: 'down' }, 5, a)).toBe(true); expect(down({ ...TODAY, blinds: 'up' }, 13, a)).toBe(false); }
  });
  it('a leaking boiler gives less and less', () => {
    const leak = at(1000, 'boiler', 'broken', 0), lasts = TWIN.boiler.broken;
    expect(boilerAt(leak, 999)).toEqual({ runs: true, broken: false, gives: 1 });
    expect(boilerAt(leak, 1000 + lasts / 2)).toEqual({ runs: true, broken: true, gives: 0.5 });
    expect(boilerAt(leak, 1000 + lasts)).toEqual({ runs: false, broken: true, gives: 0 });
  });
});

describe('the parts', () => {
  it('shares the water: equally with all pumps, the lowest floors first with one', () => {
    const wants = [10, 10, 10, 10];
    expect(shareWater(wants, 1000, 2, 5)).toEqual(wants);
    const few = shareWater(wants, 20, 2, 5);
    expect(Math.max(...few) - Math.min(...few)).toBeLessThan(0.001);
    const one = shareWater(wants, 40, 1, 5);
    expect(one[0]).toBeGreaterThan(one[3] as number);
    expect(shareWater(wants, 1000, 0, 5).every((x) => x === 0)).toBe(true);
  });
  it('knows how a thing is at a time', () => {
    const list = [...at(100, 'pump', 'broken', 0), ...at(200, 'pump', 'on', 0)];
    expect(stateOf(list, 'pump', 0, 99).is).toBe('on');
    expect(stateOf(list, 'pump', 0, 150)).toMatchObject({ is: 'broken', since: 100 });
    expect(stateOf(list, 'pump', 0, 200).is).toBe('on');
    expect(stateOf(list, 'pump', 1, 150).is).toBe('on');
  });
  it('knows whether a pump runs: on a broken bearing for a while, and never again once it stands', () => {
    const at15 = (list: Change[], t: number) => pumpAt(list, 0, t, 900), broken = at(1000, 'pump', 'broken', 0);
    expect(at15(broken, 999)).toEqual({ runs: true, broken: false });
    expect(at15(broken, 1899)).toEqual({ runs: true, broken: true });
    expect(at15(broken, 1900)).toEqual({ runs: false, broken: true });
    expect(at15([...broken, ...at(500, 'pump', 'off', 0)], 1100)).toEqual({ runs: false, broken: true });
    expect(at15([...broken, ...at(1500, 'pump', 'broken', 0)], 1950).runs).toBe(false);
    expect(at15([...broken, ...at(3000, 'pump', 'broken', 0)], 3010).runs).toBe(false);
    expect(at15([...broken, ...at(2000, 'pump', 'on', 0)], 2500)).toEqual({ runs: true, broken: false });
  });
  it('knows where a car is', () => {
    const rides = [[100, 0, 110, 5, 3], [120, 5, 130, 0, 1]];
    expect(carAt(rides, 50)).toMatchObject({ level: 0, people: 0, moves: 0 });
    expect(carAt(rides, 105)).toMatchObject({ level: 2.5, people: 3, moves: 1 });
    expect(carAt(rides, 115)).toMatchObject({ level: 5, moves: 0 });
    expect(carAt(rides, 125)).toMatchObject({ level: 2.5, people: 1, moves: -1 });
    expect(carAt(rides, 500)).toMatchObject({ level: 0, people: 0, moves: 0 });
  });
  it('never says that nobody notices a stopped lift while people wait longer', () => {
    const normal = day([]).run;
    for (const i of lifts(6)) {
      const list = at(h(8, 30), 'lift', 'off', i), run = day(list).run;
      for (let t = h(9); t < h(18); t += 1800) {
        const longer = run.total('waited', t) - normal.total('waited', t), usual = normal.total('waited', t) - normal.total('waited', h(8, 30)), told = story(run, normal, list, t);
        if (longer > 5 && longer > 0.25 * usual) expect(told.some((s) => s.kind === 'bad')).toBe(true);
        else expect(told.some((s) => /longer for a lift/.test(s.text))).toBe(false);
      }
    }
    const all = at(h(21), 'lift', 'off', ...lifts(6));
    expect(story(day(all).run, normal, all, h(21, 30)).some((s) => /other lifts/.test(s.text))).toBe(false);
  }, 30_000); // six days worked out
  it('points to the red on the time line only when some is still to come', () => {
    const normal = day([]).run;
    let pointed = 0;
    for (const [list, weather] of [...lifts(6).map((i) => [at(h(8, 30), 'lift', 'off', i), {}]), [at(h(8, 20), 'canteen', 'off', 0), {}], [[], HOT]] as [Change[], Partial<Outdoors>][]) {
      const run = day(list, weather).run;
      for (let t = h(8); t < h(22); t += 600) {
        const told = story(run, normal, list, t, { ...TODAY, ...weather }).map((s) => s.text).join();
        if (/the red/.test(told)) { pointed++; expect(Math.max(...Array.from({ length: (h(23) - t) / 300 }, (_, i) => trouble(run, t + i * 300)))).toBeGreaterThan(30); }
      }
    }
    expect(pointed).toBeGreaterThan(0);
  }, 30_000);
  it('does not say that nobody notices a closed canteen before lunch', () => {
    const list = at(h(8, 20), 'canteen', 'off', 0), run = day(list).run;
    for (let t = h(8, 30); t < h(11); t += 900) expect(story(run, day([]).run, list, t).map((s) => s.text)).toEqual(['Nothing to see yet …']);
  });
  it('says that the other pump makes up for it only while it does', () => {
    const list = SCENARIOS['one pump stopped']!(), run = day(list).run, told = (t: number) => story(run, day([]).run, list, t).map((s) => s.text).join(' | ');
    expect(told(h(9, 5))).toMatch(/^The other pump still makes up for it/);
    for (let t = h(14); t < h(23); t += 600) expect(told(t)).not.toMatch(/make/);
  });
  it('keeps what happens to people when there is no room for the whole story', () => {
    const list = onePump(), all = story(day(list, HOT).run, day([]).run, list, h(16), { ...TODAY, ...HOT }), few = shorten(all, 3).map((s) => s.text);
    expect(all.length).toBeGreaterThan(3);
    expect(few.join(' | ')).toMatch(/cold water.* \| \d+ people moved to another desk \| \d+ people went home$/);
    expect(shorten(all, 1)[0]?.text).toMatch(/went home/);
    expect(shorten(all, 99)).toEqual(all);
  });
  it('says that there is no water only when there is none', () => {
    const list = SCENARIOS['both pumps broken']!(), run = day(list).run, normal = day([]).run;
    for (let t = h(9, 1); t < h(10); t += 60) if (story(run, normal, list, t).some((s) => /No cold water/.test(s.text))) expect(t).toBeGreaterThanOrEqual(h(9) + TWIN.pump.broken);
  });
  it('tells cause and effect, and says so when there is none', () => {
    const normal = day([]).run, pump = SCENARIOS['one pump stopped']!(), run = day(pump).run;
    expect(story(run, normal, pump, h(8))).toEqual([]);
    const told = story(run, normal, pump, h(14)).map((s) => s.text).join(' | ');
    expect(told).toMatch(/no cold water from level \d+ up \| Level 1\d is at 2\d\.\d°.* \| \d+ people moved/);
    const night = at(h(21), 'unit', 'off', 0);
    expect(story(day(night).run, normal, night, h(22)).every((s) => s.kind === 'fine')).toBe(true);
  });
});
