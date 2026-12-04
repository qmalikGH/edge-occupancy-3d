import { describe, expect, it } from 'vitest';
import { FrameProbe, PROBE } from './quality';

/** Feeds frames that take `duration(i)` ms each; returns the verdict, when it came (ms) and after how many ticks. */
function run(duration: (i: number) => number) {
  const probe = new FrameProbe();
  let t = 0;
  for (let i = 0; i < 10_000; i++) {
    const result = probe.tick(t);
    if (result) return { ...result, at: t, ticks: i + 1 };
    t += duration(i);
  }
  throw new Error('the probe never decided');
}

describe('frame-rate probe', () => {
  it('keeps full quality at 60 fps and decides after 60 timed frames', () => {
    const r = run(() => 16.7);
    expect(r.verdict).toBe('fast');
    expect(r.ticks).toBe(PROBE.warmup + 1 + PROBE.frames);
    expect(r.at).toBeLessThan(1200);
  });

  it('does not time the first frames, which compile shaders', () => {
    expect(run((i) => (i === 0 ? 3000 : 16.7)).verdict).toBe('fast');
  });

  it('keeps the threshold of 28 ms per frame', () => {
    expect(run(() => 25).verdict).toBe('fast');
    expect(run(() => 30).verdict).toBe('slow');
  });

  it('steps down one level at 20 fps after about two seconds, not after 60 frames', () => {
    const r = run(() => 50);
    expect(r.verdict).toBe('slow');
    expect(r.at).toBeLessThanOrEqual(PROBE.warmup * 50 + PROBE.maxMs + 50);
    expect(r.ticks).toBeLessThan(PROBE.warmup + 1 + PROBE.frames);
  });

  it('goes straight to the cheapest setting at 1 fps within five seconds (was over a minute)', () => {
    const r = run(() => 1000);
    expect(r.verdict).toBe('very-slow');
    expect(r.at).toBeLessThanOrEqual(5000);
  });
});
