/** Number, date and text formats shared by the side panel. */
import { ASSUMPTIONS } from '../../tools/assumptions.ts';
import { slotLabel } from '../data/derive';
import { type DayByDay, type DayFigures, type Decider, recordingSums, spread, sumFigures, type Totals, verdict } from '../data/allDays';
import { type Disturbance, type DisturbanceId, disturbanceOn, type Report } from '../data/disturbances';
import { levelList } from '../data/levels';
import type { ClimateDay } from '../data/climate';
import type { EnergyDay } from '../data/energyFile';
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

/** The list of disturbances as the app calls them: "A floor fails at 11:00". */
export function disturbanceName(id: DisturbanceId): string {
  const { reports: [report], outage } = disturbanceOn(id, []);
  switch (report.kind) {
    case 'more-people': return `${report.people} more people from ${slotLabel(report.from)}`;
    case 'early-leave': return `Most people leave early from ${slotLabel(report.from)}`;
    default: return report.kind === 'out' && report.until !== null
      ? `A floor is out from ${slotLabel(report.minute)} to ${slotLabel(report.until)}`
      : `A floor fails at ${slotLabel(outage?.from ?? report.minute)}`;
  }
}

/** What happens on the selected day, under the list. `dayLabel`: "Tue 21 Apr". */
export function disturbanceText({ reports: [report] }: Disturbance, dayLabel: string): string {
  switch (report.kind) {
    case 'out': {
      const floor = `Level ${report.floor}, the floor with the most bookings on ${dayLabel}, has no power`;
      return report.until === null
        ? `${floor} from ${slotLabel(report.minute)} until the end of the day. Nobody can reopen it.`
        : `${floor} from ${slotLabel(report.minute)} to ${slotLabel(report.until)}. Nobody can reopen it before then.`;
    }
    case 'back': return '';
    case 'more-people':
      return `A neighbouring building is shut: ${report.people} people without a booking arrive between ${slotLabel(report.from)} and ${slotLabel(report.to)}. The building is told at ${slotLabel(report.minute)}.`;
    case 'early-leave':
      return `Storm warning at ${slotLabel(report.minute)}: ${pct(report.share)} of the people go home between ${slotLabel(report.from)} and ${slotLabel(report.to)}.`;
  }
}

/** The same, for the view over all days. */
export function everyDayText({ outage }: Disturbance): string {
  return `With this disturbance on every day.${outage ? ' The floor that fails is the one with the most bookings of each day, so it is not always the same.' : ''}`;
}

/** A report in a few words, for the AI's list of decisions. */
export function reportText(report: Report): string {
  switch (report.kind) {
    case 'out': return `Level ${report.floor} has no power`;
    case 'back': return `Level ${report.floor} has power again`;
    case 'more-people': return `${report.people} more people are announced`;
    case 'early-leave': return 'Storm warning: most people leave early';
  }
}

export const lower = (text: string) => text[0]?.toLowerCase() + text.slice(1);

/**
 * What the AI did about each report: its answer at that hour. If that changed nothing, the first later answer (before the next
 * report) that does what the report calls for: closing floors when people leave early, otherwise reopening. An ordinary
 * closing in the afternoon is no reaction. "Reopened Level 11" · "No change, then at 15:00 closed Level 8" · "No change".
 */
