/**
 * Records the AI operator (roadmap step 7): a Claude model runs the simulated days once, the app replays the result.
 * This is the only file that talks to the API. It costs money, so nothing is sent without --go.
 *
 *   npm run operate -- --trial          what a trial would do (3 days, one run each)
 *   npm run operate -- --trial --go     do it; result in operate.local/
 *   npm run operate -- --record         what the recording would do (all open days, 5 runs each)
 *   npm run operate -- --record --go    do it, or go on where it stopped; writes public/ai-runs.json when complete
 *
 * With --disturbances the days on which something goes wrong (roadmap step 8), each run going on from the recording with
 * the same number in public/ai-runs.json: the trial does 2 days with every disturbance, the recording all open days, 5 runs
 * each, and writes public/ai-runs-<id>.json per disturbance.
 *
 * Sign-in: `ant auth login`, or ANTHROPIC_API_KEY in the environment or in .env (git-ignored). Never printed.
 * operate.local/ (git-ignored) keeps finished runs and the amount spent, so the limit holds over several starts.
 */
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { slotLabel } from '../src/data/derive.ts';
import { levelList } from '../src/data/levels.ts';
import { type Disturbance, DISTURBANCE_IDS, type DisturbanceId } from '../src/data/disturbances.ts';
import { parseManifest } from '../src/data/manifest.ts';
import { askedFrom, ASK_MINUTES, parseDisturbed, parseRecordings, type Recording, type Recordings, RUNS_PER_DAY } from '../src/data/recordings.ts';
import type { RunFigures } from '../src/data/runs.ts';
import { Budget, cost, HAIKU_5_5, LimitReached } from './budget.ts';
import type { DayPattern } from './daypattern.ts';
import { BrokenRun, runDay, type Send, shortHash, stillFits, TOOL } from './operator.ts';
import { createReplay, type OpenDay, type Runs } from './replay.ts';

const MODEL = { name: 'Claude Haiku 5.5', id: 'claude-haiku-5-5' };
/** US dollars, over all trials and recordings together, with and without disturbances (Q's decision, 2026-12-18). */
const LIMIT = 10;
const TRIAL_DAYS = ['2026-04-20', '2026-04-21', '2026-04-24'];
const TRIAL_DAYS_DISTURBED = ['2026-04-21', '2026-04-24'];
/** Runs recorded at the same time. */
const PARALLEL = 12;
const MAX_TOKENS = 8000;
const RETRIES = 4;
/** How often a run may start again for technical reasons. */
const RESTARTS = 3;

const LOCAL = 'operate.local';
const SPENT = `${LOCAL}/spent.json`;
const RUNS = `${LOCAL}/runs.json`;
const LOCK = `${LOCAL}/lock`;
const OUT = 'public/ai-runs.json';
const outOf = (id: DisturbanceId) => `public/ai-runs-${id}.json`;

const args = new Set(process.argv.slice(2));
const mode = args.has('--record') ? 'record' : args.has('--trial') ? 'trial' : null;
const disturbed = args.has('--disturbances');
if (!mode || [...args].some((a) => !['--record', '--trial', '--disturbances', '--go'].includes(a)) || (args.has('--record') && args.has('--trial'))) {
  console.error('Usage: npm run operate -- --trial | --record [--disturbances] [--go]');
  process.exit(1);
}
const TRIAL = disturbed ? `${LOCAL}/trial-disturbances.json` : `${LOCAL}/trial.json`;

