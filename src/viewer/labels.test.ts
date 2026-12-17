import { describe, expect, it } from 'vitest';
import { convexHull, layoutLabels, leftTip } from './labels';

describe('convexHull', () => {
  it('keeps the corners and drops inner and collinear points', () => {
    const hull = convexHull([
      { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 4, y: 6 }, { x: 0, y: 5 },
    ]);
    expect(hull).toHaveLength(4);
    expect(hull).toEqual(expect.arrayContaining([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]));
  });

  it('copes with fewer than three points', () => {
    expect(convexHull([{ x: 1, y: 2 }])).toEqual([{ x: 1, y: 2 }]);
    expect(convexHull([])).toEqual([]);
  });
});

describe('leftTip', () => {
  it('is the leftmost point when it is clearly ahead', () => {
    const tip = leftTip([{ x: 100, y: 50 }, { x: 160, y: 20 }, { x: 200, y: 80 }]);
    expect(tip.x).toBe(100);
    expect(tip.y).toBeCloseTo(50, 2); // points 60 px further right weigh almost nothing
  });

  it('glides between two points that are equally far left, instead of jumping', () => {
    const tip = leftTip([{ x: 100, y: 20 }, { x: 100, y: 60 }, { x: 300, y: 40 }]);
    expect(tip.x).toBe(100);
    expect(tip.y).toBeCloseTo(40);
    // A little further right counts a little less.
    const tilted = leftTip([{ x: 100, y: 20 }, { x: 103, y: 60 }]);
    expect(tilted.y).toBeGreaterThan(20);
    expect(tilted.y).toBeLessThan(40);
  });
});

describe('layoutLabels', () => {
  const tips = [
    { level: 2, tip: { x: 300, y: 400 } },
    { level: 3, tip: { x: 290, y: 375 } },
    { level: 4, tip: { x: 310, y: 350 } },
  ];

  it('puts the labels in one column left of the leftmost tip, each at its floor', () => {
    const layout = layoutLabels(tips, 10, 14);
    expect(layout?.x).toBe(280);
    expect(layout?.items).toEqual([
      { level: 2, y: 400, tipX: 300 },
      { level: 3, y: 375, tipX: 290 },
      { level: 4, y: 350, tipX: 310 },
    ]);
  });

  it('hides the labels when floors are closer together than they are tall', () => {
    expect(layoutLabels(tips, 10, 30)).toBeNull();
    expect(layoutLabels([], 10, 14)).toBeNull();
  });
});
