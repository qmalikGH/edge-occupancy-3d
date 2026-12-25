/**
 * A normal day in the building: how people get from the entrance to their desk, to meetings, to lunch and home, second by second
 * (docs/specs/2026-12-25-normal-day.md). Starts from one finished day of simulate.ts, which says when a desk or a room is in use, and does not
 * change it. New here: ways around desks and walls, six lifts that pick people up one after another, who sits in which meeting, the canteen,
 * cleaners. Random numbers of its own, so the tables and the AI recordings stay as they are. Pure.
 */
import type { Manifest, Place } from '../src/data/types.ts';
import { canteen, type Core, coresOf, dayFloor, ENTRANCE, type Point, stairFoot, waitingSpot, walkable, type Walkable } from '../src/day/plan.ts';
import { DOING, type DayFile, type Doing, type Part } from '../src/day/format.ts';
import { distanceTo, fieldTo, type Field, lengthOf, nearestFree, wayTo } from '../src/day/ways.ts';
import type { Spot } from '../src/scene/placements.ts';
import { NORMAL_DAY as N, ASSUMPTIONS } from './assumptions.ts';
import { stream, uniform, weighted } from './random.ts';
import type { DayRows } from './simulate.ts';

/** A place one can be at: on a level, with the name its ways are remembered by. */
interface Stop extends Spot { key: string; level: number; doing: Doing; sits: boolean; place: string }

interface Errand {
  /** When to set out (seconds). */
  leave: number;
  /** `lunch`: decided on the way out, because it depends on the seats left. `home`: out of the building. */
  to: Stop | 'lunch' | 'home';
  /** Lunch: back at the desk at this second. */
  back?: number;
  /** A meeting: who is there sooner waits in front of the door, because others may still be inside. */
  opens?: number;
}

/** `leave`: when its people get up: at the end, or a little earlier if the next ones are at the door. */
interface Meeting { room: Place; from: number; to: number; leave: number; with: string[] }
export interface NormalDay { file: DayFile; meetings: Meeting[]; /** Seconds people waited for a lift. */ waits: number[]; /** Most people in one lift. */ fullest: number }

const OUTDOORS = 'outdoors';

