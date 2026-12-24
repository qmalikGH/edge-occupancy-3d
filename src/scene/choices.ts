/**
 * What the visitor of the start page switches, and what the clock does while they have not yet touched anything. Pure (no DOM, no three.js);
 * the page calls `advance` with the real seconds that have passed. docs/specs/2026-12-24-start-page-you-decide.md.
 */
import { type Day, day, type Decision, type Procedure, TO } from './model';

/** In the order they are listed and made. "air" and "windows" are two settings of the same flap: one switches the other off. */
export const MEASURES: readonly Decision[] = ['blinds', 'air', 'light', 'windows'];
const EXCLUDES: Partial<Record<Decision, Decision>> = { air: 'windows', windows: 'air' };

/** The cooling units have stopped at 10:00; what the visitor switches on works from 10:05. */
export const BREAKS_AT = 10 * 60;
export const ACTS_AFTER = 5;
/** Where the first view comes to rest, and the end of the day. */
export const REST = 14 * 60;
export const END = TO;

export function toggle(on: ReadonlySet<Decision>, what: Decision): Set<Decision> {
  const next = new Set(on);
  if (next.delete(what)) return next;
  const other = EXCLUDES[what];
  if (other) next.delete(other);
  return next.add(what);
}

export const procedure = (on: ReadonlySet<Decision>): Procedure => MEASURES.filter((m) => on.has(m)).map((what) => ({ after: ACTS_AFTER, what }));

/** The day with these measures; without any, what happens if nobody reacts. */
export const outcome = (on: ReadonlySet<Decision>): Day => day(BREAKS_AT, procedure(on));

/** Time above 26° against nobody reacting, in whole percent: negative is less. */
export const against = (yours: Day, nobody: Day): number => Math.round((yours.hours / nobody.hours - 1) * 100) || 0;

/** Seconds: before the clock starts, its way to 14:00, until the demonstration, between its switches, and a whole day again. */
export const COURSE = { settle: 0.4, intro: 3, idle: 8, between: 2, replay: 7 };
/** What the demonstration switches on, one after the other: what a building manager would do. */
export const DEMONSTRATION: readonly Decision[] = ['blinds', 'air', 'light'];

/**
 * intro: the clock runs from 10:00 to 14:00. rest: it stands, nobody has touched anything. demo: the switches go on by themselves.
 * replay: the whole day once more. yours: the visitor has taken over, or the demonstration is done.
 */
export type Phase = 'intro' | 'rest' | 'demo' | 'replay' | 'yours';

export class Course {
  minute: number;
  on: ReadonlySet<Decision> = new Set();
  phase: Phase;
  /** The switches that are on were set by the demonstration, and the visitor has not touched one since. */
  demonstrated = false;
  private seconds = 0;
  private shown = 0;
  /** The visitor has done something: nothing happens by itself any more. */
  private touched = false;

  /** `still`: the visitor wants no movement; the view starts at 14:00 and nothing happens by itself. */
  constructor(private still = false) {
    this.phase = still ? 'rest' : 'intro';
    this.minute = still ? REST : BREAKS_AT;
  }

  /** The clock is running. */
  get playing(): boolean { return this.phase === 'intro' || this.phase === 'replay'; }

  advance(seconds: number): void {
    this.seconds += seconds;
    if (this.phase === 'intro') {
      const x = Math.min(1, Math.max(0, this.seconds - COURSE.settle) / COURSE.intro);
      this.minute = x === 1 ? REST : BREAKS_AT + (REST - BREAKS_AT) * (1 - (1 - x) ** 3);
      if (x === 1) this.begin('rest');
    } else if (this.phase === 'replay') {
      const x = Math.min(1, this.seconds / COURSE.replay);
      this.minute = x === 1 ? END : BREAKS_AT + (END - BREAKS_AT) * x;
      if (x === 1) this.begin('yours');
    } else if (this.phase === 'rest' && !this.still && !this.touched && this.seconds >= COURSE.idle) {
      this.begin('demo');
      this.demonstrate();
    } else if (this.phase === 'demo' && this.seconds >= COURSE.between) {
      this.seconds -= COURSE.between;
      this.demonstrate();
    }
  }

  /** The visitor has done something (anything, at any time): no demonstration any more. A clock that runs goes on. */
  touch(): void {
    this.touched = true;
    if (this.phase === 'rest' || this.phase === 'demo') this.begin('yours');
  }

  /** The view is there at once (the still picture): no run from 10:00. */
  skipIntro(): void {
    if (this.phase !== 'intro') return;
    this.minute = REST;
    this.begin('rest');
  }

  switch(what: Decision): void {
    if (this.phase === 'intro') this.minute = REST;
    if (this.phase !== 'replay') this.begin('yours');
    this.demonstrated = false;
    this.on = toggle(this.on, what);
  }

  seek(minute: number): void {
    this.minute = Math.min(END, Math.max(BREAKS_AT, minute));
    this.begin('yours');
  }

  /** The whole day from the failure on. Where nothing may move, it is shown at its end at once. */
  replay(): void {
    if (this.still) return this.seek(END);
    this.minute = BREAKS_AT;
    this.begin('replay');
  }

  reset(): void {
    if (this.phase === 'intro') this.minute = REST;
    this.on = new Set();
    this.demonstrated = false;
    if (this.phase !== 'replay') this.begin('yours');
  }

  private begin(phase: Phase): void {
    this.phase = phase;
    this.seconds = 0;
  }

  private demonstrate(): void {
    const next = DEMONSTRATION[this.shown++];
    if (next) {
      this.on = toggle(this.on, next);
      this.demonstrated = true;
    }
    if (this.shown >= DEMONSTRATION.length) this.begin('yours');
  }
}