export function aiReactions(reports: readonly Report[], answers: readonly Answer[]): { minute: number; text: string }[] {
  return reports.map((report, i) => {
    const until = reports[i + 1]?.minute ?? Infinity;
    const own = answers.filter((a) => a.minute >= report.minute && a.minute < until);
    const now = own.find((a) => a.minute === report.minute && a.close.length + a.open.length > 0);
    const first = now ?? own.find((a) => (report.kind === 'early-leave' ? a.close : a.open).length > 0);
    const text = !first ? 'No change' : first.minute === report.minute ? answerText(first) : `No change, then at ${slotLabel(first.minute)} ${lower(answerText(first))}`;
    return { minute: report.minute, text };
  });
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

/**
 * What the app says first, under its name: the recorded AI against the fixed rule over all days, in one sentence. Says it as
 * openly when the AI did better. Null when there are no recordings.
 */
export function aiHeadline(figures: DayFigures, recorded: Record<string, readonly { figures: Totals }[]>): string | null {
  const days = Object.keys(recorded).filter((date) => figures[date]);
  const ai = recordingSums(Object.fromEntries(days.map((date) => [date, recorded[date] ?? []])));
  if (ai.length === 0) return null;
  const v = verdict(sumFigures(days.map((date) => (figures[date] as DayFigures[string]).rule)), ai);
  const who = v.rule > v.ai ? `A simple fixed rule did better in ${v.rule} of ${v.recordings} recordings.`
    : v.ai > v.rule ? `It did better than a simple fixed rule in ${v.ai} of ${v.recordings} recordings.`
    : 'Neither it nor a simple fixed rule did better more often.';
  return `An AI model ran this building for ${days.length} simulated days, choosing which floors to open. ${who}`;
}

/** The same question day by day: the sums can hide that the AI does better on many single days. */
export function dayByDayText({ days, ai, rule, ruleByDesk }: DayByDay): string {
  const equal = days - ai - rule;
  return `Day by day: the AI did better on ${num(ai)} of ${num(days)} recorded days, the rule on ${num(rule)}${equal > 0 ? `; ${num(equal)} were equal` : ''}.`
    + (ruleByDesk > 0 ? ` On ${num(ruleByDesk)} of those ${num(rule)}, the AI left more people without a desk.` : '');
}

/** "24.3°" */
export const degrees = (celsius: number) => `${celsius.toFixed(1)}°`;

/** "137.0" for 136,983 kWh: the sums over all days are in MWh. */
export const mwh = (kwh: number) => (kwh / 1000).toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** How much less than `base`, in whole percent; negative: more. */
const savedPercent = (kwh: number, base: number) => Math.round((1 - kwh / base) * 100) || 0;

/**
 * Electricity of one or several runs compared with all floors open: "7% less", "7–9% less", "under 1% less"; "the same" only
 * when it is. Null when there is nothing to compare with.
 */
export function savedText(kwh: readonly number[], base: number): string | null {
  if (kwh.length === 0 || base <= 0) return null;
  const saved = kwh.map((x) => savedPercent(x, base));
  const min = Math.min(...saved), max = Math.max(...saved);
  const side = (p: number) => (p > 0 ? `${p}% less` : p < 0 ? `${-p}% more` : 'the same');
  if (min === 0 && max === 0) {
    const less = kwh.some((x) => x < base), more = kwh.some((x) => x > base);
    return less && more ? 'about the same' : less ? 'under 1% less' : more ? 'under 1% more' : 'the same';
  }
  if (min === max) return side(min);
  if (min >= 0) return `${min}–${max}% less`;
  if (max <= 0) return `${-max}–${-min}% more`;
  return `${side(min)} to ${side(max)}`;
}

/** Who needed less electricity over all days. It is not part of the goal, and the text says so. */
export function energyText(sum: EnergyDay['kwh']): string {
  const ai = sum.ai.filter((x) => x < sum.rule).length, rule = sum.ai.filter((x) => x > sum.rule).length;
  const who = ai > rule ? `The AI needed less electricity than the rule in ${ai} of ${sum.ai.length} recordings`
    : rule > ai ? `The rule needed less electricity than the AI in ${rule} of ${sum.ai.length} recordings`
    : 'Neither the AI nor the rule needed less electricity more often';
  return `${who} (${mwh(Math.min(...sum.ai))} to ${mwh(Math.max(...sum.ai))} against ${mwh(sum.rule)} MWh). Neither of them knew about energy, so it does not count here.`;
}

/** Whether it was too cold or too warm at the desks in use. */
export function comfortText({ cold, warm, deskHours }: Pick<ClimateDay, 'cold' | 'warm' | 'deskHours'>): string {
  const { from, to } = ASSUMPTIONS.climate.comfort;
  if (deskHours === 0) return 'No desk on the office floors is in use today.';
  if (cold + warm === 0) return `All day between ${from}° and ${to}° at the desks in use.`;
  const hours = (x: number) => (x < 1 ? 'less than 1' : num(Math.round(x)));
  const parts = [cold > 0 && `below ${from}° for ${hours(cold)}`, warm > 0 && `above ${to}° for ${hours(warm)}`].filter((x): x is string => !!x);
  return `At the desks in use it was ${andList(parts)} of ${num(Math.round(deskHours))} hours today (all desks added up).`;
}
