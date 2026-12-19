/**
 * The colour scale of the temperature view (roadmap step 9), for the 3D view, the floor list and the legend. One hue from
 * light (cool) to dark (warm) in equal steps of lightness, so the order can be read without seeing the hue; none of the desk
 * states has this colour. Nothing is brighter than the tone mapping of the 3D view leaves alone (see beforeToneMapping).
 */
export const HEAT_FROM = 22;
export const HEAT_STEP = 0.5;
export const HEAT_COLORS = [
  '#dea4bc', '#d891b0', '#d17da3', '#ca6996', '#c2558a', '#b93e7e', '#ab2d71', '#982464', '#861c56', '#74144a', '#620b3d', '#510431',
] as const;
export const HEAT_TO = HEAT_FROM + HEAT_STEP * HEAT_COLORS.length;

/** Which step a temperature falls into; a step includes its lower limit, and the ends take everything beyond them. */
export function heatStep(celsius: number): number {
  return Math.min(HEAT_COLORS.length - 1, Math.max(0, Math.floor((celsius - HEAT_FROM) / HEAT_STEP)));
}

export const heatColor = (celsius: number): string => HEAT_COLORS[heatStep(celsius)] ?? HEAT_COLORS[0];

type Rgb = [number, number, number];

/**
 * The 3D view ends with three.js' neutral tone mapping (EdgeScene: exposure 1), which takes a little off every channel. This
 * is the linear colour to draw so that `wanted` comes out. Exact for colours whose brightest channel stays below 0.76.
 */
export function beforeToneMapping(wanted: Rgb): Rgb {
  // three.js subtracts x − 6.25 x² (x: the darkest channel) below 0.08 and 0.04 from there on.
  const darkest = Math.min(...wanted);
  const before = darkest < 0.04 ? Math.sqrt(darkest / 6.25) : darkest + 0.04;
  const offset = before - darkest;
  return [wanted[0] + offset, wanted[1] + offset, wanted[2] + offset];
}
