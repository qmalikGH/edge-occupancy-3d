/**
 * The day in the building, second by second, with what a visitor changes (docs/specs/2026-12-25-twin-you-can-change.md). Everybody comes with a
 * plan (tools/twinPlan.ts) and decides on the way: lift or stairs, canteen or outside, another desk or home. The same changes always give the same
 * day, and nothing differs before the first change. Written down once a minute, for all people together (track.ts). Pure; runs in worker.ts.
 */
import { TWIN as N, ASSUMPTIONS } from '../../tools/assumptions.ts';
import { stream, uniform } from '../../tools/random.ts';
import type { Manifest } from '../data/types.ts';
import { Climate, ROOMS, WINGS } from './climate.ts';
import { boilerAt, type Change, type Outdoors, type PlanPerson, pumpAt, TODAY, type TwinFile } from './format.ts';
import { canteen, type Core, coresOf } from './plan.ts';
import { CANTEEN_SEAT, type Chunk, END, FROM, roomSeat, seatInRoom, Track } from './track.ts';

type Errand = { leave: number } & ({ to: 'desk' | 'home' } | { to: 'meet'; meeting: number; chair: number; opens: number } | { to: 'lunch'; back: number });

interface Person {
  plan: PlanPerson; speed: number; patience: number; farUp: number;
  /** °C above and below which this person looks for another desk, and for how long they bear it. */
  leavesAt: number; coldAt: number; bears: number; badSince: number;
  desk: number; node: number; level: number;
  state: 'out' | 'moves' | 'waits' | 'stays' | 'home';
  /** What they do where they stay. */
  doing: 'desk' | 'meet' | 'lunch' | null; back: number;
  errands: Errand[]; next: number;
  /** Goes up when somebody is interrupted: what was planned before no longer happens. */
  token: number; seat: number; arrived: boolean; moved: boolean;
}
interface Waiting { p: Person; to: number; goal: number; since: number; tries: number; then: (t: number) => void }
interface Car {
  core: number; car: number; z: number; level: number; dir: -1 | 0 | 1; busy: number; aim: number | null; runs: boolean;
  started: { t: number; level: number } | null; riders: Waiting[]; rides: number[][];
}

const OUTDOORS = 11; // seconds between the street and the door

export class Sim {
  readonly track: Track;
  /** The next second to run. */
  now = FROM;
  /** Most people in one lift: for the tests. */
  fullest = 0;
  readonly people: Person[];
  readonly cars: Car[];
  readonly closed: boolean[];
  private file: TwinFile;
  private outdoors: Outdoors;
  private cores: Core[]; private zOf: number[];
  private due: ((t: number) => void)[][] = [];
  private queues = new Map<number, Waiting[]>();
  private owner: Int32Array; private desksOn: number[][];
  private levelOf: number[]; private wingOf: number[];
  private climate: Climate;
  private changes: readonly Change[];
  private units = Array.from({ length: N.climate.units }, () => true);
  private canteenOpen = true;
  private tables: boolean[]; private served: number[];

