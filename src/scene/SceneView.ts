/**
 * The 3D part of the scene: the building of public/edge.glb once, drawn twice per frame, for the left and the right half of
 * the page, with one camera. What differs between the halves (rooms, people, blinds, air, cooling units) exists twice and is
 * switched on for its half only. The office floors glide apart without facades and ceilings, so one can look at the people.
 *
 * docs/specs/2026-12-19-cooling-breakdown-3d.md: simple shapes for the whole building (step 1), and one floor in full quality (step 2,
 * FineFloor.ts).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Manifest } from '../data/types';
import { Backdrop, createPost, type Post } from '../viewer/look';
import { FrameProbe, PROBE } from '../viewer/quality';
import { daylight, sunPosition } from '../viewer/sun';
import { FINE_LEVEL, FineFloor } from './FineFloor';
import { AIR_LEVELS, BAND, bandGeometry, bandMaterial, bandsAt } from './air';
import { DATE, DESKS, isTooHot, type Moment, UNITS, WINGS } from './model';
import { type Seat, seats, wingOf } from './seats';
import { type CoolingUnit, coolingUnit, deskMatrix, figureGeometry, slats, stripes, toThree } from './shapes';
import type { Side } from './story';
import { facadeIsThere, simpleIsThere, storeyIsThere, type ViewState } from './views';
import { outerWalls, type Wall } from './walls';

const SIDES = ['left', 'right'] as const;
/** The two lowest floors stay closed, as the base of the building. */
const FIRST_OFFICE = 2;
/** Metres between the floors when the building is open. */
const GAP = 4.5;
/** Looking from the north-north-east, down at the floors (degrees). */
const AZIMUTH = 24, DOWN = 22;
/** Metres of picture height at zoom 1. */
const VIEW_SIZE = 100;
const SLAB = 0.35, WALL = 3.2;
/** The cooling units stand in a row on the roof of the east wing, on a frame above the solar panels. */
const ROOF = { x: 30.5, y: 8, pitch: 4.3, frame: 1.4, above: 12 };
const roofHeight = (x: number) => 59.3 - 0.117 * (x + 46.9); // as in model/Skripte/layout.py

const CALM = new THREE.Color('#3f5068'), WARM = new THREE.Color('#e08a1e'), HOT = new THREE.Color('#d31414');
const ROOM_LIT = new THREE.Color('#fff0c2'), ROOM_DIM = new THREE.Color('#b9b39c'), ROOM_WARM = new THREE.Color('#ffc46b');

/** At least 20 pictures a second are wanted; only what is slower gets cheaper rendering. */
const SETTINGS = { ...PROBE, slowMs: 50, verySlowMs: 130 };
/** The trip to the roof in seconds: there, stay, back. Together a little less than the story waits (story.ts › HOLD.failure). */
const TRIP = { there: 0.8, stay: 1.7 };

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const rad = THREE.MathUtils.degToRad;
/** 0 while it is fine, 1 just below 26°. */
const warmth = (t: number) => Math.max(0, Math.min(1, (t - 24.8) / 1.2));

interface Room {
  plate: THREE.Mesh;
  calm: THREE.MeshStandardMaterial;
  hot: THREE.MeshStandardMaterial;
  blinds: THREE.Mesh[];
  /** How far the blinds are down, 0 … 1. */
  shade: number;
}

interface Half {
  /** Everything that belongs to this half only. */
  objects: THREE.Object3D[];
  rooms: Room[];
  people: { mesh: THREE.InstancedMesh; wings: number[] }[];
  /** The bands of warm air, per storey on which they are drawn. */
  air: { mesh: THREE.InstancedMesh; there: THREE.InstancedBufferAttribute; y: number }[];
  units: CoolingUnit[];
  /** How lit the rooms are (0 … 1) and the amount of outside air: both glide. */
  light: number;
  amount: number;
  moment: Moment | null;
  broken: boolean;
}

interface Pose { target: THREE.Vector3; azimuth: number; down: number; zoom: number }

export interface SceneViewCallbacks {
  /** The visitor has taken the camera, or given it back. */
  onFollow: (following: boolean) => void;
  /** `near`: the visitor looks at one place of this floor from close by. */
  onFloor: (level: number | null, near: boolean) => void;
  onContextLost: () => void;
}

const materialName = (o: THREE.Object3D): string => {
  const m = (o as THREE.Mesh).material as THREE.Material | undefined;
  return (o as THREE.Mesh).isMesh && m ? m.name : '';
};

