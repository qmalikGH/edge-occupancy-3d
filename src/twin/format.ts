/** What tools/twinPlan.ts writes and the twin starts from (public/data/twin.json), and what a visitor can change. Pure. */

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

export const CORES = ['west', 'south', 'east'] as const;
export type Thing = 'lift' | 'pump' | 'unit' | 'floor' | 'canteen';
/** `which`: lift 0 … 5 (two per core), pump 0 … 1, cooling unit 0 … 4, level of a floor; 0 for the canteen. */
export interface Change { at: number; thing: Thing; which: number; to: 'on' | 'off' | 'broken' }

export function parseTwin(x: unknown): TwinFile {
  const f = x as TwinFile;
  if (!f || f.synthetic !== true || f.version !== 1 || !Array.isArray(f.people) || !Array.isArray(f.edges) || !Array.isArray(f.nodes)) throw new Error('data/twin.json is not what this page expects. Run `npm run generate`.');
  return f;
}
/** How a thing is at a second, after all changes until then. */
/**
 * How a pump is at a time. With a broken bearing it runs on for a while (`lasts`, seconds); one that stands stays as it is, and breaking it twice does not
 * give it more time.
 */
export function pumpAt(changes: readonly Change[], which: number, t: number, lasts: number): { runs: boolean; broken: boolean } {
  let on = true, broken = false, stops = Infinity;
  for (const c of [...changes].sort((a, b) => a.at - b.at)) if (c.thing === 'pump' && c.which === which && c.at <= t) {
    if (c.at >= stops) on = false;
    if (c.to === 'on') { on = true; broken = false; stops = Infinity; }
    else if (c.to === 'off') on = false;
    else { if (on && !broken) stops = c.at + lasts; broken = true; }
  }
  return { runs: on && t < stops, broken };
}
export function stateOf(changes: readonly Change[], thing: Thing, which: number, t: number): { is: Change['to']; since: number } {
  let is: Change['to'] = 'on', since = 0;
  for (const c of changes) if (c.thing === thing && c.which === which && c.at <= t && c.at >= since) { is = c.to; since = c.at; }
  return { is, since };
}