  constructor(manifest: Manifest, file: TwinFile, changes: readonly Change[] = [], outdoors: Outdoors = TODAY) {
    this.file = file;
    this.outdoors = outdoors;
    this.changes = changes;
    this.cores = coresOf(manifest);
    this.zOf = manifest.floors.map((f) => f.zFloor);
    this.levelOf = manifest.places.map((p) => p.floor);
    this.wingOf = manifest.places.map((p) => WINGS.indexOf(p.wing as (typeof WINGS)[number]));
    this.closed = manifest.floors.map(() => false);
    this.climate = new Climate(manifest, outdoors);
    this.track = new Track(manifest.floors.length, this.cores.length, file.edges.length, this.cores.length * N.lifts.perCore);
    this.tables = canteen().tables.flatMap((t) => t.chairs.map(() => false));
    this.served = Array.from({ length: N.lunch.counters }, () => 0);
    this.cars = this.cores.flatMap((_, core) => Array.from({ length: N.lifts.perCore }, (_x, car): Car => ({ core, car, z: this.zOf[0] as number, level: 0, dir: 0, busy: 0, aim: null, runs: true, started: null, riders: [], rides: [] })));
    this.owner = new Int32Array(manifest.places.length).fill(-1);
    this.desksOn = manifest.floors.map((f) => manifest.places.flatMap((p, i) => (p.floor === f.level && p.kind === 'desk' ? [i] : [])));
    this.people = file.people.map((plan, i) => {
      const r = stream(ASSUMPTIONS.seed, 'twin', plan.id), speed = N.walk.speed * (1 + uniform(r, -1, 1) * N.walk.spread);
      this.owner[plan.desk] = i;
      return {
        plan, speed, patience: Math.round(uniform(r, ...N.queue.patience)), farUp: Math.round(uniform(r, ...N.stairs.farUp)), leavesAt: uniform(r, ...N.heat.leaves), coldAt: uniform(stream(ASSUMPTIONS.seed, 'cold', plan.id), ...N.cold.leaves), bears: N.heat.after * (1 + r()), badSince: -1,
        desk: plan.desk, node: file.door, level: -1, state: 'out', doing: null, back: 0, errands: this.errandsOf(plan, r, speed), next: 0, token: 0, seat: -1, arrived: false, moved: false,
      };
    });
    // Whatever is changed at a second happens before anybody moves in it.
    for (const c of [...changes].sort((a, b) => a.at - b.at)) this.at(Math.max(FROM, c.at), (t) => this.change(c, t));
    for (const p of this.people) this.begin(p, 0);
  }

  /** Until this second (not included). */
  run(until: number): void {
    const end = Math.min(until, END);
    for (let t = this.now; t < end; t++) {
      const list = this.due[t];
      if (list) { for (let i = 0; i < list.length; i++) (list[i] as (t: number) => void)(t); this.due[t] = []; } // more may be added meanwhile
      if (t % N.climate.step === 0) this.warmth(t);
      for (const c of this.cars) this.step(c, t);
      if (t % 60 === 0) this.writeDown(t);
    }
    this.now = end;
  }
  chunk(from: number, to: number): Chunk { return this.track.chunk(from, to); }

  private at(t: number, run: (t: number) => void): void { (this.due[Math.max(this.now, Math.round(t))] ??= []).push(run); }
  /** The same, unless somebody is interrupted before. */
  private later(p: Person, t: number, run: (t: number) => void): void {
    const token = p.token;
    this.at(t, (t1) => { if (p.token === token) run(t1); });
  }

  // ---- ways

  private level(node: number): number { return (this.file.nodes[node] as { level: number }).level; }
  private lobby(level: number, core: number): number { return this.file.lobbies[level]?.[core] as number; }
  private runs(core: number): boolean { return this.cars.some((c) => c.core === core && c.runs); }
  /** The core with the shortest way between two places; -1 if none reaches both. */
  private between(a: number, b: number, ok: (core: number) => boolean = () => true): number {
    const A = this.file.nodes[a] as TwinFile['nodes'][number], B = this.file.nodes[b] as TwinFile['nodes'][number];
    let best = -1, least = Infinity;
    for (let c = 0; c < this.cores.length; c++) {
      const x = A.ways[c], y = B.ways[c];
      if (x && y && ok(c) && x[1] + y[1] < least) { least = x[1] + y[1]; best = c; }
    }
    return best;
  }
  /** Pieces from one place to another on the same level: towards the lifts until the two ways meet, then away from them. */
  private path(a: number, b: number): { piece: number; away: 0 | 1 }[] {
    const c = this.between(a, b), x = this.file.nodes[a]?.ways[c]?.[0] ?? [], y = this.file.nodes[b]?.ways[c]?.[0] ?? [];
    let i = x.length, j = y.length;
    while (i > 0 && j > 0 && x[i - 1] === y[j - 1]) { i--; j--; }
    return [...x.slice(0, i).map((piece) => ({ piece, away: 0 as const })), ...y.slice(0, j).reverse().map((piece) => ({ piece, away: 1 as const }))];
  }
  private metres(piece: number): number { return (this.file.edges[piece] as { metres: number }).metres; }
  /** Seconds somebody allows for a way. */
  private expect(a: number, b: number): number {
    const la = this.level(a), lb = this.level(b), up = Math.abs(la - lb), c = this.between(a, b);
    if (!up) return this.path(a, b).reduce((s, x) => s + this.metres(x.piece), 0) / N.walk.speed;
    const flat = ((this.file.nodes[a]?.ways[c]?.[1] ?? 0) + (this.file.nodes[b]?.ways[c]?.[1] ?? 0)) / N.walk.speed;
    return flat + (up <= N.stairs.upTo ? up * N.stairs.up : N.lifts.expected + Math.abs((this.zOf[la] as number) - (this.zOf[lb] as number)) / N.lifts.speed);
  }