export function normalDay(manifest: Manifest, date: string, rows: Pick<DayRows, 'presence' | 'cleaning'>, teamOf: ReadonlyMap<string, string>): NormalDay {
  const seed = ASSUMPTIONS.seed, rnd = (...key: (string | number)[]) => stream(seed, 'normal-day', date, ...key);
  const placeOf = new Map(manifest.places.map((p) => [p.id, p]));
  const cores = coresOf(manifest), levels = manifest.floors.map((f) => f.level);
  const floors = levels.map((l) => dayFloor(manifest, l)), maps = levels.map((l) => walkable(l, floors[l] as (typeof floors)[number]));
  const zOf = manifest.floors.map((f) => f.zFloor), room_ = canteen();
  const mapOf = (l: number) => maps[l] as Walkable;

  // ---- ways: remembered, because many people walk the same ones

  const fields = new Map<string, Field>();
  const field = (key: string, level: number, at: Point): Field => {
    let f = fields.get(key);
    if (!f) fields.set(key, (f = fieldTo(mapOf(level), at)));
    return f;
  };
  const lobby = (c: number, level: number) => field(`lobby ${c} ${level}`, level, (cores[c] as Core).lobby);
  /** The door of a room: on the side from which the lifts are nearest. */
  const doors = new Map<string, { at: Point; outside: Point }>();
  for (const p of manifest.places) {
    if (p.kind !== 'room') continue;
    const o = p.outline, options = o.map((a, i) => {
      const b = o[(i + 1) % o.length] as Point, m: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], l = Math.hypot(m[0] - p.center[0], m[1] - p.center[1]);
      const outside: Point = [m[0] + ((m[0] - p.center[0]) / l) * 0.6, m[1] + ((m[1] - p.center[1]) / l) * 0.6];
      const free = nearestFree(mapOf(p.floor), outside), near = Math.min(...cores.map((c, k) => (c.levels.includes(p.floor) ? distanceTo(lobby(k, p.floor), outside) : Infinity)));
      const w = mapOf(p.floor), off = free < 0 ? Infinity : Math.hypot(w.x0 + (free % w.nx) * 0.5 - outside[0], w.y0 + Math.floor(free / w.nx) * 0.5 - outside[1]);
      return { at: m, outside, cost: off > 0.8 ? Infinity : near };
    });
    const best = options.reduce((a, b) => (b.cost < a.cost ? b : a));
    if (!Number.isFinite(best.cost)) throw new Error(`Room ${p.id} has no door one can reach.`);
    doors.set(p.id, best);
  }

  const ways: number[][] = [], known = new Map<string, { index: number; metres: number } | null>();
  /** Straight pieces from inside a room to the point in front of its door. */
  const outOf = (s: Stop): Point[] => {
    const d = s.doing === 'meeting' || (s.doing === 'cleaning' && doors.has(s.place)) ? doors.get(s.place) : undefined;
    return d ? [[s.x, s.y], d.at, d.outside] : [[s.x, s.y]];
  };
  const way = (a: Stop, b: Stop): { index: number; metres: number; turned: 1 | -1 } => {
    const turned = a.key > b.key, [from, to] = turned ? [b, a] : [a, b], key = `${from.key}|${to.key}`;
    let w = known.get(key);
    if (w === undefined) {
      const start = outOf(from), end = outOf(to), last = end.at(-1) as Point;
      const first = start.at(-1) as Point, fieldKey = (p: Point) => `at ${to.level} ${p.join()}`;
      let between: Point[] | null = null;
      if (from.level === to.level) {
        // One field serves all ways to a place: take one that is there already.
        if (!fields.has(fieldKey(last)) && fields.has(fieldKey(first))) between = wayTo(field(fieldKey(first), to.level, first), last)?.reverse() ?? null;
        else between = wayTo(field(fieldKey(last), to.level, last), first);
      }
      if (between) {
        const all = [...start.slice(0, -1), ...between, ...end.slice(0, -1).reverse()];
        // Together with what is out of doors: straight from the paving to the door.
        w = { index: ways.length, metres: lengthOf(all) };
        ways.push(all.flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]));
      } else w = null;
      known.set(key, w);
    }
    if (!w) throw new Error(`No way from ${a.key} to ${b.key}.`);
    return { ...w, turned: turned ? -1 : 1 };
  };
  const outdoors = (a: number): Stop => ({ key: `out ${a}`, level: 0, x: ENTRANCE.outside.x + a, y: ENTRANCE.outside.y, angle: 0, doing: 'moving', sits: false, place: OUTDOORS });
  const door: Stop = { key: 'door', level: 0, x: ENTRANCE.inside.x, y: ENTRANCE.inside.y, angle: 0, doing: 'moving', sits: false, place: '' };
  /** From the paving to the entrance and back: in the open, so without a grid. */
  const path = (a: number): { index: number; metres: number } => {
    const key = `paving ${a}`;
    let w = known.get(key);
    if (!w) {
      const o = outdoors(a), p: Point[] = [[o.x, o.y], [ENTRANCE.inside.x + a * 0.06, -38.5], [door.x, door.y]];
      known.set(key, (w = { index: ways.length, metres: lengthOf(p) }));
      ways.push(p.flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]));
    }
    return w;
  };
  const waitAt = (c: number, level: number, n: number): Stop => {
    const s = waitingSpot(cores[c] as Core, n % 12);
    return { ...s, key: `wait ${c} ${level} ${n % 12}`, level, doing: 'moving', sits: false, place: '' };
  };

  // ---- everybody

  interface Walker {
    id: string; team: string; desk: string; home: Stop | null; speed: number;
    errands: Errand[]; next: number; at: Stop; parts: Part[]; seat: number;
    /** What happens when the present walk, ride or wait is over. */
    then: ((t: number) => void) | null;
  }
  const walkers: Walker[] = [];
  const spotAt = new Map<string, Spot>();
  for (const f of floors) f.desks.forEach((d, i) => spotAt.set(d.id, f.chairs[i] as Spot));
  const chairsOf = new Map<string, Spot[]>();
  for (const l of levels) manifest.places.filter((p) => p.kind === 'room' && p.floor === l).forEach((p, i) => chairsOf.set(p.id, floors[l]?.tables[i]?.chairs ?? []));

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
    const r = rnd('meeting', m.room.id, m.from), chairs = chairsOf.get(m.room.id)?.length ?? 0, spare = 6 * 60;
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

  // ---- what everybody has to do, in order

  const est = (a: Stop, b: Stop): number => {
    const speed = N.walk.speed;
    if (a.level === b.level) return way(a, b).metres / speed;
    const c = coreFor(a, b), flat = (distanceTo(lobby(c, a.level), reach(a)) + distanceTo(lobby(c, b.level), reach(b))) / speed, up = Math.abs(a.level - b.level);
    return flat + (up <= N.stairs.upTo ? up * N.stairs.perFloor : N.lifts.expected + (Math.abs((zOf[a.level] ?? 0) - (zOf[b.level] ?? 0)) / N.lifts.speed));
  };
  const reach = (s: Stop): Point => outOf(s).at(-1) as Point;
  const coreFor = (a: Stop, b: Stop): number => {
    let best = -1, least = Infinity;
    cores.forEach((c, i) => {
      if (!c.levels.includes(a.level) || !c.levels.includes(b.level)) return;
      const d = distanceTo(lobby(i, a.level), reach(a)) + distanceTo(lobby(i, b.level), reach(b));
      if (d < least) { least = d; best = i; }
    });
    if (best < 0) throw new Error(`No core goes from level ${a.level} to ${b.level}.`);
    return best;
  };
  const deskStop = (id: string): Stop => {
    const s = spotAt.get(id), p = placeOf.get(id);
    if (!s || !p) throw new Error(`No desk ${id}.`);
    return { ...s, key: `desk ${id}`, level: p.floor, doing: 'desk', sits: true, place: id };
  };
  const roomStop = (m: Meeting, person: string): Stop => {
    // Nobody sits alone on one side: chairs are taken in turn, left and right.
    const chairs = chairsOf.get(m.room.id) ?? [], n = m.with.indexOf(person), half = Math.ceil(chairs.length / 2);
    const order = chairs.map((_, i) => (i % 2 ? half + (i >> 1) : i >> 1)), shift = Math.floor(rnd('chairs', m.room.id, m.from)() * chairs.length), k = order[(n + shift) % chairs.length] ?? 0;
    return { ...(chairs[k] as Spot), key: `room ${m.room.id} ${k}`, level: m.room.floor, doing: 'meeting', sits: true, place: m.room.id };
  };

  const outsideOf = (id: string) => Math.round(uniform(rnd('from', id), -ENTRANCE.spread, ENTRANCE.spread) / 2) * 2;
  for (const id of ids) {
    const { desk, parts } = spans.get(id) as { desk: string; parts: [number, number][] }, home = deskStop(desk), r = rnd('person', id);
    const speed = N.walk.speed * (1 + uniform(r, -1, 1) * N.walk.spread), side = outsideOf(id);
    const mine = (busy.get(id) as Meeting[]).sort((a, b) => a.from - b.from), errands: Errand[] = [];
    parts.forEach(([from, to], i) => {
      let at = home;
      for (const m of mine.filter((x) => x.from >= from && x.to <= to)) {
        const room = roomStop(m, id), late = Math.round(uniform(rnd('late', id, m.from), N.meetings.late.min, N.meetings.late.max));
        const opens = m.from + N.meetings.late.min;
        const before = mine.find((x) => x.to <= m.from && x.to >= m.from - N.meetings.straightOn * 60 && x !== m);
        if (before && at.doing === 'meeting') errands.push({ leave: before.leave, to: room, opens });
        else {
          if (at.doing === 'meeting') errands.push({ leave: (mine[mine.indexOf(m) - 1] as Meeting).leave, to: home });
          errands.push({ leave: Math.round(m.from + late - est(home, room)), to: room, opens });
        }
        at = room;
      }
      const last = mine.filter((x) => x.to <= to && x.from >= from).at(-1);
      if (last) errands.push({ leave: last.leave, to: home });
      const next = parts[i + 1];
      errands.push(next ? { leave: to, to: 'lunch', back: next[0] } : { leave: to, to: 'home' });
    });
    const out = outdoors(side), arrive = (parts[0] as [number, number])[0] - path(side).metres / speed - est(door, home);
    errands.unshift({ leave: Math.round(arrive), to: home });
    walkers.push({ id, team: teamOf.get(id) ?? '', desk, home, speed, errands, next: 0, at: out, parts: [], seat: -1, then: null });
  }

  // Cleaners: every crew shares its floor among its people, who go from one group of desks to the next.
  for (const crew of [...new Set(rows.cleaning.map((c) => c.crew))].sort()) {
    const rounds = rows.cleaning.filter((c) => c.crew === crew).sort((a, b) => a.start_min - b.start_min);
    for (let k = 0; k < N.cleaning.perCrew; k++) {
      const id = `C${crew}-${k + 1}`, errands: Errand[] = [];
      let first: Stop | null = null;
      for (const round of rounds) {
        const all = pointsToClean(round.floor), share = all.slice(Math.floor((k * all.length) / N.cleaning.perCrew), Math.floor(((k + 1) * all.length) / N.cleaning.perCrew));
        const from = seconds(round.start_min), each = (seconds(round.end_min) - from) / Math.max(1, share.length);
        share.forEach((s, i) => errands.push({ leave: Math.round(from + (i - (i ? 0 : 1)) * each), to: s }));
        first ??= share[0] ?? null;
      }
      if (!first) continue;
      const a = errands[0] as Errand, side = outsideOf(id);
      a.leave = seconds((rounds[0] as { start_min: number }).start_min) - Math.round(est(door, first)) - 20;
      errands.push({ leave: seconds((rounds.at(-1) as { end_min: number }).end_min), to: 'home' });
      walkers.push({ id, team: `Cleaning crew ${crew}`, desk: '', home: null, speed: N.walk.speed, errands, next: 0, at: outdoors(side), parts: [], seat: -1, then: null });
    }
  }
  /** Beside every group of desks and in every room (and between the tables of the canteen), in an order without long ways. */
  function pointsToClean(level: number): Stop[] {
    const f = floors[level] as (typeof floors)[number], w = mapOf(level), stops: Stop[] = [];
    const add = (key: string, p: Point, place: string) => {
      const c = doors.has(place) ? -1 : nearestFree(w, p), at: Point = c < 0 ? p : [w.x0 + (c % w.nx) * 0.5, w.y0 + Math.floor(c / w.nx) * 0.5];
      stops.push({ key: `clean ${level} ${key}`, level, x: at[0], y: at[1], angle: Math.atan2(p[0] - at[0], p[1] - at[1]), doing: 'cleaning', sits: false, place });
    };
    f.lamps.forEach((l, i) => add(`desks ${i}`, [l.x + Math.cos(l.angle) * 2.4, l.y - Math.sin(l.angle) * 2.4], ''));
    for (const p of manifest.places) if (p.floor === level && p.kind === 'room') {
      const d = doors.get(p.id) as { at: Point };
      add(`room ${p.id}`, [d.at[0] + (p.center[0] - d.at[0]) * 0.3, d.at[1] + (p.center[1] - d.at[1]) * 0.3], p.id);
    }
    if (level === 0) room_.tables.forEach((t, i) => { if (i % 3 === 0) add(`table ${i}`, [t.x + 1.35, t.y + 1.4], ''); });
    // Always on to the nearest one left, beginning in the west.
    const order: Stop[] = [];
    let at: Stop | undefined = [...stops].sort((a, b) => a.x - b.x)[0];
    while (at) {
      const here: Stop = at;
      order.push(here);
      stops.splice(stops.indexOf(here), 1);
      at = stops.reduce<Stop | undefined>((a, b) => (!a || Math.hypot(b.x - here.x, b.y - here.y) < Math.hypot(a.x - here.x, a.y - here.y) ? b : a), undefined);
    }
    return order;
  }

  // ---- the clock: people set out, walk, wait and ride; lifts go one second at a time

  interface Waiting { w: Walker; to: Stop; since: number; spot: number }
  interface Car { core: number; car: number; z: number; level: number; dir: -1 | 0 | 1; busy: number; aim: number | null; started: { t: number; level: number } | null; riders: { w: Walker; to: Stop; slot: number }[]; rides: [number, number, number, number][] }
  const queues = new Map<string, Waiting[]>(), waits: number[] = [];
  const queueAt = (c: number, level: number) => { const k = `${c} ${level}`; let q = queues.get(k); if (!q) queues.set(k, (q = [])); return q; };
  const cars: Car[] = cores.flatMap((_, core) => Array.from({ length: N.lifts.perCore }, (_x, car): Car => ({ core, car, z: zOf[0] as number, level: 0, dir: 0, busy: 0, aim: null, started: null, riders: [], rides: [] })));
  let fullest = 0;
  /** People waiting in front of the lifts of a core. */
  const waiting = cores.map(() => 0);

  const due: { t: number; n: number; run: (t: number) => void }[][] = [];
  let order = 0;
  const at = (t: number, run: (t: number) => void) => { (due[Math.max(0, Math.round(t))] ??= []).push({ t, n: order++, run }); };
  const what = (d: Doing) => DOING.indexOf(d);
  const places = manifest.places.map((p) => p.id), placeIndex = new Map(places.map((p, i) => [p, i]));
  const fine = (v: number) => Math.round(v * 100) / 100;
  const stay = (w: Walker, s: Stop, t: number) => w.parts.push([0, t, s.level, fine(s.x), fine(s.y), fine(s.angle), what(s.doing), placeIndex.get(s.place) ?? -1, s.sits ? 1 : 0]);

  const walk = (w: Walker, to: Stop, t: number, then: (t: number) => void) => {
    if (w.at.key === to.key) { then(t); return; }
    const { index, metres, turned } = way(w.at, to);
    w.parts.push([1, t, to.level, index, turned]);
    w.at = to;
    at(t + Math.max(1, Math.round(metres / w.speed)), then);
  };
  /** To any place in the building. */
  const go = (w: Walker, to: Stop, t: number, then: (t: number) => void) => {
    if (w.at.level === to.level) { walk(w, to, t, then); return; }
    const c = coreFor(w.at, to), up = Math.abs(w.at.level - to.level);
    if (up <= N.stairs.upTo) {
      const from = w.at.level, [fx, fy] = stairFoot(cores[c] as Core), foot = (level: number): Stop => ({ ...waitAt(c, level, 1), x: fx, y: fy, key: `stairs ${c} ${level}` });
      walk(w, foot(from), t, (t1) => {
        w.parts.push([3, t1, c, from, to.level]);
        w.at = foot(to.level);
        at(t1 + up * N.stairs.perFloor, (t2) => walk(w, to, t2, then));
      });
      return;
    }
    const q = queueAt(c, w.at.level), taken = new Set(q.map((x) => x.spot));
    let n = 0;
    while (taken.has(n)) n++;
    const spot = waitAt(c, w.at.level, n);
    walk(w, spot, t, (t1) => {
      stay(w, spot, t1);
      w.then = then;
      queueAt(c, spot.level).push({ w, to, since: t1, spot: n });
      waiting[c] = (waiting[c] as number) + 1;
    });
  };
  const leave = (w: Walker, t: number, then: (t: number) => void) => go(w, door, t, (t1) => {
    const p = path(outsideOf(w.id));
    w.parts.push([1, t1, 0, p.index, -1]);
    w.at = outdoors(outsideOf(w.id));
    at(t1 + Math.round(p.metres / w.speed), then);
  });
  const enter = (w: Walker, t: number, then: (t: number) => void) => {
    const p = path(outsideOf(w.id));
    w.parts.push([1, t, 0, p.index, 1]);
    w.at = door;
    at(t + Math.round(p.metres / w.speed), then);
  };

  // The canteen: a place at a table with colleagues, if there is one.
  const seats = room_.tables.flatMap((t, table) => t.chairs.map((c, k) => ({ ...c, table, k, by: null as Walker | null })));
  const served = room_.counters.map(() => 0), lines = room_.counters.map(() => 0);
  const chooseSeat = (w: Walker): number => {
    const r = rnd('seat', w.id), free = seats.map((_, i) => i).filter((i) => !seats[i]?.by);
    if (!free.length) return -1;
    const beside = (i: number) => seats.filter((s) => s.table === seats[i]?.table && s.by);
    const mates = w.team ? free.filter((i) => beside(i).some((s) => s.by?.team === w.team)) : [];
    const empty = free.filter((i) => beside(i).length === 0), from = mates.length ? mates : empty.length ? empty : free;
    return from[Math.floor(r() * from.length)] as number;
  };
  const lunch = (w: Walker, t: number, back: number) => {
    const home = w.home as Stop, seat = rnd('lunch', w.id)() < N.lunch.inHouse ? chooseSeat(w) : -1;
    const line = lines.indexOf(Math.min(...lines)), counter = room_.counters[line] as Spot;
    if (seat < 0) {
      const side = outsideOf(w.id);
      leave(w, t, (t1) => {
        w.parts.push([4, t1]);
        const again = Math.max(t1 + 60, Math.round(back - est(door, home) - path(side).metres / w.speed));
        at(again, (t2) => enter(w, t2, (t3) => go(w, home, t3, (t4) => settle(w, home, t4))));
      });
      return;
    }
    const s = seats[seat] as (typeof seats)[number];
    s.by = w;
    const n = lines[line] as number, k = Math.min(n, 9);
    lines[line] = n + 1;
    const queue: Stop = { x: counter.x, y: counter.y + 0.75 * k, angle: Math.PI, key: `counter ${line} ${k}`, level: 0, doing: 'lunch', sits: false, place: '' };
    const table: Stop = { x: s.x, y: s.y, angle: s.angle, key: `seat ${seat}`, level: 0, doing: 'lunch', sits: true, place: '' };
    go(w, queue, t, (t1) => {
      stay(w, queue, t1);
      const done = Math.max(t1, served[line] as number) + N.lunch.serve;
      served[line] = done;
      at(done, (t2) => {
        lines[line] = (lines[line] as number) - 1;
        walk(w, table, t2, (t3) => {
          stay(w, table, t3);
          at(Math.max(t3 + 300, Math.round(back - est(table, home))), (t4) => {
            s.by = null;
            go(w, home, t4, (t5) => settle(w, home, t5));
          });
        });
      });
    });
  };
  /** Somewhere in front of the door of a room. */
  const beforeDoor = (room: Stop, id: string): Stop => {
    const d = doors.get(room.place) as { at: Point; outside: Point }, m = mapOf(room.level), n = Math.floor(rnd('door', id)() * 5) - 2, out: Point = [d.outside[0] - d.at[0], d.outside[1] - d.at[1]];
    const c = nearestFree(m, [d.outside[0] + out[0] * 0.8 - out[1] * n * 1.1, d.outside[1] + out[1] * 0.8 + out[0] * n * 1.1]);
    if (c < 0) throw new Error(`Nobody can wait in front of ${room.place}.`);
    const x = m.x0 + (c % m.nx) * 0.5, y = m.y0 + Math.floor(c / m.nx) * 0.5;
    return { key: `front ${room.place} ${c}`, level: room.level, x, y, angle: Math.atan2(d.at[0] - x, d.at[1] - y), doing: 'moving', sits: false, place: '' };
  };
  const settle = (w: Walker, s: Stop, t: number) => {
    stay(w, s, t);
    w.at = s;
    begin(w, t);
  };
  const begin = (w: Walker, now: number) => {
    const e = w.errands[w.next++];
    if (!e) return;
    at(Math.max(now + (w.next > 1 ? 1 : 0), e.leave), (t) => {
      if (e.to === 'home') leave(w, t, (t1) => { w.parts.push([4, t1]); });
      else if (e.to === 'lunch') lunch(w, t, e.back as number);
      else if (e.to.key === w.at.key) begin(w, t); // there already
      else {
        const to = e.to;
        if (w.at.place === OUTDOORS) enter(w, t, (t1) => go(w, to, t1, (t2) => settle(w, to, t2)));
        else if (e.opens !== undefined && t + (w.at.level === to.level ? way(w.at, to).metres / w.speed : est(w.at, to) - N.lifts.expected) < e.opens) {
          const opens = e.opens, front = beforeDoor(to, w.id);
          go(w, front, t, (t1) => {
            if (t1 < opens) stay(w, front, t1);
            at(Math.max(t1, opens), (t2) => walk(w, to, t2, (t3) => settle(w, to, t3)));
          });
        } else go(w, to, t, (t1) => settle(w, to, t1));
      }
    });
  };
  for (const w of walkers) begin(w, 0);

  /** The next floor a car goes to: collects people in its direction, then turns. */
  const aimOf = (c: Car): number | null => {
    if (!c.riders.length && !waiting[c.core]) return null;
    const levels_ = (cores[c.core] as Core).levels, twin = cars.find((x) => x !== c && x.core === c.core) as Car;
    const room = c.riders.length < N.lifts.holds;
    const calls = levels_.flatMap((l) => {
      const q = queueAt(c.core, l);
      return ([1, -1] as const).filter((d) => q.some((x) => Math.sign(x.to.level - l) === d)).map((d) => ({ level: l, dir: d }));
    }).filter((x) => room && !(twin.aim === x.level && twin.riders.length < N.lifts.holds && (twin.dir === x.dir || twin.riders.length === 0)) && !(twin.level === x.level && twin.busy > 0 && twin.aim === null && twin.dir === x.dir));
    const stops = c.riders.map((r) => r.to.level);
    if (!calls.length && !stops.length) return null;
    const ahead = (l: number, d: number) => ((zOf[l] as number) - c.z) * d > -0.01;
    for (const d of c.dir ? [c.dir, -c.dir as -1 | 1] : []) {
      const on = [...stops.filter((l) => ahead(l, d)), ...calls.filter((x) => x.dir === d && ahead(x.level, d)).map((x) => x.level)];
      const turn = calls.filter((x) => x.dir !== d && ahead(x.level, d)).map((x) => x.level);
      if (on.length) { c.dir = d; return d > 0 ? Math.min(...on) : Math.max(...on); }
      if (turn.length) { c.dir = d; return d > 0 ? Math.max(...turn) : Math.min(...turn); }
    }
    const nearest = calls.reduce((a, b) => (Math.abs((zOf[b.level] as number) - c.z) < Math.abs((zOf[a.level] as number) - c.z) ? b : a), calls[0] as { level: number; dir: 1 | -1 });
    return nearest?.level ?? stops[0] ?? null;
  };
  /** The doors open: people get out, then in. */
  const open = (c: Car, t: number) => {
    const out = c.riders.filter((r) => r.to.level === c.level);
    c.riders = c.riders.filter((r) => r.to.level !== c.level);
    const q = queueAt(c.core, c.level), dirOf = (x: Waiting) => Math.sign(x.to.level - c.level) as 1 | -1;
    const goesOn = c.riders.length > 0, first = q[0];
    if (!goesOn && first && !q.some((x) => dirOf(x) === c.dir)) c.dir = dirOf(first);
    if (goesOn) c.dir = Math.sign((c.riders[0] as { to: Stop }).to.level - c.level) as 1 | -1;
    const inside_: Waiting[] = [];
    for (const x of q) if (dirOf(x) === c.dir && c.riders.length + inside_.length < N.lifts.holds) inside_.push(x);
    if (!out.length && !inside_.length) return false;
    out.forEach((r, i) => at(t + 2 + Math.round(i * N.lifts.perPerson), (t1) => {
      const then = r.w.then as (t: number) => void;
      r.w.at = { ...waitAt(c.core, c.level, 0), key: `out of ${c.core} ${c.car} ${c.level}`, x: exitOf(c)[0], y: exitOf(c)[1] };
      r.w.then = null;
      walk(r.w, r.to, t1, then);
    }));
    inside_.forEach((x, i) => {
      q.splice(q.indexOf(x), 1);
      waiting[c.core] = (waiting[c.core] as number) - 1;
      const t1 = t + 2 + Math.round((out.length + i) * N.lifts.perPerson), used = new Set(c.riders.map((r) => r.slot));
      let slot = 0;
      while (used.has(slot)) slot++;
      waits.push(t1 - x.since);
      c.riders.push({ w: x.w, to: x.to, slot });
      x.w.parts.push([2, t1, cars.indexOf(c), slot]);
    });
    fullest = Math.max(fullest, c.riders.length);
    c.busy = t + N.lifts.stop + Math.round((out.length + inside_.length) * N.lifts.perPerson);
    return true;
  };
  const exitOf = (c: Car): Point => { const k = cores[c.core] as Core, side = c.car ? 1.45 : -1.45; return [k.lobby[0] + k.along[0] * side - k.out[0] * 0.7, k.lobby[1] + k.along[1] * side - k.out[1] * 0.7]; };

  const step = (c: Car, t: number) => {
    if (t < c.busy) return;
    if (!c.started) {
      c.busy = 0;
      if (open(c, t)) return;
      let aim = aimOf(c);
      // Nobody calls: down to the entrance, where most people will get in; in the afternoon it stays.
      if (aim === null && t < 14 * 3600 && c.level !== 0 && c.riders.length === 0) aim = 0;
      c.aim = aim;
      if (aim === null) { c.dir = 0; return; }
      if (aim === c.level) { c.dir = 0; c.aim = null; return; }
      c.started = { t, level: c.level };
    } else {
      // On the way it stops for others, as long as it can still brake.
      const aim = aimOf(c), d = Math.sign((zOf[c.aim as number] as number) - c.z);
      if (aim !== null && aim !== c.aim && ((zOf[aim] as number) - c.z) * d > 3 && ((zOf[aim] as number) - (zOf[c.aim as number] as number)) * d < 0) c.aim = aim;
    }
    const goal = zOf[c.aim as number] as number, d = goal - c.z;
    c.z += Math.sign(d) * Math.min(N.lifts.speed, Math.abs(d));
    if (c.z !== goal) return;
    c.level = c.aim as number;
    c.rides.push([c.started.t, c.started.level, t + 1, c.level]);
    c.started = null;
    c.aim = null;
    c.busy = t + 1;
  };

  const end = 26 * 3600;
  for (let t = 0; t < end; t++) {
    const now = due[t];
    if (now) for (let i = 0; i < now.length; i++) (now[i] as { run: (t: number) => void }).run(t); // more may be added meanwhile
    for (const c of cars) step(c, t);
  }

  const people = walkers.map(({ id, team, desk, parts }) => ({ id, team, desk, parts: parts.filter((p, i) => parts[i + 1]?.[1] !== p[1]) }));
  return {
    file: { synthetic: true, version: 1, date, places, ways, people, lifts: cars.map((c) => ({ core: c.core, car: c.car, rides: c.rides })) },
    meetings, waits, fullest,
  };
}

