/**
 * Records the AI operator (roadmap step 7): a Claude model runs the simulated days once, the app replays the result.
 * This is the only file that talks to the API. It costs money, so nothing is sent without --go.
 *
 *   npm run operate -- --trial          what a trial would do (3 days, one run each)
 *   npm run operate -- --trial --go     do it; result in operate.local/
 *   npm run operate -- --record         what the recording would do (all open days, 5 runs each)
 *   npm run operate -- --record --go    do it, or go on where it stopped; writes public/ai-runs.json when complete
 *
 * Sign-in: `ant auth login`, or ANTHROPIC_API_KEY in the environment or in .env (git-ignored). Never printed.
 * operate.local/ (git-ignored) keeps finished runs and the amount spent, so the limit holds over several starts.
 */
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { slotLabel } from '../src/data/derive.ts';
import { levelList } from '../src/data/levels.ts';
import { parseManifest } from '../src/data/manifest.ts';
import { parseRecordings, type Recording, type Recordings, RUNS_PER_DAY } from '../src/data/recordings.ts';
import type { RunFigures } from '../src/data/runs.ts';
import { Budget, cost, HAIKU_5_5, LimitReached } from './budget.ts';
import type { DayPattern } from './daypattern.ts';
import { BrokenRun, runDay, type Send, shortHash, stillFits, TOOL } from './operator.ts';
import { createReplay, type OpenDay } from './replay.ts';

const MODEL = { name: 'Claude Haiku 5.5', id: 'claude-haiku-5-5' };
/** US dollars, over trial and recording together (Q's decision, 2026-12-18). */
const LIMIT = 10;
const TRIAL_DAYS = ['2026-04-20', '2026-04-21', '2026-04-24'];
/** Days recorded at the same time. */
const PARALLEL = 6;
const MAX_TOKENS = 8000;
const RETRIES = 4;
/** How often a run may start again for technical reasons. */
const RESTARTS = 3;

const LOCAL = 'operate.local';
const SPENT = `${LOCAL}/spent.json`;
const RUNS = `${LOCAL}/runs.json`;
const LOCK = `${LOCAL}/lock`;
const OUT = 'public/ai-runs.json';

const args = new Set(process.argv.slice(2));
const mode = args.has('--record') ? 'record' : args.has('--trial') ? 'trial' : null;
if (!mode || [...args].some((a) => !['--record', '--trial', '--go'].includes(a)) || (args.has('--record') && args.has('--trial'))) {
  console.error('Usage: npm run operate -- --trial | --record [--go]');
  process.exit(1);
}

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

interface Finished {
  recording: Recording;
  usd: number;
  /** ISO date. */
  recorded: string;
  /** How often it had to start again for technical reasons. */
  restarts: number;
}
/** Finished runs per version of the instruction: "2026-04-21#1" → run. */
const finished = readJson<Record<string, Record<string, Finished>>>(RUNS, {});
const own = (finished[version] ??= {});
// Runs recorded on an earlier version of the simulation do not count any more. They stay in the file, set aside.
if (mode === 'record') {
  const outdated = replay.days.flatMap((day) => Array.from({ length: RUNS_PER_DAY }, (_, i) => ({ day, key: `${day.date}#${i + 1}` })))
    .filter(({ day, key }) => own[key] && !stillFits(own[key].recording, day, replay));
  if (outdated.length > 0) {
    const aside = (finished[`${version} outdated ${new Date().toISOString()}`] = {} as Record<string, Finished>);
    for (const { key } of outdated) {
      aside[key] = own[key] as Finished;
      delete own[key];
    }
    console.log(`${outdated.length} finished runs no longer fit the simulation and have to be recorded again.`);
  }
}

const spent = readJson<{ usd: number }>(SPENT, { usd: 0 }).usd;
const days = mode === 'trial' ? replay.days.filter((d) => TRIAL_DAYS.includes(d.date)) : replay.days;
const jobs = days.flatMap((day) => Array.from({ length: mode === 'trial' ? 1 : RUNS_PER_DAY }, (_, i) => ({ day, key: `${day.date}#${i + 1}` })))
  .filter(({ key }) => mode === 'trial' || !own[key]);

