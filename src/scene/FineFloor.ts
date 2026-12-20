/**
 * One floor in full quality (step 2 of docs/specs/2026-12-19-cooling-breakdown-3d.md): the things of kit.glb at the places of placements.ts, on oak
 * and carpet, in the soft light that Blender has calculated for exactly these things. Furniture exists once for both halves; people, slats and
 * what the rooms look like exist for each half. `prepare(side)` is called before a half is drawn.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Manifest } from '../data/types';
import { BAND, bandGeometry, bandMaterial, spotsAt } from './air';
import carpetUrl from './assets/carpet.webp?url';
import lampsUrl from './assets/floor-07-lamps.webp?url';
import skyUrl from './assets/floor-07-sky.webp?url';
import kitUrl from './assets/kit.glb?url';
import woodUrl from './assets/wood.webp?url';
import { DESKS, isTooHot, type Moment, WINGS } from './model';
import { type Cut, hash, type Look, lookOfPerson, poseOf } from './people';
import { type FloorPlacements, placementsOf, SEAT, type Spot } from './placements';
import { toThree } from './shapes';
import type { Side } from './story';

const SIDES = ['left', 'right'] as const;
/** The floor in full quality. */
export const FINE_LEVEL = 7;
/** Corners of the light pictures in the model frame (model/Skripte/build_kit.py › BOUNDS). */
const BOUNDS = { x0: -50, y0: -40, x1: 42, y1: 20 };
const SHOULDER = new THREE.Vector3(0.205, 1.06, -0.02), NECK = new THREE.Vector3(0, 1.135, -0.03);
/** Windows: height of the sill and of the head above the floor, slats per window. */
const SILL = 0.95, HEAD = 2.95, SLATS = 17, CUT = 1.5, CORE = 1.15;
/** The middle of the outer wall lies outside the line of the outline: some chairs stand close to it. */
const WALL_OUT = 0.12;
/** Bands of warm air: this much smaller than on the whole building, and from place to place along the walls (m). */
const AIR_SIZE = 0.36, AIR_APART = 7.5;
const FLUSH = new THREE.Color('#e0452c'), RED = new THREE.Color('#c81e14'), LAMP = new THREE.Color('#ffd9a0');

const warmth = (t: number) => Math.max(0, Math.min(1, (t - 24.8) / 1.2));
const UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
const at = (s: Spot, y = 0) => new THREE.Matrix4().compose(toThree(s.x, s.y, y), new THREE.Quaternion().setFromAxisAngle(UP, -s.angle), ONE);

interface Person { look: Look; desk: string; wing: number; seat: THREE.Matrix4; heat: number }
interface Crowd { parts: Map<string, THREE.InstancedMesh>; group: THREE.Group; people: Person[]; /** Per person: their place among those with the same cut. */ hair: number[] }
interface HalfState {
  crowd: Crowd;
  slats: { mesh: THREE.InstancedMesh; wings: number[]; shown: number[] };
  /** Per wing on this floor: warmth, too hot (glides), blinds. */
  wings: { index: number; warm: number; hot: number; shade: number }[];
  light: number;
  air: number;
}

export class FineFloor {
  readonly group = new THREE.Group();
  private halves = {} as Record<Side, HalfState>;
  private time = 0;
  /** Uniforms that all materials of this floor share; they are set anew for every half. */
  private lamp = { value: 1 };
  private grounds: { wing: number; warm: { value: number }; hot: { value: number } }[] = [];
  private lampLight: THREE.MeshStandardMaterial | null = null;
  /** The tall part of the windows, per direction: only there where one looks at it from inside. */
  private facades: { out: THREE.Vector3; objects: THREE.Object3D[] }[] = [];
  private slatBays: { bay: number; row: number }[] = [];

  private constructor(private floor: FloorPlacements, private wings: number[]) {
    this.group.position.y = floor.z;
  }

