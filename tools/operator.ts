/**
 * The AI operator (roadmap step 7): a Claude model runs one simulated day. At every full hour it is shown what the
 * building knows at that minute (src/data/snapshot.ts) and answers with one call of the tool `decide`. The simulation
 * checks every answer and applies it before the next question.
 *
 * Pure: the model is passed in as a function (`send`), so tests run the whole day with a scripted stand-in, without a
 * key and without network. tools/operate.ts connects it to the API.
 */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type Anthropic from '@anthropic-ai/sdk';
import type { FloorAction } from '../src/data/actions.ts';
import { slotLabel } from '../src/data/derive.ts';
import { type Answer, ASK_MINUTES, MAX_REASON, type Recording, recordingActions } from '../src/data/recordings.ts';
import type { Snapshot } from '../src/data/snapshot.ts';
import type { OpenDay, Replay } from './replay.ts';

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

/** What the model is shown at a full hour. Everything in it comes from the snapshot of that minute and the calendar. */
export function question(day: Pick<OpenDay, 'date' | 'note'>, now: Snapshot): string {
  const open = now.floors.filter((f) => !f.closed);
  const sum = (key: 'desks' | 'booked' | 'inUse' | 'bookedEmpty' | 'free' | 'usedEarlier' | 'noData') => open.reduce((s, f) => s + f[key], 0);
  const row = (name: string, state: string, cells: number[]) => `| ${name} | ${state} | ${cells.map(num).join(' | ')} |`;
  return [
    `${MONTH.format(new Date(`${day.date}T00:00:00Z`))}, ${slotLabel(now.minute)}.${day.note ? ` ${day.note}.` : ''}`,
    '',
    '| level | state | desks | booked | in use | booked, empty | looks free | used earlier | no data |',
    '|---|---|---|---|---|---|---|---|---|',
    ...now.floors.map((f) => (f.closed
      ? `| ${f.floor} | closed | ${num(f.desks)} | | | | | | |`
      : row(String(f.floor), 'open', [f.desks, f.booked, f.inUse, f.bookedEmpty, f.free, f.usedEarlier, f.noData]))),
    row('all open floors', `${open.length} open`, [sum('desks'), sum('booked'), sum('inUse'), sum('bookedEmpty'), sum('free'), sum('usedEarlier'), sum('noData')]),
    '',
    `So far today ${num(now.moved)} people had to move to another floor and ${num(now.withoutDesk)} were left without a desk.`,
    'What do you decide?',
  ].join('\n');
}

/** An answer the simulation accepts, or why it does not. */
export function checkAnswer(input: unknown, now: Pick<Snapshot, 'floors'>): { close: number[]; open: number[]; reason: string } | { refused: string } {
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

/** The questions a recording was asked, built again from the simulation as it is now. */
export function questionsOf(recording: Pick<Recording, 'answers'>, day: OpenDay, replay: Pick<Replay, 'snapshot'>): string[] {
  const actions = recordingActions(recording);
  return ASK_MINUTES.map((minute) => question(day, replay.snapshot(day.date, actions, minute)));
}

/**
 * True if the simulation, as it is now, would show the AI exactly the same and come to the same figures. If not, the
 * recording belongs to an earlier version and has to be made again.
 */
export function stillFits(recording: Recording, day: OpenDay, replay: Pick<Replay, 'snapshot' | 'figures'>): boolean {
  return recording.seen === seenHash(questionsOf(recording, day, replay))
    && isDeepStrictEqual(recording.figures, replay.figures(day.date, recordingActions(recording)));
}

/** One day from 06:00 to 20:00. The conversation only grows; nothing sent earlier is changed. */
export async function runDay(day: OpenDay, replay: Pick<Replay, 'snapshot' | 'figures'>, send: Send): Promise<Recording> {
  const messages: Anthropic.MessageParam[] = [];
  const answers: Answer[] = [];
  const actions: FloorAction[] = [];
  const questions: string[] = [];
  /** Results of the tool calls in the model's last message; they go in front of the next text. */
  let results: Anthropic.ToolResultBlockParam[] = [];

  for (const minute of ASK_MINUTES) {
    const now = replay.snapshot(day.date, actions, minute);
    let text = question(day, now);
    questions.push(text);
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
      const checked = first?.name === TOOL.name ? checkAnswer(first.input, now) : { refused: 'Please answer by calling the tool decide once.' };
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
  return { answers, figures: replay.figures(day.date, actions), seen: seenHash(questions) };
}