const instruction = readFileSync(new URL('./operator-instruction.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const version = shortHash(instruction);
const manifest = parseManifest(JSON.parse(readFileSync('public/manifest.json', 'utf8')));
const calibration = JSON.parse(readFileSync('tools/calibration.json', 'utf8')) as { dayPattern: DayPattern };
const replay = createReplay(manifest, calibration.dayPattern);

const readJson = <T>(path: string, otherwise: T): T => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as T : otherwise);
/** Written next to the file first, so stopping in the middle never leaves half a file. */
const writeJson = (path: string, data: unknown) => {
  writeFileSync(`${path}.tmp`, `${JSON.stringify(data, null, 1)}\n`);
  renameSync(`${path}.tmp`, path);
};

/** One day to be run by the AI, with or without a disturbance. */
interface Job {
  key: string;
  day: OpenDay;
  runs: Runs;
  /** With a disturbance: the recording the run goes on from. */
  before: Recording | null;
  /** How many questions the AI is asked. */
  questions: number;
}

interface Finished {
  /** The whole day, also when it goes on from an earlier recording. */
  recording: Recording;
  usd: number;
  /** ISO date. */
  recorded: string;
  /** How often it had to start again for technical reasons. */
  restarts: number;
}
/** Finished runs per version of the instruction: "2026-04-21#1" → run, with a disturbance "floor-fails/2026-04-21#1". */
const finished = readJson<Record<string, Record<string, Finished>>>(RUNS, {});
const own = (finished[version] ??= {});

const days = mode === 'record' ? replay.days : replay.days.filter((d) => (disturbed ? TRIAL_DAYS_DISTURBED : TRIAL_DAYS).includes(d.date));
const dates = replay.days.map((d) => d.date);
const runsPerDay = mode === 'trial' ? 1 : RUNS_PER_DAY;
const published = disturbed ? parseRecordings(readJson(OUT, null), replay.office, dates) : null;
if (published && published.instruction !== version) throw new Error(`${OUT} was recorded with another instruction.`);
const all: Job[] = published
  ? DISTURBANCE_IDS.flatMap((id) => {
    const runs = replay.disturbed(id);
    return days.flatMap((day) => Array.from({ length: runsPerDay }, (_, i): Job => ({
      key: `${id}/${day.date}#${i + 1}`, day, runs, before: published.days[day.date]?.[i] as Recording,
      questions: askedFrom(runs.disturbance(day.date) as Disturbance).length,
    })));
  })
  : days.flatMap((day) => Array.from({ length: runsPerDay }, (_, i): Job => (
    { key: `${day.date}#${i + 1}`, day, runs: replay, before: null, questions: ASK_MINUTES.length })));

// Runs recorded on an earlier version of the simulation do not count any more, and neither do runs that went on from a recording
// that has been replaced. They stay in the file, set aside.
if (mode === 'record') {
  const earlier = (r: Recording, questions: number) => JSON.stringify(r.answers.slice(0, -questions));
  const outdated = all.filter(({ day, key, runs, before, questions }) => own[key]
    && (!stillFits(own[key].recording, day, runs) || (before && earlier(own[key].recording, questions) !== earlier(before, questions))));
  if (outdated.length > 0) {
    const aside = (finished[`${version} outdated ${new Date().toISOString()}`] = {} as Record<string, Finished>);
    for (const { key } of outdated) {
      aside[key] = own[key] as Finished;
      delete own[key];
    }
    console.log(`${outdated.length} finished runs no longer fit the simulation or the recordings they go on from, and have to be recorded again.`);
  }
}

const spent = readJson<{ usd: number }>(SPENT, { usd: 0 }).usd;
const jobs = all.filter(({ key }) => mode === 'trial' || !own[key]);

const questions = jobs.reduce((s, j) => s + j.questions, 0);
console.log(`${MODEL.name}, instruction ${version}. ${mode === 'trial' ? 'Trial' : 'Recording'}${disturbed ? ' with disturbances' : ''}: ${jobs.length} runs, ${questions} questions.`);
console.log(`Spent so far: $${spent.toFixed(4)} of at most $${LIMIT}.`);
// What earlier runs of the same kind cost per question (with a disturbance the earlier hours are sent, but not asked).
const askedWith = new Map<string | undefined, number>(DISTURBANCE_IDS.map((id) => [id, askedFrom(replay.disturbed(id).disturbance(dates[0] ?? '') as Disturbance).length]));
const measured = [
  ...Object.values(finished).flatMap((runs) => Object.entries(runs)).filter(([key]) => key.includes('/') === disturbed),
  ...readJson<{ key?: string; date: string; usd: number }[]>(TRIAL, []).map((t) => [t.key ?? `${t.date}#1`, t] as const),
].map(([key, r]) => ({ usd: r.usd, questions: askedWith.get(key.split('/')[0]) ?? ASK_MINUTES.length }));
if (measured.length === 0) console.log(`Estimate: $${(questions * 0.0006).toFixed(2)}, from the recording of the undisturbed days.`);
else {
  const each = measured.reduce((s, m) => s + m.usd, 0) / measured.reduce((s, m) => s + m.questions, 0);
  console.log(`Estimate from ${measured.length} earlier runs: $${each.toFixed(5)} per question, $${(each * questions).toFixed(2)} in total.`);
}
if (!args.has('--go')) {
  console.log('Nothing was sent. Add --go to start.');
  process.exit(0);
}

mkdirSync(LOCAL, { recursive: true });
try {
  closeSync(openSync(LOCK, 'wx'));
} catch {
  console.error(`Another recording seems to be running. If not, delete ${LOCK}.`);
  process.exit(1);
}
process.on('exit', () => rmSync(LOCK, { force: true }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(130));

if (existsSync('.env')) process.loadEnvFile('.env');
const client = new Anthropic({ maxRetries: RETRIES });
const budget = new Budget(LIMIT, spent, (usd) => writeJson(SPENT, { usd }));
const fixed = instruction.length + JSON.stringify(TOOL).length + 2000;

/** One conversation: counts what it costs. */
function conversation(): { send: Send; usd: () => number } {
  let usd = 0;
  return {
    usd: () => usd,
    send: async (messages) => {
      // A token is at least one character here, so the length in characters is more than the tokens can be.
      const most = (RETRIES + 1) * cost({ input_tokens: 0, cache_creation_input_tokens: fixed + JSON.stringify(messages).length, output_tokens: MAX_TOKENS }, HAIKU_5_5);
      const settle = budget.reserve(most);
      try {
        const message = await client.messages.create({
          model: MODEL.id,
          max_tokens: MAX_TOKENS,
          thinking: { type: 'adaptive' },
          output_config: { effort: 'medium' },
          cache_control: { type: 'ephemeral' },
          system: instruction,
          tools: [TOOL],
          tool_choice: { type: 'auto', disable_parallel_tool_use: true },
          messages,
        });
        const real = cost(message.usage, HAIKU_5_5);
        settle(real);
        usd += real;
        return message;
      } catch (e) {
        // An answer with an error status is not billed; when the connection broke, nobody knows: count all of it.
        settle(e instanceof Anthropic.APIError && e.status !== undefined ? 0 : undefined);
        if (e instanceof Anthropic.InternalServerError || e instanceof Anthropic.RateLimitError || e instanceof Anthropic.APIConnectionError) {
          throw new BrokenRun(e.message);
        }
        throw e;
      }
    },
  };
}

const describe = (f: RunFigures) => `${f.openFloorHours} h, ${f.moved} moved, ${f.withoutDesk} without a desk`;

async function record({ day, runs, before }: Job): Promise<Finished> {
  let usd = 0;
  for (let attempt = 0; ; attempt++) {
    const talk = conversation();
    try {
      const recording = await runDay(day, runs, talk.send, before);
      return { recording, usd: usd + talk.usd(), recorded: new Date().toISOString().slice(0, 10), restarts: attempt };
    } catch (e) {
      usd += talk.usd();
      if (!(e instanceof BrokenRun) || attempt >= RESTARTS) throw e;
      console.log(`${day.date}: starts again (${e.message}).`);
    }
  }
}

const trial: { key: string; date: string; usd: number; recording: Recording }[] = [];
let stop: unknown = null;
const queue = [...jobs];
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  for (let job = queue.shift(); job && !stop; job = queue.shift()) {
    try {
      const run = await record(job);
      const { recording, usd } = run;
      if (mode === 'trial') {
        trial.push({ key: job.key, date: job.day.date, usd, recording });
        writeJson(TRIAL, trial);
      } else {
        own[job.key] = run;
        writeJson(RUNS, finished);
      }
      console.log(`${job.key}  ${describe(recording.figures)}  ·  rule: ${describe(job.runs.figures(job.day.date, job.runs.rule(job.day.date).actions))}  ·  $${usd.toFixed(4)}`);
    } catch (e) {
      stop ??= e;
    }
  }
}));

