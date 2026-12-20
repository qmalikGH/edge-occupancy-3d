import { describe, expect, it } from 'vitest';
import { TO, WRONG } from './model';
import { HOLD, LATEST, START, Story } from './story';

/** Plays in frames of 1/60 s after a press at exactly this minute and notes when things happen (seconds after the press). */
function play(story: Story, press: number) {
  story.minute = press;
  story.breakUnits();
  expect(story.brokeAt).toBe(Math.ceil(press / 5) * 5);
  const at: Record<string, number> = {};
  let seconds = 0;
  while (story.phase !== 'over' && seconds < 300) {
    story.advance(1 / 60);
    seconds += 1 / 60;
    if (story.sentences.some((s) => s.side === 'left')) at.decision ??= seconds;
    if (story.moment('right').hot > 0) at.hot ??= seconds;
  }
  return { ...at, end: seconds } as { decision: number; hot: number; end: number };
}

describe('the course of the scene', () => {
  it.each([600, 605, 637, 660, 719])('a press at minute %i: first decision within 5 s, first red room within 20 s, all in about a minute', (press) => {
    const t = play(new Story(), press);
    expect(t.decision).toBeLessThan(5);
    expect(t.hot).toBeLessThan(20);
    expect(t.hot).toBeGreaterThan(t.decision + 2 * HOLD.sentence);
    expect(t.end).toBeLessThan(60);
  });

  it('breaks down by itself after ten seconds', () => {
    const s = new Story();
    s.advance(9.9);
    expect(s.phase).toBe('waiting');
    s.advance(0.2);
    expect([s.phase, s.brokeAt]).toEqual(['running', LATEST]);
  });

  it('gives the figures of the run most visitors see, when nobody presses', () => {
    const s = new Story();
    s.advance(300);
    const r = s.result();
    expect([s.brokeAt, Math.round(r.left), Math.round(r.right), Math.round(r.less * 100), Math.round(r.lessElectricity * 100)]).toEqual([630, 234, 3173, 93, 14]);
  });

  it('says every sentence at its minute, and the left and right days end together', () => {
    const s = new Story();
    s.breakUnits(615);
    s.advance(300);
    expect(s.sentences.map((x) => [x.side, x.minute])).toEqual([['right', 615], ['left', 620], ['left', 630], ['left', 640]]);
    expect([s.phase, s.minute]).toEqual(['over', TO]);
    expect(s.moment('left').minute).toBe(TO);
  });

  it('does not depend on how long a frame takes', () => {
    const a = new Story(), b = new Story();
    for (let i = 0; i < 600; i++) a.advance(0.05);
    b.advance(30);
    expect(a.minute).toBeCloseTo(b.minute, 6);
    expect(a.sentences).toEqual(b.sentences);
  });

  it('plays the other procedure for the same failure', () => {
    const s = new Story(WRONG, 605);
    expect(s.minute).toBe(START);
    s.advance(300); // by itself, nobody presses
    expect(s.brokeAt).toBe(605);
    const r = s.result();
    expect(r.left).toBeGreaterThan(r.right);
    expect(r.good).toBeLessThan(r.right);
  });

  it('repeats a failure at 11:00 by itself, and shows all three results', () => {
    const s = new Story(WRONG, 660);
    s.advance(300);
    expect([s.brokeAt, s.sentences[1]?.minute]).toEqual([660, 665]);
    const r = s.result();
    expect([r.left, r.right, r.good].map(Math.round)).toEqual([3337, 2856, 261]);
  });

  it('gives the percentages of the run just seen', () => {
    const less = [600, 660, 720].map((m) => {
      const s = new Story();
      s.breakUnits(m);
      s.advance(300);
      return [s.result().less, s.result().lessElectricity].map((x) => Math.round(x * 100));
    });
    expect(less).toEqual([[94, 15], [91, 13], [87, 10]]);
  });
});
