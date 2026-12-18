/**
 * The AI operator with a scripted stand-in for the model: no key, no network. Runs on the real simulation.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { ASK_MINUTES, MAX_REASON, recordingActions } from '../src/data/recordings.ts';
import { parseManifest } from '../src/data/manifest.ts';
import { Budget, cost, HAIKU_5_5, LimitReached } from './budget.ts';
import type { DayPattern } from './daypattern.ts';
import { BrokenRun, checkAnswer, question, questionsOf, runDay, seenHash, type Send, stillFits, TOOL } from './operator.ts';
import { createReplay, type OpenDay } from './replay.ts';

const manifest = parseManifest(JSON.parse(readFileSync('public/manifest.json', 'utf8')));
const calibration = JSON.parse(readFileSync('tools/calibration.json', 'utf8')) as { dayPattern: DayPattern };
const replay = createReplay(manifest, calibration.dayPattern);
const dayOf = (date: string): OpenDay => {
  const d = replay.days.find((x) => x.date === date);
  if (!d) throw new Error(`no day ${date}`);
  return d;
};
const tuesday = dayOf('2026-04-21');

type Reply = { input: unknown } | { text: string } | { stop: 'refusal' | 'max_tokens' } | { inputs: unknown[] };
const nothing = { input: { close: [], open: [], reason: 'All is well.' } };

/** A stand-in that gives these replies at these times (several for one hour: one after the other), else changes nothing. */
function script(replies: Record<string, Reply[]>) {
  /** Every request as it was sent: a copy, so later changes to the list would show. */
  const requests: Anthropic.MessageParam[][] = [];
  let id = 0;
  const left = new Map(Object.entries(replies).map(([k, v]) => [k, [...v]]));
  const send: Send = async (messages) => {
    requests.push(structuredClone(messages));
    const text = textOf(messages.at(-1));
    const time = /\d\d:00/.exec(text)?.[0] ?? '';
    const reply = left.get(time)?.shift() ?? nothing;
    const call = (input: unknown) => ({ type: 'tool_use', id: `call-${++id}`, name: TOOL.name, input }) as Anthropic.ToolUseBlock;
    if ('stop' in reply) return { content: [], stop_reason: reply.stop };
    if ('text' in reply) return { content: [{ type: 'text', text: reply.text } as Anthropic.TextBlock], stop_reason: 'end_turn' };
    return { content: 'inputs' in reply ? reply.inputs.map(call) : [call(reply.input)], stop_reason: 'tool_use' };
  };
  return { send, requests };
}
const blocks = (m: Anthropic.MessageParam | undefined) => (Array.isArray(m?.content) ? m.content : []);
const textOf = (m: Anthropic.MessageParam | undefined) => blocks(m).flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
const results = (m: Anthropic.MessageParam | undefined) => blocks(m).filter((b) => b.type === 'tool_result');
const decide = (close: number[], open: number[], reason = 'Because.'): Reply => ({ input: { close, open, reason } });

