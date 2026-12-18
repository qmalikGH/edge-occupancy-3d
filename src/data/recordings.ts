/**
 * Recorded runs of the AI operator (roadmap step 7). `npm run operate` (tools/operate.ts) lets a Claude model run the
 * simulated days once and writes public/ai-runs.json; the app replays the decisions on the simulation like any other
 * run (runs.ts). Nothing here asks a model: these are recordings.
 *
 * Imports with values use `.ts` extensions, so tools/ can run this file directly in Node.
 */
import type { FloorAction } from './actions';
import { OPEN_HOURS, type RunFigures } from './runs.ts';

/** Recordings per day. */
export const RUNS_PER_DAY = 5;

/** The AI is asked at every full hour from 06:00 to 20:00. */
export const ASK_MINUTES: readonly number[] = Array.from({ length: (OPEN_HOURS.to - OPEN_HOURS.from) / 60 }, (_, i) => OPEN_HOURS.from + i * 60);

/** Longest reason that is accepted, in characters. The AI is asked for at most 200. */
export const MAX_REASON = 300;

/** What the AI decided at one full hour. Both lists empty: it left everything as it was. */
export interface Answer {
  minute: number;
  close: number[];
  open: number[];
  /** In the AI's own words. Empty only when `invalid`. */
  reason: string;
  /** Answers the simulation refused before this one (for example closing a closed floor). */
  refused?: number;
  /** No valid answer in three tries: nothing changed. */
  invalid?: true;
}

export interface Recording {
  /** One answer per ASK_MINUTES, in order. */
  answers: Answer[];
  /** The figures of the replayed run (runs.ts). */
  figures: RunFigures;
  /** Short hash of everything the AI was shown: changes when the simulation it was recorded on changes. */
  seen: string;
}

export interface Recordings {
  version: 1;
  /** "Claude Haiku 5.5" and the id used with the API. */
  model: string;
  modelId: string;
  /** Day the last recording was made, ISO date. */
  recorded: string;
  /** Short hash of tools/operator-instruction.md at the time. */
  instruction: string;
  /** What all recordings cost, in US dollars, and how many had to be started again for technical reasons. */
  costUsd: number;
  restarted: number;
  /** RUNS_PER_DAY recordings for every open day. */
  days: Record<string, Recording[]>;
}

/** The AI's decisions as actions for the simulation. */
export function recordingActions(recording: Pick<Recording, 'answers'>): FloorAction[] {
  return recording.answers.flatMap((a) => [
    ...a.close.map((floor): FloorAction => ({ kind: 'close', floor, minute: a.minute })),
    ...a.open.map((floor): FloorAction => ({ kind: 'open', floor, minute: a.minute })),
  ]);
}

/** Checks the file and returns it. Throws with what is wrong: the app then goes on without recordings. */
export function parseRecordings(json: unknown, office: readonly number[], dates: readonly string[]): Recordings {
  const fail = (what: string): never => { throw new Error(`AI recordings: ${what}`); };
  const object = (x: unknown, what: string): Record<string, unknown> =>
    (typeof x === 'object' && x !== null && !Array.isArray(x) ? x as Record<string, unknown> : fail(`${what} is not an object`));
  const list = (x: unknown, length: number, what: string): unknown[] =>
    (Array.isArray(x) && x.length === length ? x : fail(`${what} should have ${length} entries`));
  const count = (x: unknown, what: string): number => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : fail(`${what} is not a number`));
  const text = (x: unknown, what: string): string => (typeof x === 'string' && x.trim() !== '' ? x : fail(`${what} is missing`));

  const file = object(json, 'the file');
  if (file.version !== 1) fail('unknown version');
  const days = object(file.days, 'days');
  if (Object.keys(days).length !== dates.length) fail(`${Object.keys(days).length} days instead of ${dates.length}`);

  const answer = (x: unknown, i: number, closed: Set<number>, where: string): Answer => {
    const a = object(x, where);
    const at = `${where}, answer ${i + 1}`;
    if (a.minute !== ASK_MINUTES[i]) fail(`${at} is not at the full hour it belongs to`);
    const floors = (y: unknown, shouldBeClosed: boolean): number[] => {
      if (!Array.isArray(y)) return fail(`${at} has no floor list`);
      for (const f of y) if (!office.includes(f) || closed.has(f) !== shouldBeClosed) fail(`${at} closes or opens level ${String(f)}, which is not possible`);
      if (new Set(y).size !== y.length) fail(`${at} names a level twice`);
      return y as number[];
    };
    const close = floors(a.close, false), open = floors(a.open, true);
    for (const f of close) closed.add(f);
    for (const f of open) closed.delete(f);
    const out: Answer = { minute: a.minute as number, close, open, reason: a.invalid === true ? '' : text(a.reason, `the reason of ${at}`) };
    if (out.reason.length > MAX_REASON) fail(`the reason of ${at} is too long`);
    if (a.refused !== undefined) out.refused = count(a.refused, `refused of ${at}`);
    if (a.invalid === true) {
      if (close.length + open.length > 0) fail(`${at} is invalid but changes something`);
      out.invalid = true;
    }
    return out;
  };
  const figures = (x: unknown, where: string): RunFigures => {
    const f = object(x, `${where}, figures`);
    const full = f.fullest === null ? null : object(f.fullest, `${where}, fullest`);
    return {
      openFloorHours: count(f.openFloorHours, `${where}, openFloorHours`),
      moved: count(f.moved, `${where}, moved`),
      withoutDesk: count(f.withoutDesk, `${where}, withoutDesk`),
      fullest: full && {
        share: count(full.share, `${where}, share`), taken: count(full.taken, `${where}, taken`),
        desks: count(full.desks, `${where}, desks`), slot: count(full.slot, `${where}, slot`),
      },
    };
  };

  return {
    version: 1,
    model: text(file.model, 'model'),
    modelId: text(file.modelId, 'modelId'),
    recorded: text(file.recorded, 'recorded'),
    instruction: text(file.instruction, 'instruction'),
    costUsd: count(file.costUsd, 'costUsd'),
    restarted: count(file.restarted, 'restarted'),
    days: Object.fromEntries(dates.map((date) => [date, list(days[date], RUNS_PER_DAY, date).map((x, n): Recording => {
      const where = `${date}, recording ${n + 1}`;
      const r = object(x, where);
      const closed = new Set<number>();
      return {
        answers: list(r.answers, ASK_MINUTES.length, `${where}, answers`).map((a, i) => answer(a, i, closed, where)),
        figures: figures(r.figures, where),
        seen: text(r.seen, `${where}, seen`),
      };
    })])),
  };
}
