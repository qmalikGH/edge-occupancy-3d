import { expect, it } from 'vitest';
import { placeInSheet } from './ground';

it('finds every floor in the picture of all floors: four beside each other, level 2 at the bottom left, none twice', () => {
  const places = Array.from({ length: 13 }, (_, i) => placeInSheet(i + 2));
  expect(places[0]).toEqual({ u: 0, v: 0, du: 0.25, dv: 0.25 });
  expect(places[5]).toMatchObject({ u: 0.25, v: 0.25 }); // level 7: second row, second column
  expect(new Set(places.map((p) => `${p.u} ${p.v}`)).size).toBe(13);
  for (const p of places) expect(p.u + p.du <= 1 && p.v + p.dv <= 1).toBe(true);
});
