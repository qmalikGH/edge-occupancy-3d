/**
 * The floor one looks at, in full quality: the things of kit.glb at the places of placements.ts, in the soft light that Blender has calculated for
 * exactly these things, with people who type, look around and fan themselves. There is one at a time; `dispose` frees its memory.
 */
import * as THREE from 'three';
import { followMoment, paint, type WingState } from './FarFloor';
import { buildWalls, type Ground, HEAD, layGround, SILL, WALL_OUT } from './ground';
import { at, BLIND, FLUSH, type Kit, picture, RED } from './kit';
import { DESKS, isTooHot, type Moment, WINGS } from './model';
import { type Cut, hash, type Look, lookOfPerson, poseOf } from './people';
import { type FloorPlacements, SEAT } from './placements';
import { toThree } from './shapes';

/** The light pictures of the floors, by file name. */
const LIGHT = import.meta.glob<string>('./assets/floor-*.webp', { query: '?url', import: 'default', eager: true });
const SHOULDER = new THREE.Vector3(0.205, 1.06, -0.02), NECK = new THREE.Vector3(0, 1.135, -0.03);
const SLATS = 17;

interface Person { look: Look; desk: string; wing: number; seat: THREE.Matrix4; heat: number }
interface Crowd { parts: Map<string, THREE.InstancedMesh>; people: Person[]; /** Per person: their place among those with the same cut. */ hair: number[] }

export class NearFloor {
  readonly group = new THREE.Group();
  private crowd!: Crowd;
  private slats!: { mesh: THREE.InstancedMesh; wings: number[]; shown: number[] };
  private wings: WingState[] = [];
  private time = 0;
  private grounds: Ground[] = [];
  private walls!: ReturnType<typeof buildWalls>;
  private used: { dispose: () => void }[] = [];
  private slatBays: { bay: number; row: number }[] = [];

  get level(): number { return this.floor.level; }
  private constructor(private kit: Kit, private floor: FloorPlacements) {
    this.group.position.y = floor.z;
  }

  static async load(kit: Kit, floor: FloorPlacements): Promise<NearFloor> {
    const light = (kind: string) => {
      const url = LIGHT[`./assets/floor-${String(floor.level).padStart(2, '0')}-${kind}.webp`];
      if (!url) throw new Error(`No light picture for level ${floor.level}.`);
      return picture(url, 'light');
    };
    const [sky, lamps] = await Promise.all([light('sky'), light('lamps')]);
    const self = new NearFloor(kit, floor);
    const ground = layGround(kit, floor, { light: { sky, lamps }, stripes: 1.6, shade: 0.5, fine: 0.05 }, self.group), walls = buildWalls(kit, floor, self.group);
    self.grounds = ground.grounds;
    self.walls = walls;
    self.used.push(sky, lamps, ground, walls);
    self.furnish();
    self.wings = self.grounds.map((g) => ({ index: g.wing, celsius: 23, hot: 0, shade: 0 }));
    self.crowd = self.people();
    self.slats = self.blinds();
    return self;
  }