describe('a day with the AI operator', () => {
  it('asks at every full hour from 06:00 to 20:00, 15 times', async () => {
    const { send, requests } = script({});
    const r = await runDay(tuesday, replay, send);
    expect(requests).toHaveLength(15);
    expect(requests.map((m) => /\d\d:\d\d/.exec(textOf(m.at(-1)))?.[0])).toEqual(ASK_MINUTES.map((m) => `${String(m / 60).padStart(2, '0')}:00`));
    expect(r.answers.map((a) => a.minute)).toEqual(ASK_MINUTES);
    expect(r.answers.every((a) => a.reason === 'All is well.' && !a.refused && !a.invalid)).toBe(true);
    expect(r.figures).toEqual(replay.figures(tuesday.date, []));
  });

  it('applies each answer before the next question and gives the figures of the replayed actions', async () => {
    const { send, requests } = script({ '06:00': [decide([14, 13], [])], '10:00': [decide([], [13], 'Filling up.')], '18:00': [decide([2, 3], [])] });
    const r = await runDay(tuesday, replay, send);
    const actions = [
      { kind: 'close', floor: 13, minute: 360 }, { kind: 'close', floor: 14, minute: 360 }, { kind: 'open', floor: 13, minute: 600 },
      { kind: 'close', floor: 2, minute: 1080 }, { kind: 'close', floor: 3, minute: 1080 },
    ];
    expect(recordingActions(r)).toEqual(actions);
    expect(r.figures).toEqual(replay.figures(tuesday.date, recordingActions(r)));
    expect(r.figures.openFloorHours).toBe(195 - 4 - 15 - 6);
    const asked = (hour: number) => textOf(requests[hour - 6]?.at(-1));
    expect(asked(6)).toContain('13 open');
    expect(asked(7)).toContain('| 13 | closed |');
    expect(asked(10)).toContain('| 13 | closed |');
    expect(asked(11)).toContain('| 13 | open |');
    expect(asked(19)).toContain('10 open');
  });

  it('refuses impossible answers, says why, and changes nothing until a valid one comes', async () => {
    const { send, requests } = script({ '09:00': [decide([1], []), decide([], [5]), decide([5], [], 'Third try.')] });
    const r = await runDay(tuesday, replay, send);
    expect(r.answers[3]).toEqual({ minute: 540, close: [5], open: [], reason: 'Third try.', refused: 2 });
    expect(requests).toHaveLength(17);
    expect(textOf(requests[4]?.at(-1))).toContain('Level 1 is not an office floor. It is still 09:00.');
    expect(results(requests[4]?.at(-1))).toMatchObject([{ tool_use_id: 'call-4', is_error: true }]);
    expect(textOf(requests[5]?.at(-1))).toContain('Level 5 is already open.');
  });

  it('goes on without a change after three refused answers and says so', async () => {
    const { send } = script({ '09:00': [{ text: 'I would close level 5.' }, decide([5, 5], []), decide([5], [], '')] });
    const r = await runDay(tuesday, replay, send);
    expect(r.answers[3]).toEqual({ minute: 540, close: [], open: [], reason: '', refused: 3, invalid: true });
    expect(r.answers).toHaveLength(15);
    expect(r.figures.openFloorHours).toBe(195);
  });

  it('takes only the first answer of an hour', async () => {
    const { send, requests } = script({ '09:00': [{ inputs: [{ close: [5], open: [], reason: 'One.' }, { close: [6], open: [], reason: 'Two.' }] }] });
    const r = await runDay(tuesday, replay, send);
    expect(recordingActions(r)).toEqual([{ kind: 'close', floor: 5, minute: 540 }]);
    expect(results(requests[4]?.at(-1))).toMatchObject([{ is_error: false }, { is_error: true, content: 'Only the first answer of an hour counts.' }]);
  });

  it('only ever adds to the conversation, and answers every tool call in the next message', async () => {
    const { send, requests } = script({ '06:00': [decide([14], [])], '09:00': [decide([14], []), { text: 'Hm.' }] });
    await runDay(tuesday, replay, send);
    requests.slice(1).forEach((messages, i) => {
      const earlier = requests[i] as Anthropic.MessageParam[];
      expect(messages.slice(0, earlier.length)).toEqual(earlier);
      expect(messages.map((m) => m.role)).toEqual(messages.map((_, k) => (k % 2 === 0 ? 'user' : 'assistant')));
    });
    const all = requests.at(-1) as Anthropic.MessageParam[];
    all.forEach((m, i) => {
      if (m.role !== 'assistant') return;
      const calls = blocks(m).flatMap((b) => (b.type === 'tool_use' ? [b.id] : []));
      expect(results(all[i + 1]).map((b) => (b as Anthropic.ToolResultBlockParam).tool_use_id)).toEqual(calls);
    });
  });

  it('breaks off when the model declines or is cut off, instead of inventing an answer', async () => {
    await expect(runDay(tuesday, replay, script({ '08:00': [{ stop: 'refusal' }] }).send)).rejects.toBeInstanceOf(BrokenRun);
    await expect(runDay(tuesday, replay, script({ '08:00': [{ stop: 'max_tokens' }] }).send)).rejects.toBeInstanceOf(BrokenRun);
  });

  it('can be checked later: the same questions come out of the simulation again', async () => {
    const { send, requests } = script({ '06:00': [decide([11, 13, 14], [])], '10:00': [decide([], [11])] });
    const r = await runDay(tuesday, replay, send);
    const again = questionsOf(r, tuesday, replay);
    expect(requests.map((m) => textOf(m.at(-1)))).toEqual(again);
    expect(r.seen).toBe(seenHash(again));
    expect(seenHash(questionsOf({ answers: [] }, tuesday, replay))).not.toBe(r.seen);
  });

  it('no longer fits when the simulation would show something else or come to other figures', async () => {
    const r = await runDay(tuesday, replay, script({ '06:00': [decide([11, 13, 14], [])] }).send);
    expect(stillFits(r, tuesday, replay)).toBe(true);
    const otherView: typeof replay = { ...replay, snapshot: (...args) => ({ ...replay.snapshot(...args), moved: 1 }) };
    const otherEnd: typeof replay = { ...replay, figures: (...args) => ({ ...replay.figures(...args), withoutDesk: 1 }) };
    expect(stillFits(r, tuesday, otherView)).toBe(false);
    expect(stillFits(r, tuesday, otherEnd)).toBe(false);
  });
});

