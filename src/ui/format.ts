/** Number, date and text formats shared by the side panel. */
import { slotLabel } from '../data/derive';
import type { BaseRun, OwnChange, RunId } from '../data/runs';

export const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Whole numbers with a thousands separator: 1,596. */
export const num = (x: number) => x.toLocaleString('en-GB');

const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "24 Apr" for "2026-04-24". */
export const fmtDate = (iso: string) => shortDate.format(new Date(`${iso}T00:00:00Z`));

/** "Level 3", "Levels 3 and 7", "Levels 3, 7 and 12". */
export function levelList(levels: number[]): string {
  if (levels.length === 0) return 'no floor';
  if (levels.length === 1) return `Level ${levels[0]}`;
  return `Levels ${levels.slice(0, -1).join(', ')} and ${levels[levels.length - 1]}`;
}

/** "A", "A and B", "A, B and C". */
export function andList(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** The runs of a day (src/data/runs.ts) as the app calls them. */
export const RUN_NAME: Record<RunId, string> = { open: 'All open', rule: 'Fixed rule', yours: 'Yours' };

/** What the visitor did, and on which run: "fixed rule, then Levels 11 and 13 reopened from 11:00". */
export function ownText({ base, changes }: { base: BaseRun; changes: OwnChange[] }): string {
  // The same change to several floors at the same time is one step.
  const steps: { kind: OwnChange['kind']; minute: number; floors: number[] }[] = [];
  for (const { kind, minute, floor } of changes) {
    const step = steps.find((s) => s.kind === kind && s.minute === minute);
    if (step) step.floors.push(floor);
    else steps.push({ kind, minute, floors: [floor] });
  }
  const list = steps.map(({ kind, minute, floors }) =>
    `${levelList(floors.sort((a, b) => a - b))} ${kind}${kind === 'kept open' ? '' : ` from ${slotLabel(minute)}`}`);
  return `${RUN_NAME[base].toLowerCase()}, then ${list.join(', then ')}`;
}