  private walk(p: Person, to: number, t: number, then: (t: number) => void): void {
    p.state = 'moves';
    let far = 0;
    for (const { piece, away } of p.node === to ? [] : this.path(p.node, to)) {
      this.track.flow(t + far / p.speed, piece, away);
      far += this.metres(piece);
    }
    p.node = to;
    this.at(t + Math.max(1, Math.round(far / p.speed)), then);
  }
  /** To any place in the building, by the best way there is now. */
  private go(p: Person, to: number, t: number, then: (t: number) => void): void {
    const from = this.level(p.node), goal = this.level(to), floors = Math.abs(from - goal);
    if (!floors) { this.walk(p, to, t, then); return; }
    const near = this.between(p.node, to);
    if (floors <= N.stairs.upTo && near >= 0) { this.stairs(p, near, goal, to, t, then); return; }
    const direct = this.between(p.node, to, (c) => this.runs(c));
    if (direct >= 0) { this.lift(p, direct, goal, to, t, then); return; }
    // The lifts there stand still: another core as far as it goes, and the rest by the stairs.
    let best: { core: number; level: number; ride: boolean } | null = null, least = floors;
    for (let c = 0; c < this.cores.length; c++) {
      if (!this.runs(c)) continue;
      const levels = (this.cores[c] as Core).levels, ride = levels.includes(from), aim = ride ? goal : from;
      const level = levels.reduce((a, b) => (Math.abs(b - aim) < Math.abs(a - aim) ? b : a)), rest = Math.abs(level - aim);
      if (rest < least && level !== from) { least = rest; best = { core: c, level, ride }; }
    }
    if (best?.ride) { this.lift(p, best.core, best.level, to, t, then); return; }
    const c = best ? this.between(p.node, this.lobby(best.level, best.core)) : near;
    if (c < 0) throw new Error(`No way from level ${from} to ${goal}.`);
    this.stairs(p, c, best ? best.level : goal, to, t, then);
  }
  private stairs(p: Person, core: number, goal: number, to: number, t: number, then: (t: number) => void): void {
    this.walk(p, this.lobby(this.level(p.node), core), t, (t1) => this.climb(p, core, goal, to, t1, then));
  }
  private climb(p: Person, core: number, goal: number, to: number, t: number, then: (t: number) => void): void {
    const from = this.level(p.node), dir = Math.sign(goal - from), each = dir > 0 ? N.stairs.up : N.stairs.down, floors = Math.abs(goal - from);
    p.state = 'moves';
    this.on(p, -1);
    for (let i = 0; i < floors; i++) this.track.vertical('stairs', t + i * each, core, dir > 0 ? from + i : from - i - 1, dir > 0 ? 0 : 1, 1);
    if (floors > N.stairs.upTo) this.track.add('climbed', 1);
    p.node = this.lobby(goal, core);
    this.at(t + floors * each, (t1) => { this.on(p, goal); this.go(p, to, t1, then); });
  }
  /** Whether somebody would rather walk than wait, after so many times of thinking about it. */
  private wouldWalk(p: Person, goal: number, tries: number): boolean {
    const up = goal - this.level(p.node);
    return Math.abs(up) <= p.farUp + (up < 0 ? N.stairs.easierDown : 0) + tries * N.queue.further;
  }
  private queue(core: number, level: number): Waiting[] {
    const k = core * 100 + level;
    let q = this.queues.get(k);
    if (!q) this.queues.set(k, (q = []));
    return q;
  }
  private lift(p: Person, core: number, goal: number, to: number, t: number, then: (t: number) => void): void {
    this.walk(p, this.lobby(this.level(p.node), core), t, (t1) => {
      if (!this.runs(core)) { this.go(p, to, t1, then); return; }
      const q = this.queue(core, this.level(p.node));
      if (q.length >= N.queue.long && this.wouldWalk(p, goal, 0)) { this.climb(p, core, goal, to, t1, then); return; }
      const w: Waiting = { p, to, goal, since: t1, tries: 0, then };
      p.state = 'waits';
      q.push(w);
      const think = (t2: number) => {
        if (!q.includes(w)) return;
        if (this.wouldWalk(p, goal, w.tries++)) { this.leaveQueue(q, w, t2); this.climb(p, core, goal, to, t2, then); } else this.at(t2 + p.patience, think);
      };
      this.at(t1 + p.patience, think);
    });
  }
  private leaveQueue(q: Waiting[], w: Waiting, t: number): void {
    q.splice(q.indexOf(w), 1);
    this.track.add('waited', (t - w.since) / 60);
  }
  /** Which level somebody is on; -1: none (outside, in a lift, on the stairs). */
  private on(p: Person, level: number): void {
    if (p.level >= 0) this.track.level[p.level] = (this.track.level[p.level] as number) - 1;
    if (level >= 0) this.track.level[level] = (this.track.level[level] as number) + 1;
    p.level = level;
  }

