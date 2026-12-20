/**
 * The course of the scene: the clock, the failure, the decisions with their sentences, the end. Pure (no DOM, no three.js);
 * the page calls `advance` with the real seconds that have passed.
 */
import { SCENE } from '../../tools/assumptions.ts';
import { type Day, day, type Decision, type Moment, momentAt, type Procedure, REACTS, STEP, TO, WRONG } from './model';

/** The scene starts at 10:00; whoever does not press sees the failure at 10:30, ten seconds later: many only look. */
export const START = 10 * 60, LATEST = 10 * 60 + 30;
/** Simulated minutes per second: before the press, until the last decision, until it gets too hot for somebody, and after that. */
export const PACE = { wait: 3, act: 6, until: 30, run: 10 };
/** Seconds the clock waits: after the failure (the camera shows the roof) and while a sentence is new. */
export const HOLD = { failure: 3.4, sentence: 2.2 };

export type Side = 'left' | 'right';
export interface Sentence { side: Side; minute: number; what: string; why: string; kind: 'decision' | 'wrong' | 'quiet' }

const SAYS: Record<Decision, (outside: string) => [string, string]> = {
  blinds: () => ['“Blinds down everywhere, before the strong sun comes.”', 'Sun through the windows heats the rooms.'],
  air: (outside) => ['“Half as much air from outside.”', `It is ${outside} out there, warmer than in here. Opening the windows would make it worse.`],
  light: () => [`“Lights down to ${SCENE.decisions.light * 100}%.”`, 'Every lamp is a small heater.'],
  windows: (outside) => ['“Open the windows, we need fresh air!”', `But it is ${outside} out there, warmer than in here. The heat comes in.`],
};

export type Phase = 'waiting' | 'running' | 'over';

export class Story {
  minute: number;
  phase: Phase = 'waiting';
  /** The minute the cooling units stop. */
  brokeAt: number | null = null;
  left: Day = day(null);
  right: Day = this.left;
  sentences: Sentence[] = [];
  private said = 0;
  private hold = 0;
  private firstHot = TO;

  /** `replayOf`: let the units stop by themselves at this minute, as in the run before. */
  constructor(readonly manager: Procedure = REACTS, readonly replayOf: number | null = null) {
    this.minute = replayOf === null ? START : Math.max(START, replayOf - STEP);
  }

  get wrong(): boolean { return this.manager === WRONG; }
  moment(side: Side): Moment { return momentAt(this[side], this.minute); }

  /** The press. The failure comes with the next step of the calculation. */
  breakUnits(at = Math.ceil(this.minute / STEP) * STEP): void {
    if (this.phase !== 'waiting') return;
    this.phase = 'running';
    this.brokeAt = this.minute = at;
    this.left = day(at, this.manager);
    this.right = day(at);
    this.firstHot = this.right.moments.find((m) => m.minute >= at && m.hot > 0)?.minute ?? TO;
    this.hold = HOLD.failure;
    this.sentences.push({
      side: 'right', minute: at, kind: 'quiet', what: 'Nobody does anything.', why: 'The blinds only work by themselves, in strong sun. On the left they do that, too.',
    });
  }

  /** Lets `seconds` pass. */
  advance(seconds: number): void {
    let rest = seconds;
    while (rest > 1e-9 && this.phase !== 'over') rest = this.step(rest);
  }

  /** Up to the next thing that happens; returns the seconds that are left. */
  private step(seconds: number): number {
    if (this.hold > 0) {
      const waited = Math.min(this.hold, seconds);
      this.hold -= waited;
      return seconds - waited;
    }
    const go = (until: number, pace: number) => {
      const needed = Math.max(0, until - this.minute) / pace, used = Math.min(needed, seconds);
      this.minute = used === needed ? until : this.minute + used * pace;
      return { there: used === needed, rest: seconds - used };
    };
    if (this.phase === 'waiting') {
      const until = this.replayOf ?? LATEST, r = go(until, PACE.wait);
      if (r.there) this.breakUnits(until);
      return r.rest;
    }
    const next = this.manager[this.said], at = this.brokeAt ?? 0;
    if (next) {
      const r = go(at + next.after, PACE.act);
      if (r.there) {
        const [what, why] = SAYS[next.what](`${Math.round(this.moment('left').outside)}°`);
        this.sentences.push({ side: 'left', minute: this.minute, kind: next.what === 'windows' ? 'wrong' : 'decision', what, why });
        this.said++;
        this.hold = HOLD.sentence;
      }
      return r.rest;
    }
    if (this.minute < this.firstHot) return go(this.firstHot, PACE.until).rest;
    const r = go(TO, PACE.run);
    if (r.there) this.phase = 'over';
    return r.rest;
  }

  /** What the end shows: hours above 26° and how much less (or more) that is than without a reaction. */
  result(): { left: number; right: number; good: number; less: number; lessElectricity: number } {
    const good = this.wrong ? day(this.brokeAt, REACTS) : this.left;
    return {
      left: this.left.hours, right: this.right.hours, good: good.hours,
      less: 1 - this.left.hours / this.right.hours, lessElectricity: 1 - this.left.kwh / this.right.kwh,
    };
  }
}