  /** Frees what belongs to this floor only. */
  dispose(): void {
    this.used.forEach((x) => x.dispose());
    this.group.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); });
    this.group.removeFromParent();
  }

  private furnish(): void {
    const { desks, chairs, lamps, tables, plants } = this.floor;
    const places = desks.map((d) => at(d));
    for (const name of ['Desk', 'Desk_Divider', 'Screen', 'Screen_Picture', 'Keyboard']) this.kit.put(name, places, this.group);
    this.kit.put('Things_A', places.filter((_, i) => hash(desks[i]?.id ?? '', 8) < 0.45), this.group);
    this.kit.put('Things_B', places.filter((_, i) => hash(desks[i]?.id ?? '', 8) > 0.7), this.group);
    this.kit.put('Chair', [...chairs, ...tables.flatMap((t) => t.chairs)].map((c) => at(c)), this.group);
    this.kit.put('Lamp', lamps.map((l) => at(l)), this.group, false);
    this.kit.put('Lamp_Light', lamps.map((l) => at(l)), this.group, false);
    this.kit.put('Table', tables.map((t) => at(t).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).multiply(new THREE.Matrix4().makeScale(t.length, 1, 1))), this.group);
    this.kit.put('Plant', plants.map((p) => at(p)), this.group);
  }

  private people(): Crowd {
    const people = DESKS.flatMap((id): Person[] => {
      const d = this.floor.desks.find((x) => x.id === id);
      if (!d) return [];
      const look = lookOfPerson(id), wing = WINGS.findIndex((w) => w.floor === this.floor.level && w.wing === d.wing);
      return [{ look, desk: id, wing, heat: 0, seat: at(d).multiply(new THREE.Matrix4().makeTranslation(0, 0, SEAT)).multiply(new THREE.Matrix4().makeScale(look.size, look.size, look.size)) }];
    });
    const n = people.length, all = new Map<string, THREE.InstancedMesh>();
    const add = (key: string, name: string, mirrored = false, count = n, shadow = false) => {
      const [mesh] = this.kit.put(name, Array.from({ length: count }, () => new THREE.Matrix4()), this.group, shadow);
      if (!mesh) throw new Error(`${name} is empty.`);
      if (mirrored) this.used.push((mesh.geometry = mirror(mesh.geometry)));
      all.set(key, mesh);
    };
    for (const name of ['Person_Shirt', 'Person_Trousers', 'Person_Shoes', 'Person_Head']) add(name, name, false, n, true);
    add('Fan', 'Fan');
    const cuts: Cut[] = ['Short', 'Long', 'Bun'];
    for (const cut of cuts) add(`Person_Hair_${cut}`, `Person_Hair_${cut}`, false, people.filter((p) => p.look.cut === cut).length);
    const hair = people.map((p, i) => people.slice(0, i).filter((q) => q.look.cut === p.look.cut).length);
    for (const name of ['Person_Arm', 'Person_Hand']) {
      add(`${name}_R`, name);
      add(`${name}_L`, name, true);
    }
    const colour = new THREE.Color();
    people.forEach((p, i) => all.get(`Person_Hair_${p.look.cut}`)?.setColorAt(hair[i] ?? 0, colour.set(p.look.hair)));
    const crowd = { parts: all, people, hair };
    this.move(crowd, true);
    return crowd;
  }

  private m = { body: new THREE.Matrix4(), a: new THREE.Matrix4(), b: new THREE.Matrix4(), e: new THREE.Euler() };
  /** Puts every part of every person where it belongs now. */
  private move({ parts, people, hair }: Crowd, still: boolean): void {
    const { body, a, b, e } = this.m, nowhere = new THREE.Matrix4().makeScale(0, 0, 0), colour = new THREE.Color();
    const set = (key: string, i: number, m: THREE.Matrix4) => parts.get(key)?.setMatrixAt(i, m);
    people.forEach((p, i) => {
      const pose = poseOf(p.look, this.time, p.heat, still);
      set('Person_Trousers', i, p.seat);
      set('Person_Shoes', i, p.seat);
      // The upper body leans about the hips (0.6 m up).
      body.copy(p.seat).multiply(a.makeTranslation(0, 0.6, 0)).multiply(b.makeRotationX(pose.lean)).multiply(a.makeTranslation(0, -0.6, 0));
      set('Person_Shirt', i, body);
      b.copy(body).multiply(a.makeTranslation(NECK)).multiply(a.makeRotationFromEuler(e.set(pose.nod, pose.turn, 0, 'YXZ')));
      set('Person_Head', i, b);
      set(`Person_Hair_${p.look.cut}`, hair[i] ?? 0, b);
      b.copy(body).multiply(a.makeTranslation(SHOULDER)).multiply(a.makeRotationFromEuler(e.set(pose.right.raise, pose.right.inside, 0, 'YXZ')));
      set('Person_Arm_R', i, b);
      set('Person_Hand_R', i, b);
      set('Fan', i, pose.fan ? b : nowhere);
      b.copy(body).multiply(a.makeTranslation(-SHOULDER.x, SHOULDER.y, SHOULDER.z)).multiply(a.makeRotationFromEuler(e.set(pose.left.raise, -pose.left.inside, 0, 'YXZ')));
      set('Person_Arm_L', i, b);
      set('Person_Hand_L', i, b);
      colour.set(p.look.shirt).lerp(RED, 0.3 * p.heat);
      for (const key of ['Person_Shirt', 'Person_Arm_R', 'Person_Arm_L']) parts.get(key)?.setColorAt(i, colour);
      colour.set(p.look.skin).lerp(FLUSH, 0.72 * p.heat);
      for (const key of ['Person_Head', 'Person_Hand_R', 'Person_Hand_L']) parts.get(key)?.setColorAt(i, colour);
    });
    for (const mesh of parts.values()) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private blinds(): NearFloor['slats'] {
    const { windows } = this.floor;
    windows.forEach((_, bay) => { for (let row = 0; row < SLATS; row++) this.slatBays.push({ bay, row }); });
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.012, 0.1), this.kit.lit(new THREE.MeshStandardMaterial({ color: BLIND, roughness: 0.45, metalness: 0.15 }), 0.1), this.slatBays.length);
    this.used.push(mesh.geometry, mesh.material);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return { mesh, wings: windows.map((w) => WINGS.findIndex((x) => x.floor === this.floor.level && x.wing === w.wing)), shown: [] };
  }

  /** Slats hang evenly over the window when the blind is down, and lie close together under its head when it is up. */
  private hang(): void {
    const { windows } = this.floor, m = new THREE.Matrix4(), tilt = new THREE.Matrix4();
    const open = windows.map((w) => this.walls.facades.find((f) => f.out.dot(toThree(Math.sin(w.angle), Math.cos(w.angle), 0)) > 0.999)?.seen !== false);
    const shade = windows.map((_, i) => (open[i] ? (this.wings.find((w) => w.index === this.slats.wings[i])?.shade ?? 0) : -1));
    if (shade.every((s, i) => s === this.slats.shown[i])) return;
    this.slats.shown = shade;
    this.slatBays.forEach(({ bay, row }, i) => {
      const w = windows[bay], s = shade[bay] ?? 0;
      if (!w || s < 0) { this.slats.mesh.setMatrixAt(i, m.makeScale(0, 0, 0)); return; }
      const step = 0.016 + (((HEAD - SILL) / SLATS) - 0.016) * s, into = 0.03 - WALL_OUT / 2;
      m.copy(at({ x: w.x - Math.sin(w.angle) * into, y: w.y - Math.cos(w.angle) * into, angle: w.angle }, HEAD - 0.02 - row * step));
      this.slats.mesh.setMatrixAt(i, m.multiply(tilt.makeRotationX(0.1 + 0.55 * s)).multiply(tilt.makeScale(w.width - 0.2, 1, 1)));
    });
    this.slats.mesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Lets `seconds` pass. `moving`: people move. `jump`: without gliding. `still`: poses without movement. Returns whether something still
   * glides.
   */
  update(moment: Moment, seconds: number, moving: boolean, jump: boolean, still: boolean): boolean {
    if (moving) this.time += seconds;
    let gliding = false;
    const to = (from: number, goal: number, speed: number) => {
      if (Math.abs(goal - from) < 0.01) return goal;
      gliding = true;
      return jump ? goal : from + (goal - from) * Math.min(1, seconds * speed);
    };
    followMoment(this.wings, moment, to);
    // One just after the other.
    for (const p of this.crowd.people) p.heat = to(p.heat, isTooHot(moment.rooms[p.wing] ?? 0) ? 1 : 0, 8 + 8 * ((p.look.phase * 7) % 1));
    if (moving || gliding) this.move(this.crowd, still);
    return gliding;
  }

  /** Before a picture. `camera`: the way from the building to the camera. */
  prepare(camera: THREE.Vector3): void {
    this.walls.turn(camera);
    this.hang();
    paint(this.grounds, this.wings);
  }
}

/** A left arm out of the right one: mirrored, with its triangles turned round so that they still face outwards. */
function mirror(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geometry.clone();
  for (const name of ['position', 'normal']) {
    const a = g.getAttribute(name);
    for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i));
  }
  const index = g.index;
  if (index) for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  return g;
}