console.log(`${MODEL.name}, instruction ${version}. ${mode === 'trial' ? 'Trial' : 'Recording'}: ${jobs.length} runs of 15 questions.`);
console.log(`Spent so far: $${spent.toFixed(4)} of at most $${LIMIT}.`);
const known = Object.values(finished).flatMap((runs) => Object.values(runs)).map((r) => r.usd);
const measured = [...known, ...readJson<{ usd: number }[]>(`${LOCAL}/trial.json`, []).map((t) => t.usd)];
const perRun = measured.length > 0 ? measured.reduce((s, x) => s + x, 0) / measured.length : null;
console.log(perRun === null ? 'Estimate: $0.01 to $0.02 per run.' : `Estimate from ${measured.length} earlier runs: $${perRun.toFixed(4)} per run, $${(perRun * jobs.length).toFixed(2)} in total.`);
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

async function record(day: OpenDay): Promise<Finished> {
  let usd = 0;
  for (let attempt = 0; ; attempt++) {
    const talk = conversation();
    try {
      const recording = await runDay(day, replay, talk.send);
      return { recording, usd: usd + talk.usd(), recorded: new Date().toISOString().slice(0, 10), restarts: attempt };
    } catch (e) {
      usd += talk.usd();
      if (!(e instanceof BrokenRun) || attempt >= RESTARTS) throw e;
      console.log(`${day.date}: starts again from 06:00 (${e.message}).`);
    }
  }
}

const trial: { date: string; usd: number; recording: Recording }[] = [];
let stop: unknown = null;
const queue = [...jobs];
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  for (let job = queue.shift(); job && !stop; job = queue.shift()) {
    try {
      const run = await record(job.day);
      const { recording, usd } = run;
      if (mode === 'trial') {
        trial.push({ date: job.day.date, usd, recording });
        writeJson(`${LOCAL}/trial.json`, trial);
      } else {
        own[job.key] = run;
        writeJson(RUNS, finished);
      }
      console.log(`${job.key}  ${describe(recording.figures)}  ·  rule: ${describe(replay.figures(job.day.date, replay.rule(job.day.date).actions))}  ·  $${usd.toFixed(4)}`);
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
  for (const { date, recording } of trial.sort((a, b) => a.date.localeCompare(b.date))) {
    console.log(`\n${date}: ${describe(recording.figures)}`);
    for (const a of recording.answers) {
      const what = [a.close.length > 0 && `close ${levelList(a.close)}`, a.open.length > 0 && `reopen ${levelList(a.open)}`].filter(Boolean).join(', ');
      console.log(`  ${slotLabel(a.minute)}  ${a.invalid ? 'no valid answer' : what || 'no change'}${a.refused ? ` (${a.refused} refused)` : ''}\n         ${a.reason}`);
    }
  }
} else {
  const runs = Object.values(own);
  const recorded: Recordings = {
    version: 1, model: MODEL.name, modelId: MODEL.id,
    recorded: runs.map((r) => r.recorded).sort().at(-1) ?? '',
    instruction: version,
    costUsd: Math.round(runs.reduce((s, r) => s + r.usd, 0) * 100) / 100,
    restarted: runs.reduce((s, r) => s + r.restarts, 0),
    days: Object.fromEntries(replay.days.map(({ date }) => [date, Array.from({ length: RUNS_PER_DAY }, (_, i) => (own[`${date}#${i + 1}`] as Finished).recording)])),
  };
  parseRecordings(JSON.parse(JSON.stringify(recorded)), replay.office, replay.days.map((d) => d.date)); // throws if something is wrong
  // One line per recording, so a change stays readable.
  const { days: byDate, ...head } = recorded;
  const lines = Object.entries(byDate).map(([date, runs]) => `  "${date}": [\n${runs.map((r) => `   ${JSON.stringify(r)}`).join(',\n')}\n  ]`);
  writeFileSync(OUT, `${JSON.stringify(head, null, 1).slice(0, -2)},\n "days": {\n${lines.join(',\n')}\n }\n}\n`);
  console.log(`Wrote ${OUT}: ${replay.days.length} days, ${RUNS_PER_DAY} runs each.`);
}