  // ---- what people want

  private errandsOf(plan: PlanPerson, r: () => number, speed: number): Errand[] {
    const f = this.file, home = f.nodeOf[plan.desk] as number, out: Errand[] = [], M = N.meetings;
    const mine = plan.meets.map(([meeting, chair]) => ({ meeting, chair, ...(f.meetings[meeting] as TwinFile['meetings'][number]) })).sort((a, b) => a.from - b.from);
    plan.spans.forEach(([from, to], i) => {
      let last: (typeof mine)[number] | null = null;
      for (const m of mine) {
        if (m.from < from || m.to > to) continue;
        const late = Math.round(uniform(r, M.late.min, M.late.max)), straight = last && m.from - last.to <= M.straightOn * 60;
        if (last && !straight) out.push({ leave: last.leave, to: 'desk' });
        out.push({ leave: straight && last ? last.leave : Math.round(m.from + late - this.expect(home, f.nodeOf[m.room] as number)), to: 'meet', meeting: m.meeting, chair: m.chair, opens: m.from + M.late.min });
        last = m;
      }
      if (last) out.push({ leave: last.leave, to: 'desk' });
      const next = plan.spans[i + 1];
      out.push(next ? { leave: to, to: 'lunch', back: next[0] } : { leave: to, to: 'home' });
    });
    out.unshift({ leave: Math.round((plan.spans[0] as [number, number])[0] - OUTDOORS - this.expect(f.door, home) * (N.walk.speed / speed)), to: 'desk' });
    return out;
  }
  private begin(p: Person, now: number): void {
    const e = p.errands[p.next++];
    if (!e) return;
    this.later(p, Math.max(now + (p.next > 1 ? 1 : 0), e.leave), (t) => {
      if (e.to === 'home') this.goHome(p, t);
      else if (e.to === 'lunch') this.lunch(p, t, e.back);
      else if (e.to === 'desk') {
        if (p.doing === 'desk') this.begin(p, t); // there already
        else if (p.state === 'out') this.enter(p, t, (t1) => this.toDesk(p, t1));
        else this.toDesk(p, t);
      } else if (e.to === 'meet') this.meet(p, t, e);
    });
  }
  private rise(p: Person, t: number): void {
    if (p.seat >= 0) this.track.seat(t, p.seat, false);
    if (p.seat >= CANTEEN_SEAT) this.tables[p.seat - CANTEEN_SEAT] = false;
    p.seat = -1;
    p.doing = null;
    p.badSince = -1;
  }
  private stay(p: Person, doing: 'desk' | 'meet' | 'lunch', seat: number, t: number): void {
    p.state = 'stays';
    p.doing = doing;
    p.seat = seat;
    this.track.seat(t, seat, true);
  }
  private enter(p: Person, t: number, then: (t: number) => void): void {
    p.state = 'moves';
    p.node = this.file.door;
    this.track.flow(t, this.file.paving, 0);
    this.at(t + OUTDOORS, (t1) => { this.on(p, 0); this.track.add('inside', 1); then(t1); });
  }
  private leave(p: Person, t: number, then: (t: number) => void): void {
    this.go(p, this.file.door, t, (t1) => {
      this.on(p, -1);
      this.track.flow(t1, this.file.paving, 1);
      this.track.add('inside', -1);
      p.state = 'out';
      this.at(t1 + OUTDOORS, then);
    });
  }
  private goHome(p: Person, t: number): void {
    this.rise(p, t);
    p.token++;
    p.next = p.errands.length;
    if (this.owner[p.desk] === this.people.indexOf(p)) this.owner[p.desk] = -1;
    this.leave(p, t, () => { p.state = 'home'; });
  }
  /** To one's desk; if its floor is closed, to another one. */
  private toDesk(p: Person, t: number): void {
    if (p.doing) this.rise(p, t);
    if (this.closed[this.levelOf[p.desk] as number] && !this.otherDesk(p, -Infinity, Infinity)) { this.track.add('home', 1); this.goHome(p, t); return; }
    this.go(p, this.file.nodeOf[p.desk] as number, t, (t1) => {
      if (this.closed[this.levelOf[p.desk] as number]) { this.toDesk(p, t1); return; }
      this.stay(p, 'desk', p.desk, t1);
      if (!p.arrived) { p.arrived = true; this.track.add('arrived', 1); this.track.add('late', (t1 - (p.plan.spans[0] as [number, number])[0]) / 60); }
      this.begin(p, t1);
    });
  }
  /** Takes a free desk on an open floor where it is neither colder nor warmer than this: near first, also in another wing of one's own floor. */
  private otherDesk(p: Person, coldest: number, warmest: number): boolean {
    const here = this.levelOf[p.desk] as number, me = this.owner[p.desk] as number;
    const fits = (l: number, w: number) => { const c = this.climate.at(l, w); return c >= coldest && c <= warmest && !(l === here && w === this.wingOf[p.desk]); };
    const levels = this.desksOn.map((_, l) => l).filter((l) => !this.closed[l]).sort((a, b) => Math.abs(a - here) - Math.abs(b - here) || a - b);
    for (const l of levels) for (const d of this.desksOn[l] as number[]) if ((this.owner[d] as number) < 0 && fits(l, this.wingOf[d] as number)) {
      this.owner[p.desk] = -1;
      this.owner[d] = me;
      p.desk = d;
      if (!p.moved) { p.moved = true; this.track.add('moved', 1); } // everybody counts once
      return true;
    }
    return false;
  }
  private meet(p: Person, t: number, e: Extract<Errand, { to: 'meet' }>): void {
    const room = (this.file.meetings[e.meeting] as { room: number }).room, level = this.levelOf[room] as number;
    if (this.closed[level]) { if (p.doing === 'desk') this.begin(p, t); else this.toDesk(p, t); return; } // cancelled
    this.rise(p, t);
    this.go(p, this.file.nodeOf[room] as number, t, (t1) => this.at(Math.max(t1, e.opens), (t2) => {
      if (this.closed[level]) { this.toDesk(p, t2); return; }
      this.stay(p, 'meet', seatInRoom(room, e.chair), t2);
      this.begin(p, t2);
    }));
  }
  private lunch(p: Person, t: number, back: number): void {
    this.rise(p, t);
    p.back = back;
    const outside = (t1: number) => this.eatOutside(p, t1);
    if (!p.plan.house && !(this.outdoors.sky === 'rain' && stream(ASSUMPTIONS.seed, 'rain', p.plan.id)() < N.rain.stayIn)) { outside(t); return; }
    if (!this.canteenOpen) { this.turnedAway(p); outside(t); return; }
    this.go(p, this.file.counter, t, (t1) => {
      const free = this.tables.indexOf(false);
      if (!this.canteenOpen || free < 0) { this.turnedAway(p); outside(t1); return; }
      // Not all at one end: every third seat first.
      const seats = this.tables.length;
      let s = Math.floor(stream(ASSUMPTIONS.seed, 'seat', p.plan.id)() * seats);
      while (this.tables[s]) s = (s + 1) % seats;
      this.tables[s] = true;
      const line = this.served.indexOf(Math.min(...this.served)), done = Math.max(t1, this.served[line] as number) + N.lunch.serve;
      this.served[line] = done;
      this.at(done + 15, (t2) => {
        if (!this.canteenOpen) { this.tables[s] = false; this.turnedAway(p); outside(t2); return; }
        this.track.add('canteen', 1);
        this.stay(p, 'lunch', CANTEEN_SEAT + s, t2);
        this.later(p, Math.max(t2 + 300, back - this.expect(this.file.counter, this.file.nodeOf[p.desk] as number)), (t3) => this.toDesk(p, t3));
      });
    });
  }
  /** Counts who had planned to eat in the canteen; whom only the rain sent there goes out as on any other day. */
  private turnedAway(p: Person): void { if (p.plan.house) this.track.add('outside', 1); }
  private eatOutside(p: Person, t: number): void {
    this.leave(p, t, (t1) => this.at(Math.max(t1 + 60, p.back - OUTDOORS - this.expect(this.file.door, this.file.nodeOf[p.desk] as number)), (t2) => this.enter(p, t2, (t3) => this.toDesk(p, t3))));
  }

