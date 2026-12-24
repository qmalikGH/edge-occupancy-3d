import { expect, it } from 'vitest';
import { outcome } from './choices';
import { BOX, stepPath, xOf, yOf } from './curve';

it('draws the count of every five minutes from 10:00 to 16:00 as steps', () => {
  expect([xOf(600), xOf(780), xOf(960)]).toEqual([0, 500, 1000]);
  expect([yOf(0, 1120), yOf(1120, 1120)]).toEqual([BOX.height - BOX.pad, BOX.pad]);
  const path = stepPath(outcome(new Set()), 1120);
  expect(path.startsWith('M0,97H13.9V97')).toBe(true); // nobody is too hot at 10:00
  expect(path.endsWith('H1000V3')).toBe(true); // everybody at 16:00
  expect(path.match(/H/g)).toHaveLength(72);
});
