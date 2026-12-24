/**
 * The colours of temperature on the start page, for the floors in 3D and the legend. Pure. Temperature is the only strong colour there: pale up
 * to 25.5°, straw towards 26°, and a jump to orange above it, where the floors carry stripes as well (so that it shows without colour).
 */
export const RAMP = {
  /** Up to 26°: [°C, colour]. */
  fine: [[24.5, '#d7dce3'], [25.5, '#e6e0d3'], [26, '#f3d488']],
  /** Above 26°. */
  hot: [[26, '#f09a46'], [27, '#dd5f2c'], [28, '#b3261c']],
} as const;

/** The legend's gradient from 24° to 28°, with the jump at 26° in the middle. */
export const legendGradient = (): string => {
  const at = (t: number) => `${((t - 24) / 4) * 100}%`;
  return `linear-gradient(90deg, ${[...RAMP.fine, ...RAMP.hot].map(([t, c]) => `${c} ${at(t)}`).join(', ')})`;
};

export type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;

/** The colour of a room at a temperature, sRGB 0 … 1. */
export function rampAt(celsius: number): Rgb {
  const stops: readonly (readonly [number, string])[] = celsius > 26 ? RAMP.hot : RAMP.fine;
  const above = stops.findIndex(([t]) => t >= celsius);
  const [t1, c1] = stops[above < 0 ? stops.length - 1 : above] as readonly [number, string];
  const [t0, c0] = stops[above < 0 ? stops.length - 1 : Math.max(0, above - 1)] as readonly [number, string];
  const share = t1 > t0 ? Math.max(0, Math.min(1, (celsius - t0) / (t1 - t0))) : 1;
  const from = rgb(c0), to = rgb(c1);
  return from.map((v, i) => v + ((to[i] ?? v) - v) * share) as Rgb;
}
