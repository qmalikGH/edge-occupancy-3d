import { describe, expect, it } from 'vitest';
import { ASSUMPTIONS } from '../../tools/assumptions.ts';
import { ENERGY_CASES, type EnergyDay, type EnergyFile, fingerprint, parseEnergy, sumEnergy } from './energyFile';

const DATES = ['2026-04-07', '2026-04-08'];
const figures = (x: number): EnergyDay => ({ kwh: { open: 5 * x, rule: 4 * x, ai: [x, x + 1, x + 2, x + 3, x + 4] }, uncomfortable: { open: 0, rule: 0, ai: [0, 0, 0, 0, 0] } });
const file = (): EnergyFile => ({
  synthetic: true, version: 1, assumptions: fingerprint(),
  cases: Object.fromEntries(ENERGY_CASES.map((id) => [id, { '2026-04-07': figures(100), '2026-04-08': figures(200) }])) as unknown as EnergyFile['cases'],
});

describe('public/energy.json', () => {
  it('is accepted when it is complete', () => {
    expect(parseEnergy(JSON.parse(JSON.stringify(file())), DATES)).toEqual(file());
  });

  it('is refused with the command to run when something is missing, damaged or outdated', () => {
    const broken: [string, (f: EnergyFile) => void][] = [
      ['version', (f) => { (f as { version: number }).version = 2; }],
      ['not marked as synthetic', (f) => { delete (f as Partial<EnergyFile>).synthetic; }],
      ['other assumptions', (f) => { f.assumptions = '00000000'; }],
      ['a case', (f) => { delete (f.cases as Partial<EnergyFile['cases']>)['more-people']; }],
      ['a day', (f) => { delete f.cases['floor-out']['2026-04-08']; }],
      ['a day too many', (f) => { f.cases.none['2026-04-06'] = figures(1); }],
      ['a recording', (f) => { f.cases.none['2026-04-07']?.kwh.ai.pop(); }],
      ['a number', (f) => { (f.cases.none['2026-04-07'] as EnergyDay).uncomfortable.rule = NaN; }],
    ];
    for (const [what, damage] of broken) {
      const f = file();
      damage(f);
      expect(() => parseEnergy(f, DATES), what).toThrow('npm run energy');
    }
    for (const x of [null, 'index.html', {}, []]) expect(() => parseEnergy(x, DATES)).toThrow('npm run energy');
  });

  it('has a fingerprint that changes with every single climate assumption', () => {
    const now = fingerprint();
    expect(fingerprint({ ...ASSUMPTIONS, climate: structuredClone(ASSUMPTIONS.climate) })).toBe(now);
    // Every number and word in the block, however deep; also one that changes hardly any figure, like the heating factor.
    const paths: string[][] = [];
    const walk = (x: unknown, path: string[]) => {
      if (typeof x === 'object' && x !== null) for (const [k, v] of Object.entries(x)) walk(v, [...path, k]);
      else paths.push(path);
    };
    walk(ASSUMPTIONS.climate, []);
    expect(paths.length).toBeGreaterThan(35);
    for (const path of paths) {
      const climate = structuredClone(ASSUMPTIONS.climate) as unknown as Record<string, unknown>;
      const parent = path.slice(0, -1).reduce((o, k) => o[k] as Record<string, unknown>, climate);
      const key = path[path.length - 1] as string;
      parent[key] = typeof parent[key] === 'number' ? (parent[key] as number) + 0.01 : 'other';
      expect(fingerprint({ ...ASSUMPTIONS, climate: climate as unknown as typeof ASSUMPTIONS.climate }), path.join('.')).not.toBe(now);
    }
  });

  it('adds up over the days, the AI per recording', () => {
    expect(sumEnergy(file().cases.none)).toEqual({ open: 1500, rule: 1200, ai: [300, 302, 304, 306, 308] });
  });
});
