/**
 * The 3D part of cooling.html: the building of public/edge.glb as an architecture model, on the page's own ground (the canvas is
 * transparent), without its surroundings. The office floors glide apart without facades and ceilings, so one can look at the people
 * (FarFloor.ts); one floor at a time can be looked at from close by, in full quality, on top of the closed building (NearFloor.ts). The only
 * strong colour is the temperature (ramp.ts). See docs/VIEWER.md › The cooling failure.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Manifest } from '../data/types';
import { createPost, type Post } from '../viewer/look';
import { FrameProbe, PROBE } from '../viewer/quality';
import { sunPosition, daylight } from '../viewer/sun';
import { FarFloor } from './FarFloor';
import { Kit } from './kit';
import { DATE, type Moment, UNITS, WINGS } from './model';
import { NearFloor } from './NearFloor';
import { type FloorPlacements, placementsOf } from './placements';
import { toThree } from './shapes';
import { facadeIsThere, simpleIsThere, storeyIsThere, type ViewState } from './views';

/** The two lowest floors stay closed, as the base of the building. */
const FIRST_OFFICE = 2;
/** Metres between the floors when the building is open. */
const GAP = 4.5;
/** Looking from the north-north-east, down at the floors (degrees). */
const AZIMUTH = 24, DOWN = 22;
/** Metres of picture height at zoom 1. */
const VIEW_SIZE = 100;
/** The cooling units stand in a row on the roof of the east wing, on a frame above the solar panels. */
const ROOF = { x: 30.5, y: 8, pitch: 4.3, frame: 1.4, above: 12 };
const roofHeight = (x: number) => 59.3 - 0.117 * (x + 46.9); // as in model/Skripte/layout.py
/** Empty CSS pixels above the building for the label of the stopped units, and the air around it. */
const HEADROOM = 34, MARGIN = 1.04;

/** At least 20 pictures a second are wanted; only what is slower gets cheaper rendering. */
const SETTINGS = { ...PROBE, slowMs: 50, verySlowMs: 130 };

/** Parts of the model that are not the building. */
const SURROUNDINGS = /^(Baum_|Gehwege|Gelaende|Gleise|Gruen|Insel_Sockel|Laternen|Nachbar_|Radwege|Sockelplatte|Strassen|Wasser)/;
/** Metres the storey of a level lies higher when the building is open. */
const liftOf = (level: number) => (level >= FIRST_OFFICE ? GAP * (level - FIRST_OFFICE + 1) : 0);

/** The model in card and paper: its materials by name. Whatever is missing here keeps its colour. */
const PAPER: Record<string, string> = {
  R_Fassade: '#f2f0ec', R_Rahmen: '#f2f0ec', R_Glas: '#a6b0bd', R_Glas_Innen: '#a6b0bd', R_Solar: '#9ba6ba', R_Dach: '#cfd3d9', R_Dach_Gruen: '#cfd3d9',
  R_Decke: '#d6d9de', R_Technik: '#c3c8cf', R_Pflaster: '#dcdee2', R_Atriumboden: '#dcdee2', R_Parkett: '#dcdee2', R_Holz: '#cfd3d9', R_Baum: '#cfd3d9',
  R_Stamm: '#cfd3d9', R_Topf: '#cfd3d9', R_Sofa: '#cfd3d9',
};

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const rad = THREE.MathUtils.degToRad;

/**
 * The building's footprint, blurred, as its shadow on the page: calmer than the shadows of thirteen storeys apart. Drawn with a canvas'
 * shadow, which every browser blurs.
 */
function contactShadow(outlines: readonly (readonly [number, number])[][], z: number): THREE.Mesh {
  const size = 256, span = 160, far = 1000, c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const k = size / span;
    g.shadowColor = '#000';
    g.shadowBlur = 8 * k;
    g.shadowOffsetX = far;
    g.setTransform(k, 0, 0, -k, size / 2 - far, size / 2);
    g.beginPath();
    for (const o of outlines) {
      o.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    }
    g.fill();
  }
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(span, span).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.2, depthWrite: false }),
  );
  mesh.position.y = z;
  mesh.userData.noAO = true;
  return mesh;
}

interface Pose { target: THREE.Vector3; azimuth: number; down: number; zoom: number }

export interface SceneViewCallbacks {
  /** `near`: the visitor looks at one place of this floor from close by. */
  onFloor: (level: number | null, near: boolean) => void;
  onContextLost: () => void;
}

