/**
 * The AI operator (roadmap step 7): a Claude model runs one simulated day. At every full hour it is shown what the
 * building knows at that minute (src/data/snapshot.ts) and answers with one call of the tool `decide`. The simulation
 * checks every answer and applies it before the next question.
 *
 * On a day on which something goes wrong (roadmap step 8, src/data/disturbances.ts) the run goes on from a recording of the
 * undisturbed day: the questions and answers up to then are sent again as they were, then the news comes with the question.
 *
 * Pure: the model is passed in as a function (`send`), so tests run the whole day with a scripted stand-in, without a
 * key and without network. tools/operate.ts connects it to the API.
 */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type Anthropic from '@anthropic-ai/sdk';
import type { FloorAction } from '../src/data/actions.ts';
import { type Disturbance, isOut, type Outage, type Report } from '../src/data/disturbances.ts';
import { slotLabel } from '../src/data/derive.ts';
import { type Answer, ASK_MINUTES, MAX_REASON, type Recording, recordingActions } from '../src/data/recordings.ts';
import type { Snapshot } from '../src/data/snapshot.ts';
import type { OpenDay, Runs } from './replay.ts';

/** Answers the simulation may refuse at one full hour before it goes on without a change. */
export const TRIES = 3;

export const TOOL: Anthropic.Tool = {
  name: 'decide',
  description: 'Your one answer for this full hour: which office floors to close and which to reopen from now on. Leave both lists empty to change nothing.',
  strict: true,
  input_schema: {
    type: 'object',
    properties: {
      close: { type: 'array', items: { type: 'integer' }, description: 'Levels to close now. Only floors that are open.' },
      open: { type: 'array', items: { type: 'integer' }, description: 'Levels to reopen now. Only floors that are closed.' },
      reason: { type: 'string', description: 'Why, in one or two short sentences of plain English, at most 200 characters.' },
    },
    required: ['close', 'open', 'reason'],
    additionalProperties: false,
  },
};

/** Sends the conversation so far and returns the model's message. */
export type Send = (messages: Anthropic.MessageParam[]) => Promise<Pick<Anthropic.Message, 'content' | 'stop_reason'>>;

/** The run cannot go on for a technical reason (not because of what was decided): it has to start again from 06:00. */
export class BrokenRun extends Error {}

const num = (x: number) => x.toLocaleString('en-GB');
const MONTH = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** What the model is told about a disturbance: the same facts the fixed rule gets, in the words of the instruction. */
export function news(report: Report, now: Pick<Snapshot, 'floors'>): string {
  switch (report.kind) {
    case 'out': {
      const floor = now.floors.find((f) => f.floor === report.floor);
      const people = !floor || floor.closed || floor.wanted === 0
        ? 'Nobody has a desk or a booking there, so nobody has to move.'
        : `${num(floor.wanted)} desks there are booked or in use. These people need a free desk on another open floor right now: floors you reopen with this answer count, and whoever finds no free desk goes home.`;
      const back = report.until === null ? 'You cannot reopen it today.' : `It can be used again from ${slotLabel(report.until)}; you cannot reopen it before.`;
      return `Level ${report.floor} has no power from now on and is out of order${report.until === null ? ' for the rest of the day' : ''}. ${back} ${people}`;
    }
    case 'back':
      return `Level ${report.floor} has power again and can be used. It is closed until you reopen it.`;
    case 'more-people':
      return `A neighbouring building is shut today. About ${num(report.people)} more people without a booking will arrive here between ${slotLabel(report.from)} and ${slotLabel(report.to)} and look for a free desk. They are not in the numbers below.`;
    case 'early-leave':
      return `There is a storm warning. About ${Math.round(report.share * 100)}% of the people in the building will go home between ${slotLabel(report.from)} and ${slotLabel(report.to)}. Their bookings end when they leave.`;
  }
}

