/**
 * What the scene "the cooling breaks down" needs to know about its day (src/scene/day.json), taken from the simulation:
 * the wings of the office floors, how many people sit in each of them until everybody has arrived, and who sits where
 * from then on. Pure, so that a test can compare the committed file with the simulation.
 */
import { climateWings } from '../src/data/climate.ts';
import type { Manifest, Wing } from '../src/data/types.ts';
import { ASSUMPTIONS, SCENE } from './assumptions.ts';
import type { Replay } from './replay.ts';

export interface SceneDay {
  synthetic: true;
  date: string;
  wings: { floor: number; wing: Wing; area: number; walls: { area: number; azimuth: number }[] }[];
  /** People at a desk: one row per half hour from 00:00 to `stayFrom`, one number per wing. */
  people: number[][];
  /** The desks in use in the half hour from `stayFrom`, in the order of the catalogue. */
  desks: string[];
}

const round = (x: number) => Math.round(x * 10) / 10;

export function sceneDay(manifest: Manifest, replay: Pick<Replay, 'occupancy' | 'office'>): SceneDay {
  const { date, stayFrom } = SCENE;
  const states = replay.occupancy.days.find((d) => d.date === date)?.states;
  if (!states) throw new Error(`${date} is not an open day of the simulated period.`);
  const index = new Map(replay.occupancy.places.map((id, i) => [id, i]));
  const used = (id: string, slot: number) => '13'.includes(states[index.get(id) ?? -1]?.[slot] ?? '-');
  const wings = climateWings(manifest, replay.office);
  const desks = manifest.places.filter((p) => p.kind === 'desk' && replay.office.includes(p.floor));
  const last = stayFrom / ASSUMPTIONS.slots.minutes;
  return {
    synthetic: true,
    date,
    wings: wings.map((w) => ({
      floor: w.floor, wing: w.wing, area: round(w.area), walls: w.walls.map((x) => ({ area: round(x.area), azimuth: round(x.azimuth) })),
    })),
    people: Array.from({ length: last + 1 }, (_, slot) => wings.map((w) => desks.filter((p) => p.floor === w.floor && p.wing === w.wing && used(p.id, slot)).length)),
    desks: desks.filter((p) => used(p.id, last)).map((p) => p.id),
  };
}