/** Where the stopped cooling units are and where the building ends above them, in CSS pixels of the stage. */
export interface Anchor { x: number; y: number; top: number }

const materialName = (o: THREE.Object3D): string => {
  const m = (o as THREE.Mesh).material as THREE.Material | undefined;
  return (o as THREE.Mesh).isMesh && m ? m.name : '';
};

export class SceneView {
  /** The clock of the day is running: draw all the time, fans turn. */
  playing = false;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 3000);
  private controls: OrbitControls;
  private post: Post;
  private sun = new THREE.DirectionalLight('#fff4e6', 1.5);
  /** The soft shadow of the building on the page. */
  private shadow: THREE.Mesh | null = null;
  /** The corners of every storey's outline, for fitting the building into the picture; `level`: the storey it moves with. */
  private corners: { at: THREE.Vector3; level: number }[] = [];
  /** The office floors, and one storey more for the roof. */
  private floors = new Map<number, THREE.Group>();
  private zFloor = new Map<number, number>();
  /** 0 closed … 1 floors apart. */
  private opened = 0;
  private floor: number | null = null;
  private following = true;
  /** Where the guided camera belongs; a function, because it depends on the size of the window. */
  private goal = (): Pose => this.home(this.opening ? 1 : this.opened);
  /** `free`: the visitor has taken over meanwhile. Turning, only place and zoom still glide to their goal; zooming, only the place. */
  private flight: { done: number; dur: number; from: Pose; free?: 'turning' | 'zooming' } | null = null;
  private opening: { done: number; dur: number; from: number; to: number } | null = null;
  /** What is only there while the building is closed: facades, glass and ceilings of a level, and parts of the atrium up to a height. */
  private shell: { object: THREE.Object3D; level?: number; top?: number }[] = [];
  private kit!: Kit;
  private plans = new Map<number, FloorPlacements>();
  private far = new Map<number, FarFloor>();
  /** The floor looked at, in full quality, once its light is loaded. */
  private close: NearFloor | null = null;
  private units!: { cases: THREE.InstancedMesh; fans: THREE.InstancedMesh[]; crosses: THREE.Group[]; group: THREE.Group };
  private turned = 0;
  /** A place on the floor that is looked at from close by. */
  private near: THREE.Vector3 | null = null;
  private dirty = 3;
  private probe: FrameProbe | null = null;
  /** Too slow even at the lowest settings: single pictures instead of movement. */
  private slides = false;
  private lastDraw = { at: 0, took: 0 };
  private last = 0;
  private jump = false;
  private minute = 0;
  private moment: Moment | null = null;
  /** How bright the lamps are (0 … 1): glides. */
  private light = 1;
  private sunMinute = -1;
  private stopped = false;
  private loads = 0;
  private deskShown = -1;
  /** The corners of the roof's box, without the floors apart. */
  private roof = new THREE.Box3();
  /** Phones and tablets have little memory on the graphics card. */
  private small = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
  private down: { x: number; y: number } | null = null;

  /** `stage`: the element the canvas fills. `still`: no movement (reduced motion). */
  constructor(private stage: HTMLElement, private still: boolean, private cb: SceneViewCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setClearAlpha(0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // only when the sun or the floors have moved (see draw)
    stage.prepend(this.renderer.domElement);
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.setAttribute('role', 'img');
    this.renderer.domElement.setAttribute('aria-label', 'The building in 3D, coloured by temperature. Arrow keys turn it and go through its floors, Enter goes to a desk, Escape goes back.');

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;
    pmrem.dispose();
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#b7bfcb', 1.7));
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

    const el = this.renderer.domElement;
    this.controls = new OrbitControls(this.camera, el);
    this.controls.enablePan = false;
    el.style.touchAction = 'pan-y'; // on phones a finger going up or down scrolls the page, sideways it turns the building
    this.controls.enableDamping = !still;
    this.controls.maxPolarAngle = rad(86);
    this.controls.addEventListener('change', this.invalidate);
    this.post = createPost(this.renderer, this.scene, this.camera);
    // Daylight on paper: no glow. The colours of the floors stay as ramp.ts says, so no tone mapping either.
    this.post.bloom.enabled = false;
    this.post.gtao.blendIntensity = 0.75;

    const sizes = new ResizeObserver(this.resize);
    sizes.observe(stage);
    el.addEventListener('pointerdown', (e) => { this.down = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointercancel', () => { this.down = null; }); // the finger scrolls the page
    // The camera is the visitor's once it has really been turned or zoomed, not with every click or touch.
    el.addEventListener('pointermove', (e) => {
      if (!this.down) return;
      const x = Math.abs(e.clientX - this.down.x), y = Math.abs(e.clientY - this.down.y);
      if (e.pointerType === 'touch' ? x > 8 && x > y : Math.hypot(x, y) > 5) this.take();
    });
    el.addEventListener('wheel', () => this.take('zooming'), { passive: true });
    el.addEventListener('pointerup', this.onUp);
    const again = () => { if (this.probe) this.measureAnew(); };
    document.addEventListener('visibilitychange', again);
    el.addEventListener('webglcontextlost', () => {
      this.stopped = true;
      sizes.disconnect();
      document.removeEventListener('visibilitychange', again);
      cb.onContextLost();
    });
  }

  async load(modelUrl: string, manifest: Manifest): Promise<void> {
    const [{ scene: root }, kit] = await Promise.all([new GLTFLoader().loadAsync(modelUrl), Kit.load()]);
    this.kit = kit;
    const office = manifest.floors.map((f) => f.level).filter((l) => l >= FIRST_OFFICE);
    for (const f of manifest.floors) this.zFloor.set(f.level, f.zFloor);
    for (const level of [...office, Math.max(...office) + 1]) {
      const group = new THREE.Group();
      this.floors.set(level, group);
      this.scene.add(group);
    }
    for (const o of [...root.children]) if (SURROUNDINGS.test(o.name)) root.remove(o);
    this.paper(root);
    this.scene.add(root);
    root.updateMatrixWorld(true);
    const roof = Math.max(...office) + 1;
    this.corners = manifest.floors.flatMap((f) => f.wings.flatMap((w) => w.outline.flatMap(([x, y]) =>
      [{ at: toThree(x, y, f.zFloor), level: f.level }, { at: toThree(x, y, f.zTop), level: f.level + 1 === roof ? roof : f.level }])));
    this.shadow = contactShadow(manifest.floors[0]?.wings.map((w) => w.outline) ?? [], (manifest.floors[0]?.zBottom ?? 0) - 0.05);
    this.scene.add(this.shadow);
    for (const o of [...root.children]) {
      const [, digits, inside] = /^Etage_(\d\d)(_Innen)?$/.exec(o.name) ?? [];
      const level = Number(digits);
      if (o.name.startsWith('Atrium_') && o.name !== 'Atrium_Boden') this.atrium(o);
      else if (digits && level >= FIRST_OFFICE) this.openFloor(o, level, !!inside);
      else o.traverse((c) => { c.castShadow = c.receiveShadow = true; });
    }
    this.roof.setFromObject(this.floors.get(ROOF.above + 1) as THREE.Group);
    for (const level of office) {
      const plan = placementsOf(manifest, level, WINGS), far = new FarFloor(kit, plan);
      this.plans.set(level, plan);
      this.far.set(level, far);
      this.floors.get(level)?.add(far.group);
    }
    this.addUnits();
    this.moment = null; // dress everybody with the next show()
    this.resize();
    this.pose(this.goal());
    this.setOpen(0);
    this.measureAnew();
  }

  // ---- building the scene

  private paper(root: THREE.Object3D): void {
    root.traverse((c) => {
      const colour = PAPER[materialName(c)];
      if (!colour) return;
      const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
      m.color.set(colour);
      m.map = null;
      m.emissive?.set('#000000');
      m.metalness = 0;
      m.roughness = 0.9;
      m.needsUpdate = true;
    });
  }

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
    const parts: THREE.Object3D[] = [];
    node.traverse((c) => { if (materialName(c)) parts.push(c); });
    const hasRoof = parts.some((c) => materialName(c) === 'R_Dach');
    for (const c of parts) {
      const name = materialName(c);
      c.receiveShadow = true;
      if (inside) c.visible = false; // the rooms come from FarFloor and NearFloor
      else if (hasRoof && /^R_(Dach|Technik|Solar)$/.test(name)) {
        c.castShadow = true;
        this.floors.get(level + 1)?.attach(c); // the roof lies one storey above, as far apart as everything else
      } else {
        c.castShadow = true;
        this.shell.push({ object: c, level });
      }
    }
  }

  /** Five cooling units on the roof; the last ones have stopped, stand in front, are dark and carry a red cross. */
  private addUnits(): void {
    const places = Array.from({ length: UNITS.all }, (_, i) => new THREE.Matrix4().setPosition(this.unit(i))), group = new THREE.Group();
    this.floors.get(ROOF.above + 1)?.add(group);
    const cases = this.kit.put('Cooler', places, group).find((m) => (m.material as THREE.Material).name === 'Tint_Case');
    if (!cases) throw new Error('The cooling unit has no case.');
    const c = new THREE.Color();
    places.forEach((_, i) => cases.setColorAt(i, c.set(i >= UNITS.left ? '#3c434d' : '#dfe6ee')));
    const fans = this.kit.put('Cooler_Fan', places, group, false);
    const bar = new THREE.BoxGeometry(4.6, 0.22, 0.75), edge = new THREE.BoxGeometry(5, 0.1, 1.15), red = new THREE.MeshBasicMaterial({ color: '#d7261e', depthTest: false, transparent: true }), white = new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true });
    const crosses = places.map((_, i) => {
      const cross = new THREE.Group();
      for (const a of [Math.PI / 4, -Math.PI / 4]) {
        const b = new THREE.Mesh(bar, red), e = new THREE.Mesh(edge, white);
        b.rotation.y = e.rotation.y = a;
        e.position.y = -0.1;
        e.renderOrder = 5;
        b.renderOrder = 6;
        cross.add(e, b);
      }
      cross.visible = i >= UNITS.left;
      group.add(cross);
      return cross;
    });
    this.units = { cases, fans, crosses, group };
  }

  private unit = (i: number) => toThree(ROOF.x, ROOF.y - (UNITS.all - 1 - i) * ROOF.pitch, roofHeight(ROOF.x) + ROOF.frame);

  /** The crosses face the camera. Near the roof every stopped unit has its own; from far away they meet in one large cross. */
  private raiseCrosses(): void {
    const far = THREE.MathUtils.clamp((1.8 - this.camera.zoom) / 0.3, 0, 1);
    const facing = this.camera.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    const stopped = UNITS.all - UNITS.left, y = roofHeight(ROOF.x) + ROOF.frame + 2.95;
    this.units.crosses.forEach((x, i) => {
      const own = (UNITS.all - 1 - i) * ROOF.pitch, middle = ((stopped - 1) / 2) * ROOF.pitch;
      x.quaternion.copy(facing);
      x.scale.setScalar(1 + far);
      x.position.copy(toThree(ROOF.x, ROOF.y - THREE.MathUtils.lerp(own, middle, far), y + 2 * far));
    });
  }

  /** Fans of the units that still run. */
  private turnFans(): void {
    const m = new THREE.Matrix4(), spin = new THREE.Matrix4();
    for (const mesh of this.units.fans) {
      for (let i = 0; i < UNITS.left; i++) mesh.setMatrixAt(i, m.setPosition(this.unit(i)).clone().multiply(spin.makeRotationY(this.turned + i)));
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Loads the floor that is looked at in full quality; until then, and without its files, it stays simple. */
  private async loadClose(level: number): Promise<void> {
    const plan = this.plans.get(level);
    if (!plan || this.close?.level === level) return;
    const load = ++this.loads;
    try {
      const close = await NearFloor.load(this.kit, plan);
      if (this.stopped || this.floor !== level || load !== this.loads) {
        close.dispose();
        return;
      }
      this.close?.dispose();
      this.close = close;
      this.floors.get(level)?.add(close.group);
      this.jump = true;
      this.arrange();
      this.measureAnew();
    } catch (e) {
      console.warn(`Level ${level} stays simple.`, e);
    }
  }
  /** The floor looked at is there in full quality. */
  private get isClose(): boolean { return this.close !== null && this.close.level === this.floor; }
  private get state(): ViewState { return { floor: this.floor, opened: this.opened, close: this.isClose }; }

  // ---- what is shown

  // ---- what is shown

  /** The minute on the clock and the step of the calculation that is shown. */
  show(minute: number, moment: Moment): void {
    this.minute = minute;
    if (this.moment === moment) return;
    this.moment = moment;
    for (const f of this.far.values()) f.dress(moment);
    this.invalidate();
  }

  /** What glides after a switch: temperatures, blinds, lamps, people; and the fans. Returns whether something still moves. */
  private glide(seconds: number): boolean {
    const m = this.moment;
    if (!m) return false;
    let moving = false;
    const jump = this.still || this.slides || this.jump;
    if (Math.abs(m.light - this.light) > 0.004 && !jump) {
      this.light += (m.light - this.light) * Math.min(1, seconds * 6);
      moving = true;
    } else this.light = m.light;
    if (this.playing && !this.still && !this.slides && this.units) {
      this.turned += seconds * 7;
      this.turnFans();
    }
    for (const f of this.far.values()) if (f.update(m, seconds, jump)) moving = true;
    if (this.isClose && this.close) {
      const moves = this.playing && !this.still && !this.slides;
      if (this.close.update(m, seconds, moves, jump, this.still || this.slides)) moving = true;
    }
    this.jump = false;
    return moving;
  }

  /** Where the label of the stopped units belongs; null while one floor is looked at. */
  anchor(): Anchor | null {
    if (this.floor !== null || !this.units) return null;
    const w = this.stage.clientWidth, h = this.stage.clientHeight, lift = this.units.group.parent?.position.y ?? 0;
    const at = (v: THREE.Vector3) => {
      const p = v.project(this.camera);
      return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h };
    };
    const middle = at(this.unit(UNITS.all - 1).lerp(this.unit(UNITS.left), 0.5).add(new THREE.Vector3(0, 5 + lift, 0)));
    const { min, max } = this.roof;
    const top = Math.min(...[min.x, max.x].flatMap((x) => [min.z, max.z].map((z) => at(new THREE.Vector3(x, max.y + lift, z)).y)));
    return { x: middle.x, y: middle.y, top };
  }

  // ---- camera

  /** The whole building, as large as fits, seen from the guided direction: fitted to the corners of its storeys. */
  private home(open: number): Pose {
    const points = this.corners.map(({ at, level }) => new THREE.Vector3(at.x, at.y + open * liftOf(level), at.z));
    return this.fit(points, AZIMUTH, DOWN, HEADROOM);
  }

  /** The pose in which the points fill the picture, with `headroom` CSS pixels free above them. */
  private fit(points: THREE.Vector3[], azimuth: number, down: number, headroom: number): Pose {
    const a = rad(azimuth), e = rad(down);
    const out = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), out).normalize(), up = new THREE.Vector3().crossVectors(out, right);
    const u = [Infinity, -Infinity], v = [Infinity, -Infinity], middle = new THREE.Vector3();
    for (const p of points) {
      middle.addScaledVector(p, 1 / points.length);
      for (const [range, axis] of [[u, right], [v, up]] as const) {
        range[0] = Math.min(range[0] as number, p.dot(axis));
        range[1] = Math.max(range[1] as number, p.dot(axis));
      }
    }
    const [u0 = 0, u1 = 0] = u, [v0 = 0, v1 = 0] = v, aspect = this.camera.right / this.camera.top;
    const room = headroom / Math.max(1, this.stage.clientHeight);
    const zoom = Math.min((VIEW_SIZE * (1 - room)) / (v1 - v0), (VIEW_SIZE * aspect) / (u1 - u0)) / MARGIN;
    // Aim higher by half the headroom, so that the building stands lower.
    const lift = (room * VIEW_SIZE) / zoom / 2;
    const target = middle.clone().addScaledVector(right, (u0 + u1) / 2 - middle.dot(right)).addScaledVector(up, (v0 + v1) / 2 + lift - middle.dot(up));
    return { target, azimuth, down, zoom };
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
    for (const [level, g] of this.floors) g.position.y = open * liftOf(level);
    this.arrange();
  }

  /** What there is to see: everything, or one floor without those above it. Below that floor the building is closed. */
  private arrange(): void {
    const { floor, state } = this, up = (this.zFloor.get(floor ?? 0) ?? 0) + 1.3;
    for (const s of this.shell) s.object.visible = s.level !== undefined ? facadeIsThere(s.level, state) : this.opened === 0 && (floor === null || (s.top ?? 0) <= up);
    for (const [l, g] of this.floors) g.visible = storeyIsThere(l, state);
    for (const [l, f] of this.far) f.group.visible = this.opened > 0 || floor !== null ? simpleIsThere(l, state) : false;
    if (this.close) this.close.group.visible = this.isClose;
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  /** Shadows over the whole island, or sharp ones over the floor looked at only. */
  private focusLight(): void {
    const { sun, floor } = this, reach = floor !== null ? 56 : 110, size = floor !== null && !this.small ? 4096 : 2048, c = sun.shadow.camera;
    if (floor === null) sun.target.position.set(0, 40, 0);
    else sun.target.position.set(-4, this.zFloor.get(floor) ?? 0, 9);
    sun.target.updateMatrixWorld();
    c.left = c.bottom = -reach;
    c.right = c.top = reach;
    c.updateProjectionMatrix();
    sun.shadow.normalBias = floor !== null ? 0.04 : 0.35;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    this.sunMinute = -100; // places the sun anew
    this.post.gtao.updateGtaoMaterial({ radius: floor !== null ? 0.8 : 2.2 });
  }

  /** The guided camera goes to its new goal. */
  private fly(goal: () => Pose, dur: number): void {
    this.goal = goal;
    this.flight = this.still || this.slides ? null : { done: 0, dur, from: this.current() };
    if (!this.flight) this.pose(goal());
    this.invalidate();
  }

  /** The building opens: the floors glide apart. */
  open(): void {
    if (this.floor !== null) return; // somebody has already opened a floor
    this.spread(1, 1.6);
    this.fly(() => this.home(1), 1.6);
  }

  /** Moves the floors apart (1) or together (0). */
  private spread(to: number, dur: number): void {
    this.opening = null;
    if (this.still || this.slides || this.opened === to) {
      this.setOpen(to);
      this.measureAnew();
    } else this.opening = { done: 0, dur, from: this.opened, to };
  }

  /** Back to the guided camera and the whole building. */
  follow(): void { this.setFloor(null); }

  private take = (how: 'turning' | 'zooming' = 'turning'): void => {
    // A camera on its way still arrives, or the building would stay small in a corner of the picture.
    if (this.flight && this.flight.free !== 'zooming') this.flight = this.flight.free === how ? this.flight : { ...this.flight, free: how };
    this.following = false;
  };

  /** One floor seen from above; null: the whole building. */
  setFloor(level: number | null): void {
    const before = this.floor;
    this.floor = level;
    this.following = true;
    this.near = null;
    if (level === null && this.close) {
      this.close.dispose();
      this.close = null;
    }
    if (before !== level) {
      this.jump = true;
      this.focusLight();
    }
    this.arrange();
    this.spread(level === null ? 1 : 0, 0.8);
    this.cb.onFloor(level, false);
    if (level === null) {
      this.fly(() => this.home(1), 0.8);
      return;
    }
    void this.loadClose(level);
    const points = this.corners.filter((c) => c.level === level).map((c) => c.at);
    this.fly(() => this.fit(points, AZIMUTH, 44, 0), 0.9);
  }

  /** A place on the floor from close by; null: the whole floor again. */
  private lookNear(place: THREE.Vector3 | null): void {
    if (!place) {
      this.setFloor(this.floor);
      return;
    }
    // The height is the one the floor comes to rest at: it may still be gliding down. A little beyond the place, so that it lies in the middle.
    const { azimuth } = this.current(), a = rad(azimuth);
    const target = new THREE.Vector3(place.x - Math.sin(a) * 1.2, (this.zFloor.get(this.floor ?? 0) ?? 0) + 0.6, place.z + Math.cos(a) * 1.2);
    this.near = target;
    this.following = true;
    this.cb.onFloor(this.floor, true);
    this.fly(() => ({ target, azimuth, down: 33, zoom: VIEW_SIZE / 9.5 }), 0.9);
  }

  /** The floor being looked at; null: the whole building. */
  get level(): number | null { return this.floor; }

  /** Turns the building by so many degrees (keyboard). */
  turn(degrees: number): void {
    this.take();
    const from = this.current();
    this.pose({ ...from, azimuth: from.azimuth + degrees });
  }

  /** The next group of desks of the open floor from close by (keyboard). */
  nextDesk(): void {
    const groups = this.plans.get(this.floor ?? -1)?.lamps ?? [];
    this.deskShown = this.near ? (this.deskShown + 1) % Math.max(1, groups.length) : 0;
    const g = groups[this.deskShown];
    if (g) this.lookNear(toThree(g.x, g.y, 0));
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
    if (this.opened === 0 && this.floor === null) return; // still closed
    const r = this.renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    const tops = this.floor === null ? [...this.far.values()].flatMap((f) => f.tops) : (this.far.get(this.floor)?.tops ?? []);
    const hit = ray.intersectObjects(tops, false)[0], level = hit?.object.userData.level as number | undefined;
    if (!hit || level === undefined) return;
    if (level !== this.floor) this.setFloor(level);
    else this.lookNear(hit.point);
  };

  // ---- drawing

  invalidate = (): void => { this.dirty = Math.max(this.dirty, 3); };

  private resize = (): void => {
    const w = Math.max(1, this.stage.clientWidth), h = Math.max(1, this.stage.clientHeight);
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h, this.renderer.getPixelRatio());
    this.camera.top = VIEW_SIZE / 2;
    this.camera.bottom = -VIEW_SIZE / 2;
    this.camera.right = (VIEW_SIZE / 2) * (w / h);
    this.camera.left = -this.camera.right;
    this.camera.updateProjectionMatrix();
    if (this.floors.size && this.following && !this.flight) this.pose(this.goal());
    this.invalidate();
  };

  /** One step and, if something has changed, one picture. The page calls it right after it has set clock and counters, so they appear together. */
  frame(now: number): void {
    if (this.stopped) return;
    const seconds = Math.min(0.25, (now - (this.last || now)) / 1000);
    this.last = now;
    if (this.opening) {
      this.opening.done += seconds / this.opening.dur;
      const { from, to, done } = this.opening;
      this.setOpen(done >= 1 ? to : from + (to - from) * ease(done));
      if (this.opening.done >= 1) {
        this.opening = null;
        this.measureAnew(); // the closed building is much cheaper
      }
    }
    const f = this.flight;
    if (f) {
      f.done += seconds / f.dur;
      if (f.free) this.controls.update();
      const e = ease(Math.min(1, f.done)), to = this.goal(), own = f.free ? this.current() : null, mix = (a: number, b: number) => a + (b - a) * e;
      if (f.done >= 1) this.flight = null;
      this.pose({
        target: f.from.target.clone().lerp(to.target, e), azimuth: own?.azimuth ?? mix(f.from.azimuth, to.azimuth), down: own?.down ?? mix(f.from.down, to.down),
        zoom: own && f.free === 'zooming' ? own.zoom : mix(f.from.zoom, to.zoom),
      });
    } else if (this.controls.update()) this.invalidate();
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
  }

  /**
   * Whether the page may show something new. A slow machine gets single pictures and is busy with them for at most a quarter of the time;
   * clock and numbers then wait for the picture, so that they never contradict it.
   */
  due(): boolean { return !this.slides || performance.now() - this.lastDraw.at >= this.lastDraw.took * 3; }
  /** Seconds of the day's clock that may pass until the next picture: never so many that a step of the demonstration is not seen. */
  get most(): number { return this.slides ? 1 : 0.25; }
  /** The visitor has pressed something: show it at once. */
  wake(): void {
    this.lastDraw.at = -Infinity;
    this.invalidate();
  }

  private draw(): void {
    // The sun moves slowly: a new shadow every ten simulated minutes is enough.
    if (Math.abs(this.minute - this.sunMinute) >= 10) {
      this.sunMinute = this.minute;
      const d = daylight(sunPosition(DATE, this.minute));
      this.sun.position.copy(this.sun.target.position).addScaledVector(toThree(...d.dir), 450);
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.raiseCrosses();
    const way = this.camera.position.clone().sub(this.controls.target).normalize();
    this.kit.setLamps(this.light);
    for (const f of this.far.values()) if (f.group.visible) f.prepare(way);
    if (this.isClose) this.close?.prepare(way);
    if (this.shadow) this.shadow.visible = this.floor === null;
    this.post.render();
  }

  /** Whenever there is much more to draw than before: closed, then open, then a floor. */
  private measureAnew(): void { if (!this.slides) this.probe = new FrameProbe(SETTINGS); }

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
    this.measureAnew();
  }

  // ---- development only (`npm run dev`, window.__scene)

  /** One picture now, with everything that glides at its end, as a PNG data URL. */
  capture(): string {
    for (let i = 0; i < 40; i++) this.glide(0.25);
    this.draw();
    return this.renderer.domElement.toDataURL('image/png');
  }

  /** Milliseconds per frame, waiting for the graphics card. */
  frameTime(frames = 40): number {
    const gl = this.renderer.getContext(), px = new Uint8Array(4), t = performance.now();
    for (let i = 0; i < frames; i++) {
      this.draw();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    }
    return (performance.now() - t) / frames;
  }
}