  static async load(manifest: Manifest): Promise<FineFloor> {
    const texture = async (url: string, colour: boolean) => {
      const t = await new THREE.TextureLoader().loadAsync(url);
      if (!colour) t.format = THREE.RedFormat; // grey: a quarter of the memory
      t.wrapS = t.wrapT = colour ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      if (colour) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    };
    const [kit, wood, carpet, sky, lamps] = await Promise.all([
      new GLTFLoader().loadAsync(kitUrl), texture(woodUrl, true), texture(carpetUrl, true), texture(skyUrl, false), texture(lampsUrl, false),
    ]);
    const floor = placementsOf(manifest, FINE_LEVEL, WINGS);
    const self = new FineFloor(floor, floor.outlines.map((o) => WINGS.findIndex((w) => w.floor === FINE_LEVEL && w.wing === o.wing)));
    const parts = new Map<string, THREE.Mesh[]>();
    for (const node of kit.scene.children) {
      const meshes: THREE.Mesh[] = [];
      node.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
      parts.set(node.name, meshes);
    }
    self.ground(wood, carpet, sky, lamps);
    self.furnish(parts);
    self.building();
    self.breeze();
    for (const side of SIDES) self.halves[side] = { crowd: self.people(parts), slats: self.blinds(), light: 1, air: 1, wings: self.wings.map((index) => ({ index, warm: 0, hot: 0, shade: 0 })) };
    return self;
  }

  // ---- what never differs between the halves

