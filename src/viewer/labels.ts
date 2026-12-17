/**
 * Floor labels in the exploded view: one label per floor, in a column left of the tower, at the height of the
 * floor's left tip on screen. Pure geometry without three.js, so it can be tested; EdgeScene projects the points.
 */

export interface Point { x: number; y: number }

/** Whether a floor stays open under the floors-needed rule; null for floors the rule does not decide. */
export type FloorMark = 'open' | 'closable' | null;

export interface FloorLabel {
  level: number;
  name: string;
  /** Utilisation as shown in the floor list, e.g. "24%". */
  value: string;
  mark: FloorMark;
}

/** Convex hull (monotone chain), counter-clockwise; points on an edge are dropped. */
export function convexHull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const q of list) {
      while (out.length >= 2 && cross(out[out.length - 2] as Point, out[out.length - 1] as Point, q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half([...p].reverse())];
}

/**
 * The left tip of a floor on screen. x is the leftmost point, so a label left of it never covers the floor. y blends
 * the points that are nearly as far left (weight falls off over `softness` pixels): when the view turns and another
 * corner becomes the leftmost, the label glides to it instead of jumping a few floors.
 */
export function leftTip(points: Point[], softness = 6): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  const minX = Math.min(...points.map((q) => q.x));
  let w = 0, y = 0;
  for (const q of points) {
    const k = Math.exp(-(q.x - minX) / softness);
    w += k;
    y += k * q.y;
  }
  return { x: minX, y: y / w };
}

export interface LabelLayout {
  /** Right edge of the label column, in pixels. */
  x: number;
  items: { level: number; y: number; tipX: number }[];
}

/**
 * One column: its right edge `gap` pixels left of the leftmost tip; each label at its floor's height. Null (labels
 * hidden) when two neighbouring floors are closer together than `minSpacing`, e.g. on phones or while the floors
 * slide together.
 */
export function layoutLabels(tips: { level: number; tip: Point }[], gap = 10, minSpacing = 14): LabelLayout | null {
  if (tips.length === 0) return null;
  const sorted = [...tips].sort((a, b) => a.level - b.level);
  for (let i = 1; i < sorted.length; i++) {
    if (Math.abs((sorted[i] as typeof sorted[number]).tip.y - (sorted[i - 1] as typeof sorted[number]).tip.y) < minSpacing) return null;
  }
  return {
    x: Math.min(...sorted.map((t) => t.tip.x)) - gap,
    items: sorted.map((t) => ({ level: t.level, y: t.tip.y, tipX: t.tip.x })),
  };
}