  // ---- what a visitor changes

  private change(c: Change, t: number): void {
    const on = c.to === 'on';
    if (c.thing === 'lift') {
      const car = this.cars[c.which];
      if (!car) return;
      car.runs = on;
      if (on) return;
      // On the way it still goes to the next floor, where everybody gets out (step).
      if (car.started) {
        const up = (this.zOf[car.aim as number] as number) > car.z, ahead = (this.cores[car.core] as Core).levels.filter((l) => (up ? (this.zOf[l] as number) >= car.z : (this.zOf[l] as number) <= car.z));
        car.aim = up ? Math.min(...ahead) : Math.max(...ahead);
      } else this.empty(car, t);
      if (!this.runs(car.core)) for (const level of (this.cores[car.core] as Core).levels) {
        const q = this.queue(car.core, level);
        for (const w of [...q]) { this.leaveQueue(q, w, t); this.go(w.p, w.to, t, w.then); }
      }
    } else if (c.thing === 'pump' || c.thing === 'boiler') return; // looked up when the warmth is worked out
    else if (c.thing === 'unit') this.units[c.which] = on;
    else if (c.thing === 'canteen') {
      this.canteenOpen = on;
      if (!on) for (const p of this.people) if (p.state === 'stays' && p.doing === 'lunch') { p.token++; this.rise(p, t); this.turnedAway(p); this.eatOutside(p, t); }
    } else if (c.which > 0) {
      this.closed[c.which] = !on;
      if (!on) for (const p of this.people) if (p.state === 'stays' && p.level === c.which) this.interrupt(p, t);
    }
  }
  private empty(c: Car, t: number): void {
    c.riders.forEach((r, i) => this.at(t + 2 + Math.round(i * N.lifts.perPerson), (t1) => { this.getOut(r, c); this.go(r.p, r.to, t1, r.then); }));
    c.busy = t + N.lifts.stop + Math.round(c.riders.length * N.lifts.perPerson);
    c.riders = [];
    c.dir = 0;
  }
  private getOut(r: Waiting, c: { core: number; level: number }): void {
    r.p.node = this.lobby(c.level, c.core);
    this.on(r.p, c.level);
  }