  /** Light of the lamps on things: from above, warm, as bright as the lamps are. */
  private lit<T extends THREE.MeshStandardMaterial>(mat: T, share = 0.2): T {
    mat.onBeforeCompile = (s) => {
      s.uniforms.uLamp = this.lamp;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLamp;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.80, 0.55) * uLamp * ${share.toFixed(2)} * max(0.0, inverseTransformDirection(normal, viewMatrix).y);`);
    };
    mat.customProgramCacheKey = () => `lit${share}`;
    return mat;
  }

  private instances(parts: Map<string, THREE.Mesh[]>, name: string, places: THREE.Matrix4[], into: THREE.Object3D = this.group, shadow = true): THREE.InstancedMesh[] {
    return (parts.get(name) ?? []).map((m) => {
      const mesh = new THREE.InstancedMesh(m.geometry, this.material(m.material as THREE.MeshStandardMaterial), places.length);
      places.forEach((p, i) => mesh.setMatrixAt(i, p));
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      into.add(mesh);
      return mesh;
    });
  }

  private materials = new Map<string, THREE.MeshStandardMaterial>();
  private material(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    const known = this.materials.get(m.name);
    if (known) return known;
    if (m.name === 'Lamp') {
      m.emissive.copy(LAMP);
      this.lampLight = m;
    } else if (m.name !== 'Screen') this.lit(m);
    else m.emissiveIntensity = 0.55;
    this.materials.set(m.name, m);
    return m;
  }

  private furnish(parts: Map<string, THREE.Mesh[]>): void {
    const { desks, chairs, lamps, tables, plants } = this.floor;
    const places = desks.map((d) => at(d));
    for (const name of ['Desk', 'Desk_Divider', 'Screen', 'Screen_Picture', 'Keyboard']) this.instances(parts, name, places);
    this.instances(parts, 'Things_A', places.filter((_, i) => hash(desks[i]?.id ?? '', 8) < 0.45));
    this.instances(parts, 'Things_B', places.filter((_, i) => hash(desks[i]?.id ?? '', 8) > 0.7));
    this.instances(parts, 'Chair', [...chairs, ...tables.flatMap((t) => t.chairs)].map((c) => at(c)));
    this.instances(parts, 'Lamp', lamps.map((l) => at(l)), this.group, false);
    this.instances(parts, 'Lamp_Light', lamps.map((l) => at(l)), this.group, false);
    this.instances(parts, 'Table', tables.map((t) => at(t).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).multiply(new THREE.Matrix4().makeScale(t.length, 1, 1))));
    this.instances(parts, 'Plant', plants.map((p) => at(p)));
  }

  /** Meeting rooms with glass walls, cores, the railing to the atrium, parapets and windows. */
  private building(): void {
    const { rooms, cores, railings, windows } = this.floor;
    const std = (color: string, roughness: number, metalness = 0) => this.lit(new THREE.MeshStandardMaterial({ color, roughness, metalness }), 0.2);
    const white = std('#dcd9d2', 0.85), dark = std('#2b3038', 0.5, 0.3), core = std('#cfcbc2', 0.85), cut = new THREE.MeshStandardMaterial({ color: '#8f949b', roughness: 0.95 });
    const glass = new THREE.MeshStandardMaterial({ color: '#cfe8f2', roughness: 0.08, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
    const bar = new THREE.BoxGeometry(1, 1, 1);
    const bars = (mat: THREE.Material, list: { from: THREE.Vector3; to: THREE.Vector3; height: number; thick: number }[], into: THREE.Object3D = this.group, shadow = true) => {
      const mesh = new THREE.InstancedMesh(bar, mat, list.length), x = new THREE.Vector3();
      list.forEach(({ from, to, height, thick }, i) => {
        x.subVectors(to, from);
        mesh.setMatrixAt(i, new THREE.Matrix4().compose(from.clone().add(to).multiplyScalar(0.5), new THREE.Quaternion().setFromAxisAngle(UP, -Math.atan2(x.z, x.x)), new THREE.Vector3(x.length(), height, thick)));
      });
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      into.add(mesh);
      return mesh;
    };
    const sides = (p: [number, number][], y: number) => p.map((a, i) => { const b = p[(i + 1) % p.length] as [number, number]; return { from: toThree(a[0], a[1], y), to: toThree(b[0], b[1], y) }; });

    const walls = rooms.flatMap((r) => sides(r, 0));
    const lift = (y: number, height: number, thick: number) => walls.map(({ from, to }) => ({ from: from.clone().setY(y), to: to.clone().setY(y), height, thick }));
    bars(white, lift(0.2, 0.4, 0.1));
    bars(glass, lift(0.4 + (CUT - 0.45) / 2, CUT - 0.45, 0.02), this.group, false);
    bars(dark, lift(CUT - 0.025, 0.05, 0.07), this.group, false);

    for (const c of cores) {
      const shape = new THREE.Shape(c.map(([x, y]) => new THREE.Vector2(x, y)));
      const block = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: CORE, bevelEnabled: false }).rotateX(-Math.PI / 2), [cut, core]);
      block.castShadow = block.receiveShadow = true;
      this.group.add(block);
    }
    // Lift doors, two pairs on every long side of a core.
    const doors = cores.flatMap((c) => sides(c, CORE / 2 - 0.04)).filter(({ from, to }) => from.distanceTo(to) > 7).flatMap(({ from, to }) => [0.3, 0.7].flatMap((t) => [-0.56, 0.56].map((s) => {
      const along = to.clone().sub(from).normalize(), middle = from.clone().lerp(to, t).addScaledVector(along, s);
      return { from: middle.clone().addScaledVector(along, -0.5), to: middle.clone().addScaledVector(along, 0.5), height: CORE - 0.1, thick: 0.08 };
    })));
    bars(std('#8b929b', 0.35, 0.6), doors, this.group, false);
    const rail = railings.map((r) => ({ from: toThree(r.from[0], r.from[1], 0), to: toThree(r.to[0], r.to[1], 0) }));
    bars(glass, rail.map((r) => ({ from: r.from.clone().setY(0.55), to: r.to.clone().setY(0.55), height: 1, thick: 0.02 })), this.group, false);
    bars(dark, rail.map((r) => ({ from: r.from.clone().setY(1.08), to: r.to.clone().setY(1.08), height: 0.05, thick: 0.06 })), this.group, false);
    bars(white, rail.map((r) => ({ from: r.from.clone().setY(-0.17), to: r.to.clone().setY(-0.17), height: 0.36, thick: 0.1 })));

    // The outer wall: a low parapet everywhere; posts, head and glass only as a backdrop.
    const end = (w: (typeof windows)[number], side: number, y: number) => toThree(w.x + Math.sin(w.angle) * WALL_OUT + Math.cos(w.angle) * side * w.width / 2, w.y + Math.cos(w.angle) * WALL_OUT - Math.sin(w.angle) * side * w.width / 2, y);
    bars(white, windows.map((w) => ({ from: end(w, -1, SILL / 2), to: end(w, 1, SILL / 2), height: SILL, thick: 0.22 })));
    for (const angle of new Set(windows.map((w) => w.angle))) {
      const list = windows.filter((w) => w.angle === angle), tall = new THREE.Group();
      const across = toThree(Math.cos(angle), -Math.sin(angle), 0).multiplyScalar(0.07);
      bars(white, list.flatMap((w) => [-1, 1].map((s) => { const p = end(w, s, (SILL + HEAD) / 2); return { from: p.clone().sub(across), to: p.clone().add(across), height: HEAD - SILL, thick: 0.2 }; })), tall, false);
      bars(white, list.map((w) => ({ from: end(w, -1, HEAD + 0.12), to: end(w, 1, HEAD + 0.12), height: 0.24, thick: 0.22 })), tall, false);
      const sky = new THREE.MeshBasicMaterial({ color: '#dff1fb', transparent: true, opacity: 0.35, depthWrite: false });
      bars(sky, list.map((w) => ({ from: end(w, -1, (SILL + HEAD) / 2), to: end(w, 1, (SILL + HEAD) / 2), height: HEAD - SILL, thick: 0.01 })), tall, false);
      this.group.add(tall);
      this.facades.push({ out: toThree(Math.sin(angle), Math.cos(angle), 0), objects: [tall] });
    }
  }

  /** Oak, carpet under the desks and in the meeting rooms, the calculated light; and the heat, which belongs to the room and not to the people. */
  private ground(wood: THREE.Texture, carpet: THREE.Texture, sky: THREE.Texture, lamps: THREE.Texture): void {
    const { outlines, carpets, rooms } = this.floor;
    const c = document.createElement('canvas');
    c.width = 1840;
    c.height = 1200; // 5 cm per pixel
    const g = c.getContext('2d');
    if (g) {
      const k = 1840 / (BOUNDS.x1 - BOUNDS.x0);
      g.fillRect(0, 0, c.width, c.height);
      g.setTransform(k, 0, 0, -k, -BOUNDS.x0 * k, BOUNDS.y1 * k);
      g.fillStyle = '#fff';
      for (const s of carpets) {
        g.save();
        g.translate(s.x, s.y);
        g.rotate(-s.angle);
        g.fillRect(-s.length / 2, -s.width / 2, s.length, s.width);
        g.restore();
      }
      for (const r of rooms) {
        g.beginPath();
        r.forEach(([x, y]) => g.lineTo(x, y));
        g.fill();
      }
    }
    const mask = new THREE.CanvasTexture(c);
    mask.format = THREE.RedFormat;
    mask.anisotropy = 8;
    outlines.forEach(({ outline }, i) => {
      const warm = { value: 0 }, hot = { value: 0 };
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.62 });
      mat.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, { uWood: { value: wood }, uCarpet: { value: carpet }, uMask: { value: mask }, uSky: { value: sky }, uLamps: { value: lamps }, uLamp: this.lamp, uWarm: warm, uHot: hot });
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFloor;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloor = position;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vFloor;
          uniform sampler2D uWood, uCarpet, uMask, uSky, uLamps;
          uniform float uLamp, uWarm, uHot;
          float floorLamps;`)
          .replace('#include <map_fragment>', `
          vec2 place = vec2(vFloor.x, -vFloor.z), uvL = (place - vec2(${BOUNDS.x0.toFixed(1)}, ${BOUNDS.y0.toFixed(1)})) / vec2(${(BOUNDS.x1 - BOUNDS.x0).toFixed(1)}, ${(BOUNDS.y1 - BOUNDS.y0).toFixed(1)});
          float soft = texture2D(uMask, uvL).r;
          vec3 ground = mix(texture2D(uWood, place / 2.4).rgb, texture2D(uCarpet, place).rgb, soft);
          // Above 26° the room glows red, with broad stripes that can be told without colour.
          float stripe = smoothstep(0.42, 0.50, abs(fract((place.x + place.y) / 3.2) - 0.5) * 2.0);
          ground = mix(ground, ground * vec3(1.25, 0.82, 0.50), uWarm * 0.8 * (1.0 - uHot));
          float grey = dot(ground, vec3(0.3, 0.59, 0.11));
          vec3 red = mix(vec3(1.0, 0.36, 0.28), vec3(0.62, 0.05, 0.03), stripe) * (0.55 + 1.0 * grey);
          ground = mix(ground, red, uHot * 0.86);
          float open = texture2D(uSky, uvL).r;
          floorLamps = texture2D(uLamps, uvL).r;
          diffuseColor.rgb = ground * mix(0.16, 0.72, open * open);`)
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += ground * vec3(1.0, 0.80, 0.55) * floorLamps * uLamp * 0.5;');
      };
      mat.customProgramCacheKey = () => 'ground';
      const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
      const top = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), mat);
      top.receiveShadow = true;
      this.group.add(top);
      const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.34, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.35, 0), new THREE.MeshStandardMaterial({ color: '#d9d6cf', roughness: 0.9 }));
      slab.receiveShadow = slab.castShadow = true; // otherwise the sun would shine through the floor
      this.group.add(slab);
      this.grounds.push({ wing: this.wings[i] ?? -1, warm, hot });
    });
  }

  private band = bandMaterial();
  private breezes: { mesh: THREE.InstancedMesh; there: THREE.InstancedBufferAttribute; spots: { at: THREE.Vector3; out: THREE.Vector3; rank: number }[] } | null = null;
  /** Places along the outer walls where warm air comes in. */
  private breeze(): void {
    const spots = this.facades.flatMap(({ out }) => {
      const here = this.floor.windows.filter((w) => toThree(Math.sin(w.angle), Math.cos(w.angle), 0).dot(out) > 0.999);
      const every = Math.max(1, Math.round(AIR_APART / (here[0]?.width ?? 3.6)));
      return here.filter((_, i) => i % every === Math.floor(every / 2)).map((w, i) => ({ at: toThree(w.x, w.y, 2.0), out, rank: i % 3 }));
    });
    const geometry = bandGeometry(), there = new THREE.InstancedBufferAttribute(new Float32Array(spots.length), 1);
    geometry.setAttribute('there', there);
    const mesh = new THREE.InstancedMesh(geometry, this.band, spots.length);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.group.add(mesh);
    this.breezes = { mesh, there, spots };
  }

  /**
   * The bands lie across the windows and are turned about their length towards the camera. With the whole floor in the picture only those
   * that come in from the side: the ones behind would stand up like flames.
   */
  private blow(amount: number, camera: THREE.Vector3, near: boolean): void {
    if (!this.breezes) return;
    const { mesh, there, spots } = this.breezes, now = spotsAt(amount), m = new THREE.Matrix4(), x = new THREE.Vector3(), y = new THREE.Vector3();
    spots.forEach(({ at: place, out, rank }, i) => {
      x.crossVectors(camera, out).normalize();
      if (x.y < 0) x.negate();
      y.crossVectors(out, x);
      m.makeBasis(x.multiplyScalar(BAND.width * AIR_SIZE), y, out.clone().multiplyScalar((BAND.out + BAND.in) * AIR_SIZE));
      mesh.setMatrixAt(i, m.setPosition(place.clone().addScaledVector(out, ((BAND.out - BAND.in) / 2) * AIR_SIZE)));
      there.setX(i, near || Math.abs(out.x * camera.z - out.z * camera.x) > 0.8 * Math.hypot(camera.x, camera.z) ? (now[rank] ?? 0) : 0);
    });
    mesh.instanceMatrix.needsUpdate = there.needsUpdate = true;
  }

  // ---- what each half has of its own

  private people(parts: Map<string, THREE.Mesh[]>): Crowd {
    const group = new THREE.Group();
    this.group.add(group);
    const people = DESKS.flatMap((id): Person[] => {
      const d = this.floor.desks.find((x) => x.id === id);
      if (!d) return [];
      const look = lookOfPerson(id), wing = WINGS.findIndex((w) => w.floor === FINE_LEVEL && w.wing === d.wing);
      return [{ look, desk: id, wing, heat: 0, seat: at(d).multiply(new THREE.Matrix4().makeTranslation(0, 0, SEAT)).multiply(new THREE.Matrix4().makeScale(look.size, look.size, look.size)) }];
    });
    const n = people.length, all = new Map<string, THREE.InstancedMesh>();
    const add = (key: string, name: string, mirrored = false, count = n, shadow = false) => {
      const [mesh] = this.instances(parts, name, Array.from({ length: count }, () => new THREE.Matrix4()), group, shadow);
      if (!mesh) throw new Error(`kit.glb has no ${name}.`);
      if (mirrored) mesh.geometry = mirror(mesh.geometry);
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
    const crowd = { parts: all, group, people, hair };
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

  private blinds(): HalfState['slats'] {
    const { windows } = this.floor;
    if (!this.slatBays.length) windows.forEach((_, bay) => { for (let row = 0; row < SLATS; row++) this.slatBays.push({ bay, row }); });
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.012, 0.1), this.lit(new THREE.MeshStandardMaterial({ color: '#6f93bd', roughness: 0.45, metalness: 0.15 }), 0.1), this.slatBays.length);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return { mesh, wings: windows.map((w) => WINGS.findIndex((x) => x.floor === FINE_LEVEL && x.wing === w.wing)), shown: [] };
  }

  /** Slats hang evenly over the window when the blind is down, and lie close together under its head when it is up. */
  private hang(side: Side): void {
    const { slats, wings } = this.halves[side], { windows } = this.floor, m = new THREE.Matrix4(), tilt = new THREE.Matrix4();
    const open = windows.map((w) => this.facades.find((f) => f.out.dot(toThree(Math.sin(w.angle), Math.cos(w.angle), 0)) > 0.999)?.objects[0]?.visible !== false);
    const shade = windows.map((_, i) => (open[i] ? (wings.find((w) => w.index === slats.wings[i])?.shade ?? 0) : -1));
    if (shade.every((s, i) => s === slats.shown[i])) return;
    slats.shown = shade;
    this.slatBays.forEach(({ bay, row }, i) => {
      const w = windows[bay], s = shade[bay] ?? 0;
      if (!w || s < 0) { slats.mesh.setMatrixAt(i, m.makeScale(0, 0, 0)); return; }
      const step = 0.016 + (((HEAD - SILL) / SLATS) - 0.016) * s, into = 0.03 - WALL_OUT / 2;
      m.copy(at({ x: w.x - Math.sin(w.angle) * into, y: w.y - Math.cos(w.angle) * into, angle: w.angle }, HEAD - 0.02 - row * step));
      slats.mesh.setMatrixAt(i, m.multiply(tilt.makeRotationX(0.1 + 0.55 * s)).multiply(tilt.makeScale(w.width - 0.2, 1, 1)));
    });
    slats.mesh.instanceMatrix.needsUpdate = true;
  }

  // ---- every picture

  /**
   * Lets `seconds` pass. `moving`: people move (not in a pause: then they hold still as they are). `jump`: without gliding. `still`: poses
   * without movement. Returns whether something still glides. Red is complete within half a second after the counter.
   */
  update(moments: Record<Side, Moment | null>, seconds: number, moving: boolean, jump: boolean, still: boolean): boolean {
    if (moving) {
      this.time += seconds;
      const run = this.band.uniforms.run;
      if (run) run.value += seconds * 10;
    }
    let gliding = false;
    const to = (from: number, goal: number, speed: number) => {
      if (Math.abs(goal - from) < 0.003) return goal;
      gliding = true;
      return jump ? goal : from + (goal - from) * Math.min(1, seconds * speed);
    };
    for (const side of SIDES) {
      const half = this.halves[side], m = moments[side];
      if (!m) continue;
      half.light = to(half.light, m.light, 2.4);
      half.air = to(half.air, m.air, 2.4);
      for (const w of half.wings) {
        const t = m.rooms[w.index] ?? 0;
        w.warm = to(w.warm, warmth(t), 2);
        w.hot = to(w.hot, isTooHot(t) ? 1 : 0, 14);
        w.shade = to(w.shade, m.blinds[w.index] ? 1 : 0, 1.8);
      }
      // One just after the other.
      for (const p of half.crowd.people) p.heat = to(p.heat, isTooHot(m.rooms[p.wing] ?? 0) ? 1 : 0, 8 + 8 * ((p.look.phase * 7) % 1));
      if (moving || gliding) this.move(half.crowd, still);
    }
    return gliding;
  }

  /** Before a half is drawn. `camera`: the way from the building to the camera. `near`: one looks at a place from close by. */
  prepare(side: Side, camera: THREE.Vector3, near: boolean): void {
    for (const f of this.facades) for (const o of f.objects) o.visible = f.out.dot(camera) < 0.15;
    const half = this.halves[side];
    for (const s of SIDES) this.halves[s].crowd.group.visible = this.halves[s].slats.mesh.visible = s === side;
    this.hang(side);
    this.blow(half.air, camera, near);
    this.lamp.value = half.light;
    if (this.lampLight) this.lampLight.emissiveIntensity = 2.6 * half.light ** 3;
    for (const g of this.grounds) {
      const w = half.wings.find((x) => x.index === g.wing);
      g.warm.value = w?.warm ?? 0;
      g.hot.value = w?.hot ?? 0;
    }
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
