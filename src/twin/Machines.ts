/**
 * The machines of the twin: cooling units on the roof, two pumps and the boiler beside the building, the pipes between them and the floors, and six lifts. They are drawn
 * larger than they are where one could not see them otherwise (units, pumps). The pump one looks into is a model of its own (assets/pump.glb,
 * designed for this project, 27 parts); from far away a simple one stands there.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TWIN } from '../../tools/assumptions.ts';
import type { Kit } from '../scene/kit';
import { toThree } from '../scene/shapes';
import pumpUrl from './assets/pump.glb?url';
import type { MachineThing } from './format';
import type { Core } from './plan';

export const UNITS = TWIN.climate.units;
/** Where things stand, in the model's frame (x east, y north). */
const ROOF = { x: 30.2, y: 5.5, pitch: 6.7, size: 1.55, over: 12 };
export const YARD = { x: 53.5, y: -37.5, w: 21, d: 38, boiler: [53, -50] as [number, number], pumps: [[53.5, -24.5], [53.5, -34.5]] as [number, number][], size: 0.0098, axis: 1.14 };
const COLD = new THREE.Color('#0aa5bd'), TEPID = new THREE.Color('#d08a4e'), DRY = new THREE.Color('#a9b3bb'), BACK = new THREE.Color('#b7a79c'), WARM = new THREE.Color('#ee8a2a');
const RED = new THREE.Color('#d7261e'), STEEL = new THREE.Color('#c3c9ce');
/** Parts of the pump that are cut open, and parts that turn. */
const SHELL = /^(casing|lantern|guard|housing|cowl|terminal|stator|cover_bolts|motor_bolts)/, TURNS = /^(shaft|impeller|coupling|rotor|fan)$/;

export interface MachineState {
  units: boolean[];
  pumps: { runs: boolean; broken: boolean }[];
  lifts: { level: number; people: number; moves: number; runs: boolean; doors: number }[];
  /** `load`: share of all its warmth that is wanted now, `gives`: share it can still give. */
  boiler: { runs: boolean; broken: boolean; gives: number; load: number };
  /** Share of the water every floor gets, and W/m² of warmth. */
  water: number[]; heat: number[];
}

