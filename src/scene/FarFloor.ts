/**
 * An office floor as one sees it in the whole building: the same rooms, desks and people as in NearFloor.ts, with a tenth of the triangles and without
 * small movements.
 */
import * as THREE from 'three';
import { buildWalls, type Ground, HEAD, layGround, SILL, WALL_OUT } from './ground';
import { at, BLIND, FLUSH, type Kit, RED } from './kit';
import { DESKS, isTooHot, type Moment, WINGS } from './model';
import { lookOfPerson } from './people';
import { type FloorPlacements, SEAT } from './placements';
import { rampAt } from './ramp';
import { toThree } from './shapes';

export interface WingState { index: number; /** °C as shown: glides. */ celsius: number; hot: number; shade: number }

/** Where the colour of a floor glides to: it never shows the other side of 26° than the count does. */
const sameSide = (celsius: number, target: number) => (isTooHot(target) ? Math.max(celsius, 26.001) : Math.min(celsius, 26));

/** One step of a floor's wings towards a moment of the calculation. `to` glides. */
export function followMoment(wings: WingState[], m: Moment, to: (from: number, goal: number, speed: number) => number): void {
  for (const w of wings) {
    const t = m.rooms[w.index] ?? 0;
    w.celsius = sameSide(to(w.celsius, t, 7), t);
    w.hot = isTooHot(t) ? 1 : 0; // at once, with the counter
    w.shade = to(w.shade, m.blinds[w.index] ? 1 : 0, 6);
  }
}

export function paint(grounds: Ground[], wings: WingState[]): void {
  for (const g of grounds) {
    const w = wings.find((x) => x.index === g.wing);
    if (!w) continue;
    const [r, gr, b] = rampAt(w.celsius);
    g.tint.value.setRGB(r, gr, b, THREE.SRGBColorSpace);
    g.hot.value = w.hot;
  }
}

export class FarFloor {
  readonly group = new THREE.Group();
  readonly level: number;
  private grounds: Ground[];
  private walls: ReturnType<typeof buildWalls>;
  private shirts: THREE.InstancedMesh[];
  private heads: THREE.InstancedMesh[];
  private blinds: THREE.InstancedMesh;
  /** Per window: how far its blind is down, as it hangs now. */
  private hung: number[] = [];
  private wings: WingState[];
  private people: { wing: number; shirt: THREE.Color; skin: THREE.Color }[];
  private bayWing: number[];

  constructor(kit: Kit, private floor: FloorPlacements) {
    this.level = floor.level;
    this.group.position.y = floor.z;
    this.grounds = layGround(kit, floor, { stripes: 3.4, shade: 0.86, fine: 0.2 }, this.group).grounds;
    this.walls = buildWalls(kit, floor, this.group);
    kit.put('Far_Desk', floor.desks.map((d) => at(d)), this.group);
    kit.put('Far_Chair', floor.chairs.map((c) => at(c)), this.group);
    kit.put('Lamp_Light', floor.lamps.map((l) => at(l)), this.group, false);
    kit.put('Table', floor.tables.map((t) => at(t).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).multiply(new THREE.Matrix4().makeScale(t.length, 1, 1))), this.group);

    const wingIndex = (wing: string) => WINGS.findIndex((w) => w.floor === floor.level && w.wing === wing);
    this.bayWing = floor.windows.map((w) => wingIndex(w.wing));
    const seated = floor.desks.filter((d) => DESKS.includes(d.id));
    this.people = seated.map((d) => {
      const look = lookOfPerson(d.id);
      return { wing: wingIndex(d.wing), shirt: new THREE.Color(look.shirt), skin: new THREE.Color(look.skin) };
    });
    const seats = seated.map((d) => at(d).multiply(new THREE.Matrix4().makeTranslation(0, 0, SEAT)));
    this.shirts = kit.put('Far_Shirt', seats, this.group, false);
    this.heads = kit.put('Far_Head', seats, this.group, false);
    kit.put('Far_Trousers', seats, this.group, false);
    const colour = new THREE.Color();
    for (const hair of kit.put('Far_Hair', seats, this.group, false)) seated.forEach((d, i) => hair.setColorAt(i, colour.set(lookOfPerson(d.id).hair)));
    const blind = new THREE.BoxGeometry(1, 1, 0.05).translate(0, -0.5, 0), cloth = kit.lit(new THREE.MeshStandardMaterial({ color: BLIND, roughness: 0.6 }), 0.1);
    this.blinds = new THREE.InstancedMesh(blind, cloth, floor.windows.length);
    this.blinds.frustumCulled = false;
    this.group.add(this.blinds);
    this.wings = this.grounds.map((g) => ({ index: g.wing, celsius: 23, hot: 0, shade: 0 }));
  }

  /** The surfaces one can click on. */
  get tops(): THREE.Mesh[] { return this.grounds.map((g) => g.top); }

  /** Colours of the people for a new step of the calculation: what is red is exactly what is counted. */
  dress(m: Moment): void {
    const c = new THREE.Color();
    this.people.forEach(({ wing, shirt, skin }, i) => {
      const hot = isTooHot(m.rooms[wing] ?? 0);
      for (const s of this.shirts) s.setColorAt(i, hot ? c.copy(shirt).lerp(RED, 0.8) : c.copy(shirt));
      for (const h of this.heads) h.setColorAt(i, hot ? c.copy(skin).lerp(FLUSH, 0.8) : c.copy(skin));
    });
    for (const x of [...this.shirts, ...this.heads]) if (x.instanceColor) x.instanceColor.needsUpdate = true;
  }

  /** Lets `seconds` pass. Returns whether something still glides. */
  update(moment: Moment, seconds: number, jump: boolean): boolean {
    let gliding = false;
    followMoment(this.wings, moment, (from, goal, speed) => {
      if (Math.abs(goal - from) < 0.01) return goal;
      gliding = true;
      return jump ? goal : from + (goal - from) * Math.min(1, seconds * speed);
    });
    return gliding;
  }

  private hang(): void {
    const m = new THREE.Matrix4();
    const down = this.floor.windows.map((w, i) => {
      const facade = this.walls.facades.find((f) => f.out.dot(toThree(Math.sin(w.angle), Math.cos(w.angle), 0)) > 0.999);
      return facade?.seen ? (this.wings.find((x) => x.index === this.bayWing[i])?.shade ?? 0) : -1;
    });
    if (down.every((d, i) => d === this.hung[i])) return;
    this.hung = down;
    this.floor.windows.forEach((w, i) => {
      const d = down[i] ?? 0, into = -WALL_OUT / 2;
      if (d < 0) this.blinds.setMatrixAt(i, m.makeScale(0, 0, 0));
      else this.blinds.setMatrixAt(i, m.copy(at({ x: w.x - Math.sin(w.angle) * into, y: w.y - Math.cos(w.angle) * into, angle: w.angle }, HEAD)).multiply(new THREE.Matrix4().makeScale(w.width - 0.18, 0.12 + (HEAD - SILL - 0.12) * d, 1)));
    });
    this.blinds.instanceMatrix.needsUpdate = true;
  }

  /** Before a picture. `camera`: the way from the building to the camera. */
  prepare(camera: THREE.Vector3): void {
    this.walls.turn(camera);
    this.hang();
    paint(this.grounds, this.wings);
  }
}
