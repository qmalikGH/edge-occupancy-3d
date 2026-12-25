/** One floor of the open building: the same rooms, desks and walls as in cooling.html, but the ground shows only whether the light is on. */
import * as THREE from 'three';
import { buildWalls, type Ground, layGround } from '../scene/ground';
import { at, type Kit } from '../scene/kit';
import type { FloorPlacements } from '../scene/placements';
import { toThree } from '../scene/shapes';
import { ATRIUM, canteen, ENTRANCE } from './plan';

/** Furniture is pale, so that one sees at once where somebody is. */
const PALE = { Fabric: '#cdd2da', Dark: '#aeb5c0', Steel: '#c3c8d0', White: '#fbfaf8', Oak: '#e4dccf', Screen: '#9aa5b5' };
const WINGS = ['W', 'S', 'E'] as const;
const DARK = new THREE.Color('#c3c9d2'), LIT = new THREE.Color('#f4f1ea'), DARK_NIGHT = new THREE.Color('#39445a'), LIT_NIGHT = new THREE.Color('#ffe6b8');

export class FloorView {
  readonly group = new THREE.Group();
  readonly level: number;
  /** How far the light is on, 0 … 1, per wing (W, S, E): glides. */
  readonly light: [number, number, number] = [0, 0, 0];
  /** °C per wing (W, S, E): from 25.5 on its ground turns orange, then red; below 19.5 blue. */
  readonly warm: [number, number, number] = [22, 22, 22];
  /** Nobody may be here. */
  closed = false;
  /** The pointer is over it. */
  hover = false;
  private heat = new THREE.Color();
  private kit: Kit;
  private grounds: { tint: { value: THREE.Color }; wing: number; top: THREE.Mesh }[] = [];
  private walls: ReturnType<typeof buildWalls>;