console.log(`Spent in total: $${budget.spent.toFixed(4)} of at most $${LIMIT}.`);
if (stop) {
  if (stop instanceof LimitReached) console.error(stop.message);
  else if (stop instanceof Anthropic.AuthenticationError) console.error('Not signed in, or the key is not valid. Run `ant auth login`, or put ANTHROPIC_API_KEY into .env.');
  else console.error('Stopped:', stop instanceof Error ? stop.message : stop);
  process.exit(1);
}

if (mode === 'trial') {
  for (const job of jobs) {
    const run = trial.find((t) => t.key === job.key);
    if (!run) continue;
    const { recording } = run;
    console.log(`\n${job.key}: ${describe(recording.figures)}`);
    for (const a of recording.answers.slice(-job.questions)) {
      const what = [a.close.length > 0 && `close ${levelList(a.close)}`, a.open.length > 0 && `reopen ${levelList(a.open)}`].filter(Boolean).join(', ');
      console.log(`  ${slotLabel(a.minute)}  ${a.invalid ? 'no valid answer' : what || 'no change'}${a.refused ? ` (${a.refused} refused)` : ''}\n         ${a.reason}`);
    }
  }
} else if (disturbed) {
  for (const id of DISTURBANCE_IDS) {
    const runs = replay.disturbed(id);
    const on = (date: string) => runs.disturbance(date) as Disturbance;
    const file = { disturbance: id, ...recordingsOf((date, i) => `${id}/${date}#${i}`, (r, date) => ({ ...r, answers: r.answers.slice(-askedFrom(on(date)).length) })) };
    const joined = parseDisturbed(JSON.parse(JSON.stringify(file)), id, published as Recordings, on, replay.office, dates); // throws if something is wrong
    for (const day of replay.days) {
      if (!joined.days[day.date]?.every((r) => stillFits(r, day, runs))) throw new Error(`${id}, ${day.date}: does not replay`);
    }
    publish(outOf(id), file);
  }
} else {
  const file = recordingsOf((date, i) => `${date}#${i}`);
  parseRecordings(JSON.parse(JSON.stringify(file)), replay.office, dates); // throws if something is wrong
  publish(OUT, file);
}