  /** People who sit, per wing: `level * 3 + wing`. */
  private sitting(): Uint16Array {
    const n = new Uint16Array(this.zOf.length * 3);
    for (const p of this.people) if (p.state === 'stays' && p.doing !== 'lunch') { const i = p.level * 3 + (this.wingOf[p.doing === 'desk' ? p.desk : roomSeat(p.seat)[0]] as number); n[i] = (n[i] as number) + 1; }
    return n;
  }
  private warmth(t: number): void {
    const H = N.heat, C = N.cold;
    this.climate.step(t, this.sitting(), this.track.level, [0, 1].filter((i) => pumpAt(this.changes, i, t, N.pump.broken).runs).length, this.units.filter(Boolean).length, boilerAt(this.changes, t).gives);
    for (const p of this.people) {
      if (p.state !== 'stays' || p.doing !== 'desk') continue;
      const c = this.climate.at(p.level, this.wingOf[p.desk] as number), warm = c > p.leavesAt;
      if (!warm && c >= p.coldAt) { p.badSince = -1; continue; }
      if (p.badSince < 0) p.badSince = t;
      if (t - p.badSince < p.bears) continue;
      if (warm ? this.otherDesk(p, C.cold, Math.min(H.warm, c - H.cooler)) : this.otherDesk(p, Math.max(C.cold, c + H.cooler), H.warm)) this.interrupt(p, t);
      else if (c > p.leavesAt + H.gives || c < p.coldAt - H.gives) { this.track.add('home', 1); this.goHome(p, t); }
    }
  }
  /** Up and to one's desk, wherever that is now; what was planned next stays planned. */
  private interrupt(p: Person, t: number): void { p.token++; p.next--; this.toDesk(p, t); }

