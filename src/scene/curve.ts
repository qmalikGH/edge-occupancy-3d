/** The curve of people who are too hot, from the failure to the end of the day. Pure: page.ts puts it into the page's SVG. */
import { BREAKS_AT, END } from './choices';
import { type Day, momentAt, STEP } from './model';

/** The size of the drawing; the page stretches it. A little air above and below, so that a line at the top or bottom is not cut. */
export const BOX = { width: 1000, height: 100, pad: 3 };

export const xOf = (minute: number): number => ((minute - BREAKS_AT) / (END - BREAKS_AT)) * BOX.width;
export const yOf = (people: number, all: number): number => BOX.height - BOX.pad - (people / all) * (BOX.height - 2 * BOX.pad);

/** A line of steps: the count of a step of the calculation holds until the next one, as the numbers on the page do. */
export function stepPath(d: Day, all: number): string {
  let path = '';
  for (let minute = BREAKS_AT; minute <= END; minute += STEP) {
    const x = +xOf(minute).toFixed(1), y = +yOf(momentAt(d, minute).hot, all).toFixed(1);
    path += path ? `H${x}V${y}` : `M${x},${y}`;
  }
  return path;
}
