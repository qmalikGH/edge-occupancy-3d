/** What tools/twinPlan.ts writes and the twin starts from (public/data/twin.json), and what a visitor can change. Pure. */
import { TWIN } from '../../tools/assumptions.ts';

/** Times are seconds after midnight, lengths metres, ways decimetres (x, y, x, y …). Places are indices into manifest.places. */
export interface TwinFile {
  synthetic: true;
  version: 1;
  date: string;
  /** Pieces of the ways: on one level, from the far end towards the lifts. */
  edges: { level: number; line: number[]; metres: number }[];
  /** Where people can be going. `ways[core]`: the pieces to the lifts of that core, in walking order; null where the core does not reach. */
  nodes: { level: number; ways: ([edges: number[], metres: number] | null)[] }[];
  /** Index of the node of every place. */
  nodeOf: number[];
  /** Nodes in front of the lifts: `[level][core]`, -1 where there is none; the door of the building; the counter of the canteen. */
  lobbies: number[][];
  door: number;
  counter: number;
  /** The piece in front of the entrance, out of doors. */
  paving: number;
  meetings: { room: number; from: number; to: number; /** When its people get up. */ leave: number }[];
  people: PlanPerson[];
  /** When cleaners are on a floor. */
  cleaning: [level: number, from: number, to: number][];
}
export interface PlanPerson {
  id: string;
  desk: number;
  /** When they are in the building, with breaks between. */
  spans: [number, number][];
  /** Which meetings, and on which chair. */
  meets: [meeting: number, chair: number][];
  /** Eats in the canteen, if there is a seat. */
  house: boolean;
}

/** The weather, and how the blinds are set: for the whole day. */
export interface Outdoors {
  /** °C at the warmest time of the day, 16:00. */
  high: number;
  sky: 'clear' | 'clouds' | 'rain';
  season: 'spring' | 'summer' | 'winter';
  /** By themselves, or all day up or down. */
  blinds: 'auto' | 'up' | 'down';
}
/** The normal day. */
export const TODAY: Readonly<Outdoors> = { high: TWIN.climate.high, sky: 'clear', season: 'spring', blinds: 'auto' };
export const sameWeather = (a: Outdoors, b: Outdoors): boolean => a.high === b.high && a.sky === b.sky && a.season === b.season;
export const isToday = (o: Outdoors): boolean => sameWeather(o, TODAY) && o.blinds === TODAY.blinds;

export const CORES = ['west', 'south', 'east'] as const;
export type Thing = 'lift' | 'pump' | 'unit' | 'boiler' | 'floor' | 'canteen';
export type MachineThing = Extract<Thing, 'lift' | 'pump' | 'unit' | 'boiler'>;
/** `which`: lift 0 … 5 (two per core), pump 0 … 1, cooling unit 0 … 4, level of a floor; 0 for the boiler and the canteen. */
export interface Change { at: number; thing: Thing; which: number; to: 'on' | 'off' | 'broken' }

export function parseTwin(x: unknown): TwinFile {
  const f = x as TwinFile;
  if (!f || f.synthetic !== true || f.version !== 1 || !Array.isArray(f.people) || !Array.isArray(f.edges) || !Array.isArray(f.nodes)) throw new Error('data/twin.json is not what this page expects. Run `npm run generate`.');
  return f;
}
/**
 * How a pump or the boiler is at a time. Broken it runs on for a while (`lasts`, seconds); one that stands stays as it is, and breaking it twice does not
 * give it more time. `left`: how much of that while is left, 1 … 0.
 */
function wearing(changes: readonly Change[], thing: Thing, which: number, t: number, lasts: number): { runs: boolean; broken: boolean; left: number } {
  let on = true, broken = false, stops = Infinity;
  for (const c of [...changes].sort((a, b) => a.at - b.at)) if (c.thing === thing && c.which === which && c.at <= t) {
    if (c.at >= stops) on = false;
    if (c.to === 'on') { on = true; broken = false; stops = Infinity; }
    else if (c.to === 'off') on = false;
    else { if (on && !broken) stops = c.at + lasts; broken = true; }
  }
  const runs = on && t < stops;
  return { runs, broken, left: !runs ? 0 : stops === Infinity ? 1 : (stops - t) / lasts };
}
export function pumpAt(changes: readonly Change[], which: number, t: number, lasts: number): { runs: boolean; broken: boolean } {
  const { runs, broken } = wearing(changes, 'pump', which, t, lasts);
  return { runs, broken };
}
/** `gives`: share of its warmth, less and less while it leaks. */
export function boilerAt(changes: readonly Change[], t: number): { runs: boolean; broken: boolean; gives: number } {
  const { runs, broken, left } = wearing(changes, 'boiler', 0, t, TWIN.boiler.broken);
  return { runs, broken, gives: left };
}
/** How a thing is at a second, after all changes until then. */
export function stateOf(changes: readonly Change[], thing: Thing, which: number, t: number): { is: Change['to']; since: number } {
  let is: Change['to'] = 'on', since = 0;
  for (const c of changes) if (c.thing === thing && c.which === which && c.at <= t && c.at >= since) { is = c.to; since = c.at; }
  return { is, since };
}
