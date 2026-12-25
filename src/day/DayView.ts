/**
 * The normal day in 3D (docs/specs/2026-12-25-normal-day.md): the building opened floor by floor, seen from the south, where the entrance is.
 * Everybody of the day file (format.ts) is where they are at the time on the clock; lifts really carry them. One can look at the whole building,
 * at one floor, or go with one person. See docs/VIEWER.md › The day.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Manifest } from '../data/types';
import { Kit } from '../scene/kit';
import { hash, lookOfPerson } from '../scene/people';
import { inside } from '../scene/placements';
import { toThree } from '../scene/shapes';
import { createPost, type Post } from '../viewer/look';
import { FrameProbe, PROBE } from '../viewer/quality';
import { daylight, sunPosition } from '../viewer/sun';
import { Crowd } from './crowd';
import { FloorView } from './FloorView';
import { type Building, type DayFile, type DayPerson, type Doing, fromOf, lastBegun, liftAt, type Whereabouts, whereIs } from './format';
import { Trails } from './Trails';
import { buildingOf, type Core, coresOf, dayFloor, ENTRANCE } from './plan';

/** What people are doing, as the colour of their clothes; the page's legend has the same. */
export const COLOURS: Record<Doing, string> = { desk: '#43546d', moving: '#1457d9', meeting: '#c0318c', lunch: '#e07b00', cleaning: '#0c9c8a' };

const AZIMUTH = 157;
const LOOK = { building: 27, floor: 40, upright: 58, person: 34 };
/** Seconds of a flight from one view to the next. */
const FLIGHT = 1.3;
const SETTINGS = { ...PROBE, slowMs: 40, verySlowMs: 130 };
const SURROUNDINGS = /^(Baum_|Gehwege|Gelaende|Gleise|Gruen|Insel_Sockel|Laternen|Nachbar_|Radwege|Sockelplatte|Strassen|Wasser)/;
/** The closed model in card and paper, as on the start page (SceneView.ts › PAPER). */
const PAPER: Record<string, string> = { R_Glas: '#a6b0bd', R_Glas_Innen: '#a6b0bd', R_Solar: '#9ba6ba', R_Fassade: '#f2f0ec', R_Rahmen: '#f2f0ec', R_Technik: '#c3c8cf' };
const rad = THREE.MathUtils.degToRad, clamp = THREE.MathUtils.clamp;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export interface Insets { left: number; right: number; top: number; bottom: number }
interface Pose { target: THREE.Vector3; azimuth: number; down: number; zoom: number }
export type Subject = { kind: 'building' } | { kind: 'floor'; level: number } | { kind: 'person'; person: DayPerson };
export interface FloorTag { level: number; x: number; y: number; people: number }

export interface DayViewCallbacks {
  onSubject: (s: Subject) => void;
  onContextLost: () => void;
}

