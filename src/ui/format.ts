/** Number, date and text formats shared by the side panel. */
import { slotLabel } from '../data/derive';
import { type DayByDay, type Decider, spread, type Totals, verdict } from '../data/allDays';
import { levelList } from '../data/levels';
import type { Answer } from '../data/recordings';
import type { BaseRun, OwnChange, RunId } from '../data/runs';

export const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Whole numbers with a thousands separator: 1,596. */
export const num = (x: number) => x.toLocaleString('en-GB');

const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "24 Apr" for "2026-04-24". */
export const fmtDate = (iso: string) => shortDate.format(new Date(`${iso}T00:00:00Z`));

export { levelList };

const monthYear = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
/** "in December 2026" for "2026-12-18". */
export const recordedText = (iso: string) => `in ${monthYear.format(new Date(`${iso}T00:00:00Z`))}`;

/** "A", "A and B", "A, B and C"; or with "or". */
export function andList(items: string[], word: 'and' | 'or' = 'and'): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`;
}

/** The runs of a day (src/data/runs.ts) as the app calls them. */
export const RUN_NAME: Record<RunId, string> = { open: 'All open', rule: 'Fixed rule', ai: 'AI', yours: 'Yours' };

const baseName = (base: BaseRun, recording: number) => (base === 'ai' ? `AI recording ${recording}` : RUN_NAME[base].toLowerCase());

/** What the visitor did, and on which run: "fixed rule, then Levels 11 and 13 reopened from 11:00". */
export function ownText({ base, recording, changes }: { base: BaseRun; recording: number; changes: OwnChange[] }): string {
  // The same change to several floors at the same time is one step.
  const steps: { kind: OwnChange['kind']; minute: number; floors: number[] }[] = [];
  for (const { kind, minute, floor } of changes) {
    const step = steps.find((s) => s.kind === kind && s.minute === minute);
    if (step) step.floors.push(floor);
    else steps.push({ kind, minute, floors: [floor] });
  }
  const list = steps.map(({ kind, minute, floors }) =>
    `${levelList(floors.sort((a, b) => a - b))} ${kind} from ${slotLabel(minute)}`);
  return `${baseName(base, recording)}, then ${list.join(', then ')}`;
}

/** What an answer of the AI changed: "Closed Levels 11 and 13, reopened Level 4". */
export function answerText(a: Pick<Answer, 'close' | 'open' | 'invalid'>): string {
  if (a.invalid) return 'No valid answer, nothing changed';
  const parts = [a.close.length > 0 && `closed ${levelList(a.close)}`, a.open.length > 0 && `reopened ${levelList(a.open)}`].filter((x): x is string => !!x);
  const text = parts.join(', ') || 'no change';
  return text[0]?.toUpperCase() + text.slice(1);
}

/** "6 to 31", or "0" when all are equal. */
function range(values: readonly number[]): string {
  const s = spread(values);
  return s ? `${num(s.min)} to ${num(s.max)}` : num(values[0] ?? 0);
}

const FEWER: Record<Decider, string> = { withoutDesk: 'fewer people without a desk', openFloorHours: 'fewer open floor hours', moved: 'fewer moves' };

/**
 * Who did better over all days, by the goal both had, what decided it, and the figures. Says it as openly when the rule
 * did better as when the AI did.
 */
export function verdictText(rule: Totals, ai: readonly Totals[]): string {
  const v = verdict(rule, ai);
  const of = (n: number) => `${n} of ${v.recordings} recordings`;
  const who = v.ai > v.rule ? `The AI did better than the fixed rule in ${of(v.ai)}`
    : v.rule > v.ai ? `The fixed rule did better than the AI in ${of(v.rule)}`
    : 'Neither the AI nor the fixed rule did better more often';
  const why = v.by.length > 0 ? `, with ${andList(v.by.map((k) => FEWER[k]), 'or')}` : '';
  return `${who}${why}. Without a desk: rule ${num(rule.withoutDesk)}, AI ${range(ai.map((x) => x.withoutDesk))}. `
    + `Open floor hours: rule ${num(rule.openFloorHours)}, AI ${range(ai.map((x) => x.openFloorHours))}. `
    + `Moved: rule ${num(rule.moved)}, AI ${range(ai.map((x) => x.moved))}.`;
}

/** The same question day by day: the sums can hide that the AI does better on many single days. */
export function dayByDayText({ days, ai, rule, ruleByDesk }: DayByDay): string {
  const equal = days - ai - rule;
  return `Day by day: the AI did better on ${num(ai)} of ${num(days)} recorded days, the rule on ${num(rule)}${equal > 0 ? `; ${num(equal)} were equal` : ''}.`
    + (ruleByDesk > 0 ? ` On ${num(ruleByDesk)} of those ${num(rule)}, the AI left more people without a desk.` : '');
}
