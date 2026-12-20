/**
 * An office floor as one sees it in the whole building: the same rooms, desks and people as in NearFloor.ts, with a tenth of the triangles and without
 * small movements. Furniture exists once for both halves; people and blinds exist for each half.
 */
import * as THREE from 'three';
import { buildWalls, type Ground, HEAD, layGround, SILL, WALL_OUT } from './ground';
import { at, FLUSH, type Kit, RED, warmth } from './kit';
import { DESKS, isTooHot, type Moment, WINGS } from './model';
import { lookOfPerson } from './people';
import { type FloorPlacements, SEAT } from './placements';
import { toThree } from './shapes';
import type { Side } from './story';

const SIDES = ['left', 'right'] as const;

interface FarHalf {
  group: THREE.Group;
  shirts: THREE.InstancedMesh[];
  heads: THREE.InstancedMesh[];
  blinds: THREE.InstancedMesh;
  /** Per window: how far its blind is down, as it hangs now. */
  hung: number[];
  wings: { index: number; warm: number; hot: number; shade: number }[];
}

export class FarFloor {
  readonly group = new THREE.Group();
  readonly level: number;
  private grounds: Ground[];
  private walls: ReturnType<typeof buildWalls>;
  private halves: Record<Side, FarHalf>;
  private people: { wing: number; shirt: THREE.Color; skin: THREE.Color }[];
  private bayWing: number[];

  constructor(kit: Kit, private floor: FloorPlacements) {
    this.level = floor.level;
    this.group.position.y = floor.z;
    this.grounds = layGround(kit, floor, { stripes: 5, dims: 0.28, pale: 0.5, fine: 0.2 }, this.group).grounds;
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
    const blind = new THREE.BoxGeometry(1, 1, 0.05).translate(0, -0.5, 0), cloth = kit.lit(new THREE.MeshStandardMaterial({ color: '#5f86b5', roughness: 0.6 }), 0.1);
    const half = (): FarHalf => {
      const group = new THREE.Group();
      this.group.add(group);
      const shirts = kit.put('Far_Shirt', seats, group, false), heads = kit.put('Far_Head', seats, group, false), colour = new THREE.Color();
      kit.put('Far_Trousers', seats, group, false);
      for (const hair of kit.put('Far_Hair', seats, group, false)) seated.forEach((d, i) => hair.setColorAt(i, colour.set(lookOfPerson(d.id).hair)));
      const blinds = new THREE.InstancedMesh(blind, cloth, floor.windows.length);
      blinds.frustumCulled = false;
      group.add(blinds);
      return { group, shirts, heads, blinds, hung: [], wings: this.grounds.map((g) => ({ index: g.wing, warm: 0, hot: 0, shade: 0 })) };
    };
    this.halves = { left: half(), right: half() };
  }

  /** The surfaces one can click on. */
  get tops(): THREE.Mesh[] { return this.grounds.map((g) => g.top); }
  /** The people of a half, part by part, for counting them. */
  peopleOf(side: Side): THREE.InstancedMesh[] { return this.halves[side].group.children.filter((o): o is THREE.InstancedMesh => (o as THREE.InstancedMesh).isInstancedMesh && o !== this.halves[side].blinds); }
  wingOfPerson(i: number): number { return this.people[i]?.wing ?? -1; }

  /** Colours of the people for a new step of the calculation: what is red is exactly what is counted. */
  dress(side: Side, m: Moment): void {
    const { shirts, heads } = this.halves[side], c = new THREE.Color();
    this.people.forEach(({ wing, shirt, skin }, i) => {
      const hot = isTooHot(m.rooms[wing] ?? 0);
      for (const s of shirts) s.setColorAt(i, hot ? c.copy(shirt).lerp(RED, 0.8) : c.copy(shirt));
      for (const h of heads) h.setColorAt(i, hot ? c.copy(skin).lerp(FLUSH, 0.8) : c.copy(skin));
    });
    for (const x of [...shirts, ...heads]) if (x.instanceColor) x.instanceColor.needsUpdate = true;
  }

  /** Lets `seconds` pass. Returns whether something still glides. */
  update(moments: Record<Side, Moment | null>, seconds: number, jump: boolean): boolean {
    let gliding = false;
    const to = (from: number, goal: number, speed: number) => {
      if (Math.abs(goal - from) < 0.004) return goal;
      gliding = true;
      return jump ? goal : from + (goal - from) * Math.min(1, seconds * speed);
    };
    for (const side of SIDES) {
      const m = moments[side];
      if (!m) continue;
      for (const w of this.halves[side].wings) {
        const t = m.rooms[w.index] ?? 0;
        w.warm = to(w.warm, warmth(t), 2.4);
        w.hot = isTooHot(t) ? 1 : 0; // at once, with the counter
        w.shade = to(w.shade, m.blinds[w.index] ? 1 : 0, 2.4);
      }
    }
    return gliding;
  }

  private hang(side: Side): void {
    const { blinds, hung, wings } = this.halves[side], m = new THREE.Matrix4();
    const down = this.floor.windows.map((w, i) => {
      const facade = this.walls.facades.find((f) => f.out.dot(toThree(Math.sin(w.angle), Math.cos(w.angle), 0)) > 0.999);
      return facade?.seen ? (wings.find((x) => x.index === this.bayWing[i])?.shade ?? 0) : -1;
    });
    if (down.every((d, i) => d === hung[i])) return;
    this.halves[side].hung = down;
    this.floor.windows.forEach((w, i) => {
      const d = down[i] ?? 0, into = -WALL_OUT / 2;
      if (d < 0) blinds.setMatrixAt(i, m.makeScale(0, 0, 0));
      else blinds.setMatrixAt(i, m.copy(at({ x: w.x - Math.sin(w.angle) * into, y: w.y - Math.cos(w.angle) * into, angle: w.angle }, HEAD)).multiply(new THREE.Matrix4().makeScale(w.width - 0.18, 0.12 + (HEAD - SILL - 0.12) * d, 1)));
    });
    blinds.instanceMatrix.needsUpdate = true;
  }

  /** Before a half is drawn. `camera`: the way from the building to the camera. */
  prepare(side: Side, camera: THREE.Vector3): void {
    this.walls.turn(camera);
    for (const s of SIDES) this.halves[s].group.visible = s === side;
    this.hang(side);
    for (const g of this.grounds) {
      const w = this.halves[side].wings.find((x) => x.index === g.wing);
      g.warm.value = w?.warm ?? 0;
      g.hot.value = w?.hot ?? 0;
    }
  }
}
