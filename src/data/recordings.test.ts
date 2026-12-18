import { describe, expect, it } from 'vitest';
import { disturbanceOn } from './disturbances';
import { ASK_MINUTES, askedFrom, MAX_REASON, parseDisturbed, parseRecordings, recordingActions, RUNS_PER_DAY } from './recordings';

const office = [2, 3];
const dates = ['2026-04-21'];
const figures = { openFloorHours: 20, moved: 4, withoutDesk: 1, fullest: { share: 0.5, taken: 1, desks: 2, slot: 20 } };
const quiet = (minute: number) => ({ minute, close: [] as number[], open: [] as number[], reason: 'No need.' });
/** A valid file, as JSON would give it; `change` damages it. */
function file(change: (f: ReturnType<typeof valid>) => void = () => {}) {
  const f = valid();
  change(f);
  return f;
}
function valid() {
  const answers = () => ASK_MINUTES.map(quiet) as Record<string, unknown>[];
  return {
    version: 1, model: 'Claude Haiku 5.5', modelId: 'claude-haiku-5-5', recorded: '2026-12-18', instruction: 'abc', costUsd: 1.2, restarted: 0,
    days: { '2026-04-21': Array.from({ length: RUNS_PER_DAY }, () => ({ answers: answers(), figures, seen: 'def' })) } as Record<string, { answers: Record<string, unknown>[]; figures: object; seen: string }[]>,
  };
}
const answer = (f: ReturnType<typeof valid>, i: number) => f.days['2026-04-21']?.[0]?.answers[i] as Record<string, unknown>;
const parse = (f: unknown) => parseRecordings(f, office, dates);

describe('parseRecordings', () => {
  it('asks 15 times a day, five recordings', () => {
    expect(ASK_MINUTES).toEqual([6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20].map((h) => h * 60));
    expect(RUNS_PER_DAY).toBe(5);
  });

  it('takes a valid file as it is', () => {
    const f = file((x) => {
      Object.assign(answer(x, 0), { close: [2] });
      Object.assign(answer(x, 4), { open: [2], close: [3], refused: 1 });
      Object.assign(answer(x, 5), { reason: '', refused: 3, invalid: true });
    });
    expect(parse(f)).toEqual(f);
    expect(recordingActions(parse(f).days['2026-04-21']?.[0] ?? { answers: [] })).toEqual([
      { kind: 'close', floor: 2, minute: 360 }, { kind: 'close', floor: 3, minute: 600 }, { kind: 'open', floor: 2, minute: 600 },
    ]);
  });

  it('refuses anything damaged and says what is wrong', () => {
    expect(() => parse(null)).toThrow(/not an object/);
    expect(() => parse('<!doctype html>')).toThrow(/not an object/);
    expect(() => parse(file((f) => { f.version = 2; }))).toThrow(/version/);
    expect(() => parse(file((f) => { f.days = {}; }))).toThrow(/0 days instead of 1/);
    expect(() => parse(file((f) => { f.days['2026-04-21']?.pop(); }))).toThrow(/5 entries/);
    expect(() => parse(file((f) => { f.days['2026-04-21']?.[0]?.answers.pop(); }))).toThrow(/15 entries/);
    expect(() => parse(file((f) => { answer(f, 3).minute = 541; }))).toThrow(/answer 4 is not at the full hour/);
    expect(() => parse(file((f) => { answer(f, 3).close = [1]; }))).toThrow(/level 1/);
    expect(() => parse(file((f) => { answer(f, 3).open = [2]; }))).toThrow(/level 2/); // is open already
    expect(() => parse(file((f) => { answer(f, 3).reason = ' '; }))).toThrow(/reason/);
    expect(() => parse(file((f) => { answer(f, 3).reason = 'x'.repeat(MAX_REASON + 1); }))).toThrow(/too long/);
    expect(() => parse(file((f) => { Object.assign(answer(f, 3), { invalid: true, close: [2] }); }))).toThrow(/invalid but changes/);
    expect(() => parse(file((f) => { (f.days['2026-04-21']?.[0] as { figures: object }).figures = { moved: 1 }; }))).toThrow(/openFloorHours|fullest/);
  });
});

describe('parseDisturbed', () => {
  // Level 2 has the most bookings: it is out from 09:00 to 13:00.
  const on = () => disturbanceOn('floor-out', [{ level: 2, booked: 9 }, { level: 3, booked: 5 }]);
  const base = parse(file((f) => Object.assign(answer(f, 0), { close: [3], reason: 'Few bookings.' })));
  /** The file of the disturbance: only the answers from 09:00 on. */
  const disturbed = (change: (f: ReturnType<typeof valid> & { disturbance?: string }) => void = () => {}) => {
    const f = { ...valid(), disturbance: 'floor-out' };
    for (const r of f.days['2026-04-21'] ?? []) r.answers = askedFrom(on()).map(quiet);
    change(f);
    return f;
  };
  const join = (f: unknown) => parseDisturbed(f, 'floor-out', base, on, office, dates);

  it('joins the answers from the report on with the earlier ones of the recording with the same number', () => {
    const r = join(disturbed((f) => { Object.assign(answer(f, 0), { open: [3] }); Object.assign(answer(f, 4), { open: [2] }); }));
    expect(r.disturbance).toBe('floor-out');
    const first = r.days['2026-04-21']?.[0];
    expect(first?.answers.map((a) => a.minute)).toEqual(ASK_MINUTES);
    expect(first?.answers[0]?.reason).toBe('Few bookings.');
    expect(recordingActions(first ?? { answers: [] })).toEqual([
      { kind: 'close', floor: 3, minute: 360 }, { kind: 'open', floor: 3, minute: 540 }, { kind: 'open', floor: 2, minute: 780 },
    ]);
  });

  it('takes a floor that is back like any other: reopened at 13:00, closed again later', () => {
    const r = join(disturbed((f) => { Object.assign(answer(f, 4), { open: [2] }); Object.assign(answer(f, 8), { close: [2] }); }));
    expect(recordingActions(r.days['2026-04-21']?.[0] ?? { answers: [] }).slice(1)).toEqual([
      { kind: 'open', floor: 2, minute: 780 }, { kind: 'close', floor: 2, minute: 1020 },
    ]);
    // Still closed when nobody reopens it.
    expect(() => join(disturbed((f) => { answer(f, 8).close = [2]; }))).toThrow(/level 2/);
  });

  it('refuses what cannot be: the wrong file, whole days, touching the failed floor while it is out', () => {
    expect(() => join(disturbed((f) => { f.disturbance = 'floor-fails'; }))).toThrow(/not the file of floor-out/);
    expect(() => join({ ...valid(), disturbance: 'floor-out' })).toThrow(/12 entries/);
    expect(() => join(disturbed((f) => { answer(f, 0).close = [2]; }))).toThrow(/level 2/);
    expect(() => join(disturbed((f) => { answer(f, 1).open = [2]; }))).toThrow(/level 2/);
    expect(() => join(disturbed((f) => { answer(f, 0).close = [3]; }))).toThrow(/level 3/); // closed since 06:00
    expect(() => join(disturbed((f) => { f.instruction = 'other'; }))).toThrow(/another model or instruction/);
    expect(() => join(null)).toThrow(/not an object/);
  });
});
