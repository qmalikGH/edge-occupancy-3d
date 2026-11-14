import type { DeskState, Manifest, Occupancy, OccupancyFile, Place } from './types';

const CODE: Record<string, DeskState> = { '0': 'free', '1': 'used', '2': 'noshow', '3': 'walkin' };

/** Loads public/occupancy.json and checks it against the contract (docs/DATA_CONTRACT.md). */
export async function loadOccupancy(url: string): Promise<Occupancy> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error(`Could not reach ${url}.`);
  }
  const missing = 'No occupancy data found (occupancy.json is missing). Run "npm run generate" to create it.';
  if (res.status === 404) throw new Error(missing);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status}).`);
  const text = await res.text();
  // Dev servers answer a missing file with the app's index.html instead of a 404.
  if (text.trimStart().startsWith('<')) throw new Error(missing);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('occupancy.json is not valid JSON. Run "npm run generate" to create it again.');
  }
  return fromFile(validateOccupancy(json));
}

/** Throws a readable error if the file does not follow the contract. */
export function validateOccupancy(json: unknown): OccupancyFile {
  const f = json as Partial<OccupancyFile> | null;
  const fail = (why: string): never => {
    throw new Error(`occupancy.json does not match the data contract: ${why}. Run "npm run generate".`);
  };
  if (!f || typeof f !== 'object') return fail('not an object');
  if (f.synthetic !== true) fail('"synthetic" must be true');
  if (f.version !== 2) fail(`expected version 2, found ${String(f.version)}`);
  if (!Array.isArray(f.slots) || !Array.isArray(f.places) || !Array.isArray(f.days) || !Array.isArray(f.teams)) fail('slots, places, teams and days must be lists');
  const slots = f.slots?.length ?? 0;
  const places = f.places?.length ?? 0;
  for (const d of f.days ?? []) {
    if (d.closed) continue;
    if (!Array.isArray(d.states) || d.states.length !== places) fail(`${d.date}: expected ${places} state strings`);
    for (const s of d.states ?? []) if (s.length !== slots || !/^[0123-]*$/.test(s)) fail(`${d.date}: bad state string "${s}"`);
  }
  return f as OccupancyFile;
}

export function fromFile(file: OccupancyFile): Occupancy {
  return { ...file, index: new Map(file.places.map((id, i) => [id, i])) };
}

export function stateAt(occ: Occupancy, day: number, slot: number, id: string): DeskState {
  const i = occ.index.get(id);
  const s = i === undefined ? undefined : occ.days[day]?.states?.[i];
  return (s && CODE[s[slot] ?? '-']) || 'unknown';
}

/** State of every place for one day and slot. */
export function statesAt(occ: Occupancy, day: number, slot: number, places: Place[]): Record<string, DeskState> {
  const out: Record<string, DeskState> = {};
  for (const p of places) out[p.id] = stateAt(occ, day, slot, p.id);
  return out;
}

export interface Kpis {
  desks: number;
  bookingRate: number; // booked desks / desks with data
  utilisation: number; // used desks / desks with data
  noShowRate: number; // no-shows / booked desks
  peak: number; // highest utilisation of the day
  peakSlot: string;
}

function count(occ: Occupancy, day: number, slot: number, desks: Place[]) {
  let known = 0, booked = 0, used = 0, noshow = 0;
  for (const d of desks) {
    const s = stateAt(occ, day, slot, d.id);
    if (s === 'unknown') continue;
    known++;
    if (s === 'used' || s === 'noshow') booked++;
    if (s === 'used' || s === 'walkin') used++;
    if (s === 'noshow') noshow++;
  }
  return { known, booked, used, noshow };
}

/** KPIs for a set of desks (whole building or one floor). Rooms are not mixed in. */
export function kpis(occ: Occupancy, day: number, slot: number, manifest: Manifest, floor?: number): Kpis {
  const desks = manifest.places.filter((p) => p.kind === 'desk' && (floor === undefined || p.floor === floor));
  const c = count(occ, day, slot, desks);
  let peak = 0, peakSlot = occ.slots[0] ?? '';
  occ.slots.forEach((label, i) => {
    const x = count(occ, day, i, desks);
    const u = x.known ? x.used / x.known : 0;
    if (u > peak) { peak = u; peakSlot = label; }
  });
  return {
    desks: desks.length,
    bookingRate: c.known ? c.booked / c.known : 0,
    utilisation: c.known ? c.used / c.known : 0,
    noShowRate: c.booked ? c.noshow / c.booked : 0,
    peak,
    peakSlot,
  };
}

/** Utilisation per floor for the floor list. */
export function utilisationByFloor(occ: Occupancy, day: number, slot: number, manifest: Manifest): Map<number, number> {
  const used = new Map<number, number>(), all = new Map<number, number>();
  for (const p of manifest.places) {
    if (p.kind !== 'desk') continue;
    const s = stateAt(occ, day, slot, p.id);
    if (s === 'unknown') continue;
    all.set(p.floor, (all.get(p.floor) ?? 0) + 1);
    if (s === 'used' || s === 'walkin') used.set(p.floor, (used.get(p.floor) ?? 0) + 1);
  }
  const out = new Map<number, number>();
  for (const [f, n] of all) out.set(f, (used.get(f) ?? 0) / n);
  return out;
}