  // ---- lifts

  /** The next floor a car goes to: collects people in its direction, then turns. */
  private aimOf(c: Car): number | null {
    const levels = (this.cores[c.core] as Core).levels, other = this.cars.find((x) => x !== c && x.core === c.core && x.runs);
    if (!c.riders.length && !levels.some((l) => this.queue(c.core, l).length)) return null;
    const calls = c.riders.length >= N.lifts.holds ? [] : levels.flatMap((l) => {
      const q = this.queue(c.core, l);
      return q.length ? ([1, -1] as const).filter((d) => q.some((x) => Math.sign(x.goal - l) === d)).map((dir) => ({ level: l, dir })) : [];
    }).filter((x) => !other || !((other.aim === x.level && other.riders.length < N.lifts.holds && (other.dir === x.dir || !other.riders.length)) || (other.level === x.level && other.busy > 0 && other.aim === null && other.dir === x.dir)));
    const stops = c.riders.map((r) => r.goal);
    if (!calls.length && !stops.length) return null;
    const ahead = (l: number, d: number) => ((this.zOf[l] as number) - c.z) * d > -0.01;
    for (const d of c.dir ? [c.dir, -c.dir as -1 | 1] : []) {
      const on = [...stops.filter((l) => ahead(l, d)), ...calls.filter((x) => x.dir === d && ahead(x.level, d)).map((x) => x.level)];
      const turn = calls.filter((x) => x.dir !== d && ahead(x.level, d)).map((x) => x.level);
      if (on.length) { c.dir = d; return d > 0 ? Math.min(...on) : Math.max(...on); }
      if (turn.length) { c.dir = d; return d > 0 ? Math.max(...turn) : Math.min(...turn); }
    }
    const far = (l: number) => Math.abs((this.zOf[l] as number) - c.z), all = calls.length ? calls.map((x) => x.level) : stops;
    return all.reduce((a, b) => (far(b) < far(a) ? b : a));
  }
  /** The doors open: people get out, then in. */
  private open(c: Car, t: number): boolean {
    const out = c.riders.filter((r) => r.goal === c.level), q = this.queue(c.core, c.level), dirOf = (x: Waiting) => Math.sign(x.goal - c.level) as 1 | -1;
    c.riders = c.riders.filter((r) => r.goal !== c.level);
    if (c.riders.length) c.dir = dirOf(c.riders[0] as Waiting);
    else if (q[0] && !q.some((x) => dirOf(x) === c.dir)) c.dir = dirOf(q[0]);
    const enter: Waiting[] = [];
    for (const x of q) if (dirOf(x) === c.dir && c.riders.length + enter.length < N.lifts.holds) enter.push(x);
    if (!out.length && !enter.length) return false;
    out.forEach((r, i) => this.at(t + 2 + Math.round(i * N.lifts.perPerson), (t1) => { this.getOut(r, { core: c.core, level: r.goal }); this.go(r.p, r.to, t1, r.then); }));
    for (const x of enter) {
      this.leaveQueue(q, x, t);
      c.riders.push(x);
      x.p.state = 'moves';
      this.on(x.p, -1);
    }
    this.fullest = Math.max(this.fullest, c.riders.length);
    c.busy = t + N.lifts.stop + Math.round((out.length + enter.length) * N.lifts.perPerson);
    return true;
  }
  private step(c: Car, t: number): void {
    if (t < c.busy) return;
    if (!c.started) {
      c.busy = 0;
      if (!c.runs || this.open(c, t)) return;
      let aim = this.aimOf(c);
      // Nobody calls: down to the entrance, where most people will get in; in the afternoon it stays.
      if (aim === null && t < 14 * 3600 && c.level !== 0 && !c.riders.length) aim = 0;
      c.aim = aim;
      if (aim === null || aim === c.level) { c.dir = 0; c.aim = null; return; }
      c.started = { t, level: c.level };
    } else if (c.runs) {
      // On the way it stops for others, as long as it can still brake.
      const aim = this.aimOf(c), goal = this.zOf[c.aim as number] as number, d = Math.sign(goal - c.z);
      if (aim !== null && aim !== c.aim && ((this.zOf[aim] as number) - c.z) * d > 3 && ((this.zOf[aim] as number) - goal) * d < 0) c.aim = aim;
    }
    const goal = this.zOf[c.aim as number] as number, d = goal - c.z;
    c.z += Math.sign(d) * Math.min(N.lifts.speed, Math.abs(d));
    if (c.z !== goal) return;
    c.level = c.aim as number;
    const from = c.started.level;
    this.track.ride(this.cars.indexOf(c), [c.started.t, from, t + 1, c.level, c.riders.length]);
    for (let l = Math.min(from, c.level); l < Math.max(from, c.level); l++) if (c.riders.length) this.track.vertical('lift', t, c.core, l, c.level > from ? 0 : 1, c.riders.length);
    c.started = null;
    c.aim = null;
    c.busy = t + 1;
    if (!c.runs) this.empty(c, t);
  }

  // ---- once a minute

  private writeDown(t: number): void {
    let waiting = 0, long = 0, longest = 0;
    for (const [k, q] of this.queues) {
      this.track.queue(t, Math.floor(k / 100), k % 100, q.length);
      waiting += q.length;
      for (const w of q) { const s = t - w.since; if (s > 120) long++; if (s > longest) longest = s; }
    }
    let warm = 0, cold = 0;
    const sitting = this.sitting();
    this.track.level.forEach((all, l) => {
      const count = (c: number, n: number) => { if (c > N.heat.warm) warm += n; else if (c < N.cold.cold) cold += n; };
      let moving = all;
      WINGS.forEach((_, w) => { const n = sitting[l * 3 + w] as number; moving -= n; count(this.climate.at(l, w), n); });
      count(this.climate.rooms[l * ROOMS] as number, Math.max(0, moving));
    });
    this.track.minute(t, { waiting, long, longest, warm, cold }, this.climate);
  }
}