/** Pipes: straight pieces with marks that move with the water. */
class Pipes {
  readonly mesh: THREE.InstancedMesh;
  private info: THREE.InstancedBufferAttribute;
  private n = 0;
  private a = new THREE.Vector3(); private q = new THREE.Quaternion(); private m = new THREE.Matrix4(); private up = new THREE.Vector3(0, 1, 0); private s = new THREE.Vector3();
  constructor(max: number) {
    const g = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, 0.5, 0);
    g.setAttribute('iInfo', (this.info = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3)));
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.1 });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 iInfo; varying vec3 vPipe;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPipe = vec3(position.y * iInfo.x, iInfo.y, iInfo.z);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPipe;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float k = fract((vPipe.x - vPipe.y) / 4.2);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 1.0, 1.0), vPipe.z * 0.85 * smoothstep(0.0, 0.1, k) * (1.0 - smoothstep(0.3, 0.42, k)));`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.22;');
    };
    this.mesh = new THREE.InstancedMesh(g, mat, max);
    this.mesh.setColorAt(0, COLD);
    this.mesh.frustumCulled = false;
  }
  begin(): void { this.n = 0; }
  /** `went`: metres the water has gone so far; `flows` 0 … 1: how clearly one sees the marks. */
  line(points: readonly THREE.Vector3[], radius: number, colour: THREE.Color, went: number, flows: number): void {
    let far = 0;
    for (let i = 0; i + 1 < points.length; i++) {
      const p = points[i] as THREE.Vector3, d = this.a.subVectors(points[i + 1] as THREE.Vector3, p), l = d.length();
      if (l < 0.01) continue;
      this.m.compose(p, this.q.setFromUnitVectors(this.up, d.multiplyScalar(1 / l)), this.s.set(radius, l, radius));
      this.mesh.setMatrixAt(this.n, this.m);
      this.mesh.setColorAt(this.n, colour);
      this.info.setXYZ(this.n, l, went - far, flows);
      far += l;
      this.n++;
    }
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = this.info.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y + h / 2, z); return b; };
const tube = (r: number, h: number, m: THREE.Material, y = 0) => { const b = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), m); b.position.y = y + h / 2; return b; };

export class Machines {
  readonly group = new THREE.Group();
  /** What one can click on, with what it is in `userData.pick`. */
  readonly picks: THREE.Mesh[] = [];
  private pipes = new Pipes(200);
  private deck!: THREE.Mesh;
  private roof = new THREE.Group(); private yard = new THREE.Group();
  private cases!: THREE.InstancedMesh; private fans: THREE.InstancedMesh[] = []; private inside: THREE.Group[] = []; private unitCase: THREE.InstancedMesh[] = [];
  private simple: { group: THREE.Group; wheel: THREE.Object3D; body: THREE.MeshStandardMaterial; lamp: THREE.MeshBasicMaterial }[] = [];
  /** The two pumps with all their parts, once loaded. */
  private detail: { group: THREE.Group; wheel: THREE.Group; bearing: THREE.MeshStandardMaterial; knife: THREE.Plane; cut: number }[] = [];
  private loading = false; private failed = false; private hidden = UNITS; private near = false;
  private turned = Array.from({ length: UNITS }, () => 0); private speed = Array.from({ length: UNITS }, () => 1);
  private wheel = [0, 0]; private spin = [1, 1]; private wear = [0, 0];
  private went = 0; private branch: number[] = [];
  private shafts: THREE.Mesh[] = []; private cabins: { mesh: THREE.InstancedMesh; door?: -1 | 1 }[] = []; private ghosts!: THREE.InstancedMesh;
  private works = new THREE.Group(); private weight!: THREE.Mesh; private ropes: THREE.Mesh[] = []; private pulleys: THREE.Mesh[] = []; private drive!: THREE.Group; private landings!: THREE.InstancedMesh; private rails: THREE.Mesh[] = [];
  private roll = 0; private last = 0;

  constructor(kit: Kit, private cores: readonly Core[], private levels: number, roofOutline: readonly [number, number][]) {
    this.addRoof(kit, roofOutline);
    this.addYard();
    this.addBoiler();
    this.addLifts();
    this.branch = Array.from({ length: levels }, () => 0);
    this.group.add(this.pipes.mesh, this.roof, this.yard, this.works);
  }

  private pick(thing: MachineThing, which: number, w: number, h: number, d: number, into: THREE.Object3D): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    m.userData = { pick: { thing, which }, noAO: true };
    this.picks.push(m);
    into.add(m);
    return m;
  }

  // ---- roof

  private unitAt(i: number): THREE.Vector3 { return toThree(ROOF.x, ROOF.y - i * ROOF.pitch, 0.4); }
  private addRoof(kit: Kit, outline: readonly [number, number][]): void {
    const slab = (this.deck = new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.4, bevelEnabled: false }).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#c9ced5', roughness: 0.9 })));
    this.roof.add(slab);
    const places = Array.from({ length: UNITS }, (_, i) => new THREE.Matrix4().compose(this.unitAt(i), new THREE.Quaternion(), new THREE.Vector3().setScalar(ROOF.size)));
    this.unitCase = kit.put('Cooler', places, this.roof, false);
    this.cases = this.unitCase.find((m) => (m.material as THREE.Material).name === 'Tint_Case') as THREE.InstancedMesh;
    this.fans = kit.put('Cooler_Fan', places, this.roof, false);
    const copper = new THREE.MeshStandardMaterial({ color: '#c9793f', roughness: 0.35, metalness: 0.5 }), dark = new THREE.MeshStandardMaterial({ color: '#39424f', roughness: 0.6 }), steel = new THREE.MeshStandardMaterial({ color: '#c3c9ce', roughness: 0.4, metalness: 0.3 });
    places.forEach((_, i) => {
      // What is in a unit, for when it is opened: coils the water runs through, a compressor, a tank.
      const g = new THREE.Group();
      for (const z of [-1.25, 1.25]) for (let k = 0; k < 7; k++) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 4.4, 10).rotateZ(Math.PI / 2), copper); p.position.set(0, 0.75 + k * 0.23, z); g.add(p); }
      for (const x of [-1.2, 0.2]) { const c = tube(0.42, 1.05, dark, 0.55); c.position.x = x; g.add(c); }
      const tank = tube(0.3, 1.3, steel, 0.55);
      tank.position.x = 1.4;
      g.add(tank, box(5.1, 0.12, 3.4, steel, 0, 0.42));
      g.position.copy(this.unitAt(i));
      g.scale.setScalar(ROOF.size);
      g.visible = false;
      this.inside.push(g);
      this.roof.add(g);
      const m = this.pick('unit', i, 8.6, 4.4, 5.8, this.roof);
      m.position.copy(this.unitAt(i));
    });
  }

  // ---- pumps

  private addYard(): void {
    const plate = new THREE.MeshStandardMaterial({ color: '#c9ced5', roughness: 0.9 });
    const floor = box(YARD.w, 0.5, YARD.d, plate);
    floor.position.copy(toThree(YARD.x, YARD.y, -0.28));
    this.yard.add(floor);
    YARD.pumps.forEach(([x, y], i) => {
      const group = new THREE.Group(), body = new THREE.MeshStandardMaterial({ color: '#4f7f9e', roughness: 0.55 }), dark = new THREE.MeshStandardMaterial({ color: '#39424f', roughness: 0.6 }), lamp = new THREE.MeshBasicMaterial();
      const snail = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 1.5, 32), dark);
      snail.position.y = YARD.axis;
      group.add(snail, tube(0.85, 0.9, dark, 1.8), tube(1.25, 2.6, body, 2.6), tube(1.32, 0.5, dark, 5.2));
      const wheel = new THREE.Group();
      for (const a of [0, Math.PI / 2]) { const b = box(2.3, 0.12, 0.3, plate, 0, 5.75); b.rotation.y = a; wheel.add(b); }
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), lamp);
      eye.position.set(0.55, 4.2, 1.15);
      group.add(wheel, eye);
      group.position.copy(toThree(x, y, 0.2));
      this.yard.add(group);
      this.simple.push({ group, wheel, body, lamp });
      this.pick('pump', i, 5.6, 6.6, 5.6, this.yard).position.copy(group.position);
    });
  }
  /** The model with all its parts, the first time somebody goes to a pump. */
  private async load(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    try {
      const root = (await new GLTFLoader().loadAsync(pumpUrl)).scene;
      this.detail = YARD.pumps.map(() => this.assemble(root.clone()));
    } catch (e) {
      console.error(e); // the simple ones stay
      this.failed = true;
    }
  }
  private assemble(root: THREE.Object3D): (typeof this.detail)[number] {
      // In front of this plane the pump is cut away.
      const group = new THREE.Group(), wheel = new THREE.Group(), knife = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
      let bearing = new THREE.MeshStandardMaterial();
      group.add(wheel);
      for (const o of [...root.children]) {
        const mesh = o as THREE.Mesh, m = (mesh.material as THREE.MeshStandardMaterial).clone(), shell = SHELL.test(o.name);
        mesh.material = m;
        if (shell) {
          m.clippingPlanes = [knife];
          // Where it is cut, one sees the back of the surface: shown as a flat, light cut.
          mesh.add(new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ color: m.color.clone().lerp(new THREE.Color('#ffffff'), 0.3), side: THREE.BackSide, clippingPlanes: [knife], polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 })));
        }
        if (o.name === 'bearing_low') bearing = m;
        (TURNS.test(o.name) ? wheel : group).add(mesh);
      }
      group.traverse((o) => { o.userData.noAO = true; });
      group.rotation.x = -Math.PI / 2; // designed with z up, in millimetres
      group.scale.setScalar(YARD.size);
      this.yard.add(group);
      return { group, wheel, bearing, knife, cut: 0 };
  }

  // ---- the boiler

  private boiler!: { group: THREE.Group; front: THREE.Mesh; window: THREE.MeshBasicMaterial; lamp: THREE.MeshBasicMaterial; flames: THREE.Mesh[]; inside: THREE.Group; puddle: THREE.Mesh; fire: number; tick: number };
  private addBoiler(): void {
    const mat = (color: string, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness }), red = mat('#a9563c', 0.55), dark = mat('#39424f'), steel = mat('#c3c9ce', 0.4, 0.3), copper = mat('#c9793f', 0.35, 0.5);
    const group = new THREE.Group(), inside = new THREE.Group(), W = 4.8, H = 5, D = 3.6;
    // A cabinet of five sides; the front comes off when one looks inside.
    group.add(box(W + 0.4, 0.4, D + 0.4, dark), box(W, 0.14, D, red, 0, 0.4), box(W, 0.14, D, red, 0, 0.4 + H), box(0.14, H, D, red, -W / 2 + 0.07, 0.4), box(0.14, H, D, red, W / 2 - 0.07, 0.4), box(W, H, 0.14, red, 0, 0.4, -D / 2 + 0.07));
    const front = box(W, H, 0.14, red, 0, 0.4, D / 2 - 0.07), window = new THREE.MeshBasicMaterial(), lamp = new THREE.MeshBasicMaterial(), round = (r: number, m: THREE.Material, z: number, x = 0, y = 0) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.12, 36).rotateX(Math.PI / 2), m); c.position.set(x, y, z); return c; };
    front.add(round(0.92, dark, 0.08, 0, -0.75), round(0.72, window, 0.13, 0, -0.75), round(0.2, lamp, 0.1, 1.7, 1.9));
    const plate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 0.06), dark);
    plate.position.set(-1.2, 1.85, 0.1);
    front.add(plate);
    const chimney = tube(0.42, 2.2, steel, 0.4 + H);
    chimney.position.set(-1.3, chimney.position.y, -0.8);
    group.add(front, chimney);
    // Inside: burners with their flames, the coil the water runs through, the tank above.
    const flames: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const x = -1.75 + i * 0.7, burner = tube(0.17, 0.45, dark, 0.6), flame = new THREE.Mesh(new THREE.ConeGeometry(0.26, 1.15, 14).translate(0, 0.57, 0), new THREE.MeshBasicMaterial({ color: '#ff9a2e' })), core = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.62, 12).translate(0, 0.32, 0.16), new THREE.MeshBasicMaterial({ color: '#fff0b0' }));
      burner.position.x = x;
      flame.position.set(x, 1.05, 0);
      flame.add(core);
      flames.push(flame);
      inside.add(burner, flame);
    }
    for (let k = 0; k < 4; k++) for (const z of [-0.5, 0.5]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4.1, 12).rotateZ(Math.PI / 2), copper); p.position.set(0, 2.45 + k * 0.38, z); inside.add(p); }
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 4, 28).rotateZ(Math.PI / 2), steel);
    tank.position.set(0, 4.5, 0);
    inside.add(tank);
    group.add(inside);
    group.position.copy(toThree(...YARD.boiler, 0.2));
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#4fa9d8', roughness: 0.1, transparent: true, opacity: 0.8 }));
    puddle.position.copy(toThree(YARD.boiler[0] + 0.8, YARD.boiler[1] - 2.4, 0.27));
    this.yard.add(group, puddle);
    this.pick('boiler', 0, 5.4, 7, 4.4, this.yard).position.copy(group.position);
    this.boiler = { group, front, window, lamp, flames, inside, puddle, fire: 0, tick: 0 };
  }
  private heatUp(s: MachineState['boiler'], dt: number, open: boolean, still: boolean): void {
    const b = this.boiler, on = s.runs && s.load > 0.004 ? 0.35 + 0.65 * Math.sqrt(Math.min(1, s.load)) * s.gives : 0;
    b.fire = still ? on : b.fire + (on - b.fire) * Math.min(1, dt * 3);
    b.tick += dt;
    b.flames.forEach((f, i) => { f.visible = b.fire > 0.03; const k = still ? 1 : 1 + 0.13 * Math.sin(b.tick * 13 + i * 2.1) + 0.07 * Math.sin(b.tick * 29 + i); f.scale.set(b.fire, Math.max(0.01, b.fire * k), b.fire); });
    b.window.color.set('#1c222b').lerp(new THREE.Color('#ff9a2e'), b.fire > 0.03 ? 0.45 + 0.5 * b.fire + (still ? 0 : 0.05 * Math.sin(b.tick * 11)) : 0);
    b.lamp.color.set(s.runs && !s.broken ? '#2fbf71' : '#d7261e');
    b.front.visible = !open;
    b.inside.visible = open;
    b.puddle.visible = s.broken;
    b.puddle.scale.setScalar(0.4 + 3.1 * Math.sqrt(1 - s.gives));
  }

  // ---- lifts

  private addLifts(): void {
    const n = this.cores.length * 2, glass = new THREE.MeshBasicMaterial({ color: '#7f93ad', transparent: true, opacity: 0.17, depthWrite: false, side: THREE.DoubleSide }), unit = new THREE.BoxGeometry(2.1, 1, 2.1).translate(0, 0.5, 0);
    for (let i = 0; i < n; i++) {
      const c = this.cores[i >> 1] as Core, shaft = new THREE.Mesh(unit, glass);
      shaft.rotation.y = -Math.atan2(c.out[0], c.out[1]);
      shaft.userData = { noAO: true, pick: { thing: 'lift', which: i } };
      shaft.renderOrder = 1;
      this.shafts.push(shaft);
      this.picks.push(shaft);
      this.group.add(shaft);
    }
    const frame = new THREE.MeshStandardMaterial({ color: '#1d2736', roughness: 0.5 }), lit = new THREE.MeshBasicMaterial({ color: '#fff3d2' }), pane = new THREE.MeshBasicMaterial({ color: '#fff0c4', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, door?: -1 | 1) => {
      const mesh = new THREE.InstancedMesh(g, m, n);
      mesh.frustumCulled = false;
      mesh.renderOrder = 12;
      this.cabins.push(door ? { mesh, door } : { mesh });
      this.group.add(mesh);
    };
    add(new THREE.BoxGeometry(2, 0.14, 2).translate(0, 0.02, 0), frame);
    add(new THREE.BoxGeometry(2, 0.2, 2).translate(0, 2.6, 0), frame);
    add(new THREE.BoxGeometry(1.7, 0.05, 1.7).translate(0, 2.47, 0), lit);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) add(new THREE.BoxGeometry(0.12, 2.5, 0.12).translate(x * 0.94, 1.27, z * 0.94), frame);
    add(new THREE.BoxGeometry(1.9, 2.4, 1.9).translate(0, 1.27, 0), pane);
    const leaf = new THREE.MeshStandardMaterial({ color: '#9fb2c6', roughness: 0.35, metalness: 0.4 });
    for (const s of [-1, 1] as const) add(new THREE.BoxGeometry(0.9, 2.3, 0.05).translate(s * 0.46, 1.2, -1.03), leaf, s);
    this.ghosts = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 3, 2.4).translate(0, 1.45, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthTest: false, depthWrite: false }), n);
    this.ghosts.setColorAt(0, new THREE.Color());
    this.ghosts.frustumCulled = false;
    this.ghosts.renderOrder = 11;
    this.ghosts.userData.noAO = true;
    this.group.add(this.ghosts);

    // What one sees of the lift one looks at: ropes, wheels, the counterweight, rails, the drive at the top, a landing on every floor.
    const steel = new THREE.MeshStandardMaterial({ color: '#8b94a1', roughness: 0.4, metalness: 0.4 }), iron = new THREE.MeshStandardMaterial({ color: '#4a525e', roughness: 0.7 }), blue = new THREE.MeshStandardMaterial({ color: '#4f7f9e', roughness: 0.5 });
    const long = (w: number, m: THREE.Material) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, 1, w).translate(0, 0.5, 0), m); this.works.add(b); return b; };
    this.ropes = [-0.16, 0, 0.16, -0.16, 0, 0.16].map(() => long(0.035, iron));
    this.rails = [-1, 1, -1, 1].map(() => long(0.09, steel));
    this.weight = new THREE.Mesh(new THREE.BoxGeometry(1.5, 3, 0.34).translate(0, 1.5, 0), iron);
    const wheel = () => { const g = new THREE.CylinderGeometry(0.42, 0.42, 0.42, 24).rotateZ(Math.PI / 2), w = new THREE.Mesh(g, steel); for (let i = 0; i < 4; i++) { const h = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.14, 0.14), iron); const a = (i * Math.PI) / 2; h.position.set(0, Math.cos(a) * 0.25, Math.sin(a) * 0.25); w.add(h); } return w; };
    this.pulleys = [wheel(), wheel()];
    this.pulleys.forEach((p) => p.scale.setScalar(0.8));
    this.drive = new THREE.Group();
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 24).rotateZ(Math.PI / 2), blue), turning = wheel();
    motor.position.x = 0.85;
    turning.name = 'turning';
    turning.scale.set(1, 1.5, 1.5);
    this.drive.add(motor, turning, box(2.8, 0.2, 1.4, iron, 0.2, -0.95));
    this.landings = new THREE.InstancedMesh(new THREE.BoxGeometry(6.4, 0.3, 3.4).translate(0, -0.15, -2.85), new THREE.MeshStandardMaterial({ color: '#c9ced5', roughness: 0.9 }), this.levels);
    this.landings.frustumCulled = false;
    this.works.add(this.weight, ...this.pulleys, this.drive, this.landings);
    this.works.visible = false;
  }

  /** Where a car is, for the camera: the middle of its floor. */
  carAt(i: number, y: number): THREE.Vector3 { const c = this.cores[i >> 1] as Core, [x, z] = c.cars[i & 1] as [number, number]; return toThree(x, z, 0).setY(y); }
  /** Boxes to frame: a pump, a cooling unit, the yard. */
  frame(thing: 'pump' | 'unit' | 'boiler' | 'yard', which: number, roofY: number): THREE.Vector3[] {
    const c = thing === 'boiler' ? toThree(...YARD.boiler, 0) : thing === 'pump' ? toThree(...(YARD.pumps[which] as [number, number]), 0) : thing === 'unit' ? this.unitAt(which).setY(roofY) : toThree(YARD.x, YARD.y, 0), [w, h] = thing === 'boiler' ? [3.6, 7.6] : thing === 'pump' ? [3.4, 6.4] : thing === 'unit' ? [4.6, 4.6] : [YARD.w / 2, 5];
    return [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [0, 1].map((k) => new THREE.Vector3(c.x + a * w, c.y + k * h, c.z + b * (thing === 'yard' ? YARD.d / 2 : 2)))));
  }
  /** Where the signs of the machines belong. */
  sign(thing: MachineThing, which: number, yOf: (level: number) => number, roofY: number): THREE.Vector3 {
    if (thing === 'unit') return this.unitAt(which).setY(roofY + 5.5);
    if (thing === 'pump') return toThree(...(YARD.pumps[which] as [number, number]), 7.4);
    if (thing === 'boiler') return toThree(...YARD.boiler, 8.4);
    const c = this.cores[which] as Core;
    return toThree(c.stairs[0], c.stairs[1], 0).setY(yOf(Math.max(...c.levels)) + 5);
  }

  /**
   * `yOf`: height of a level as drawn. `look`: the machine one looks at, `open`: whether it is opened. `shown.only`: the one floor shown, or -1.
   */
  draw(s: MachineState, seconds: number, yOf: (level: number) => number, roofY: number, look: { thing: string; which: number } | null, open: boolean, shown: { yard: boolean; roof: boolean; shafts: boolean; open: boolean; only: number }, still: boolean): void {
    const glide = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, seconds * k), dt = still ? 0 : seconds, runs = s.pumps.filter((p) => p.runs).length, cooled = s.units.filter(Boolean).length / UNITS;
    // Roof
    this.roof.visible = shown.roof;
    this.deck.visible = shown.open; // the closed building has a roof of its own
    this.roof.position.y = roofY;
    const c = new THREE.Color(), m = new THREE.Matrix4(), spinM = new THREE.Matrix4(), openUnit = look?.thing === 'unit' && open ? look.which : -1;
    // Units that stand between the visitor and the opened one are left out.
    this.hidden = openUnit < 0 ? UNITS : openUnit;
    for (let i = 0; i < UNITS; i++) {
      this.speed[i] = glide(this.speed[i] as number, s.units[i] ? 1 : 0, 1.6);
      this.turned[i] = (this.turned[i] as number) + dt * 5 * (this.speed[i] as number);
      this.cases.setColorAt(i, c.set('#dfe6ee').lerp(new THREE.Color('#4a515c'), 1 - (this.speed[i] as number)));
      m.compose(this.unitAt(i), new THREE.Quaternion(), new THREE.Vector3().setScalar(i >= this.hidden ? 0 : ROOF.size));
      for (const mesh of this.unitCase) { mesh.setMatrixAt(i, m); mesh.instanceMatrix.needsUpdate = true; }
      m.compose(this.unitAt(i), new THREE.Quaternion(), new THREE.Vector3().setScalar(i > this.hidden ? 0 : ROOF.size)).multiply(spinM.makeRotationY(this.turned[i] as number));
      for (const mesh of this.fans) { mesh.setMatrixAt(i, m); mesh.instanceMatrix.needsUpdate = true; }
      (this.inside[i] as THREE.Group).visible = i === openUnit;
    }
    if (this.cases.instanceColor) this.cases.instanceColor.needsUpdate = true;

    // Pumps
    this.yard.visible = shown.yard;
    const near = look?.thing === 'pump' ? look.which : -1;
    if (near >= 0) void this.load();
    else if (this.failed) this.loading = this.failed = false; // tried again the next time somebody goes to a pump
    this.simple.forEach((p, i) => {
      const st = s.pumps[i] ?? { runs: false, broken: false };
      this.spin[i] = glide(this.spin[i] as number, st.runs ? (st.broken ? 0.5 : 1) : 0, 1.4);
      this.wear[i] = glide(this.wear[i] as number, st.broken ? 1 : 0, 3);
      this.wheel[i] = (this.wheel[i] as number) + dt * 5 * (this.spin[i] as number);
      p.wheel.rotation.y = this.wheel[i] as number;
      p.body.color.set('#4f7f9e').lerp(new THREE.Color('#6b727c'), st.runs ? 0 : 1);
      p.lamp.color.set(st.runs && !st.broken ? '#2fbf71' : '#d7261e');
      p.group.visible = near < 0 || !this.detail.length;
    });
    this.detail.forEach((d, i) => {
      d.group.visible = near >= 0;
      if (near < 0) { d.cut = 0; return; }
      const wear = this.wear[i] as number, shake = still ? 0 : wear * 2.6 * (this.spin[i] as number), a = this.wheel[i] as number, to = open && i === near ? 1 : 0;
      d.group.position.copy(toThree(...(YARD.pumps[i] as [number, number]), YARD.axis + 0.2));
      d.wheel.rotation.z = a;
      d.wheel.position.set(Math.sin(a * 6.1) * shake, Math.cos(a * 7.3) * shake, 0);
      d.cut = still ? to : glide(d.cut, to, 4);
      d.knife.constant = d.group.position.z + (1 - d.cut) * 2.4;
      d.bearing.color.lerpColors(STEEL, RED, wear);
      d.bearing.emissive.copy(RED).multiplyScalar(wear * 0.4);
    });

    this.heatUp(s.boiler, seconds, open && look?.thing === 'boiler', still);
    this.near = look !== null && look.thing !== 'lift';
    this.water(s, dt, runs, cooled, yOf, roofY, shown.yard && shown.roof, shown.open);
    this.moveLifts(s, yOf, look?.thing === 'lift' ? look.which : -1, shown);
  }

  private water(s: MachineState, dt: number, runs: number, cooled: number, yOf: (l: number) => number, roofY: number, shown: boolean, open: boolean): void {
    this.pipes.mesh.visible = shown;
    if (!shown) return;
    const push = (TWIN.climate.pumps[runs] ?? 0) as number;
    this.went = (this.went + dt * 9 * push) % 4200;
    const P = (x: number, y: number, h: number) => new THREE.Vector3(x, h, -y), cold = COLD.clone().lerp(TEPID, 1 - cooled), main = push ? cold : cold.clone().lerp(DRY, 0.75), clear = push ? (this.near ? 0.4 : 1) : 0, r = 0.5;
    const down = { x: 43.4, y: -14 }, rise = { x: 42.4, y: -37.8 }, far = YARD.x + 8.6, h = YARD.axis + 0.2, top = yOf(this.levels - 1) + 2.4;
    this.pipes.begin();
    // From the units down, behind the pumps, through them, and up again past every floor.
    for (let i = 0; i < UNITS; i++) if (s.units[i] && i <= this.hidden) { const u = this.unitAt(i); this.pipes.line([P(u.x + 4.6, -u.z, roofY + 1.6), P(down.x, -u.z, roofY + 1.6)], 0.32, cold, this.went, clear); }
    const last = -this.unitAt(UNITS - 1).z;
    this.pipes.line([P(down.x, ROOF.y, roofY + 1.6), P(down.x, last, roofY + 1.6)], r, main, this.went, clear);
    this.pipes.line([P(down.x, down.y, roofY + 1.6), P(down.x, down.y, h), P(far, down.y - 6, h), P(far, (YARD.pumps[1] as [number, number])[1], h)], r, main, this.went, clear);
    YARD.pumps.forEach(([x, y], i) => {
      const on = s.pumps[i]?.runs, k = on ? main : DRY;
      this.pipes.line([P(far, y, h), P(x + 2.1, y, h)], r * 0.86, k, this.went, on ? clear : 0);
      this.pipes.line([P(x - 2.1, y, h), P(x - 7, y, h), P(rise.x, rise.y, h)], r * 0.86, k, this.went, on ? clear : 0);
    });
    let y = h;
    for (let l = 0; l < this.levels; l++) {
      const share = push ? (s.water[l] ?? 0) : 0, at = yOf(l) + 2.4, above = s.water.slice(l).some((w) => w > 0.03) && push > 0, colour = above ? cold : DRY;
      this.branch[l] = ((this.branch[l] as number) + dt * 7 * share) % 4200;
      this.pipes.line([P(rise.x, rise.y, y), P(rise.x, rise.y, l < this.levels ? at : top)], r, colour, this.went, above ? clear : 0);
      y = at;
      // Levels 13 and 14 have no east wing: the pipe goes on along the front.
      const ends = l === 13 ? 9 : l === 14 ? -17 : 33, own = share > 0.03 ? cold.clone().lerp(DRY, 0.6 * (1 - share)) : DRY;
      if (open) this.pipes.line([P(rise.x, rise.y, at), P(ends, rise.y, at), P(ends, -33, at)], 0.26, own, this.branch[l] as number, share > 0.03 ? clear : 0);
    }
    // And back to the roof, warmer.
    this.pipes.line([P(rise.x + 1.6, rise.y, yOf(0) + 2.4), P(rise.x + 1.6, rise.y, roofY + 0.8), P(rise.x + 1.6, last, roofY + 0.8)], 0.3, push ? BACK : DRY, this.went, 0.5 * clear);
    // Warm water from the boiler, up beside the cold one: only as far as somebody needs it.
    const b = s.boiler, asked = b.runs && b.load > 0.004, hot = asked ? WARM.clone().lerp(DRY, 0.35 * (1 - b.gives)) : DRY, [bx, by] = YARD.boiler, up = { x: rise.x + 3.4, y: rise.y - 0.6 }, marks = asked ? (this.near ? 0.35 : 0.9) : 0;
    this.warm = (this.warm + dt * (asked ? 4 + 6 * b.load : 0)) % 4200;
    this.pipes.line([P(bx - 2.3, by, h + 2.4), P(up.x, by, h + 2.4), P(up.x, up.y, h + 2.4), P(up.x, up.y, top - 0.8)], 0.42, hot, this.warm, marks);
    if (open) for (let l = 0; l < this.levels; l++) {
      const w = asked ? (s.heat[l] ?? 0) : 0;
      if (w >= 4) this.pipes.line([P(up.x, up.y, yOf(l) + 1.5), P(l === 13 ? 9 : l === 14 ? -17 : 33, up.y, yOf(l) + 1.5)], 0.14 + 0.12 * Math.min(1, w / 30), hot, this.warm, marks);
    }
    this.pipes.end();
  }
  private warm = 0;

  private moveLifts(s: MachineState, yOf: (l: number) => number, look: number, shown: { shafts: boolean; only: number }): void {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color(), none = new THREE.Matrix4().makeScale(0, 0, 0), slide = new THREE.Matrix4();
    s.lifts.forEach((lift, i) => {
      const core = this.cores[i >> 1] as Core, shaft = this.shafts[i] as THREE.Mesh, foot = yOf(0), y = yOf(lift.level), mine = look === i;
      shaft.visible = shown.shafts && (look < 0 || mine);
      shaft.position.copy(this.carAt(i, foot));
      shaft.scale.y = yOf(Math.max(...core.levels)) + 2.8 - foot;
      m.compose(this.carAt(i, y), q.setFromAxisAngle(up, -Math.atan2(core.out[0], core.out[1])), one);
      const hide = (shown.only >= 0 && Math.abs(lift.level - shown.only) > 0.25) || (look >= 0 && !mine);
      for (const { mesh, door } of this.cabins) mesh.setMatrixAt(i, hide || (door && !mine) ? none : door ? slide.copy(m).multiply(new THREE.Matrix4().makeTranslation(door * lift.doors * 0.8, 0, 0)) : m);
      this.ghosts.setMatrixAt(i, m);
      this.ghosts.setColorAt(i, lift.runs ? c.set('#0b2f7a') : c.set('#d7261e'));
      if (mine) this.showWorks(core, i, y, m, yOf);
    });
    for (const { mesh } of this.cabins) { mesh.visible = shown.shafts || look >= 0; mesh.instanceMatrix.needsUpdate = true; }
    this.ghosts.instanceMatrix.needsUpdate = true;
    if (this.ghosts.instanceColor) this.ghosts.instanceColor.needsUpdate = true;
    this.ghosts.visible = shown.shafts && look < 0;
    this.works.visible = look >= 0;
    if (look < 0) this.last = NaN;
  }
  /** Ropes, counterweight, wheels: when the car goes up, the weight goes down and the wheels turn. */
  private showWorks(core: Core, i: number, y: number, car: THREE.Matrix4, yOf: (l: number) => number): void {
    const foot = yOf(0), top = yOf(Math.max(...core.levels)) + 4.6;
    if (Number.isFinite(this.last)) this.roll += (y - this.last) / 0.42;
    this.last = y;
    const place = (o: THREE.Object3D, x: number, h: number, z: number) => { o.position.set(x, 0, z).applyMatrix4(car).setY(h); o.quaternion.setFromRotationMatrix(car); };
    const weight = foot + top - 3.4 - y;
    place(this.weight, 0, weight, 1.35);
    this.ropes.forEach((r, k) => { const back = k >= 3, h = back ? weight + 3 : y + 2.95; place(r, ((k % 3) - 1) * 0.12, h, back ? 1.35 : 0); r.scale.y = Math.max(0.01, top - h); });
    this.rails.forEach((r, k) => { place(r, k % 2 ? 1.12 : -1.12, foot, k < 2 ? 0 : 1.35); r.scale.y = top - foot; });
    this.pulleys.forEach((p, k) => { place(p, 0, y + 2.98, k ? 0.36 : -0.36); p.rotateX(this.roll); });
    place(this.drive, 0, top + 0.4, 0.6);
    (this.drive.getObjectByName('turning') as THREE.Object3D).rotation.x = this.roll;
    const q = new THREE.Quaternion().setFromRotationMatrix(car), at = new THREE.Vector3();
    for (let l = 0; l < this.levels; l++) this.landings.setMatrixAt(l, new THREE.Matrix4().compose(at.copy(this.carAt(i, yOf(l))), q, new THREE.Vector3().setScalar(core.levels.includes(l) ? 1 : 0)));
    this.landings.instanceMatrix.needsUpdate = true;
  }
}