/** What the model is shown at a full hour. Everything in it comes from the snapshot of that minute, the calendar and the news. */
export function question(day: Pick<OpenDay, 'date' | 'note'>, now: Snapshot, disturbance: Disturbance | null = null): string {
  const out = (floor: number) => isOut(disturbance?.outage, floor, now.minute);
  const open = now.floors.filter((f) => !f.closed && !out(f.floor));
  const sum = (key: 'desks' | 'booked' | 'inUse' | 'bookedEmpty' | 'free' | 'usedEarlier' | 'noData') => open.reduce((s, f) => s + f[key], 0);
  const row = (name: string, state: string, cells: number[]) => `| ${name} | ${state} | ${cells.map(num).join(' | ')} |`;
  return [
    `${MONTH.format(new Date(`${day.date}T00:00:00Z`))}, ${slotLabel(now.minute)}.${day.note ? ` ${day.note}.` : ''}`,
    '',
    ...(disturbance?.reports ?? []).filter((r) => r.minute === now.minute).flatMap((r) => [`News: ${news(r, now)}`, '']),
    '| level | state | desks | booked | in use | booked, empty | looks free | used earlier | no data |',
    '|---|---|---|---|---|---|---|---|---|',
    ...now.floors.map((f) => (f.closed || out(f.floor)
      ? `| ${f.floor} | ${out(f.floor) ? 'out of order' : 'closed'} | ${num(f.desks)} | | | | | | |`
      : row(String(f.floor), 'open', [f.desks, f.booked, f.inUse, f.bookedEmpty, f.free, f.usedEarlier, f.noData]))),
    row('all open floors', `${open.length} open`, [sum('desks'), sum('booked'), sum('inUse'), sum('bookedEmpty'), sum('free'), sum('usedEarlier'), sum('noData')]),
    '',
    `So far today ${num(now.moved)} people had to move to another floor and ${num(now.withoutDesk)} were left without a desk.`,
    'What do you decide?',
  ].join('\n');
}

/** An answer the simulation accepts, or why it does not. */
export function checkAnswer(input: unknown, now: Pick<Snapshot, 'floors' | 'minute'>, outage: Outage | null = null): { close: number[]; open: number[]; reason: string } | { refused: string } {
  if (typeof input !== 'object' || input === null) return { refused: 'The answer is not complete.' };
  const { close, open, reason } = input as Record<string, unknown>;
  const closed = new Map(now.floors.map((f) => [f.floor, f.closed]));
  const problems: string[] = [];
  for (const [list, wanted, verb, state] of [[close, false, 'close', 'closed'], [open, true, 'reopen', 'open']] as const) {
    if (!Array.isArray(list)) {
      problems.push(`The list of levels to ${verb} is missing.`);
      continue;
    }
    for (const floor of list) {
      if (!closed.has(floor)) problems.push(`Level ${String(floor)} is not an office floor.`);
      else if (isOut(outage, floor, now.minute)) problems.push(`Level ${floor} is out of order, you cannot ${verb} it now.`);
      else if (closed.get(floor) !== wanted) problems.push(`Level ${floor} is already ${state}.`);
    }
    if (new Set(list).size !== list.length) problems.push(`The list of levels to ${verb} names a level twice.`);
  }
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (text === '') problems.push('The reason is missing.');
  else if (text.length > MAX_REASON) problems.push(`The reason has ${text.length} characters; at most 200 please.`);
  if (problems.length > 0) return { refused: problems.join(' ') };
  const sorted = (xs: unknown) => [...(xs as number[])].sort((a, b) => a - b);
  return { close: sorted(close), open: sorted(open), reason: text };
}

export const shortHash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 12);

/** Hash of every question of a recorded day, built again from the simulation. */
export function seenHash(questions: readonly string[]): string {
  return shortHash(questions.join('\n\n'));
}

/** What the operator needs of the simulation: the runs without a disturbance, or the ones with one (replay.ts). */
type OperatorRuns = Pick<Runs, 'snapshot' | 'figures' | 'disturbance'>;