export class SceneView {
  /** The story's clock is running: draw all the time, fans turn. */
  playing = false;
  /** Paused by the visitor: nothing of the story moves, not even the camera on its way to the roof. */
  paused = false;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 3000);
  private controls: OrbitControls;
  private post: Post;
  private backdrop = new Backdrop();
  private sun = new THREE.DirectionalLight('#fff3e0', 2.7);
  /** The office floors, and one storey more for the roof. */
  private floors = new Map<number, THREE.Group>();
  private zFloor = new Map<number, number>();
  private halves: Record<Side, Half>;
  /** 0 closed … 1 floors apart. */
  private opened = 0;
  private floor: number | null = null;
  private following = true;
  /** Where the guided camera belongs; a function, because it depends on the size of the window. */
  private goal = (): Pose => this.home(this.opening ? 1 : this.opened);
  private flight: { done: number; dur: number; from: Pose; ofStory: boolean } | null = null;
  private opening: { done: number; dur: number; from: number; to: number } | null = null;
  /** Seconds until the camera comes back from the roof. */
  private onRoof = 0;
  /** What is only there while the building is closed: facades, glass and ceilings of a level, and parts of the atrium up to a height. */
  private shell: { object: THREE.Object3D; level?: number; top?: number }[] = [];
  /** The floor in full quality, once it is loaded, and the simple things it replaces. */
  private fine: FineFloor | null = null;
  private simple: THREE.Object3D[] = [];
  /** A place on the fine floor that is looked at from close by. */
  private near: THREE.Vector3 | null = null;
  private dirty = 3;
  private probe: FrameProbe | null = null;
  /** Too slow even at the lowest settings: single pictures instead of movement. */
  private slides = false;
  private lastDraw = { at: 0, took: 0 };
  private last = 0;
  /** Walls the air can come in through, per storey, and the direction it comes from now (degrees from north). */
  private airWalls = new Map<number, Wall[]>();
  private airFrom = -1;
  private jump = false;
  private band = { geometry: bandGeometry(), material: bandMaterial() };
  /** The way across the bands in the last picture: it must not flip while the building is turned. */
  private airAcross = new THREE.Vector3(0, 1, 0);
  private minute = 0;
  private sunMinute = -1;
  private stopped = false;
  /** Phones and tablets have little memory on the graphics card. */
  private small = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
  private down: { x: number; y: number } | null = null;

  /** `stages`: the two elements over the canvas in whose place the halves are drawn. `still`: no movement (reduced motion). */
  constructor(private container: HTMLElement, private stages: Record<Side, HTMLElement>, private still: boolean, private cb: SceneViewCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setClearAlpha(0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // only when the sun or the floors have moved (see draw)
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    container.prepend(this.renderer.domElement);

    this.scene.background = this.backdrop.texture;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.4;
    pmrem.dispose();
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#aeb8c6', 1.1));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -110;
    sc.right = sc.top = 110;
    sc.near = 10;
    sc.far = 1000;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.35;
    this.sun.target.position.set(0, 40, 0);
    this.scene.add(this.sun, this.sun.target);

    const half = (): Half => ({
      objects: [], rooms: [], people: [], air: [], units: [], light: 1, amount: 1, moment: null, broken: false,
    });
    this.halves = { left: half(), right: half() };

    const el = this.renderer.domElement;
    this.controls = new OrbitControls(this.camera, el);
    this.controls.enablePan = false;
    el.style.touchAction = 'pan-y'; // on phones a finger going up or down scrolls the page, sideways it turns the building
    this.controls.enableDamping = !still;
    this.controls.maxPolarAngle = rad(86);
    this.controls.addEventListener('change', this.invalidate);
    this.post = createPost(this.renderer, this.scene, this.camera);

    const sizes = new ResizeObserver(this.resize);
    for (const x of [container, stages.left]) sizes.observe(x);
    el.addEventListener('pointerdown', (e) => { this.down = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointercancel', () => { this.down = null; }); // the finger scrolls the page
    // The camera is the visitor's once it has really been turned or zoomed, not with every click or touch.
    el.addEventListener('pointermove', (e) => {
      if (!this.down) return;
      const x = Math.abs(e.clientX - this.down.x), y = Math.abs(e.clientY - this.down.y);
      if (e.pointerType === 'touch' ? x > 8 && x > y : Math.hypot(x, y) > 5) this.take();
    });
    el.addEventListener('wheel', this.take, { passive: true });
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('webglcontextlost', () => { this.stopped = true; cb.onContextLost(); });
    document.addEventListener('visibilitychange', () => { if (this.probe) this.probe = new FrameProbe(SETTINGS); });
  }

  async load(modelUrl: string, manifest: Manifest): Promise<void> {
    const { scene: root } = await new GLTFLoader().loadAsync(modelUrl);
    const office = manifest.floors.map((f) => f.level).filter((l) => l >= FIRST_OFFICE);
    for (const f of manifest.floors) this.zFloor.set(f.level, f.zFloor);
    for (const level of [...office, Math.max(...office) + 1]) {
      const group = new THREE.Group();
      this.floors.set(level, group);
      this.scene.add(group);
    }
    this.scene.add(root);
    root.updateMatrixWorld(true);
    for (const o of [...root.children]) {
      const [, digits, inside] = /^Etage_(\d\d)(_Innen)?$/.exec(o.name) ?? [];
      const level = Number(digits);
      if (o.name.startsWith('Atrium_') && o.name !== 'Atrium_Boden') this.atrium(o);
      else if (digits && level >= FIRST_OFFICE) this.openFloor(o, level, !!inside);
      else o.traverse((c) => { c.castShadow = c.receiveShadow = true; });
    }
    this.furnish(manifest, office);
    const people = seats(manifest.places, DESKS);
    for (const side of SIDES) {
      const half = this.halves[side];
      WINGS.forEach((w) => this.addRoom(half, w, manifest));
      for (const level of office) this.addPeople(half, level, people.filter((s) => s.floor === level));
      this.addUnits(half);
      for (const level of AIR_LEVELS) this.addAir(half, level, manifest);
    }
    this.resize();
    this.pose(this.goal());
    this.setOpen(0);
    this.probe = new FrameProbe(SETTINGS);
    requestAnimationFrame(this.loop);
  }

  // ---- building the scene

  private atrium(node: THREE.Object3D): void {
    node.traverse((c) => {
      if (materialName(c) !== 'R_Glas_Atrium') return;
      const glass = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
      glass.transparent = true;
      glass.opacity = 0.2;
      glass.depthWrite = false;
    });
    const top = typeof node.userData.z_max === 'number' ? node.userData.z_max : Infinity;
    this.shell.push({ object: node, top: /glas/i.test(node.name) ? Infinity : top });
  }

  /** A floor of the model; open, it has no facade, glass and ceiling. The finish of the floor is replaced by the rooms' plates. */
  private openFloor(node: THREE.Object3D, level: number, inside: boolean): void {
    this.floors.get(level)?.attach(node);
    if (inside && level === FINE_LEVEL) this.simple.push(node);
    const parts: THREE.Object3D[] = [];
    node.traverse((c) => { if (materialName(c)) parts.push(c); });
    const hasRoof = parts.some((c) => materialName(c) === 'R_Dach');
    for (const c of parts) {
      const name = materialName(c);
      c.receiveShadow = true;
      if (name === 'R_Solar') ((c as THREE.Mesh).material as THREE.MeshStandardMaterial).envMapIntensity = 0.15; // the bright studio made them white
      if (inside) c.visible = name !== 'R_Parkett';
      else if (hasRoof && /^R_(Dach|Technik|Solar)$/.test(name)) {
        c.castShadow = true;
        this.floors.get(level + 1)?.attach(c); // the roof lies one storey above, as far apart as everything else
      } else {
        c.castShadow = true;
        this.shell.push({ object: c, level });
      }
    }
  }

  /** Desks: the same in both halves, and pale, so that only heat has a strong colour. */
  private furnish(manifest: Manifest, office: number[]): void {
    const mat = new THREE.MeshStandardMaterial({ color: '#f4f5f7', roughness: 0.7 });
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (const level of office) {
      const desks = manifest.places.filter((p) => p.kind === 'desk' && p.floor === level);
      const mesh = new THREE.InstancedMesh(box, mat, desks.length);
      desks.forEach((p, i) => mesh.setMatrixAt(i, deskMatrix(p)));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.floors.get(level)?.add(mesh);
      if (level === FINE_LEVEL) this.simple.push(mesh);
    }
  }

  private add(half: Half, level: number, o: THREE.Object3D): void {
    o.userData.level = level;
    this.floors.get(level)?.add(o);
    half.objects.push(o);
  }

  private hotPattern = stripes();
  private slatPattern = slats();
  private pane = new THREE.MeshStandardMaterial({ color: '#d8f0ff', emissive: '#bfe6ff', emissiveIntensity: 0.35, roughness: 0.3 });

  /** The floor of a wing, which carries the message, and its outer walls as a backdrop with window and blind. */
  private addRoom(half: Half, w: (typeof WINGS)[number], manifest: Manifest): void {
    const floor = manifest.floors[w.floor];
    const outline = floor?.wings.find((x) => x.wing === w.wing)?.outline ?? [];
    const z = this.zFloor.get(w.floor) ?? 0;
    const calm = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    const hot = new THREE.MeshStandardMaterial({ roughness: 0.85, map: this.hotPattern });
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    const plate = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: SLAB, bevelEnabled: false }).rotateX(-Math.PI / 2), calm);
    plate.position.y = z - SLAB + 0.02;
    plate.receiveShadow = plate.castShadow = true;
    this.add(half, w.floor, plate);

    const blinds: THREE.Mesh[] = [];
    const slat = new THREE.MeshStandardMaterial({ map: this.slatPattern, roughness: 0.8 });
    for (const { from: p, to: q, length, azimuth } of outerWalls(outline, (floor?.zTop ?? 0) - (floor?.zBottom ?? 0), w.walls)) {
      for (const mat of [this.pane, slat]) {
        const g = new THREE.PlaneGeometry(length, WALL).translate(0, -WALL / 2, 0);
        const uv = g.getAttribute('uv');
        for (let k = 0; k < uv.count; k++) uv.setXY(k, (uv.getX(k) * length) / 4, uv.getY(k) * 5);
        const wall = new THREE.Mesh(g, mat);
        // Seen from inside only (front side), so a wall never hides the people behind it.
        const inward = mat === slat ? 0.15 : 0;
        const [ix, iy] = [-Math.sin(rad(azimuth)) * inward, -Math.cos(rad(azimuth)) * inward];
        wall.position.copy(toThree((p[0] + q[0]) / 2 + ix, (p[1] + q[1]) / 2 + iy, z + WALL));
        wall.lookAt(wall.position.clone().add(toThree(-Math.sin(rad(azimuth)), -Math.cos(rad(azimuth)), 0)));
        this.add(half, w.floor, wall);
        if (mat === slat) blinds.push(wall);
      }
    }
    half.rooms.push({ plate, calm, hot, blinds, shade: 0 });
  }

  private figure = figureGeometry();
  private addPeople(half: Half, level: number, here: Seat[]): void {
    const mesh = new THREE.InstancedMesh(this.figure, new THREE.MeshStandardMaterial({ roughness: 0.75, vertexColors: true }), here.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    here.forEach((s, i) => {
      q.setFromAxisAngle(up, Math.atan2(-s.look[0], s.look[1]));
      mesh.setMatrixAt(i, m.compose(toThree(s.x, s.y, s.z), q, one));
      mesh.setColorAt(i, CALM);
    });
    mesh.frustumCulled = false;
    this.add(half, level, mesh);
    half.people.push({ mesh, wings: here.map(wingOf) });
  }

  private addUnits(half: Half): void {
    for (let i = 0; i < UNITS.all; i++) {
      const unit = coolingUnit();
      // The last ones, which stop, stand in front.
      unit.object.position.copy(toThree(ROOF.x, ROOF.y - (UNITS.all - 1 - i) * ROOF.pitch, roofHeight(ROOF.x) + ROOF.frame));
      half.units.push(unit);
      this.add(half, ROOF.above + 1, unit.object);
    }
  }

  private addAir(half: Half, level: number, manifest: Manifest): void {
    const floor = manifest.floors[level];
    this.airWalls.set(level, WINGS.filter((w) => w.floor === level).flatMap((w) =>
      outerWalls(floor?.wings.find((x) => x.wing === w.wing)?.outline ?? [], (floor?.zTop ?? 0) - (floor?.zBottom ?? 0), w.walls)));
    const geometry = this.band.geometry.clone(), there = new THREE.InstancedBufferAttribute(new Float32Array(1), 1);
    geometry.setAttribute('there', there);
    const mesh = new THREE.InstancedMesh(geometry, this.band.material, 1);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    this.add(half, level, mesh);
    half.air.push({ mesh, there, y: (this.zFloor.get(level) ?? 0) + BAND.above });
  }

  /** Loads the floor in full quality; the scene runs without it, too. */
  async loadFine(manifest: Manifest): Promise<void> {
    const fine = await FineFloor.load(manifest);
    if (this.stopped) return;
    this.fine = fine;
    fine.group.visible = false;
    this.floors.get(FINE_LEVEL)?.add(fine.group);
    if (this.floor === FINE_LEVEL) this.setFloor(FINE_LEVEL); // somebody is looking at it already
  }
  /** The fine floor is the one being looked at. Changes only in setFloor. */
  private isFine = false;
  private get state(): ViewState { return { floor: this.floor, opened: this.opened, fine: this.isFine }; }

  // ---- what is shown

  /** The minute on the clock and the step of the calculation both halves are in. `broken`: two units have stopped. */
  show(minute: number, moments: Record<Side, Moment>, broken: boolean): void {
    if (minute < this.minute) this.jump = true; // a new run starts as it is, without gliding there from the end of the last one
    this.minute = minute;
    const c = new THREE.Color();
    for (const side of SIDES) {
      const half = this.halves[side], m = moments[side];
      if (half.moment === m && half.broken === broken) continue;
      half.moment = m;
      half.broken = broken;
      for (const { mesh, wings } of half.people) {
        wings.forEach((w, i) => {
          const t = m.rooms[w] ?? 0;
          mesh.setColorAt(i, isTooHot(t) ? HOT : c.copy(CALM).lerp(WARM, warmth(t)));
        });
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      half.units.forEach((u, i) => {
        const off = this.isOff(half, i);
        u.cross.visible = off;
        u.box.color.set(off ? '#4b5563' : '#dbeafe');
      });
      this.invalidate();
    }
  }
  private isOff = (half: Half, unit: number) => half.broken && unit >= UNITS.left;

  /** What glides after a decision (to its end also in a pause, so that picture and label agree): blinds, light, amount of air; and the fans. Returns whether something still moves. */
  private glide(seconds: number): boolean {
    const run = this.band.material.uniforms.run;
    if (run && this.playing && !this.still && !this.slides) run.value += seconds * 10; // m/s
    let moving = false;
    const k = this.still || this.slides || this.jump ? 1 : Math.min(1, seconds * 2.4);
    const to = (from: number, goal: number) => {
      if (Math.abs(goal - from) < 0.004) return goal;
      moving = true;
      return from + (goal - from) * k;
    };
    for (const side of SIDES) {
      const half = this.halves[side], m = half.moment;
      if (!m) continue;
      half.light = to(half.light, m.light < 1 ? 0 : 1);
      half.amount = to(half.amount, m.air);
      half.rooms.forEach((r, i) => {
        r.shade = to(r.shade, m.blinds[i] ? 1 : 0);
        for (const b of r.blinds) b.scale.y = Math.max(0.001, r.shade);
        const t = m.rooms[i] ?? 0;
        r.plate.material = isTooHot(t) ? r.hot : r.calm;
        r.calm.color.copy(ROOM_DIM).lerp(ROOM_LIT, half.light).lerp(ROOM_WARM, 0.75 * warmth(t));
        r.hot.color.setScalar(THREE.MathUtils.lerp(0.82, 1, half.light));
      });
      if (this.playing && !this.still && !this.slides) half.units.forEach((u, i) => { if (!this.isOff(half, i)) u.fan.rotation.y += seconds * 7; });
    }
    if (this.isFine && this.fine) {
      const moves = this.playing && !this.still && !this.slides;
      if (this.fine.update({ left: this.halves.left.moment, right: this.halves.right.moment }, seconds, moves, this.still || this.slides || this.jump, this.still || this.slides)) moving = true;
    }
    this.jump = false;
    return moving;
  }

  // ---- camera

  private height(open: number): number { return 58 + open * GAP * (this.floors.size); }

  private home(open: number): Pose {
    const high = this.height(open) * Math.cos(rad(DOWN)) + 66 * Math.sin(rad(DOWN)), aspect = this.camera.right / this.camera.top;
    const zoom = Math.min(VIEW_SIZE / high, (VIEW_SIZE * aspect) / 124) / 1.03;
    return { target: new THREE.Vector3(-2, this.height(open) / 2 - 1, 8), azimuth: AZIMUTH, down: DOWN, zoom };
  }

  private current(): Pose {
    const d = this.camera.position.clone().sub(this.controls.target).normalize();
    return {
      target: this.controls.target.clone(), zoom: this.camera.zoom,
      azimuth: THREE.MathUtils.radToDeg(Math.atan2(d.x, -d.z)), down: THREE.MathUtils.radToDeg(Math.asin(d.y)),
    };
  }

  private pose(p: Pose): void {
    const a = rad(p.azimuth), e = rad(p.down);
    this.controls.target.copy(p.target);
    this.camera.position.copy(p.target).add(new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).multiplyScalar(900));
    this.camera.zoom = p.zoom;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(p.target);
    this.invalidate();
  }

  /** 0: the closed building … 1: floors apart. */
  private setOpen(open: number): void {
    this.opened = open;
    for (const [level, g] of this.floors) g.position.y = open * GAP * (level - FIRST_OFFICE + 1);
    this.arrange();
  }

  /** What there is to see: everything, or one floor without those above it. Below the fine floor the building is closed. */
  private arrange(): void {
    const { floor, isFine, state } = this, up = (this.zFloor.get(floor ?? 0) ?? 0) + 1.3;
    for (const s of this.shell) s.object.visible = s.level !== undefined ? facadeIsThere(s.level, state) : this.opened === 0 && (floor === null || (s.top ?? 0) <= up);
    for (const [l, g] of this.floors) g.visible = storeyIsThere(l, state);
    for (const o of this.simple) o.visible = !isFine;
    if (this.fine) this.fine.group.visible = isFine;
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  /** Shadows over the whole island, or sharp ones over the fine floor only. */
  private focusLight(): void {
    const { sun, isFine } = this, reach = isFine ? 56 : 110, size = isFine && !this.small ? 4096 : 2048, c = sun.shadow.camera;
    sun.target.position.set(isFine ? -4 : 0, isFine ? (this.zFloor.get(FINE_LEVEL) ?? 0) : 40, isFine ? 9 : 0);
    sun.target.updateMatrixWorld();
    c.left = c.bottom = -reach;
    c.right = c.top = reach;
    c.updateProjectionMatrix();
    sun.shadow.normalBias = isFine ? 0.04 : 0.35;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    this.sunMinute = -100; // places the sun anew
    this.post.gtao.updateGtaoMaterial({ radius: isFine ? 0.8 : 2.2 });
  }

  /** The guided camera goes to its new goal. `ofStory`: a pause stops it. */
  private fly(goal: () => Pose, dur: number, ofStory = false): void {
    this.goal = goal;
    this.flight = this.still || this.slides ? null : { done: 0, dur, from: this.current(), ofStory };
    if (!this.flight) this.pose(goal());
    this.invalidate();
  }

  /** The building opens: the floors glide apart. */
  open(): void {
    if (this.floor !== null) return; // somebody has already opened a floor
    this.spread(1, 1.8);
    this.fly(() => this.home(1), 1.8);
  }

  /** Moves the floors apart (1) or together (0). */
  private spread(to: number, dur: number): void {
    this.opening = null;
    if (this.still || this.slides || this.opened === to) this.setOpen(to);
    else this.opening = { done: 0, dur, from: this.opened, to };
  }

  /** To the roof and back (the story waits meanwhile). Not for somebody who has taken the camera. */
  visitRoof(): void {
    if (!this.following || this.floor !== null || this.still || this.slides) return;
    const target = toThree(ROOF.x, ROOF.y - 2 * ROOF.pitch, roofHeight(ROOF.x) + ROOF.frame + GAP * (ROOF.above + 1 - FIRST_OFFICE + 1));
    this.fly(() => ({ target, azimuth: 24, down: 38, zoom: 2.9 }), TRIP.there, true);
    this.onRoof = TRIP.there + TRIP.stay;
  }

  /** Back to the guided camera and the whole building. */
  follow(): void { this.setFloor(null); }

  /** The camera goes where the page sends it, until the visitor turns it. */
  private guided(): void {
    this.following = true;
    this.cb.onFollow(true);
  }

  private take = (): void => {
    this.flight = null; // the floors go on gliding apart
    this.onRoof = 0;
    if (!this.following) return;
    this.following = false;
    this.cb.onFollow(false);
  };

  /** One floor seen from above in both halves; null: the whole building. */
  setFloor(level: number | null): void {
    const wasFine = this.isFine;
    this.isFine = level === FINE_LEVEL && this.fine !== null;
    this.floor = level;
    this.guided();
    this.near = null;
    this.onRoof = 0;
    if (wasFine !== this.isFine) {
      this.jump = true;
      this.focusLight();
      if (this.isFine && !this.slides) this.probe = new FrameProbe(SETTINGS); // it costs more than the simple building
    }
    this.arrange();
    this.spread(this.isFine ? 0 : 1, 0.8);
    this.cb.onFloor(level, false);
    if (this.isFine && level !== null) {
      const y = this.zFloor.get(level) ?? 0;
      this.fly(() => ({ target: new THREE.Vector3(-4, y - 5, 7), azimuth: AZIMUTH, down: 44, zoom: Math.min((VIEW_SIZE * this.camera.right) / this.camera.top / 98, VIEW_SIZE / 74) }), 0.9);
      return;
    }
    this.fly(level === null ? () => this.home(1) : () => ({
      target: new THREE.Vector3(-3, (this.zFloor.get(level) ?? 0) + GAP * (level - FIRST_OFFICE + 1), 8), azimuth: AZIMUTH, down: 48,
      zoom: Math.min((VIEW_SIZE * this.camera.right) / this.camera.top / 104, VIEW_SIZE / 62),
    }), 0.8);
  }

  /** A place on the fine floor from close by, in both halves; null: the whole floor again. */
  private lookNear(place: THREE.Vector3 | null): void {
    if (!place) {
      this.setFloor(this.floor);
      return;
    }
    // The height is the one the floor comes to rest at: it may still be gliding down. A little beyond the place, so that it lies in the middle.
    const { azimuth } = this.current(), a = rad(azimuth);
    const target = new THREE.Vector3(place.x - Math.sin(a) * 1.2, (this.zFloor.get(FINE_LEVEL) ?? 0) + 0.6, place.z + Math.cos(a) * 1.2);
    this.near = target;
    this.guided();
    this.cb.onFloor(this.floor, true);
    this.fly(() => ({ target, azimuth, down: 33, zoom: VIEW_SIZE / 9.5 }), 0.9);
  }

  /** One step back: from a place to its floor, from a floor to the building. */
  back(): void {
    if (this.near) this.lookNear(null);
    else this.follow();
  }

  private onUp = (e: PointerEvent): void => {
    const d = this.down;
    this.down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return; // a drag, not a click
    for (const side of SIDES) {
      const r = this.stages[side].getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) continue;
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
      const plates = this.halves[side].rooms.map((x) => x.plate).filter((p) => p.parent?.visible && (!this.isFine || p.userData.level === FINE_LEVEL));
      const hit = ray.intersectObjects(plates, false)[0], level = hit?.object.userData.level as number | undefined;
      if (!hit || level === undefined) return;
      if (level !== this.floor) this.setFloor(level);
      else if (this.isFine) this.lookNear(hit.point);
    }
  };

  // ---- drawing

  invalidate = (): void => { this.dirty = Math.max(this.dirty, 3); };

  private resize = (): void => {
    const stage = this.stages.left.getBoundingClientRect();
    const w = Math.max(1, Math.round(stage.width)), h = Math.max(1, Math.round(stage.height));
    this.renderer.setSize(Math.max(1, this.container.clientWidth), Math.max(1, this.container.clientHeight));
    this.post.setSize(w, h, this.renderer.getPixelRatio());
    this.camera.top = VIEW_SIZE / 2;
    this.camera.bottom = -VIEW_SIZE / 2;
    this.camera.right = (VIEW_SIZE / 2) * (w / h);
    this.camera.left = -this.camera.right;
    this.camera.updateProjectionMatrix();
    if (this.floors.size && this.following && !this.flight) this.pose(this.goal());
    this.invalidate();
  };

  private loop = (now: number): void => {
    if (this.stopped) return;
    requestAnimationFrame(this.loop);
    const seconds = Math.min(0.25, (now - (this.last || now)) / 1000);
    this.last = now;
    if (this.opening) {
      this.opening.done += seconds / this.opening.dur;
      const { from, to, done } = this.opening;
      this.setOpen(done >= 1 ? to : from + (to - from) * ease(done));
      if (this.opening.done >= 1) this.opening = null;
    }
    const f = this.flight;
    if (f && !(f.ofStory && this.paused)) {
      f.done += seconds / f.dur;
      const e = ease(Math.min(1, f.done)), to = this.goal(), mix = (a: number, b: number) => a + (b - a) * e;
      if (f.done >= 1) this.flight = null;
      this.pose({
        target: f.from.target.clone().lerp(to.target, e), azimuth: mix(f.from.azimuth, to.azimuth), down: mix(f.from.down, to.down), zoom: mix(f.from.zoom, to.zoom),
      });
    } else if (!f && this.controls.update()) this.invalidate();
    if (this.onRoof > 0 && !this.paused) {
      this.onRoof -= seconds;
      if (this.onRoof <= 0) this.fly(() => this.home(1), 0.8, true);
    }
    if (this.glide(seconds) || (this.playing && !this.still && !this.slides)) this.invalidate();
    if (this.probe) this.measure(now);
    if (this.dirty <= 0) return;
    if (this.slides) {
      if (!this.due()) return;
      this.dirty = 1;
    }
    this.dirty--;
    const t = performance.now();
    this.draw();
    this.lastDraw = { at: performance.now(), took: performance.now() - t };
  };

  /**
   * Whether the page may show something new. A slow machine gets single pictures and is busy with them for at most a quarter of the time;
   * clock and counter then wait for the picture, so that they never contradict it.
   */
  due(): boolean { return !this.slides || performance.now() - this.lastDraw.at >= this.lastDraw.took * 3; }
  /** Seconds of the story that may pass until the next picture: never so many that a sentence or decision is not seen. */
  get most(): number { return this.slides ? 1 : 0.25; }
  /** The visitor has pressed something: show it at once. */
  wake(): void {
    this.lastDraw.at = -Infinity;
    this.invalidate();
  }

  private draw(): void {
    // The sun moves slowly: a new shadow every ten simulated minutes is enough. Both halves use the same one: what casts a shadow (floors,
    // desks, cooling units, the bodies on the fine floor) has the same shape in both; blinds, arms and the simple people cast none.
    if (Math.abs(this.minute - this.sunMinute) >= 10) {
      this.sunMinute = this.minute;
      const d = daylight(sunPosition(DATE, this.minute));
      this.sun.position.copy(this.sun.target.position).addScaledVector(toThree(...d.dir), 450);
      this.backdrop.paint(d);
      this.post.setMood(d, false, false);
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.placeAir();
    const box = this.container.getBoundingClientRect();
    this.renderer.setRenderTarget(null);
    this.renderer.setScissorTest(false);
    this.renderer.clear();
    for (const side of SIDES) {
      for (const s of SIDES) for (const o of this.halves[s].objects) o.visible = s === side && (o.userData.level === undefined || simpleIsThere(o.userData.level as number, this.state));
      if (this.isFine) this.fine?.prepare(side, this.camera.position.clone().sub(this.controls.target).normalize(), this.near !== null);
      const r = this.stages[side].getBoundingClientRect();
      const x = r.left - box.left, y = box.bottom - r.bottom;
      this.renderer.setViewport(x, y, r.width, r.height);
      this.renderer.setScissor(x, y, r.width, r.height);
      this.renderer.setScissorTest(true);
      this.post.render();
    }
  }

  /**
   * The bands cross the facade that shows best how something comes in from the side: it faces the camera a little and leads across the
   * picture. They are turned about their length towards the camera, so they never become a line.
   */
  private placeAir(): void {
    const look = new THREE.Vector3(0, 0, 1).applyQuaternion(this.camera.quaternion), right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const out = (w: Wall) => toThree(Math.sin(rad(w.azimuth)), Math.cos(rad(w.azimuth)), 0);
    const fits = (w: Wall) => Math.abs(out(w).dot(right)) + (out(w).dot(look) > 0.05 ? 1 : 0) + (Math.abs(w.azimuth - this.airFrom) < 2 ? 0.2 : 0);
    const best = [...(this.airWalls.get(AIR_LEVELS[0]) ?? [])].sort((a, b) => fits(b) - fits(a))[0];
    if (best) this.airFrom = best.azimuth;
    const m = new THREE.Matrix4(), y = new THREE.Vector3();
    const amounts = { left: bandsAt(this.halves.left.amount), right: bandsAt(this.halves.right.amount) };
    AIR_LEVELS.forEach((level, k) => {
      const wall = this.airWalls.get(level)?.find((w) => Math.abs(w.azimuth - this.airFrom) < 2);
      const z = wall ? out(wall) : look; // the geometry goes in along −z
      const x = new THREE.Vector3().crossVectors(look, z).normalize();
      if (x.dot(this.airAcross) < 0) x.negate();
      if (k === 0) this.airAcross.copy(x);
      y.crossVectors(z, x);
      m.makeBasis(x.multiplyScalar(BAND.width), y, z.clone().multiplyScalar(BAND.out + BAND.in));
      for (const side of SIDES) {
        const half = this.halves[side], air = half.air[k];
        if (!air) continue;
        if (wall) m.setPosition(toThree((wall.from[0] + wall.to[0]) / 2, (wall.from[1] + wall.to[1]) / 2, air.y).addScaledVector(z, (BAND.out - BAND.in) / 2));
        air.mesh.setMatrixAt(0, m);
        const there = wall && this.floor === null ? (amounts[side][k] ?? 0) * this.opened : 0; // not with one floor open: there the number would mislead
        air.there.setX(0, there);
        air.mesh.scale.setScalar(there > 0 ? 1 : 0);
        air.mesh.instanceMatrix.needsUpdate = air.there.needsUpdate = true;
      }
    });
  }

  /** Right after loading: ambient occlusion off if that is too slow, then less sharp, then single pictures. */
  private measure(now: number): void {
    if (!this.probe || document.visibilityState !== 'visible') return;
    this.invalidate();
    const result = this.probe.tick(now);
    if (!result) return;
    this.probe = null;
    if (result.verdict === 'fast') return;
    const { gtao } = this.post;
    if (gtao.enabled && result.verdict === 'slow') gtao.enabled = false;
    else if (gtao.enabled || this.renderer.getPixelRatio() > 1) {
      gtao.enabled = false;
      this.renderer.setPixelRatio(1);
      this.resize();
    } else {
      this.slides = true;
      console.info(`Single pictures instead of movement (${Math.round(result.msPerFrame)} ms per frame).`);
      return;
    }
    this.probe = new FrameProbe(SETTINGS);
  }

  // ---- development only (scene.html?… in `npm run dev`, window.__scene)

  /** One picture now, with everything that glides at its end, as a PNG data URL. */
  capture(): string {
    for (let i = 0; i < 40; i++) this.glide(0.25);
    this.draw();
    return this.renderer.domElement.toDataURL('image/png');
  }

  /** Milliseconds per frame, both halves, waiting for the graphics card. */
  frameTime(frames = 40): number {
    const gl = this.renderer.getContext(), px = new Uint8Array(4), t = performance.now();
    for (let i = 0; i < frames; i++) {
      this.draw();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    }
    return (performance.now() - t) / frames;
  }

  /**
   * How many of the 1,120 people show at least `share` of their figure in the picture as it is now, and the size of a whole figure in
   * pixels (the 90th percentile without the building, because people also hide each other).
   */
  visiblePeople(share = 0.25): { seen: number; of: number; pixels: number } {
    const w = this.stages.left.clientWidth * 2, h = this.stages.left.clientHeight * 2;
    const target = new THREE.WebGLRenderTarget(w, h);
    const half = this.halves.left, undo: (() => void)[] = [];
    for (const s of SIDES) for (const o of this.halves[s].objects) o.visible = s === 'left';
    for (const a of half.air) a.mesh.visible = false;
    const people = new Set<THREE.Object3D>(half.people.map((p) => p.mesh));
    const black = new THREE.MeshBasicMaterial({ color: '#000000' });
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || people.has(m)) return;
      const before = m.material;
      m.material = black;
      undo.push(() => { m.material = before; });
    });
    // Every person gets a colour of their own; counting its pixels with and without the rest of the building.
    let id = 0;
    const white = new THREE.MeshBasicMaterial({ color: '#ffffff' }), c = new THREE.Color();
    for (const { mesh, wings } of half.people) {
      const before = mesh.material, colours = mesh.instanceColor?.array.slice();
      mesh.material = white;
      wings.forEach((_, i) => {
        id++;
        mesh.setColorAt(i, c.setRGB((id >> 8) / 255, (id & 255) / 255, 1, THREE.LinearSRGBColorSpace));
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      undo.push(() => {
        mesh.material = before;
        if (colours && mesh.instanceColor) {
          mesh.instanceColor.array.set(colours);
          mesh.instanceColor.needsUpdate = true;
        }
      });
    }
    const background = this.scene.background;
    this.scene.background = null;
    const count = () => {
      this.renderer.setRenderTarget(target);
      this.renderer.setScissorTest(false);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      const px = new Uint8Array(w * h * 4), n = new Uint32Array(65536);
      this.renderer.readRenderTargetPixels(target, 0, 0, w, h, px);
      for (let i = 0; i < px.length; i += 4) if (px[i + 2] === 255) n[(px[i] ?? 0) * 256 + (px[i + 1] ?? 0)]!++;
      return n;
    };
    const seen = count();
    black.colorWrite = black.depthWrite = false;
    const full = count();
    this.renderer.setRenderTarget(null);
    this.scene.background = background;
    undo.forEach((f) => f());
    target.dispose();
    this.invalidate();
    const whole = [...full.slice(1, id + 1)].sort((a, b) => a - b)[Math.floor(id * 0.9)] ?? 0;
    return { seen: [...seen.slice(1, id + 1)].filter((n) => n >= share * whole).length, of: id, pixels: Math.round(whole / 4) };
  }
}
