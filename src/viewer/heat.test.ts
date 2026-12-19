import { describe, expect, it } from 'vitest';
import { beforeToneMapping, HEAT_COLORS, HEAT_FROM, HEAT_TO, heatColor, heatStep } from './heat';

const linear = (hex: string): [number, number, number] => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0];
};
/** OKLab lightness. */
const lightness = (hex: string) => {
  const [r, g, b] = linear(hex);
  return 0.2104542553 * Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    + 0.793617785 * Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    - 0.0040720468 * Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
};
/** three.js' NeutralToneMapping (exposure 1), as in its shader. */
const neutral = (color: [number, number, number]) => {
  const x = Math.min(...color), offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  const c = color.map((v) => v - offset), peak = Math.max(...c);
  if (peak < 0.76) return c;
  throw new Error('compressed');
};

describe('the colour scale of the temperature view', () => {
  it('goes from 22 to 28 °C in half degrees; a step includes its lower limit, the ends take the rest', () => {
    expect([HEAT_FROM, HEAT_TO]).toEqual([22, 28]);
    expect([22, 22.49, 22.5, 27.99, 28, 35, 21.9, -5].map(heatStep)).toEqual([0, 0, 1, 11, 11, 11, 0, 0]);
    expect(heatColor(24)).toBe(HEAT_COLORS[4]);
  });

  it('gets darker in equal steps, so it can be read without seeing the hue', () => {
    const l = HEAT_COLORS.map(lightness);
    const steps = l.slice(1).map((x, i) => (l[i] ?? 0) - x);
    for (const s of steps) expect(s).toBeCloseTo(steps.reduce((a, b) => a + b, 0) / steps.length, 2);
    expect(Math.min(...steps)).toBeGreaterThan(0.04);
  });

  it('comes out of the tone mapping as it is meant', () => {
    for (const hex of HEAT_COLORS) {
      const wanted = linear(hex);
      neutral(beforeToneMapping(wanted)).forEach((v, i) => expect(v).toBeCloseTo(wanted[i] ?? 0, 6));
    }
  });
});