/** The questions a recording was asked, built again from the simulation as it is now. */
export function questionsOf(recording: Pick<Recording, 'answers'>, day: OpenDay, runs: Pick<OperatorRuns, 'snapshot' | 'disturbance'>): string[] {
  const actions = recordingActions(recording);
  return ASK_MINUTES.map((minute) => question(day, runs.snapshot(day.date, actions, minute), runs.disturbance(day.date)));
}

/**
 * True if the simulation, as it is now, would show the AI exactly the same and come to the same figures. If not, the
 * recording belongs to an earlier version and has to be made again.
 */
export function stillFits(recording: Recording, day: OpenDay, runs: OperatorRuns): boolean {
  return recording.seen === seenHash(questionsOf(recording, day, runs))
    && isDeepStrictEqual(recording.figures, runs.figures(day.date, recordingActions(recording)));
}

/**
 * One day from 06:00 to 20:00. The conversation only grows; nothing sent earlier is changed. `before`: the recording of the
 * undisturbed day this run goes on from. Its answers before the first report are sent as they were, without the model's
 * thinking, which was not stored; the model is asked from the report on. Returns the whole day.
 */
export async function runDay(day: OpenDay, runs: OperatorRuns, send: Send, before: Pick<Recording, 'answers'> | null = null): Promise<Recording> {
  const disturbance = runs.disturbance(day.date);
  const first = disturbance?.reports[0].minute ?? Infinity;
  const earlier = new Map((before?.answers ?? []).filter((a) => a.minute < first).map((a) => [a.minute, a]));
  const messages: Anthropic.MessageParam[] = [];
  const answers: Answer[] = [];
  const actions: FloorAction[] = [];
  const questions: string[] = [];
  /** Results of the tool calls in the model's last message; they go in front of the next text. */
  let results: Anthropic.ToolResultBlockParam[] = [];

  for (const minute of ASK_MINUTES) {
    const now = runs.snapshot(day.date, actions, minute);
    let text = question(day, now, disturbance);
    questions.push(text);
    const known = earlier.get(minute);
    if (known) {
      if (known.refused || known.invalid) throw new Error(`${day.date}: the recording has refused answers, which were not stored.`);
      const id = `earlier-${minute}`;
      messages.push({ role: 'user', content: [...results, { type: 'text', text }] });
      messages.push({ role: 'assistant', content: [{ type: 'tool_use', id, name: TOOL.name, input: { close: known.close, open: known.open, reason: known.reason } }] });
      results = [{ type: 'tool_result', tool_use_id: id, is_error: false, content: 'Done.' }];
      answers.push(known);
      actions.push(...recordingActions({ answers: [known] }));
      continue;
    }
    let answer: Answer | null = null;
    let refused = 0;
    while (!answer && refused < TRIES) {
      messages.push({ role: 'user', content: [...results, { type: 'text', text }] });
      const message = await send(messages);
      if (message.stop_reason === 'refusal') throw new BrokenRun('the model declined to answer');
      if (message.stop_reason === 'max_tokens') throw new BrokenRun('the answer was cut off');
      messages.push({ role: 'assistant', content: message.content as Anthropic.ContentBlockParam[] });

      const calls = message.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      const first = calls[0];
      const checked = first?.name === TOOL.name ? checkAnswer(first.input, now, disturbance?.outage) : { refused: 'Please answer by calling the tool decide once.' };
      const ok = !('refused' in checked);
      results = calls.map((c, i) => ({
        type: 'tool_result', tool_use_id: c.id, is_error: i > 0 || !ok,
        content: i > 0 ? 'Only the first answer of an hour counts.' : ok ? 'Done.' : `Nothing changed. ${checked.refused}`,
      }));
      if (ok) answer = { minute, close: checked.close, open: checked.open, reason: checked.reason };
      else {
        refused++;
        text = `${checked.refused} It is still ${slotLabel(minute)}. What do you decide?`;
      }
    }
    if (!answer) answer = { minute, close: [], open: [], reason: '', invalid: true };
    if (refused > 0) answer.refused = refused;
    answers.push(answer);
    actions.push(...recordingActions({ answers: [answer] }));
  }
  return { answers, figures: runs.figures(day.date, actions), seen: seenHash(questions) };
}