/** The finished runs of all open days, by their keys. `keep`: what of a run goes into the file. */
function recordingsOf(key: (date: string, recording: number) => string, keep: (r: Recording, date: string) => Recording = (r) => r): Recordings {
  const of = (date: string) => Array.from({ length: RUNS_PER_DAY }, (_, i) => own[key(date, i + 1)] as Finished);
  const runs = dates.flatMap(of);
  return {
    version: 1, model: MODEL.name, modelId: MODEL.id,
    recorded: runs.map((r) => r.recorded).sort().at(-1) ?? '',
    instruction: version,
    costUsd: Math.round(runs.reduce((s, r) => s + r.usd, 0) * 100) / 100,
    restarted: runs.reduce((s, r) => s + r.restarts, 0),
    days: Object.fromEntries(dates.map((date) => [date, of(date).map((r) => keep(r.recording, date))])),
  };
}

/** One line per recording, so a change stays readable. */
function publish(path: string, { days: byDate, ...head }: Recordings): void {
  const lines = Object.entries(byDate).map(([date, runs]) => `  "${date}": [\n${runs.map((r) => `   ${JSON.stringify(r)}`).join(',\n')}\n  ]`);
  writeFileSync(path, `${JSON.stringify(head, null, 1).slice(0, -2)},\n "days": {\n${lines.join(',\n')}\n }\n}\n`);
  console.log(`Wrote ${path}: ${dates.length} days, ${RUNS_PER_DAY} runs each.`);
}