  constructor(shared: Kit, readonly plan: FloorPlacements) {
    this.level = plan.level;
    const kit = (this.kit = shared.sibling(PALE));
    if (plan.level >= 2) {
      const laid: Ground[] = layGround(kit, plan, { stripes: 3.4, shade: 0.8, fine: 0.2 }, this.group).grounds;
      laid.forEach((g, i) => this.grounds.push({ tint: g.tint, wing: WINGS.indexOf(plan.outlines[i]?.wing ?? 'W'), top: g.top }));
    } else {
      for (const o of plan.outlines) this.lay(o.outline, WINGS.indexOf(o.wing));
      if (plan.level === 0) this.lay(ATRIUM, 1);
    }
    this.walls = buildWalls(kit, plan, this.group);
    kit.put('Far_Desk', plan.desks.map((d) => at(d)), this.group, false);
    kit.put('Far_Chair', [...plan.chairs, ...plan.tables.flatMap((t) => t.chairs)].map((c) => at(c)), this.group, false);
    kit.put('Lamp_Light', plan.lamps.map((l) => at(l)), this.group, false);
    const table = (t: { x: number; y: number; angle: number; length: number }) => at(t).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).multiply(new THREE.Matrix4().makeScale(t.length, 1, 1));
    kit.put('Table', plan.tables.map(table), this.group, false);
    kit.put('Plant', plan.plants.map((p) => at(p)), this.group, false);
    if (plan.level === 0) this.groundFloor(kit);
  }

  private lay(outline: readonly [number, number][], wing: number): void {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), tint = { value: new THREE.Color() };
    const mat = new THREE.MeshBasicMaterial();
    mat.color = tint.value;
    const top = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), mat);
    top.userData.level = this.level;
    const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.34, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.35, 0), this.kit.slab);
    this.group.add(top, slab);
    this.grounds.push({ tint, wing, top });
  }

  /** Canteen in the atrium, a counter, the reception and the canopy over the entrance. */
  private groundFloor(kit: Kit): void {
    const c = canteen(), one = new THREE.Matrix4().makeScale(1.7, 1, 0.82);
    kit.put('Table', c.tables.map((t) => new THREE.Matrix4().setPosition(toThree(t.x, t.y, 0)).multiply(one)), this.group, false);
    kit.put('Far_Chair', c.tables.flatMap((t) => t.chairs).map((s) => at(s)), this.group, false);
    kit.put('Plant', [[-13, 1.5], [-12.6, -2.6], [-9.6, -8], [-7.2, -12], [20.8, 3.6], [-24.4, 1.6], [-19.8, 1.6]].map(([x = 0, y = 0], i) => at({ x, y, angle: i }).multiply(new THREE.Matrix4().makeScale(1.7, 1.7, 1.7))), this.group, false);
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.copy(toThree(x, y, z + h / 2));
      this.group.add(m);
    };
    const white = kit.lit(new THREE.MeshStandardMaterial({ color: '#e9e6df', roughness: 0.8 })), oak = kit.lit(new THREE.MeshStandardMaterial({ color: '#dcc6a4', roughness: 0.6 })), dark = new THREE.MeshStandardMaterial({ color: '#2b3038', roughness: 0.6 });
    const { from, to } = c.bar, w = to[0] - from[0], x = (from[0] + to[0]) / 2;
    box(x, from[1], 0, w, 0.98, 0.8, white);
    box(x, from[1], 0.98, w + 0.2, 0.06, 1, oak);
    box(ENTRANCE.inside.x - 5.5, ENTRANCE.inside.y + 4.5, 0, 4.2, 1.02, 0.7, white);
    box(ENTRANCE.inside.x - 5.5, ENTRANCE.inside.y + 4.5, 1.02, 4.4, 0.06, 0.9, oak);
    box(ENTRANCE.inside.x, -37.8, 3.1, 9, 0.28, 3.2, dark);
    for (const s of [-4.2, 4.2]) box(ENTRANCE.inside.x + s, -39.1, 0, 0.16, 3.1, 0.16, dark);
  }

  /** The surfaces one can click on. */
  get tops(): THREE.Mesh[] { return this.grounds.map((g) => g.top); }

  /** `night`: 0 by day … 1. `towards`: from the building to the camera. */
  prepare(night: number, towards: THREE.Vector3): void {
    const dark = DARK.clone().lerp(DARK_NIGHT, night), lit = LIT.clone().lerp(LIT_NIGHT, night);
    let most = 0;
    for (const g of this.grounds) {
      const l = this.light[g.wing] ?? 0;
      most = Math.max(most, l);
      g.tint.value.copy(dark).lerp(lit, l);
      const amount = feels(this.warm[g.wing] ?? 22, this.heat);
      if (amount) g.tint.value.lerp(this.heat, amount * (1 - 0.35 * night));
      if (this.closed) g.tint.value.lerp(CLOSED, 0.8);
      if (this.hover) g.tint.value.lerp(HOVER, 0.28);
    }
    this.kit.setLamps(most);
    this.kit.lamp.value = most * (0.25 + 3.6 * night);
    this.walls.turn(towards);
  }
}
const WARM = new THREE.Color('#ffb45e'), HOT = new THREE.Color('#e5432a'), COOL = new THREE.Color('#bfe0fb'), ICE = new THREE.Color('#7db4ef'), CLOSED = new THREE.Color('#8d95a1');
/** Colour of a temperature, and how much of it one sees: nothing while it is pleasant. */
export function feels(c: number, into: THREE.Color): number {
  const clamp = THREE.MathUtils.clamp;
  if (c > 25.3) { into.copy(WARM).lerp(HOT, clamp((c - 27) / 3, 0, 1)); return clamp((c - 25.3) / 1.9, 0, 0.92); }
  if (c < 19.8) { into.copy(COOL).lerp(ICE, clamp((17.5 - c) / 8, 0, 1)); return clamp((19.8 - c) / 1.8, 0, 0.92); }
  return 0;
}
const HOVER = new THREE.Color('#8fb6ff');