describe('what the AI is told', () => {
  const at = (minute: number, day = tuesday) => question(day, replay.snapshot(day.date, [], minute));

  it('names day, time and the numbers of every office floor', () => {
    const text = at(600);
    expect(text).toContain('Tuesday 21 April, 10:00.');
    const s = replay.snapshot(tuesday.date, [], 600);
    expect(s.floors).toHaveLength(13);
    for (const f of s.floors) {
      expect(text).toContain(`| ${f.floor} | open | ${[f.desks, f.booked, f.inUse, f.bookedEmpty, f.free, f.usedEarlier, f.noData].join(' | ')} |`);
    }
    expect(at(600, dayOf('2026-04-28'))).toContain('School holiday');
  });

  it('never mentions the fixed rule, its plan for the day, people or the finished day', () => {
    const instruction = readFileSync('tools/operator-instruction.md', 'utf8');
    for (const text of [instruction, ...ASK_MINUTES.map((m) => at(m))]) {
      expect(text).not.toMatch(/fixed rule|floors needed|P\d{4}|no-show|total of the day/i);
    }
    expect(instruction).toContain('plus 20%'); // the same experience the rule has
  });
});

describe('checkAnswer', () => {
  const now = { floors: [{ floor: 2, closed: false }, { floor: 3, closed: true }] } as Parameters<typeof checkAnswer>[1];
  const refused = (input: unknown) => {
    const r = checkAnswer(input, now);
    return 'refused' in r ? r.refused : null;
  };

  it('accepts possible answers, in order of the floors', () => {
    expect(checkAnswer({ close: [2], open: [3], reason: ' Why. ' }, now)).toEqual({ close: [2], open: [3], reason: 'Why.' });
    expect(refused({ close: [], open: [], reason: 'x'.repeat(MAX_REASON) })).toBeNull();
  });

  it('refuses everything else', () => {
    expect(refused(null)).toMatch(/not complete/);
    expect(refused({ close: 2, open: [], reason: 'a' })).toMatch(/to close is missing/);
    expect(refused({ close: ['2'], open: [], reason: 'a' })).toMatch(/not an office floor/);
    expect(refused({ close: [3], open: [], reason: 'a' })).toMatch(/already closed/);
    expect(refused({ close: [], open: [2], reason: 'a' })).toMatch(/already open/);
    expect(refused({ close: [2, 2], open: [], reason: 'a' })).toMatch(/twice/);
    expect(refused({ close: [], open: [], reason: '  ' })).toMatch(/reason is missing/);
    expect(refused({ close: [], open: [], reason: 'x'.repeat(MAX_REASON + 1) })).toMatch(/301 characters/);
  });
});

describe('the spending limit', () => {
  it('adds up the price of every kind of token', () => {
    expect(cost({ input_tokens: 1e6, output_tokens: 1e6, cache_creation_input_tokens: 1e6, cache_read_input_tokens: 1e6 }, HAIKU_5_5)).toBeCloseTo(0.1 + 0.5 + 0.125 + 0.01);
    expect(cost({ input_tokens: 0, output_tokens: 2000, cache_read_input_tokens: null }, HAIKU_5_5)).toBeCloseTo(0.001);
  });

  it('refuses a request that could pass the limit, also with others under way, and remembers what was spent', () => {
    const saved: number[] = [];
    const b = new Budget(1, 0.5, (x) => saved.push(x));
    const first = b.reserve(0.3);
    expect(() => b.reserve(0.3)).toThrow(LimitReached); // 0.5 spent + 0.3 under way + 0.3
    first(0.1);
    expect(b.spent).toBeCloseTo(0.6);
    first(0.1); // settled only once
    const second = b.reserve(0.3);
    second(); // cost unknown: all of it counts
    expect(b.spent).toBeCloseTo(0.9);
    expect(() => b.reserve(0.11)).toThrow(LimitReached);
    expect(saved).toHaveLength(2);
  });

  it('stops a run in the middle without an answer being made up', async () => {
    const b = new Budget(0.05, 0);
    const { send } = script({});
    let sent = 0;
    const paid: Send = async (messages) => {
      const settle = b.reserve(0.01);
      sent++;
      const m = await send(messages);
      settle(0.009);
      return m;
    };
    await expect(runDay(tuesday, replay, paid)).rejects.toBeInstanceOf(LimitReached);
    expect(sent).toBe(5);
    expect(b.spent).toBeLessThanOrEqual(0.05);
  });
});

describe('the app and the key', () => {
  it('reaches neither the API client nor the recording script from any page', () => {
    const seen = new Set<string>(), packages = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      if (!/\.tsx?$/.test(file)) return;
      const code = readFileSync(file, 'utf8');
      for (const [, from] of code.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)) {
        if (!from) continue;
        if (!from.startsWith('.')) {
          packages.add(from);
          continue;
        }
        const path = join(dirname(file), from);
        const found = [path, `${path}.ts`, `${path}.tsx`].find((x) => existsSync(x));
        if (!found) throw new Error(`${file} imports ${from}, which was not found`);
        visit(found.replaceAll('\\', '/'));
      }
    };
    visit('src/main.tsx');
    expect(seen.has('src/data/whatIf.ts') && seen.has('tools/simulate.ts')).toBe(true); // the walk works
    expect([...packages].filter((x) => x.includes('anthropic'))).toEqual([]);
    expect([...seen].filter((x) => /tools\/(operat|budget|replay)/.test(x))).toEqual([]);
  });
});
