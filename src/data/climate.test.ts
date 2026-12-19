import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ASSUMPTIONS } from '../../tools/assumptions.ts';
import { type ClimateInput, climateWings, createClimateModel, type EnergyParts } from './climate';
import { parseManifest } from './manifest';
import type { ClimateAssumptions, Weather } from './weather';

const manifest = parseManifest(JSON.parse(readFileSync('public/manifest.json', 'utf8')));
const office = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
const places = manifest.places.map((p) => p.id);
const DATE = '2026-04-24';
const CLEAR: Weather = { mean: 12, swing: 5, clear: 1 };
const H = 60, DAY = 24 * 60;

const modelWith = (weather: Weather = CLEAR, change: (a: ClimateAssumptions) => void = () => {}) => {
  const assumptions = structuredClone(ASSUMPTIONS.climate);
  change(assumptions);
  return createClimateModel(manifest, office, places, { assumptions, weather: new Map([[DATE, weather]]) });
};
const model = modelWith();

/** A day on which the places chosen by `used` are in use from one hour to another, and nobody is anywhere else. */
const day = (used: (id: string, floor: number) => boolean = () => false, from = 9, to = 17, more: Partial<ClimateInput> = {}): ClimateInput => ({
  date: DATE,
  states: manifest.places.map((p) => Array.from({ length: 48 }, (_, k) => (used(p.id, p.floor) && k >= from * 2 && k < to * 2 ? '1' : '0')).join('')),
  cleaning: [],
  ...more,
});
const desksOn = (floor: number, count: number) => {
  const ids = new Set(manifest.places.filter((p) => p.kind === 'desk' && p.floor === floor).slice(0, count).map((p) => p.id));
  return (id: string) => ids.has(id);
};
const areaOf = (floor: number) => model.wings.filter((w) => w.floor === floor).reduce((s, w) => s + w.area, 0);
const total = (p: EnergyParts) => Object.values(p).reduce((s: number, x: number) => s + x, 0);
const allClosed = office.map((floor) => ({ floor, from: 0, to: DAY }));

describe('the wings', () => {
  it('are 36, with the area and the outer walls of the model', () => {
    const wings = climateWings(manifest, office);
    expect(wings).toHaveLength(36);
    const walls = (floor: number, wing: string) => wings.find((w) => w.floor === floor && w.wing === wing)?.walls.map((x) => `${Math.round(x.area)} m² at ${Math.round(x.azimuth)}°`).sort();
    expect(walls(5, 'W')).toEqual(['142 m² at 247°', '62 m² at 317°', '64 m² at 180°']);
    expect(walls(5, 'S')).toEqual(['99 m² at 180°']);
    expect(walls(5, 'E')).toEqual(['206 m² at 90°', '98 m² at 180°']);
    // Only on the lowest office floor does the north wall of the east wing stand on the outline.
    expect(walls(2, 'E')).toHaveLength(3);
    expect(wings.filter((w) => w.floor >= 13).map((w) => `${w.floor}${w.wing}`)).toEqual(['13W', '13S', '14W']);
    expect(wings.reduce((s, w) => s + w.area, 0)).toBeCloseTo(30769, -1);
    expect(wings.reduce((s, w) => s + w.desks, 0)).toBe(1596);
  });
});