export class DayView {
  subject: Subject = { kind: 'building' };
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  /** One unit of the camera is one CSS pixel; the zoom is pixels per metre. */
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000);
  private controls: OrbitControls;
  private post: Post;
  private fine = true;
  private sun = new THREE.DirectionalLight('#fff4e6', 1.4);
  private sky = new THREE.HemisphereLight('#ffffff', '#aeb7c5', 1.9);
  private day!: DayFile;
  private building!: Building;
  private cores: Core[] = [];
  private floors: FloorView[] = [];
  private zOf: number[] = [];
  private crowd!: Crowd;
  private people: { person: DayPerson; skin: THREE.Color; hair: THREE.Color; size: number; aside: number }[] = [];
  private trails = new Trails(400);
  private trail = Array.from({ length: Trails.pieces + 1 }, () => new THREE.Vector3());
  private shafts: THREE.Mesh[] = [];
  private cabins: THREE.InstancedMesh[] = [];
  /** The cars once more, seen through the floors, for the whole building. */
  private ghosts!: THREE.InstancedMesh;
  private shell = new THREE.Group();
  private shellMaterials: THREE.Material[] = [];
  private paving!: THREE.Mesh;
  private ring!: THREE.Group;
  /** 0 closed … 1 floors apart. */
  private opened = 0;
  private wide = 0;
  private opening = 0;
  /** Metres between two floors when open: as many as the picture has room for. */
  private gap = 5;
  /** How far the other floors have moved out of the way of the one looked at. */
  private spread = 0;
  private spreadTo = 0;
  private middle = 0;
  private flight: { done: number; from: Pose } | null = null;
  private free = false;
  private here: Whereabouts = { x: 0, y: 0, level: 0, angle: 0, doing: 'desk', sits: false, walks: false, gone: 0, core: -1, lift: -1 };
  private there: Whereabouts = { ...this.here };
  private at = new THREE.Vector3();
  private followed = new THREE.Vector3();
  private followedLevel = 0;
  private counts: number[] = [];
  /** Level, wing, step: 1 while the light is on. */
  private lit: Uint8Array[][] = [];
  private t = 0;
  private probe: FrameProbe | null = null;
  private slow = false;
  private last = 0;
  private stopped = false;
  private down: { x: number; y: number } | null = null;
  private shirts = Object.fromEntries(Object.entries(COLOURS).map(([k, v]) => [k, new THREE.Color(v)])) as Record<Doing, THREE.Color>;
  /** 0 by day … 1 at night: the page darkens with it. */
  night = 0;

  constructor(private stage: HTMLElement, private still: boolean, private insets: (s: Subject) => Insets, private cb: DayViewCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearAlpha(0);
    const el = this.renderer.domElement;
    stage.prepend(el);
    el.tabIndex = 0;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', 'The building in 3D with its floors apart. Arrow keys left and right turn it, up and down go through its floors, Escape goes back.');
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.add(this.sky, this.sun, this.sun.target);
    this.controls = new OrbitControls(this.camera, el);
    this.controls.enablePan = false;
    this.controls.enableDamping = !still;
    this.controls.minPolarAngle = rad(20);
    this.controls.maxPolarAngle = rad(84);
    this.controls.minZoom = 1;
    this.controls.maxZoom = 90;
    this.post = createPost(this.renderer, this.scene, this.camera);
    this.post.bloom.enabled = false;
    this.post.gtao.blendIntensity = 0.8;

    const sizes = new ResizeObserver(() => this.resize());
    sizes.observe(stage);
    el.addEventListener('pointerdown', (e) => { this.down = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointermove', (e) => {
      if (this.down && e.buttons && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 6) { this.free = true; this.flight = null; }
      else if (e.pointerType === 'mouse' && !e.buttons) this.pointAt(e);
    });
    el.addEventListener('pointerleave', () => { for (const f of this.floors) f.hover = false; });
    el.addEventListener('wheel', () => { this.free = true; this.flight = null; }, { passive: true });
    el.addEventListener('pointerup', (e) => {
      const d = this.down;
      this.down = null;
      if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) this.click(e);
    });
    el.addEventListener('webglcontextlost', () => { this.stopped = true; sizes.disconnect(); cb.onContextLost(); });
  }

  async load(modelUrl: string, manifest: Manifest, day: DayFile): Promise<void> {
    const [{ scene: root }, kit] = await Promise.all([new GLTFLoader().loadAsync(modelUrl), Kit.load()]);
    this.day = day;
    this.cores = coresOf(manifest);
    this.building = buildingOf(this.cores);
    this.zOf = manifest.floors.map((f) => f.zFloor);
    for (const { level } of manifest.floors) {
      const f = new FloorView(kit, dayFloor(manifest, level));
      this.floors.push(f);
      this.scene.add(f.group);
    }
    this.crowd = new Crowd(kit, day.people.length + 1);
    this.scene.add(this.crowd.group, this.trails.mesh);
    this.people = day.people.map((person) => {
      const look = lookOfPerson(person.id);
      return { person, skin: new THREE.Color(look.skin), hair: new THREE.Color(look.hair), size: look.size, aside: (hash(person.id, 9) - 0.5) * 0.7 };
    });
    this.watchLights();
    this.closed(root);
    this.pave();
    this.lifts();
    this.mark();
    this.resize();
    this.pose(this.goal());
    this.probe = new FrameProbe(SETTINGS);
  }

  /** The floors glide apart. */
  open(): void { this.opening = 1; }

  // ---- building the scene

  /** The model as it stands there, until it opens. */
  private closed(root: THREE.Object3D): void {
    for (const o of [...root.children]) if (SURROUNDINGS.test(o.name) || /_Innen$/.test(o.name)) root.remove(o);
    const known = new Map<string, THREE.MeshStandardMaterial>();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = (mesh.material as THREE.Material).name;
      let m = known.get(name);
      if (!m) {
        const glass = name === 'R_Glas_Atrium';
        known.set(name, (m = new THREE.MeshStandardMaterial({ color: PAPER[name] ?? (glass ? '#b9c9d6' : '#d6d9de'), roughness: 0.9, transparent: true, opacity: glass ? 0.25 : 1, depthWrite: !glass, side: THREE.DoubleSide })));
        m.userData.opacity = m.opacity;
      }
      mesh.material = m;
    });
    this.shellMaterials = [...known.values()];
    this.shell.add(root);
    this.scene.add(this.shell);
  }

  private pave(): void {
    const c = document.createElement('canvas'), size = 512, span = 190;
    c.width = c.height = size;
    const g = c.getContext('2d');
    if (g) {
      const k = size / span;
      // The building's footprint, blurred by the shadow of the canvas, and the way to the entrance, which fades towards the street.
      const far = 2000;
      g.save();
      g.shadowColor = 'rgba(20,30,50,0.34)';
      g.shadowBlur = 11 * k;
      g.shadowOffsetX = far;
      g.setTransform(k, 0, 0, -k, size / 2 - far, size / 2);
      g.beginPath();
      for (const o of this.floors[0]?.plan.outlines ?? []) { o.outline.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); }
      g.fill();
      g.restore();
      const way = g.createLinearGradient(0, size / 2 + 36 * k, 0, size / 2 + 54 * k);
      way.addColorStop(0, 'rgba(255,255,255,0.8)');
      way.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = way;
      g.fillRect(size / 2 + (ENTRANCE.outside.x - 15) * k, size / 2 + 36.3 * k, 30 * k, 19 * k);
    }
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    this.paving = new THREE.Mesh(new THREE.PlaneGeometry(span, span).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    this.paving.position.y = -0.08;
    this.paving.userData.noAO = true;
    this.scene.add(this.paving);
  }

  private lifts(): void {
    const glass = new THREE.MeshBasicMaterial({ color: '#7f93ad', transparent: true, opacity: 0.17, depthWrite: false, side: THREE.DoubleSide });
    const unit = new THREE.BoxGeometry(2.1, 1, 2.1).translate(0, 0.5, 0);
    this.cores.forEach((c) => c.cars.forEach(() => {
      const shaft = new THREE.Mesh(unit, glass);
      shaft.rotation.y = -Math.atan2(c.out[0], c.out[1]);
      shaft.userData.noAO = true;
      shaft.renderOrder = 1;
      this.shafts.push(shaft);
      this.scene.add(shaft);
    }));
    const frame = new THREE.MeshStandardMaterial({ color: '#1d2736', roughness: 0.5 }), lit = new THREE.MeshBasicMaterial({ color: '#fff3d2' }), pane = new THREE.MeshBasicMaterial({ color: '#fff0c4', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
    const n = this.building.cars.length, bars = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
    const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(g, m, n);
      mesh.frustumCulled = false;
      mesh.renderOrder = 12;
      this.cabins.push(mesh);
      this.scene.add(mesh);
    };
    add(new THREE.BoxGeometry(2, 0.14, 2).translate(0, 0.02, 0), frame);
    add(new THREE.BoxGeometry(2, 0.2, 2).translate(0, 2.6, 0), frame);
    add(new THREE.BoxGeometry(1.7, 0.05, 1.7).translate(0, 2.47, 0), lit);
    for (const [x, z] of bars) add(new THREE.BoxGeometry(0.12, 2.5, 0.12).translate(x * 0.94, 1.27, z * 0.94), frame);
    add(new THREE.BoxGeometry(1.9, 2.4, 1.9).translate(0, 1.27, 0), pane);
    this.ghosts = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 2.9, 2.2).translate(0, 1.45, 0), new THREE.MeshBasicMaterial({ color: '#0b2f7a', transparent: true, opacity: 0.8, depthTest: false, depthWrite: false }), n);
    this.ghosts.frustumCulled = false;
    this.ghosts.renderOrder = 11;
    this.ghosts.userData.noAO = true;
    this.scene.add(this.ghosts);
  }

  /** When the light is on in every wing: somebody is there or was a few minutes ago. On the ground floor all of it together. */
  private watchLights(): void {
    const steps = Math.ceil((26 * 3600) / LIGHT.step), seen = this.floors.map(() => [0, 1, 2].map(() => new Uint8Array(steps)));
    for (const { person } of this.people) {
      const first = person.parts[0]?.[1] ?? 0, last = person.parts.at(-1)?.[1] ?? 0;
      for (let i = Math.floor(first / LIGHT.step); i <= last / LIGHT.step; i++) {
        const h = this.here;
        if (!whereIs(this.day, this.building, person, i * LIGHT.step, h) || h.lift >= 0 || h.y < -36.3) continue;
        const level = Math.round(h.level), wing = this.wingOf(h.x, h.y);
        for (const w of level === 0 ? [0, 1, 2] : [wing]) for (let k = 0; k <= LIGHT.stays; k++) { const s = seen[level]?.[w]; if (s) s[i + k] = 1; }
      }
    }
    this.lit = seen;
  }

  /** Marks the person one goes with. */
  private mark(): void {
    this.ring = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: COLOURS.moving, depthTest: false, transparent: true });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 40).rotateX(-Math.PI / 2), mat), tip = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.42, 4).rotateX(Math.PI), mat);
    ring.position.y = 0.05;
    tip.position.y = 2.55;
    ring.renderOrder = tip.renderOrder = 20;
    this.ring.add(ring, tip);
    this.ring.visible = false;
    this.ring.traverse((o) => { o.userData.noAO = true; });
    this.scene.add(this.ring);
  }

  // ---- heights

  /** Height at which a level is drawn; between two floors for lifts and stairs. */
  private yOf(level: number): number {
    const l = Math.min(this.floors.length - 1.0001, Math.max(0, level)), i = Math.floor(l), k = l - i;
    return THREE.MathUtils.lerp(this.yOfFloor(i), this.yOfFloor(i + 1), k);
  }
  private yOfFloor(i: number): number {
    const apart = i === 0 ? 0 : this.gap * (i - 1) + this.gap * GROUND;
    return (this.zOf[i] ?? 0) + this.opened * apart + this.spread * 260 * clamp(i - this.middle, -1, 1);
  }

  // ---- camera

  private outlineOf(level: number): THREE.Vector3[] {
    const f = this.floors[level] as FloorView;
    return [...f.plan.outlines.flatMap((o) => o.outline), ...(level === 0 ? [[ENTRANCE.outside.x - 12, ENTRANCE.outside.y], [ENTRANCE.outside.x + 12, ENTRANCE.outside.y]] as [number, number][] : [])].map(([x, y]) => toThree(x, y, 0));
  }
  private axes(azimuth: number, down: number) {
    const a = rad(azimuth), e = rad(down), out = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), out).normalize();
    return { out, right, up: new THREE.Vector3().crossVectors(out, right) };
  }
  /** The points fill what the page leaves free. */
  private fit(points: THREE.Vector3[], azimuth: number, down: number, i: Insets): Pose {
    const { right, up } = this.axes(azimuth, down), u = points.map((p) => p.dot(right)), v = points.map((p) => p.dot(up));
    const [u0, u1, v0, v1] = [Math.min(...u), Math.max(...u), Math.min(...v), Math.max(...v)];
    const w = Math.max(80, this.stage.clientWidth - i.left - i.right), h = Math.max(80, this.stage.clientHeight - i.top - i.bottom), zoom = Math.min(w / (u1 - u0), h / (v1 - v0));
    const m = points.reduce((s, p) => s.addScaledVector(p, 1 / points.length), new THREE.Vector3());
    const target = m.addScaledVector(right, (u0 + u1) / 2 - m.dot(right) - (i.left - i.right) / 2 / zoom);
    target.addScaledVector(up, (v0 + v1) / 2 - target.dot(up) - (i.bottom - i.top) / 2 / zoom);
    return { target, azimuth, down, zoom };
  }
  /** Where the guided camera belongs. */
  private goal(): Pose {
    const s = this.subject, i = this.insets(s);
    if (s.kind === 'floor') {
      const y = this.zOf[s.level] as number, apart = s.level === 0 ? 0 : this.gap * (s.level - 1 + GROUND);
      const points = this.outlineOf(s.level).flatMap((p) => [p.clone().setY(y + apart), p.clone().setY(y + apart + 2)]);
      // A phone is higher than wide: more from above, so that the floor fills it.
      return this.fit(points, AZIMUTH, this.stage.clientHeight > this.stage.clientWidth ? LOOK.upright : LOOK.floor, i);
    }
    if (s.kind === 'person') {
      const { right, up } = this.axes(AZIMUTH, LOOK.person), zoom = clamp(Math.min(this.stage.clientWidth, this.stage.clientHeight * 1.4) / 36, 14, 34);
      const target = this.followed.clone().add(new THREE.Vector3(0, 1, 0)).addScaledVector(right, -(i.left - i.right) / 2 / zoom).addScaledVector(up, -(i.bottom - i.top) / 2 / zoom);
      return { target, azimuth: AZIMUTH, down: LOOK.person, zoom };
    }
    return this.fit(this.corners(), AZIMUTH, LOOK.building, i);
  }
  private corners(open = this.opened): THREE.Vector3[] {
    const top = this.floors.length - 1;
    const y = (i: number) => (this.zOf[i] as number) + open * (i === 0 ? 0 : this.gap * (i - 1 + GROUND));
    return this.floors.flatMap((_, l) => (l === 0 || l === top || l === 12 ? this.outlineOf(l).map((p) => p.setY(y(l) + (l === top ? 2.6 : l === 0 ? 0 : 3))) : []));
  }
  /** Floors as far apart as the free part of the page allows: a phone is narrow and high, a laptop is not. */
  private chooseGap(): void {
    const i = this.insets({ kind: 'building' }), w = this.stage.clientWidth - i.left - i.right, h = this.stage.clientHeight - i.top - i.bottom, { right, up } = this.axes(AZIMUTH, LOOK.building);
    for (this.gap = 13; this.gap > 3.7; this.gap -= 0.2) {
      const p = this.corners(1), u = p.map((x) => x.dot(right)), v = p.map((x) => x.dot(up));
      if ((Math.max(...v) - Math.min(...v)) / h <= (Math.max(...u) - Math.min(...u)) / w) break;
    }
  }
  private current(): Pose {
    const d = this.camera.position.clone().sub(this.controls.target).normalize();
    return { target: this.controls.target.clone(), zoom: this.camera.zoom, azimuth: (THREE.MathUtils.radToDeg(Math.atan2(d.x, -d.z)) + 360) % 360, down: THREE.MathUtils.radToDeg(Math.asin(clamp(d.y, -1, 1))) };
  }
  private pose(p: Pose): void {
    this.controls.target.copy(p.target);
    this.camera.position.copy(p.target).addScaledVector(this.axes(p.azimuth, p.down).out, 1500);
    this.camera.zoom = p.zoom;
    this.camera.lookAt(p.target);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  look(s: Subject): void {
    const before = this.subject;
    this.subject = s;
    this.free = false;
    this.flight = this.still ? null : { done: 0, from: this.current() };
    if (s.kind === 'floor') { if (this.spread < 0.02) this.middle = s.level; this.spreadTo = 1; }
    else if (s.kind === 'person') { this.placeFollowed(s.person); if (before.kind === 'building') this.middle = this.followedLevel; this.spreadTo = 1; }
    else this.spreadTo = 0;
    this.cb.onSubject(s);
  }
  turn(degrees: number): void {
    this.free = true;
    this.flight = null;
    const p = this.current();
    this.pose({ ...p, azimuth: p.azimuth + degrees });
  }
  back(): void {
    const s = this.subject;
    if (s.kind === 'person') this.look({ kind: 'floor', level: Math.round(this.followedLevel) });
    else if (s.kind === 'floor') this.look({ kind: 'building' });
  }

  // ---- pointer

  private ray(e: { clientX: number; clientY: number }): FloorView | null {
    const r = this.stage.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    const hit = ray.intersectObjects(this.floors.filter((f) => f.group.visible).flatMap((f) => f.tops), false)[0];
    return hit ? (this.floors[hit.object.userData.level as number] ?? null) : null;
  }
  /** The person nearest to the pointer, on the floor one looks at. */
  private personAt(e: { clientX: number; clientY: number }, within: number): DayPerson | null {
    const r = this.stage.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best: DayPerson | null = null, least = within;
    for (const { person } of this.people) {
      if (!whereIs(this.day, this.building, person, this.t, this.here) || Math.abs(this.here.level - this.middle) > 0.6) continue;
      const p = this.screen(toThree(this.here.x, this.here.y, 0).setY(this.yOf(this.here.level) + 1)), d = Math.hypot(p.x - x, p.y - y);
      if (d < least) { least = d; best = person; }
    }
    return best;
  }
  private screen(p: THREE.Vector3): { x: number; y: number } {
    p.project(this.camera);
    return { x: ((p.x + 1) / 2) * this.stage.clientWidth, y: ((1 - p.y) / 2) * this.stage.clientHeight };
  }
  private pointAt(e: PointerEvent): void {
    const whole = this.subject.kind === 'building', f = whole ? this.ray(e) : null;
    for (const x of this.floors) x.hover = x === f;
    this.renderer.domElement.style.cursor = f || (!whole && this.personAt(e, 16)) ? 'pointer' : 'grab';
  }
  private click(e: PointerEvent): void {
    if (this.subject.kind === 'building') {
      const f = this.ray(e);
      if (f) this.look({ kind: 'floor', level: f.level });
      return;
    }
    const person = this.personAt(e, e.pointerType === 'touch' ? 34 : 20);
    if (person) this.look({ kind: 'person', person });
  }

  // ---- every picture

  /** Whether the building has opened and nothing flies: for screenshots. */
  get calm(): boolean { return this.opened === 1 && !this.flight && Math.abs(this.spread - this.spreadTo) < 0.001; }

  /** Where the number of every floor belongs, on the left of it. */
  tags(): FloorTag[] {
    if (this.subject.kind !== 'building' || this.opened < 0.97 || this.spread > 0.03) return [];
    return this.floors.map((f) => {
      const p = f.plan.outlines.flatMap((o) => o.outline).map(([x, y]) => this.screen(toThree(x, y, 0).setY(this.yOfFloor(f.level))));
      const left = p.reduce((a, b) => (b.x < a.x ? b : a));
      return { level: f.level, x: left.x, y: left.y, people: this.counts[f.level] ?? 0 };
    });
  }

  private placeFollowed(person: DayPerson): void {
    if (!whereIs(this.day, this.building, person, this.t, this.here)) {
      // Outside: wait for them where they come in.
      this.here.x = ENTRANCE.outside.x; this.here.y = ENTRANCE.outside.y + 6; this.here.level = 0;
    }
    this.followedLevel = this.here.level;
    this.followed.copy(toThree(this.here.x, this.here.y, 0));
  }

  private light(): void {
    const sun = sunPosition(this.day.date, this.t / 60), d = daylight(sun);
    // It gets dark within half an hour, not over the whole evening: grey on grey one could read nothing.
    const night = (this.night = THREE.MathUtils.smoothstep(d.night, 0.3, 0.62));
    this.sun.position.copy(toThree(...d.dir)).multiplyScalar(300);
    this.sun.intensity = 1.5 * d.sun;
    this.sun.color.set('#fffaf2').lerp(new THREE.Color('#ffc489'), d.warmth);
    this.sky.intensity = THREE.MathUtils.lerp(2, 0.5, night);
    this.sky.color.set('#ffffff').lerp(new THREE.Color('#8fa6d8'), night);
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.32, 0.07, night);
    this.crowd.glow.value = night * 0.8;
    (this.paving.material as THREE.MeshBasicMaterial).opacity = 1 - 0.75 * night;
  }

  /** Where the person of `here` is drawn. */
  private place(h: Whereabouts, aside: number, into: THREE.Vector3): THREE.Vector3 {
    let { x, y } = h;
    if (h.walks && h.core < 0) { x += Math.cos(h.angle) * aside; y -= Math.sin(h.angle) * aside; }
    return into.set(x, this.yOf(h.level) + (h.y < -36.4 ? -0.3 : 0), -y);
  }
  /** The last `span` seconds of somebody's way. */
  private follow(person: DayPerson, aside: number, t: number, span: number, width: number, out: THREE.Vector3): void {
    const h = this.there, now = person.parts[lastBegun(person.parts, fromOf, t)];
    if (now && now[0] === 0 && now[8] === 1 && t - now[1] > span) return; // has been sitting for a while: most people, most of the time
    let used = 0, moved = false;
    for (let k = 0; k <= Trails.pieces; k++) {
      if (!whereIs(this.day, this.building, person, t - (k * span) / Trails.pieces, h) || h.sits) { if (used) break; else continue; }
      if (this.spread > 0.5 && Math.abs(h.level - this.middle) > (this.subject.kind === 'person' ? 0.3 : 0.02)) break;
      const p = this.place(h, aside, this.trail[used] as THREE.Vector3);
      p.y += 0.7;
      moved ||= h.walks || h.lift >= 0;
      used++;
    }
    if (moved && used > 1) this.trails.add(this.trail, used, width, this.shirts[person.desk ? 'moving' : 'cleaning'], 0.75, out);
  }

  /** Draws time t. `seconds`: how long ago the last picture was; `pace`: seconds of the day per second. */
  draw(t: number, seconds: number, pace: number): void {
    if (this.stopped || !this.crowd) return;
    this.t = t;
    const glide = (from: number, to: number, speed: number) => (Math.abs(to - from) < 0.0008 || this.still ? to : from + (to - from) * Math.min(1, seconds * speed));
    if (this.wide < this.opening) this.wide = this.still ? 1 : Math.min(1, this.wide + seconds / 1.8);
    this.opened = ease(this.wide);
    this.spread = glide(this.spread, this.spreadTo, 5);
    const s = this.subject;
    if (s.kind === 'person') this.placeFollowed(s.person);
    if (s.kind !== 'building') this.middle = s.kind === 'person' ? glide(this.middle, this.followedLevel, 14) : glide(this.middle, s.level, 7);
    this.followed.y = this.yOf(this.followedLevel);
    this.light();

    // The camera: guided, unless the visitor has taken it; then only the person stays in the middle.
    const goal = this.goal();
    if (this.free) {
      if (s.kind === 'person') {
        const now = this.current();
        this.pose({ ...now, target: goal.target });
      }
      this.controls.update();
    } else if (this.flight) {
      const f = this.flight;
      f.done = Math.min(1, f.done + seconds / FLIGHT);
      const k = ease(f.done);
      this.pose({ target: f.from.target.clone().lerp(goal.target, k), azimuth: f.from.azimuth + (((goal.azimuth - f.from.azimuth + 540) % 360) - 180) * k, down: THREE.MathUtils.lerp(f.from.down, goal.down, k), zoom: Math.exp(THREE.MathUtils.lerp(Math.log(f.from.zoom), Math.log(goal.zoom), k)) });
      if (f.done >= 1) this.flight = null;
    } else this.pose(goal);
    this.camera.updateMatrixWorld();

    // Everybody. From far away they are drawn larger than they are.
    const ppm = this.camera.zoom, size = clamp(19 / (1.75 * ppm), 1, 2), seat = 1 + (size - 1) * 0.55, shut = this.opened < 0.12;
    this.counts = this.floors.map(() => 0);
    const lights = this.lit.map((f) => f.map((w) => w[Math.floor(t / LIGHT.step)] ?? 0));
    const towards = this.camera.position.clone().sub(this.controls.target).normalize(), span = clamp(pace * 1.3, 14, 110);
    this.ring.visible = false;
    this.crowd.begin();
    this.trails.begin();
    for (const p of this.people) {
      const h = this.here;
      if (!whereIs(this.day, this.building, p.person, t, h)) continue;
      if (!shut && !this.still) this.follow(p.person, p.aside, t, span, clamp(2.4 / ppm, 0.09, 0.5), towards);
      const level = Math.round(h.level);
      if (h.lift < 0 && h.y > -36.3) {
        this.counts[level] = (this.counts[level] ?? 0) + 1;
        const l = lights[level];
        if (l) l[this.wingOf(h.x, h.y)] = 1; // at once, for whoever comes in now
      }
      const chosen = s.kind === 'person' && s.person === p.person;
      if (shut && h.y > -36.3) continue;
      if (this.spread > 0.97 && Math.abs(h.level - this.middle) > 0.99) continue;
      this.place(h, p.aside, this.at);
      const step = h.walks ? (h.gone * Math.PI) / 0.75 + 0.01 : 0;
      const big = h.lift >= 0 ? 1 : h.sits ? seat : size;
      this.crowd.add(this.at, h.angle, big * p.size, h.sits, step, this.shirts[h.doing], p.skin, p.hair, h.core < 0);
      if (chosen) {
        this.ring.visible = true;
        this.ring.position.copy(this.at);
        this.ring.scale.setScalar(big);
        this.ring.rotation.y += seconds * 1.4;
      }
    }
    this.crowd.end();
    this.trails.end();

    this.floors.forEach((f, i) => {
      f.group.position.y = this.yOfFloor(i);
      f.group.visible = !shut && !(this.spread > 0.97 && Math.abs(i - this.middle) > 0.98);
      for (const w of [0, 1, 2] as const) f.light[w] = glide(f.light[w], lights[i]?.[w] ?? 0, 4);
      if (f.group.visible) f.prepare(this.night, towards);
    });
    this.shell.visible = this.opened < 0.3;
    for (const m of this.shellMaterials) m.opacity = (m.userData.opacity as number) * clamp(1 - this.opened / 0.28, 0, 1);
    this.paving.visible = this.spread < 0.5 || this.middle < 1;
    this.paving.position.y = this.yOfFloor(0) - 0.38;
    this.moveLifts(t, shut);

    this.measure();
    if (this.fine) this.post.render(); else this.renderer.render(this.scene, this.camera);
  }

  private wingOf(x: number, y: number): 0 | 1 | 2 {
    const o = this.floors[0]?.plan.outlines ?? [], w = o.find((p) => inside([x, y], p.outline))?.wing;
    return w === 'W' ? 0 : w === 'E' ? 2 : 1;
  }

  private moveLifts(t: number, shut: boolean): void {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
    let i = 0;
    this.cores.forEach((c) => c.cars.forEach(([x, y]) => {
      const shaft = this.shafts[i] as THREE.Mesh, foot = this.yOfFloor(0), top = this.yOfFloor(Math.max(...c.levels)) + 2.8;

      shaft.visible = !shut && this.spread < 0.5;
      shaft.position.copy(toThree(x, y, 0)).setY(foot);
      shaft.scale.y = top - foot;
      const lift = this.day.lifts[i], level = lift ? liftAt(lift, t) : 0;
      v.copy(toThree(x, y, 0)).setY(this.yOf(level));
      m.compose(v, q.setFromAxisAngle(up, -Math.atan2(c.out[0], c.out[1])), one);
      if (this.spread > 0.9 && Math.abs(level - this.middle) > (this.subject.kind === 'person' ? 0.6 : 0.25)) m.makeScale(0, 0, 0); // passes other floors
      for (const mesh of this.cabins) { mesh.setMatrixAt(i, m); mesh.visible = !shut; }
      this.ghosts.setMatrixAt(i, m);
      i++;
    }));
    for (const mesh of [...this.cabins, this.ghosts]) mesh.instanceMatrix.needsUpdate = true;
    this.ghosts.visible = !shut && this.spread < 0.5;
  }

  // ---- size and speed

  private resize(): void {
    const w = this.stage.clientWidth, h = this.stage.clientHeight;
    if (!w || !h || !this.floors.length) return;
    this.camera.left = -w / 2; this.camera.right = w / 2; this.camera.top = h / 2; this.camera.bottom = -h / 2;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h, this.renderer.getPixelRatio());
    this.chooseGap();
  }
  /** Slow computers: first without the soft shade in the corners, then with fewer pixels. */
  private measure(): void {
    const now = performance.now();
    const r = this.probe?.tick(now);
    this.last = now;
    if (!r) return;
    this.probe = null;
    if (r.verdict === 'fast') return;
    if (this.fine) this.fine = false;
    else if (!this.slow) { this.slow = true; this.renderer.setPixelRatio(1); this.resize(); return; }
    else return;
    this.probe = new FrameProbe(SETTINGS);
  }
  frameTime(): number { return performance.now() - this.last; }
}
/** Seconds between two looks at the floors, and for how many of them the light stays on. */
const LIGHT = { step: 240, stays: 2 };
/** The ground floor has more room above it than the others: it is where everybody passes. In gaps. */
const GROUND = 2.6;
