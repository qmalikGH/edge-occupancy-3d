/**
 * All open days together (roadmap step 7): the sums of each run, the spread of the AI's recordings, and who did better.
 *
 * Imports with values use `.ts` extensions, so tools/ can run this file directly in Node.
 */
import type { DisturbanceId } from './disturbances';
import type { RunFigures } from './runs';

/** The figures of the two runs without an AI, per open day. */
export type DayFigures = Record<string, { open: RunFigures; rule: RunFigures }>;

/** public/data/run-figures.json, by `npm run generate`: every open day as it is, and with each disturbance. */
export interface FiguresFile {
  synthetic: true;
  days: DayFigures;
  disturbances: Record<DisturbanceId, DayFigures>;
}

/** Figures that can be added up over days. */
export type Totals = Pick<RunFigures, 'openFloorHours' | 'moved' | 'withoutDesk'>;

export function sumFigures(days: readonly Totals[]): Totals {
  return days.reduce<Totals>((s, f) => ({
    openFloorHours: s.openFloorHours + f.openFloorHours, moved: s.moved + f.moved, withoutDesk: s.withoutDesk + f.withoutDesk,
  }), { openFloorHours: 0, moved: 0, withoutDesk: 0 });
}

/** Each recording added up over its days: one sum per recording number. */
export function recordingSums(recorded: Record<string, readonly { figures: Totals }[]>): Totals[] {
  const days = Object.values(recorded);
  return (days[0] ?? []).map((_, n) => sumFigures(days.flatMap((day) => day[n]?.figures ?? [])));
}

/** Lowest and highest value. Null when all are equal (or there are none): nothing to show. */
export function spread(values: readonly number[]): { min: number; max: number } | null {
  const min = Math.min(...values), max = Math.max(...values);
  return values.length > 0 && min !== max ? { min, max } : null;
}

/** The figure that decides between two runs. */
export type Decider = 'withoutDesk' | 'openFloorHours' | 'moved';
const GOAL: readonly Decider[] = ['withoutDesk', 'openFloorHours', 'moved'];

/**
 * Who did better by the goal both had, in this order: nobody without a desk, then few open floor hours, then few moves.
 * Null when all three are equal.
 */
export function better(a: Totals, b: Totals): { first: boolean; by: Decider } | null {
  const by = GOAL.find((k) => a[k] !== b[k]);
  return by ? { first: a[by] < b[by], by } : null;
}

/** The AI's recordings against the rule: in how many each did better, and what decided it there. */
export interface Verdict {
  recordings: number;
  ai: number;
  rule: number;
  /** What decided, over the recordings the more frequent winner won; null when nobody won more often. */
  by: Decider[];
}

export function verdict(rule: Totals, recordings: readonly Totals[]): Verdict {
  const results = recordings.map((r) => better(r, rule));
  const ai = results.filter((r) => r?.first).length;
  const won = results.filter((r) => r && !r.first).length;
  const by = results.filter((r) => r !== null && r.first === ai > won).map((r) => (r as { by: Decider }).by);
  return { recordings: recordings.length, ai, rule: won, by: ai === won ? [] : GOAL.filter((k) => by.includes(k)) };
}

/** Single days: on how many recorded days (every day counts once per recording) the AI or the rule did better. */
export interface DayByDay {
  days: number;
  ai: number;
  rule: number;
  /** The rule's days on which the AI left more people without a desk. */
  ruleByDesk: number;
}

/** Every recording of every day against the rule on the same day. Days without figures of the rule are left out. */
export function dayByDay(file: { days: Record<string, { rule: Totals }> }, recorded: Record<string, readonly { figures: Totals }[]>): DayByDay {
  const results = Object.entries(recorded).flatMap(([date, recordings]) => {
    const rule = file.days[date]?.rule;
    return rule ? recordings.map((r) => better(r.figures, rule)) : [];
  });
  const won = results.filter((r) => r && !r.first);
  return { days: results.length, ai: results.filter((r) => r?.first).length, rule: won.length, ruleByDesk: won.filter((r) => r?.by === 'withoutDesk').length };
}