describe('electricity', () => {
  it('rises with every person', () => {
    const kwh = [0, 20, 60, 120].map((n) => total(model.day(day(desksOn(5, n))).parts));
    expect(kwh).toEqual([...kwh].sort((a, b) => a - b));
    expect(new Set(kwh).size).toBe(4);
    // 60 people for 8 hours at 60 W.
    expect(model.day(day(desksOn(5, 60))).parts.devices).toBeCloseTo(28.8);
    expect(model.day(day(desksOn(5, 60))).deskHours).toBe(480);
  });

  it('is lower with a floor closed than with the same floor open', () => {
    const open = model.day(day()), closed = model.day(day(undefined, 9, 17, { closures: [{ floor: 5, from: 6 * H, to: DAY }] }));
    expect(total(closed.parts)).toBeLessThan(total(open.parts));
    // Fresh air for 15 hours is gone: 0.7 l/s per m² at 1.5 W per l/s. What is always on stays.
    expect(open.parts.air - closed.parts.air).toBeCloseTo((areaOf(5) * 0.7 * 1.5 * 15) / 1000);
    expect(closed.parts.alwaysOn).toBeCloseTo(open.parts.alwaysOn);
    // Closed for half of a half hour counts half.
    const quarter = model.day(day(undefined, 9, 17, { closures: [{ floor: 5, from: 6 * H, to: 6 * H + 15 }] }));
    expect(open.parts.air - quarter.parts.air).toBeCloseTo((areaOf(5) * 0.7 * 1.5 * 0.25) / 1000);
  });

  it('is zero on a floor without power, also while it is cleaned, and what is always on comes back with the power', () => {
    const cleaning = [{ floor: 5, start_min: 10 * H, end_min: 11 * H }];
    const closed = model.day(day(undefined, 9, 17, { closures: allClosed, cleaning }));
    const out = model.day(day(undefined, 9, 17, { closures: allClosed, cleaning, outage: { floor: 5, from: 9 * H, to: 13 * H } }));
    expect(closed.parts.light).toBeCloseTo((areaOf(5) * 5) / 1000);
    expect(out.parts.light).toBe(0);
    expect(closed.parts.alwaysOn - out.parts.alwaysOn).toBeCloseTo((areaOf(5) * 2 * 4) / 1000); // four hours, not the rest of the day
    const untilMidnight = model.day(day(undefined, 9, 17, { closures: allClosed, outage: { floor: 5, from: 9 * H, to: DAY } }));
    expect(closed.parts.alwaysOn - untilMidnight.parts.alwaysOn).toBeCloseTo((areaOf(5) * 2 * 15) / 1000);
    // Cleaned for an hour, half of it with the power back.
    const half = model.day(day(undefined, 9, 17, { closures: allClosed, cleaning, outage: { floor: 5, from: 9 * H, to: 10 * H + 30 } }));
    expect(half.parts.light).toBeCloseTo((areaOf(5) * 5 * 0.5) / 1000);
  });

  it('is zero without power on an open floor as well, with people or without', () => {
    // One floor with one wing of 1,000 m²: 1,000 × 0.7 l/s × 1.5 W × 0.5 h = 0.525 kWh for the fans in half an hour.
    const desk = (n: number) => ({ id: `D${n}`, kind: 'desk' as const, floor: 2, wing: 'S' as const, zone: 'S1', center: [0, 0] as [number, number], outline: [] as [number, number][], z: 0 });
    const small = {
      floors: [{ level: 2, name: 'Level 2', use: 'Office', zBottom: 0, zTop: 3, zFloor: 0.3, desks: 2, rooms: 0, wings: [{ wing: 'S' as const, outline: [[0, 0], [40, 0], [40, 25], [0, 25]] as [number, number][] }] }],
      places: [desk(1), desk(2)],
    };
    const one = createClimateModel(small, [2], ['D1', 'D2'], { weather: new Map([[DATE, CLEAR]]) });
    const outage = { floor: 2, from: 9 * H, to: 9 * H + 30 };
    const run = (state: string, out: ClimateInput['outage'] = null) => one.day({ date: DATE, states: [state, state].map((s) => s.repeat(48)), cleaning: [], outage: out }).parts;
    expect(run('0').air).toBeCloseTo(0.525 * 30);
    expect(run('0').air - run('0', outage).air).toBeCloseTo(0.525);
    expect(run('0').alwaysOn - run('0', outage).alwaysOn).toBeCloseTo(1); // 1,000 m² × 2 W × 0.5 h
    // Two people all day: half an hour of 2 × 60 W, of 5 W per m² and of 2 × 7 l/s more.
    expect(run('1').devices - run('1', outage).devices).toBeCloseTo(0.06);
    expect(run('1').light - run('1', outage).light).toBeCloseTo(2.5);
    expect(run('1').air - run('1', outage).air).toBeCloseTo(0.525 + 0.0105);
  });

  it('lights the team zone, the desk or the wing of somebody, and everything while it is cleaned', () => {
    const one = day(desksOn(5, 1), 9, 10);
    const wing = model.wings.find((w) => w.floor === 5 && w.wing === 'W');
    if (!wing) throw new Error('no west wing on level 5');
    const light = (switched: 'zone' | 'desk' | 'wing', input = one) => modelWith(CLEAR, (a) => { a.light.switched = switched; }).day(input).parts.light;
    const whole = (wing.area * 5) / 1000;
    expect(light('wing')).toBeCloseTo(whole);
    expect(light('zone')).toBeCloseTo(whole / wing.zones);
    expect(light('desk')).toBeCloseTo(whole / wing.desks);
    // Zone W3 on level 13 is a room without desks: it lights its zone, or the wing, but no desk.
    const room = manifest.places.find((p) => p.floor === 13 && p.zone === 'W3');
    expect(manifest.places.filter((p) => p.floor === 13 && p.zone === 'W3').map((p) => p.kind)).toEqual(['room']);
    const meeting = day((id) => id === room?.id, 9, 10);
    const west13 = (model.wings.find((w) => w.floor === 13 && w.wing === 'W')?.area ?? 0) * 5 / 1000;
    expect(light('zone', meeting)).toBeCloseTo(west13 / 3);
    expect(light('wing', meeting)).toBeCloseTo(west13);
    expect(light('desk', meeting)).toBe(0);
    expect(model.day(meeting).deskHours).toBe(0); // people in rooms are counted at their desks
    const cleaned = { ...one, cleaning: [{ floor: 5, start_min: 9 * H, end_min: 10 * H }] };
    expect(light('zone', cleaned)).toBeCloseTo((areaOf(5) * 5) / 1000);
  });

  it('counts the way back to 23 °C, up and down', () => {
    const cold = modelWith({ mean: -10, swing: 0, clear: 0.1 }, (a) => { a.alwaysOn = 0; a.sun.beam = 0; a.sun.sky = 0; a.control.closedHeatBelow = -50; });
    const { temperatures, parts } = cold.day(day(undefined, 9, 17, { closures: allClosed }));
    const needed = cold.wings.reduce((s, w, i) => s + (w.area * 45 * (23 - (temperatures[48 * 36 + i] ?? 0))) / 1000, 0);
    expect(parts.backToStart).toBeCloseTo(needed / 4);
    const warm = model.day(day(undefined, 9, 17, { closures: allClosed }));
    const left = model.wings.reduce((s, w, i) => s + (w.area * 45 * ((warm.temperatures[48 * 36 + i] ?? 0) - 23)) / 1000, 0);
    expect(left).toBeGreaterThan(0);
    expect(warm.parts.backToStart).toBeCloseTo(left / 6);
  });

  it('adds up: the rounded total is the sum of the unrounded parts; nothing in the given day changes', () => {
    const input = day(desksOn(7, 90), 8, 18, { closures: [{ floor: 3, from: 6 * H, to: DAY }], cleaning: [{ floor: 3, start_min: 19 * H, end_min: 20 * H }] });
    const before = structuredClone(input);
    const result = model.day(input);
    expect(result.kwh).toBe(Math.round(total(result.parts)));
    expect(input).toEqual(before);
    expect(model.day(input)).toEqual(result);
  });
});

