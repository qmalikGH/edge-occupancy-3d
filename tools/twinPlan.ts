/**
 * What the twin (src/twin/) starts from: the ways on every floor as trees that lead to the lifts, when everybody comes and goes, and who meets whom.
 * From one finished day of simulate.ts, which says when a desk or a room is in use and is not changed; random numbers of its own. Pure.
 */
import type { Manifest, Place } from '../src/data/types.ts';
import type { PlanPerson, TwinFile } from '../src/twin/format.ts';
import { canteen, coresOf, dayFloor, ENTRANCE, type Point, walkable, type Walkable } from '../src/twin/plan.ts';
import { distanceTo, fieldTo, nearestFree, treeTo } from '../src/twin/ways.ts';
import { TWIN as N, ASSUMPTIONS } from './assumptions.ts';
import { stream, uniform, weighted } from './random.ts';
import type { DayRows } from './simulate.ts';

interface Meeting { room: Place; from: number; to: number; leave: number; with: string[] }

export function twinPlan(manifest: Manifest, date: string, rows: Pick<DayRows, 'presence' | 'cleaning'>, teamOf: ReadonlyMap<string, string>): TwinFile {
  const seed = ASSUMPTIONS.seed, rnd = (...key: (string | number)[]) => stream(seed, 'normal-day', date, ...key);
  const placeOf = new Map(manifest.places.map((p) => [p.id, p])), indexOf = new Map(manifest.places.map((p, i) => [p.id, i]));
  const cores = coresOf(manifest), levels = manifest.floors.map((f) => f.level);
  const floors = levels.map((l) => dayFloor(manifest, l)), maps = levels.map((l) => walkable(l, floors[l] as (typeof floors)[number]));

  // ---- places people go to, and the ways to the lifts

  const nodes: { level: number; at: Point; ways: TwinFile['nodes'][number]['ways'] }[] = [], nodeOf = manifest.places.map(() => -1), edges: TwinFile['edges'] = [];
  const add = (level: number, at: Point) => nodes.push({ level, at, ways: cores.map(() => null) }) - 1;
  const lobbies = levels.map((l) => cores.map((c) => (c.levels.includes(l) ? add(l, c.lobby) : -1)));
  const door = add(0, [ENTRANCE.inside.x, ENTRANCE.inside.y]), first = canteen().counters[1] as { x: number; y: number }, counter = add(0, [first.x, first.y + 1]);
  for (const l of levels) {
    const m = maps[l] as Walkable, fields = cores.map((c) => (c.levels.includes(l) ? fieldTo(m, c.lobby) : null));
    const zones = new Map<string, number[]>();
    manifest.places.forEach((p, i) => {
      if (p.floor !== l) return;
      if (p.kind === 'desk') { const k = `${p.wing} ${p.zone}`; zones.set(k, [...(zones.get(k) ?? []), i]); return; }
      // The door of a room: on the side from which the lifts are nearest.
      let best: { at: Point; cost: number } | null = null;
      p.outline.forEach((a, k) => {
        const b = p.outline[(k + 1) % p.outline.length] as Point, mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], far = Math.hypot(mid[0] - p.center[0], mid[1] - p.center[1]);
        const outside: Point = [mid[0] + ((mid[0] - p.center[0]) / far) * 0.6, mid[1] + ((mid[1] - p.center[1]) / far) * 0.6], free = nearestFree(m, outside);
        if (free < 0 || Math.hypot(m.x0 + (free % m.nx) * 0.5 - outside[0], m.y0 + Math.floor(free / m.nx) * 0.5 - outside[1]) > 0.8) return;
        const cost = Math.min(...fields.map((f) => (f ? distanceTo(f, outside) : Infinity)));
        if (!best || cost < best.cost) best = { at: outside, cost };
      });
      const found = best as { at: Point; cost: number } | null;
      if (!found || !Number.isFinite(found.cost)) throw new Error(`Room ${p.id} has no door one can reach.`);
      nodeOf[i] = add(l, found.at);
    });
    for (const desks of zones.values()) {
      const mid = desks.reduce<Point>((s, i) => { const c = (manifest.places[i] as Place).center; return [s[0] + c[0] / desks.length, s[1] + c[1] / desks.length]; }, [0, 0]);
      // Beside the desk nearest to the middle that one can reach.
      const beside = desks.map((i) => { const c = (manifest.places[i] as Place).center, k = nearestFree(m, c); return { at: [m.x0 + (k % m.nx) * 0.5, m.y0 + Math.floor(k / m.nx) * 0.5] as Point, ok: k >= 0 && fields.every((f) => !f || Number.isFinite(f.far[k])) }; })
        .filter((x) => x.ok).sort((a, b) => Math.hypot(a.at[0] - mid[0], a.at[1] - mid[1]) - Math.hypot(b.at[0] - mid[0], b.at[1] - mid[1]))[0];
      if (!beside) throw new Error(`Nobody can reach zone ${(manifest.places[desks[0] as number] as Place).zone} on level ${l}.`);
      const n = add(l, beside.at);
      for (const i of desks) nodeOf[i] = n;
    }
    const here = nodes.map((_, i) => i).filter((i) => nodes[i]?.level === l);
    cores.forEach((c, k) => {
      if (!c.levels.includes(l)) return;
      const tree = treeTo(m, c.lobby, here.map((i) => (nodes[i] as { at: Point }).at)), base = edges.length;
      for (const e of tree.edges) edges.push({ level: l, line: e.line.flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]), metres: Math.round(e.metres * 10) / 10 });
      tree.ways.forEach((w, i) => {
        const n = nodes[here[i] as number] as (typeof nodes)[number];
        if (!w) throw new Error(`No way on level ${l} from ${n.at.join()} to the ${c.id} lifts.`);
        n.ways[k] = [w[0].map((e) => e + base), w[1]];
      });
    });
  }

  const paving = edges.push({ level: 0, line: [ENTRANCE.inside.x, ENTRANCE.outside.y, ENTRANCE.inside.x, ENTRANCE.inside.y].map((v) => Math.round(v * 10)), metres: ENTRANCE.inside.y - ENTRANCE.outside.y }) - 1;

  // ---- everybody

  const seconds = (m: number) => Math.round(m * 60);
  const spans = new Map<string, { desk: string; parts: [number, number][] }>();
  let guests = 0;
  for (const p of rows.presence) {
    if (placeOf.get(p.place_id)?.kind !== 'desk') continue;
    const id = p.person_id ?? `G${String(++guests).padStart(3, '0')}`, s = spans.get(id) ?? { desk: p.place_id, parts: [] };
    s.parts.push([seconds(p.start_min), seconds(p.end_min)]);
    spans.set(id, s);
  }
  for (const s of spans.values()) s.parts.sort((a, b) => a[0] - b[0]);
  const ids = [...spans.keys()].sort();
  const chairsOf = new Map<string, number>();
  for (const l of levels) manifest.places.filter((p) => p.kind === 'room' && p.floor === l).forEach((p, i) => chairsOf.set(p.id, floors[l]?.tables[i]?.chairs.length ?? 0));

  // ---- who is in which meeting

  const busy = new Map<string, Meeting[]>(ids.map((id) => [id, []]));
  const meetings: Meeting[] = rows.presence.flatMap((p) => {
    const room = placeOf.get(p.place_id);
    return room?.kind === 'room' ? [{ room, from: seconds(p.start_min), to: seconds(p.end_min), leave: seconds(p.end_min), with: [] as string[] }] : [];
  }).sort((a, b) => a.from - b.from || (a.room.id < b.room.id ? -1 : 1));
  const lastIn = new Map<string, Meeting>();
  for (const m of meetings) {
    const before = lastIn.get(m.room.id);
    if (before) before.leave = Math.min(before.to, m.from - N.meetings.changeover);
    lastIn.set(m.room.id, m);
  }
  const inBuilding = new Map(ids.map((id) => [id, (spans.get(id)?.parts ?? []).reduce((s, [a, b]) => s + b - a, 0)]));
  for (const m of meetings) {
    const r = rnd('meeting', m.room.id, m.from), chairs = chairsOf.get(m.room.id) ?? 0, spare = 6 * 60;
    const free = ids.filter((id) => {
      const mine = busy.get(id) as Meeting[];
      return (spans.get(id)?.parts ?? []).some(([a, b]) => a + spare <= m.from && b - spare >= m.to) && mine.length < N.meetings.mostPerDay
        && mine.every((x) => x.to + (x.room.floor === m.room.floor ? 60 : 240) <= m.from || m.to + 240 <= x.from)
        && mine.reduce((s, x) => s + x.to - x.from, m.to - m.from) <= N.meetings.mostShare * (inBuilding.get(id) as number);
    });
    const weight = (id: string) => {
      const level = placeOf.get(spans.get(id)?.desk ?? '')?.floor ?? 0, away = m.room.floor <= 1 ? 2 : Math.abs(level - m.room.floor);
      return Math.exp(-away / 1.5) / (1 + (busy.get(id) as Meeting[]).length) ** 2;
    };
    const wanted = Math.max(2, Math.min(chairs, Math.round(uniform(r, N.meetings.fill.min, N.meetings.fill.max) * Math.min(chairs, m.room.seats ?? chairs))));
    const left = new Set(free);
    const take = (among: string[]) => {
      if (!among.length) return;
      const id = weighted(r, among.map((x) => [x, weight(x)] as const));
      left.delete(id);
      m.with.push(id);
    };
    take(free);
    const team = teamOf.get(m.with[0] ?? '');
    while (m.with.length && m.with.length < wanted && left.size) {
      const mates = team && r() < N.meetings.sameTeam ? [...left].filter((id) => teamOf.get(id) === team) : [];
      take(mates.length ? mates : [...left]);
    }
    if (m.with.length < 2) m.with = [];
    for (const id of m.with) busy.get(id)?.push(m);
  }

  // Chairs are taken in turn, left and right.
  const chairOf = (m: Meeting, n: number): number => {
    const chairs = chairsOf.get(m.room.id) ?? 1, half = Math.ceil(chairs / 2), order = Array.from({ length: chairs }, (_, i) => (i % 2 ? half + (i >> 1) : i >> 1));
    return order[(n + Math.floor(rnd('chairs', m.room.id, m.from)() * chairs)) % chairs] ?? 0;
  };
  const people = ids.map((id): PlanPerson => {
    const { desk, parts } = spans.get(id) as { desk: string; parts: [number, number][] };
    const meets = meetings.flatMap((m, i): [number, number][] => { const n = m.with.indexOf(id); return n < 0 ? [] : [[i, chairOf(m, n)]]; });
    return { id, desk: indexOf.get(desk) as number, spans: parts, meets, house: rnd('lunch', id)() < N.lunch.inHouse };
  });
  return {
    synthetic: true, version: 1, date, edges, nodes: nodes.map(({ level, ways }) => ({ level, ways })), nodeOf, lobbies, door, counter, paving, people,
    meetings: meetings.map((m) => ({ room: indexOf.get(m.room.id) as number, from: m.from, to: m.to, leave: m.leave })),
    cleaning: rows.cleaning.map((c) => [c.floor, seconds(c.start_min), seconds(c.end_min)]),
  };
}
