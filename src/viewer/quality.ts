/**
 * Frame-rate probe. Right after the model is shown the scene times a few frames and, if the machine cannot keep
 * up, steps down to cheaper rendering (see EdgeScene.measure). Pure, so it can be tested without a graphics card.
 */
export interface ProbeSettings {
  /** The first frames are not timed: they include shader compilation and uploads to the graphics card. */
  warmup: number;
  /** Decide after this many timed frames … */
  frames: number;
  /** … or after this many milliseconds of timed frames, whichever comes first. */
  maxMs: number;
  /** Slower than this per frame (ms): step down one level. */
  slowMs: number;
  /** Slower than this per frame (ms, i.e. under 10 fps): go straight to the cheapest setting. */
  verySlowMs: number;
}

export const PROBE: ProbeSettings = { warmup: 3, frames: 60, maxMs: 2000, slowMs: 28, verySlowMs: 100 };

export interface ProbeResult {
  verdict: 'fast' | 'slow' | 'very-slow';
  msPerFrame: number;
}

export class FrameProbe {
  private seen = 0;
  private start = 0;

  constructor(private readonly settings: ProbeSettings = PROBE) {}

  /** Call once per frame, before it is rendered, with the frame's timestamp (ms). Null while still measuring. */
  tick(now: number): ProbeResult | null {
    const s = this.settings;
    this.seen++;
    const first = s.warmup + 1; // the tick that starts the clock; the frames before it are warm-up
    if (this.seen < first) return null;
    if (this.seen === first) {
      this.start = now;
      return null;
    }
    const timed = this.seen - first;
    const elapsed = now - this.start;
    if (timed < s.frames && elapsed < s.maxMs) return null;
    const msPerFrame = elapsed / timed;
    const verdict = msPerFrame > s.verySlowMs ? 'very-slow' : msPerFrame > s.slowMs ? 'slow' : 'fast';
    return { verdict, msPerFrame };
  }
}