describe('temperature', () => {
  /** Minute at which a wing of level 5 is warmest. */
  const warmest = (input: ClimateInput, wing: string) => {
    const { temperatures } = model.day(input);
    const i = model.wings.findIndex((w) => w.floor === 5 && w.wing === wing);
    const values = Array.from({ length: 49 }, (_, k) => temperatures[k * 36 + i] ?? 0);
    return values.indexOf(Math.max(...values)) * 30;
  };

  it('follows the sun when nobody is in and the floors are open: east, then south, then west', () => {
    expect(warmest(day(), 'E')).toBeLessThan(warmest(day(), 'S'));
    expect(warmest(day(), 'S')).toBeLessThan(warmest(day(), 'W'));
  });

  it('rises on a closed floor from morning to evening, above that of an open floor', () => {
    const d = model.day(day(undefined, 9, 17, { closures: [{ floor: 5, from: 6 * H, to: DAY }] }));
    const at = (minute: number, floor: number) => model.floorsAt(d, minute).get(floor) ?? 0;
    const closed = [8, 10, 12, 14, 16, 18].map((h) => at(h * H, 5));
    expect(closed).toEqual([...closed].sort((a, b) => a - b));
    expect(at(18 * H, 5)).toBeGreaterThan(at(18 * H, 6) + 1);
  });

  it('starts at 23 °C, is exact at the half hours and on a straight line in between', () => {
    const d = model.day(day());
    expect(model.temperaturesAt(d, 0).every((t) => t.celsius === 23)).toBe(true);
    const at = (minute: number) => model.temperaturesAt(d, minute)[0]?.celsius ?? 0;
    expect(at(12 * H)).toBe(d.temperatures[24 * 36]);
    expect(at(12 * H + 10)).toBeCloseTo((2 * at(12 * H) + at(12 * H + 30)) / 3);
    expect(at(DAY)).toBe(d.temperatures[48 * 36]);
    // A floor is the mean of its wings by area.
    const level5 = model.temperaturesAt(d, 11 * H).filter((t) => t.floor === 5);
    const areas = model.wings.filter((w) => w.floor === 5).map((w) => w.area);
    expect(model.floorsAt(d, 11 * H).get(5)).toBeCloseTo(level5.reduce((s, t, i) => s + t.celsius * (areas[i] ?? 0), 0) / areas.reduce((s, x) => s + x, 0));
  });

  it('is kept up by heating: below 21 °C on an open floor, below 17 °C on a closed one, at a quarter of the heat in electricity', () => {
    const frost: Weather = { mean: -10, swing: 0, clear: 0.1 };
    const run = (start: number, input: ClimateInput) => modelWith(frost, (a) => { a.start = start; }).day(input);
    const closed = day(undefined, 9, 17, { closures: allClosed });
    const area = model.wings.reduce((s, w) => s + w.area, 0);
    // Closed all day: at 18 °C nothing, from 16 °C full power (40 W per m²) in the first half hour. 40 ÷ 4 × 0.5 h = 5 Wh per m².
    const noHeat = (start: number) => modelWith(frost, (a) => { a.start = start; a.control.heating = 0; }).day(closed);
    const first = (d: ReturnType<typeof run>) => d.temperatures[36] ?? 0;
    expect(first(run(18, closed))).toBe(first(noHeat(18)));
    expect(first(run(16, closed))).toBeGreaterThan(first(noHeat(16)));
    const only = modelWith(frost, (a) => { a.start = 16; a.control.closedHeatBelow = 17; a.building.stores = 1e9; }).day(closed); // stays at 16 °C
    expect(only.parts.heating).toBeCloseTo((area * 40 * 24) / 4 / 1000);
    // Open from 06:00 to 21:00 and held at 20 °C: full power for 15 hours, nothing at night.
    const open = modelWith(frost, (a) => { a.start = 20; a.building.stores = 1e9; }).day(day());
    expect(open.parts.heating).toBeCloseTo((area * 40 * 15) / 4 / 1000);
    expect(open.parts.cooling).toBe(0);
    // Half a degree below the limit: half power.
    const half = modelWith(frost, (a) => { a.start = 20.5; a.building.stores = 1e9; }).day(day());
    expect(half.parts.heating).toBeCloseTo((area * 20 * 15) / 4 / 1000);
    // No heating without power.
    const out = modelWith(frost, (a) => { a.start = 16; a.building.stores = 1e9; }).day({ ...closed, outage: { floor: 5, from: 0, to: DAY } });
    expect(only.parts.heating - out.parts.heating).toBeCloseTo((areaOf(5) * 40 * 24) / 4 / 1000);
  });

  it('counts desk hours outside the range only beyond its limits', () => {
    const hot: Weather = { mean: 38, swing: 5, clear: 1 };
    const full = day((_, floor) => floor === 5);
    expect(model.day(full)).toMatchObject({ warm: 0, cold: 0 });
    const d = modelWith(hot, (a) => { a.control.cooling = 5; }).day(full);
    expect(d.warm).toBeGreaterThan(0);
    expect(d.warm).toBeLessThanOrEqual(d.deskHours);
    // The limit itself is still fine: put it on the highest temperature at a desk, then just below.
    const top = Math.max(...model.wings.flatMap((w, i) => (w.floor === 5 ? Array.from({ length: 16 }, (_, k) => model.day(full).temperatures[(19 + k) * 36 + i] ?? 0) : [])));
    const limit = (to: number) => modelWith(CLEAR, (a) => { a.comfort.to = to; }).day(full).warm;
    expect(limit(top)).toBe(0);
    expect(limit(top - 0.001)).toBeGreaterThan(0);
    // The building cools down slowly, so a cold day has to start cold: 17 °C and no heating.
    const cold = modelWith({ mean: -10, swing: 0, clear: 0.1 }, (a) => { a.start = 17; a.control.heating = 0; }).day(day(desksOn(5, 5)));
    expect(cold).toMatchObject({ cold: 40, warm: 0, deskHours: 40 });
  });
});
