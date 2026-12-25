/**
 * The twin in 3D (docs/specs/2026-12-25-twin-you-can-change.md): the building opened floor by floor, seen from the south, where the entrance is. People are
 * streams (Streams.ts) and queues, and figures where they sit; machines move one by one (Machines.ts). One looks at the whole building, at one floor or at one
 * machine. See docs/VIEWER.md › The twin.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Manifest } from '../data/types';
import { Kit } from '../scene/kit';
import { lookOfPerson } from '../scene/people';
import { toThree } from '../scene/shapes';
import { createPost, type Post } from '../viewer/look';
import { FrameProbe, PROBE } from '../viewer/quality';
import { daylight, sunPosition } from '../viewer/sun';
import { Crowd } from './crowd';
import { dateOf } from './climate';
import { Facade, type Pane } from './Facade';
import { feels, FloorView } from './FloorView';
import { boilerAt, type Change, type MachineThing, type Outdoors, pumpAt, stateOf, TODAY, type TwinFile } from './format';
import { Machines, type MachineState, UNITS } from './Machines';
import { canteen, type Core, coresOf, dayFloor, ENTRANCE } from './plan';
import { Sky } from './Sky';
import { Streams } from './Streams';
import { CANTEEN_SEAT, carAt, type Run, seatInRoom } from './track';
import { TWIN } from '../../tools/assumptions';

const AZIMUTH = 157;
const LOOK = { building: 27, floor: 40, upright: 58, machine: 16 };
/** Seconds of a flight from one view to the next. */
const FLIGHT = 1.3;
const SETTINGS = { ...PROBE, slowMs: 40, verySlowMs: 130 };
const SURROUNDINGS = /^(Baum_|Gehwege|Gelaende|Gleise|Gruen|Insel_Sockel|Laternen|Nachbar_|Radwege|Sockelplatte|Strassen|Wasser)/;
/** The closed model in card and paper, as in cooling.html (SceneView.ts › PAPER). */
const PAPER: Record<string, string> = { R_Glas: '#a6b0bd', R_Glas_Innen: '#a6b0bd', R_Solar: '#9ba6ba', R_Fassade: '#f2f0ec', R_Rahmen: '#f2f0ec', R_Technik: '#c3c8cf' };
const LAMPS = new THREE.Color('#ffd08a');
const rad = THREE.MathUtils.degToRad, clamp = THREE.MathUtils.clamp;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export interface Insets { left: number; right: number; top: number; bottom: number }
interface Pose { target: THREE.Vector3; azimuth: number; down: number; zoom: number }
export type Subject = { kind: 'building' } | { kind: 'floor'; level: number } | { kind: 'machine'; thing: MachineThing; which: number };
export interface FloorTag { level: number; x: number; y: number }
/** What is shown: the day, the normal one if they differ, and what was changed. */
export interface Shown { run: Run; normal: Run | null; changes: readonly Change[] }

export interface TwinViewCallbacks {
  onSubject: (s: Subject) => void;
  onContextLost: () => void;
  /** The sun was clicked. */
  onSky: () => void;
}

export class TwinView {
  subject: Subject = { kind: 'building' };
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  /** One unit of the camera is one CSS pixel; the zoom is pixels per metre. */
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000);
  private controls: OrbitControls;
  private post: Post;
  private fine = true;
  private sun = new THREE.DirectionalLight('#fff4e6', 1.4);
  private dome = new THREE.HemisphereLight('#ffffff', '#aeb7c5', 1.9);
  private file!: TwinFile;
  private cores: Core[] = [];
  private floors: FloorView[] = [];
  private zOf: number[] = [];
  private crowd!: Crowd;
  private streams!: Streams;
  private machines!: Machines;
  /** Where every seat is. */
  private spots = new Map<number, { level: number; wing: 0 | 1 | 2; x: number; y: number; angle: number; skin: THREE.Color; hair: THREE.Color; size: number }>();
  /** Taken seats of the day shown, up to an event of its list. */
  private taken = new Map<number, number>(); private read = 0; private readOf: Run | null = null; private readAt = -1;
  private seen: Float64Array[] = [];
  private blocks!: THREE.InstancedMesh;
  /** The machine one looks at is open. */
  opened_ = false;
  private shell = new THREE.Group();
  private shellMaterials: THREE.Material[] = [];
  /** The windows of every floor on the closed building. */
  private windows: { materials: THREE.MeshStandardMaterial[]; pane: Pane }[] = [];
  /** The weather and the blinds: set by the page, seen at once; the temperatures follow when the day is worked out. */
  outdoors: Outdoors = TODAY;
  private facade!: Facade;
  private sky!: Sky;
  /** The visitor wants to see the building from outside, closed. */
  outside = false;
  private paving!: THREE.Mesh;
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
  private at = new THREE.Vector3();
  private car = new THREE.Vector3();
  private t = 0;
  private probe: FrameProbe | null = null;
  private slow = false;
  private last = 0;
  private stopped = false;
  private down: { x: number; y: number } | null = null;
  private shirt = new THREE.Color('#3f4f68'); private flushed = new THREE.Color('#a8442a'); private frozen = new THREE.Color('#2f62c8');
  /** 0 by day … 1 at night: the page darkens with it. */
  night = 0;

  constructor(private stage: HTMLElement, private still: boolean, private insets: (s: Subject) => Insets, private cb: TwinViewCallbacks) {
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
    this.scene.add(this.dome, this.sun, this.sun.target);
    this.controls = new OrbitControls(this.camera, el);
    this.controls.enablePan = false;
    this.controls.enableDamping = !still;
    this.controls.minPolarAngle = rad(20);
    this.controls.maxPolarAngle = rad(84);
    this.controls.minZoom = 1;
    this.controls.maxZoom = 90;
    this.renderer.localClippingEnabled = true; // pumps are cut open
    this.post = createPost(this.renderer, this.scene, this.camera);
    this.post.bloom.enabled = false;
    // The page shows through the picture: colours that are partly transparent have to be converted without their share of black.
    const last = this.post.composer.passes.at(-1) as OutputPass;
    last.material.fragmentShader = last.material.fragmentShader
      .replace('gl_FragColor = texture2D( tDiffuse, vUv );', 'gl_FragColor = texture2D( tDiffuse, vUv );\nfloat share = clamp(gl_FragColor.a, 0.0, 1.0);\ngl_FragColor.rgb /= max(share, 0.0001);')
      .replace(/\}\s*$/, 'gl_FragColor.rgb *= share;\n}');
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

  async load(modelUrl: string, manifest: Manifest, file: TwinFile): Promise<void> {
    const [{ scene: root }, kit] = await Promise.all([new GLTFLoader().loadAsync(modelUrl), Kit.load()]);
    this.file = file;
    this.cores = coresOf(manifest);
    this.zOf = manifest.floors.map((f) => f.zFloor);
    for (const { level } of manifest.floors) {
      const f = new FloorView(kit, dayFloor(manifest, level));
      this.floors.push(f);
      this.scene.add(f.group);
    }
    this.seats(manifest);
    this.seen = this.floors.map(() => new Float64Array(3).fill(-1e9));
    this.crowd = new Crowd(kit, file.people.length + 40);
    this.streams = new Streams(file, this.cores, this.floors.length);
    const east = manifest.floors[12]?.wings.find((w) => w.wing === 'E');
    this.machines = new Machines(kit, this.cores, this.floors.length, (east?.outline ?? []) as [number, number][]);
    this.blocks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.72, depthTest: false, depthWrite: false }), this.cores.length * this.floors.length);
    this.blocks.setColorAt(0, new THREE.Color());
    this.blocks.frustumCulled = false;
    this.blocks.renderOrder = 13;
    this.blocks.userData.noAO = true;
    this.scene.add(this.crowd.group, this.streams.group, this.machines.group, this.blocks);
    this.facade = new Facade(manifest);
    this.closed(root);
    this.sky = new Sky((this.floors[0] as FloorView).plan.outlines.flatMap((o) => o.outline).map(([x, y]) => ({ x, y })), (this.zOf[13] as number));
    this.scene.add(this.facade.group, this.sky.group);
    this.pave();
    this.resize();
    this.pose(this.goal());
    this.probe = new FrameProbe(SETTINGS);
  }
  private seats(manifest: Manifest): void {
    const add = (seat: number, level: number, wing: 0 | 1 | 2, s: { x: number; y: number; angle: number }) => {
      const look = lookOfPerson(`seat ${seat}`);
      this.spots.set(seat, { level, wing, x: s.x, y: s.y, angle: s.angle, skin: new THREE.Color(look.skin), hair: new THREE.Color(look.hair), size: look.size });
    };
    const rooms = this.floors.map(() => 0), at = new Map(this.floors.flatMap((f) => f.plan.desks.map((d, i) => [d.id, f.plan.chairs[i]] as const)));
    manifest.places.forEach((p, i) => {
      const f = this.floors[p.floor] as FloorView, wing = p.wing === 'W' ? 0 : p.wing === 'E' ? 2 : 1;
      if (p.kind === 'desk') { const s = at.get(p.id); if (s) add(i, p.floor, wing, s); return; }
      const n = rooms[p.floor] as number;
      rooms[p.floor] = n + 1;
      f.plan.tables[n]?.chairs.forEach((c, k) => add(seatInRoom(i, k), p.floor, wing, c));
    });
    canteen().tables.flatMap((t) => t.chairs).forEach((c, k) => add(CANTEEN_SEAT + k, 0, 1, c));
  }

  /** The floors glide apart, or together again. */
  open(yes = true): void {
    this.outside = !yes;
    if (this.subject.kind !== 'building') this.look({ kind: 'building' });
    this.free = false;
    this.flight = this.still ? null : { done: 0, from: this.current() };
    this.arrange();
  }
  /** Floors and lifts can only be seen in the open building; pumps and cooling units also outside. */
  private arrange(): void { const s = this.subject; this.opening = this.outside && (s.kind === 'building' || (s.kind === 'machine' && s.thing !== 'lift')) ? 0 : 1; }
  /** 0 closed … 1 floors apart. */
  get openness(): number { return this.opened; }

  // ---- building the scene

  /** The model as it stands there, until it opens. */
  private closed(root: THREE.Object3D): void {
    for (const o of [...root.children]) if (SURROUNDINGS.test(o.name) || /_Innen$/.test(o.name)) root.remove(o);
    const known = new Map<string, THREE.MeshStandardMaterial>();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = (mesh.material as THREE.Material).name, level = /^Etage_(\d\d)$/.exec(this.partOf(mesh, root))?.[1], pane = level !== undefined && /^R_Glas/.test(name);
      // Instead of the model's box on the roof stand the cooling units.
      if (level === '12' && name === 'R_Technik') { mesh.visible = false; return; }
      const key = pane ? `${name} ${level}` : name;
      let m = known.get(key);
      if (!m) {
        const glass = name === 'R_Glas_Atrium';
        known.set(key, (m = new THREE.MeshStandardMaterial({ color: PAPER[name] ?? (glass ? '#b9c9d6' : '#d6d9de'), roughness: 0.9, transparent: true, opacity: glass ? 0.25 : 1, depthWrite: !glass, side: THREE.DoubleSide })));
        m.userData.opacity = m.opacity;
        if (pane) {
          const w = (this.windows[Number(level)] ??= { materials: [], pane: { warmth: [0, 1, 2].map(() => new THREE.Vector4()), shut: { value: 0 }, hover: { value: 0 } } }), foot = this.zOf[Number(level)] as number;
          w.materials.push(m);
          this.facade.glaze(m, w.pane, foot + 0.6, foot + (level === '00' ? 3.9 : 3.1));
        }
      }
      mesh.material = m;
    });
    this.shellMaterials = [...known.values()];
    this.shell.add(root);
    this.scene.add(this.shell);
  }

  /** Name of the part of the model a mesh belongs to. */
  private partOf(o: THREE.Object3D, root: THREE.Object3D): string { let p = o; while (p.parent && p.parent !== root) p = p.parent; return p.name; }
  /** The windows show from outside what happens behind them: too warm, too cold, closed, light at night. */
  private lookIn(): void {
    this.floors.forEach((f, i) => {
      const w = this.windows[i], lit = f.light.reduce((a, b) => a + b, 0) / 3;
      if (!w) return;
      f.warm.forEach((c, k) => { const amount = feels(c, this.tint); w.pane.warmth[k]?.set(this.tint.r, this.tint.g, this.tint.b, amount); });
      w.pane.shut.value = f.closed ? 0.85 : 0;
      w.pane.hover.value = f.hover ? 1 : 0;
      for (const m of w.materials) m.emissive.copy(LAMPS).multiplyScalar(this.night * (lit > 0.02 ? 0.35 + 0.65 * lit : 0) * 0.9);
    });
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
    if (s.kind === 'machine') {
      if (s.thing !== 'lift') return this.fit(this.machines.frame(s.thing, s.which, this.roofY()), AZIMUTH, s.thing === 'unit' ? LOOK.building : LOOK.machine, i);
      const { right, up } = this.axes(AZIMUTH, LOOK.machine), w = this.stage.clientWidth - i.left - i.right, h = this.stage.clientHeight - i.top - i.bottom, zoom = clamp(Math.min(w / 9, h / 11), 14, 70);
      return { target: this.car.clone().add(new THREE.Vector3(0, 1.7, 0)).addScaledVector(right, -(i.left - i.right) / 2 / zoom).addScaledVector(up, -(i.bottom - i.top) / 2 / zoom), azimuth: this.facing(s.which), down: LOOK.machine, zoom };
    }
    return this.fit(this.corners(), AZIMUTH, LOOK.building, i);
  }
  /** From where one looks at a lift: at its doors, a little from the side. */
  private facing(lift: number): number {
    const o = (this.cores[lift >> 1] as Core).out;
    return (THREE.MathUtils.radToDeg(Math.atan2(o[0], o[1])) + 360 + 32) % 360;
  }
  /** Height of the roof with the cooling units: above the east wing's last floor. */
  private roofY(): number { return this.yOfFloor(12) + 3.6 + this.opened * this.gap * 0.45; }
  private corners(open = this.opened): THREE.Vector3[] {
    const top = this.floors.length - 1;
    const y = (i: number) => (this.zOf[i] as number) + open * (i === 0 ? 0 : this.gap * (i - 1 + GROUND));
    return [...this.floors.flatMap((_, l) => (l === 0 || l === top || l === 12 ? this.outlineOf(l).map((p) => p.setY(y(l) + (l === top ? 2.6 + 4 * (1 - open) : l === 0 ? 0 : 3))) : [])), ...this.machines.frame('yard', 0, 0)];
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
    if (s.kind === 'floor') { if (this.spread < 0.02) this.middle = s.level; this.spreadTo = 1; } else this.spreadTo = 0;
    if (s.kind !== 'machine' || before.kind !== 'machine' || before.thing !== s.thing) this.opened_ = false;
    this.arrange();
    this.cb.onSubject(s);
  }
  turn(degrees: number): void {
    this.free = true;
    this.flight = null;
    const p = this.current();
    this.pose({ ...p, azimuth: p.azimuth + degrees });
  }
  /** The words at the edges take another part of the picture: the camera makes room. */
  reframe(): void { if (this.free) return; this.flight = this.still ? null : { done: 0, from: this.current() }; }
  back(): void { if (this.subject.kind !== 'building') this.look({ kind: 'building' }); }

  // ---- pointer

  /** A machine or a floor under the pointer. Machines are drawn through the floors, so they come first. */
  private ray(e: { clientX: number; clientY: number }): Subject | null {
    const r = this.stage.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    if (this.subject.kind !== 'floor') {
      const m = ray.intersectObjects(this.machines.picks.filter((p) => p.visible && p.parent?.visible), false)[0];
      if (m) return { kind: 'machine', ...(m.object.userData.pick as { thing: MachineThing; which: number }) };
    }
    if (this.shell.visible) {
      const wall = ray.intersectObject(this.shell, true).find((h) => h.object.visible), level = wall && /^Etage_(\d\d)$/.exec(this.partOf(wall.object, this.shell.children[0] as THREE.Object3D))?.[1];
      return level === undefined ? null : { kind: 'floor', level: Number(level) };
    }
    const hit = ray.intersectObjects(this.floors.filter((f) => f.group.visible).flatMap((f) => f.tops), false)[0];
    return hit ? { kind: 'floor', level: hit.object.userData.level as number } : null;
  }
  private screen(p: THREE.Vector3): { x: number; y: number } {
    p.project(this.camera);
    return { x: ((p.x + 1) / 2) * this.stage.clientWidth, y: ((1 - p.y) / 2) * this.stage.clientHeight };
  }
  private pointAt(e: PointerEvent): void {
    const s = this.subject.kind === 'building' ? this.ray(e) : null;
    for (const x of this.floors) x.hover = s?.kind === 'floor' && s.level === x.level;
    this.renderer.domElement.style.cursor = s || this.onSun(e) ? 'pointer' : 'grab';
  }
  private click(e: PointerEvent): void {
    if (this.subject.kind !== 'building') return;
    const s = this.ray(e);
    if (s) this.look(s); else if (this.onSun(e)) this.cb.onSky();
  }
  private onSun(e: { clientX: number; clientY: number }): boolean { const r = this.stage.getBoundingClientRect(), at = this.sky?.at; return this.subject.kind === 'building' && Boolean(at && Math.hypot(e.clientX - r.left - at.x, e.clientY - r.top - at.y) < 40); }

  // ---- every picture

  /** Whether the building has opened and nothing flies: for screenshots. */
  get calm(): boolean { return this.opened === 1 && !this.flight && Math.abs(this.spread - this.spreadTo) < 0.001; }

  /** The whole building is shown and stands still, open or closed. */
  private get settled(): boolean { return this.subject.kind === 'building' && (this.opened > 0.97 || (this.outside && this.opened < 0.03)); }

  /** Where the number of every floor belongs, on the left of it. */
  tags(): FloorTag[] {
    if (!this.settled || this.spread > 0.03) return [];
    const list = this.floors.map((f) => {
      const p = f.plan.outlines.flatMap((o) => o.outline).map(([x, y]) => this.screen(toThree(x, y, 0).setY(this.yOfFloor(f.level))));
      // At the front of the left edge: that is the part of a floor one sees, the back lies below the floor above.
      const edge = Math.min(...p.map((q) => q.x)), front = p.filter((q) => q.x < edge + 24).reduce((a, b) => (b.y > a.y ? b : a));
      return { level: f.level, x: edge, y: front.y };
    });
    // Closed, the floors may be too close together for their numbers.
    return (list[1]?.y ?? 0) - (list[2]?.y ?? 0) < 16 ? [] : list;
  }

  /** Signs beside the machines: the pumps, the cooling units, the lifts of every core. None while they are not in the picture. */
  signs(): { thing: MachineThing; which: number; x: number; y: number }[] {
    if (!this.settled || this.spread > 0.03) return [];
    const at = (thing: MachineThing, which: number) => ({ thing, which, ...this.screen(this.machines.sign(thing, which, (l) => this.yOf(l), this.roofY())) });
    return [at('unit', 2), at('pump', 0), at('boiler', 0), ...(this.outside ? [] : this.cores.map((_, i) => at('lift', i)))];
  }
  /** Words in the picture: long queues, and the floors a lift passes. */
  queues: { x: number; y: number; text: string; long: boolean }[] = [];

  private light(): void {
    const sun = sunPosition(dateOf(this.outdoors), this.t / 60), d = daylight(sun), dull = this.sky.cover;
    // It gets dark within half an hour, not over the whole evening: grey on grey one could read nothing.
    const night = (this.night = THREE.MathUtils.smoothstep(d.night, 0.3, 0.62));
    this.sun.position.copy(toThree(...d.dir)).multiplyScalar(300);
    this.sun.intensity = 1.5 * d.sun * (1 - 0.85 * dull);
    this.sun.color.set('#fffaf2').lerp(new THREE.Color('#ffc489'), d.warmth);
    this.dome.intensity = THREE.MathUtils.lerp(2 - 0.25 * this.sky.rain, 0.5, night);
    this.dome.color.set('#ffffff').lerp(new THREE.Color('#8fa6d8'), night);
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.32, 0.07, night);
    this.crowd.glow.value = night * 0.8;
    (this.paving.material as THREE.MeshBasicMaterial).opacity = 1 - 0.75 * night;
  }

  /** Which seats are taken at a time: follows the list of events, from the beginning if time went back or another day is shown. */
  private sit(run: Run, t: number): void {
    if (run !== this.readOf || t < this.readAt) { this.taken.clear(); this.read = 0; this.readOf = run; for (const s of this.seen) s.fill(-1e9); }
    for (; this.read < run.seats.length && (run.seats[this.read] as number) <= t; this.read += 3) {
      const seat = run.seats[this.read + 1] as number, n = (this.taken.get(seat) ?? 0) + (run.seats[this.read + 2] ? 1 : -1), s = this.spots.get(seat);
      if (n > 0) this.taken.set(seat, n); else this.taken.delete(seat);
      if (s) (this.seen[s.level] as Float64Array)[s.wing] = run.seats[this.read] as number;
    }
    this.readAt = t;
  }
  /** How all machines are at a time. */
  state(d: Shown, t: number): MachineState {
    const is = (thing: Change['thing'], i: number) => stateOf(d.changes, thing, i, t);
    return {
      units: Array.from({ length: UNITS }, (_, i) => is('unit', i).is === 'on'),
      pumps: [0, 1].map((i) => pumpAt(d.changes, i, t, TWIN.pump.broken)),
      lifts: d.run.rides.map((r, i) => {
        const c = carAt(r, t);
        return { ...c, runs: is('lift', i).is === 'on', doors: c.moves ? 0 : clamp(Math.min(t - c.since, (c.until - t) * 1.2) / 1.6, 0, 1) };
      }),
      boiler: { ...boilerAt(d.changes, t), load: this.floors.reduce((s, _, l) => s + d.run.at('heat', t, l), 0) / this.floors.length / TWIN.climate.heating.building },
      water: this.floors.map((_, l) => d.run.at('water', t, l) / 100),
      heat: this.floors.map((_, l) => d.run.at('heat', t, l)),
    };
  }

  /** Draws time t. `seconds`: how long ago the last picture was. */
  draw(d: Shown, t: number, seconds: number): void {
    if (this.stopped || !this.crowd) return;
    this.t = t;
    const glide = (from: number, to: number, speed: number) => (Math.abs(to - from) < 0.0008 || this.still ? to : from + (to - from) * Math.min(1, seconds * speed));
    const step = this.still ? 1 : seconds / 1.8;
    this.wide += clamp(this.opening - this.wide, -step, step);
    this.opened = ease(this.wide);
    this.spread = glide(this.spread, this.spreadTo, 5);
    const s = this.subject, state = this.state(d, t), lift = s.kind === 'machine' && s.thing === 'lift' ? s.which : -1;
    if (s.kind === 'floor') this.middle = glide(this.middle, s.level, 7);
    if (lift >= 0) this.car.copy(this.machines.carAt(lift, this.yOf(state.lifts[lift]?.level ?? 0)));
    this.light();

    // The camera: guided, unless the visitor has taken it; a lift stays in the middle all the same.
    const goal = this.goal();
    if (this.free) {
      if (lift >= 0) this.pose({ ...this.current(), target: goal.target });
      this.controls.update();
    } else if (this.flight) {
      const f = this.flight;
      f.done = Math.min(1, f.done + seconds / FLIGHT);
      const k = ease(f.done);
      this.pose({ target: f.from.target.clone().lerp(goal.target, k), azimuth: f.from.azimuth + (((goal.azimuth - f.from.azimuth + 540) % 360) - 180) * k, down: THREE.MathUtils.lerp(f.from.down, goal.down, k), zoom: Math.exp(THREE.MathUtils.lerp(Math.log(f.from.zoom), Math.log(goal.zoom), k)) });
      if (f.done >= 1) this.flight = null;
    } else this.pose(goal);
    this.camera.updateMatrixWorld();

    // From far away people are drawn larger than they are.
    const ppm = this.camera.zoom, seat = 1 + (clamp(19 / (1.75 * ppm), 1, 2) - 1) * 0.55, shut = this.opened < 0.12, bare = lift >= 0 && (!this.flight || this.flight.done > 0.5);
    const alone = this.spread > 0.97 ? Math.round(this.middle) : -1, towards = this.camera.position.clone().sub(this.controls.target).normalize();
    this.sit(d.run, t);
    this.floors.forEach((f, i) => { for (const w of [0, 1, 2] as const) f.warm[w] = d.run.room(i, t, w); });
    this.crowd.begin();
    this.queues = [];
    if (!shut && !bare) for (const id of this.taken.keys()) {
      const p = this.spots.get(id);
      if (!p || (alone >= 0 && Math.abs(p.level - this.middle) > 0.99)) continue;
      const c = this.floors[p.level]?.warm[p.wing] ?? 22, warm = clamp((c - 25.8) / 2.5, 0, 1), cold = clamp((18.5 - c) / 3, 0, 1);
      this.crowd.add(this.at.set(p.x, this.yOfFloor(p.level), -p.y), p.angle, seat * p.size, true, 0, this.tint.copy(this.shirt).lerp(this.flushed, warm).lerp(this.frozen, cold), p.skin, p.hair, false);
    }
    if (lift >= 0) this.riders(d.run, t, state.lifts[lift]?.people ?? 0, lift);
    this.crowd.end();

    this.floors.forEach((f, i) => {
      f.group.position.y = this.yOfFloor(i);
      f.group.visible = !shut && !bare && !(alone >= 0 && Math.abs(i - this.middle) > 0.98);
      const cleaned = this.file.cleaning.some(([l, from, to]) => l === i && t >= from && t < to), seen = this.seen[i] as Float64Array;
      const here = [0, 0, 0];
      if (d.run.at('level', t, i) > 0) for (const w of [0, 1, 2] as const) here[w] = t - (seen[w] as number) < 1500 || i === 0 ? 1 : 0;
      for (const w of [0, 1, 2] as const) f.light[w] = glide(f.light[w], here[w] || cleaned || this.anyone(i, w) ? 1 : 0, 3);
      f.closed = stateOf(d.changes, 'floor', i, t).is === 'off';
      if (f.group.visible) f.prepare(this.night, towards);
    });
    this.shell.visible = this.opened < 0.3;
    if (this.shell.visible) this.lookIn();
    const sun = sunPosition(dateOf(this.outdoors), t / 60), whole = clamp(1 - this.spread * 2.5, 0, 1) * (s.kind === 'machine' ? 0 : 1);
    this.facade.draw(this.outdoors, t, sun, seconds, this.still, (l) => this.yOfFloor(l), !shut && !bare, alone, towards);
    this.around = this.still ? whole : glide(this.around, whole, 4);
    const look = this.current(), i = this.insets({ kind: 'building' });
    this.sky.draw(this.outdoors, t, seconds, this.still, { target: look.target, ...this.axes(look.azimuth, look.down), zoom: look.zoom, azimuth: look.azimuth }, { ...i, w: this.stage.clientWidth, h: this.stage.clientHeight }, this.yOfFloor(0), this.night, this.around);
    for (const m of this.shellMaterials) m.opacity = (m.userData.opacity as number) * clamp(1 - this.opened / 0.28, 0, 1);
    this.paving.visible = (this.spread < 0.5 || this.middle < 1) && !bare;
    this.paving.position.y = this.yOfFloor(0) - 0.38;

    const shown = !shut && this.spread < 0.5;
    this.machines.draw(state, seconds, (l) => this.yOf(l), this.roofY(), s.kind === 'machine' ? s : null, this.opened_, { yard: this.spread < 0.5 && !bare, roof: this.spread < 0.5 && !bare, shafts: shown, open: this.opened > 0.3, only: alone }, this.still);
    this.streams.group.visible = s.kind !== 'machine';
    if (this.streams.group.visible) this.streams.draw(d.run, d.normal, t, seconds, this.floors.map((_, i) => this.yOfFloor(i)), this.spread > 0.03 ? Math.round(this.middle) : -1, { w: this.stage.clientWidth, h: this.stage.clientHeight, ppm }, this.night, this.still, shut);
    this.showQueues(d.run, t, shut, alone, lift);

    this.measure();
    if (this.fine) this.post.render(); else this.renderer.render(this.scene, this.camera);
  }
  private tint = new THREE.Color();
  /** How far the sky is shown: only around the whole building. */
  private around = 0;
  /** Clouds and rain, 0 … 1: the page's ground takes their colour. */
  get gloom(): { cover: number; rain: number } { return { cover: this.sky?.cover ?? 0, rain: this.sky?.rain ?? 0 }; }
  private counted = { read: -1, wings: [] as number[][] };
  /** Somebody sits in this wing now. */
  private anyone(level: number, wing: 0 | 1 | 2): boolean {
    if (this.counted.read !== this.read) {
      this.counted = { read: this.read, wings: this.floors.map(() => [0, 0, 0]) };
      for (const id of this.taken.keys()) { const p = this.spots.get(id), w = p && this.counted.wings[p.level]; if (p && w) w[p.wing] = (w[p.wing] as number) + 1; }
    }
    return (this.counted.wings[level]?.[wing] ?? 0) > 0;
  }
  /** People in the lift one looks at, and those who wait for it. */
  private riders(run: Run, t: number, n: number, lift: number): void {
    const c = this.cores[lift >> 1] as Core, face = Math.atan2(c.out[0], c.out[1]);
    for (let i = 0; i < Math.min(n, 13); i++) {
      const a = [0.05, -0.4, 0.5, -0.78][i % 4] as number, b = 0.45 - (i >> 2) * 0.42, look = lookOfPerson(`rider ${lift} ${i}`);
      this.at.copy(this.car).add(toThree(c.along[0] * a - c.out[0] * b, c.along[1] * a - c.out[1] * b, 0.09));
      this.crowd.add(this.at, face, look.size, false, 0, this.tint.set(look.shirt), new THREE.Color(look.skin), new THREE.Color(look.hair), false);
    }
    const k = lift >> 1, y0 = this.car.y;
    for (const l of c.levels) {
      const y = this.yOf(l), wait = Math.min(12, run.at('queue', t, k * this.floors.length + l));
      if (Math.abs(y - y0) < 14) this.queues.push({ ...this.screen(this.at.copy(this.car).setY(y).add(toThree(c.out[0] * 4.4 + c.along[0] * 2.4, c.out[1] * 4.4 + c.along[1] * 2.4, 0))), text: l ? `Level ${l}` : 'Ground', long: false });
      for (let i = 0; i < wait; i++) {
        const a = [-0.5, 0.6, -1.5, 1.6][i % 4] as number, b = 2 + (i >> 2) * 0.8, look = lookOfPerson(`waits ${k} ${l} ${i}`);
        this.at.copy(this.car).setY(y).add(toThree(c.along[0] * a + c.out[0] * b, c.along[1] * a + c.out[1] * b, 0.02));
        this.crowd.add(this.at, face + Math.PI, look.size, false, 0, this.tint.set(look.shirt), new THREE.Color(look.skin), new THREE.Color(look.hair), false);
      }
    }
  }
  /** A block in front of the lifts that grows with the queue, blue while it is short, red when it is long. */
  private showQueues(run: Run, t: number, shut: boolean, alone: number, lift: number): void {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), size = new THREE.Vector3(), colour = new THREE.Color();
    let n = 0;
    if (!shut && lift < 0) this.cores.forEach((c, k) => {
      for (const l of c.levels) {
        const people = run.at('queue', t, k * this.floors.length + l);
        if (people < 3 || (alone >= 0 && alone !== l)) continue;
        const deep = 0.9 + people * 0.17, wide = 2.6 + Math.min(people, 20) * 0.16;
        this.at.copy(toThree(c.lobby[0] + c.out[0] * (deep / 2 - 0.4), c.lobby[1] + c.out[1] * (deep / 2 - 0.4), 0)).setY(this.yOfFloor(l) + 0.05);
        m.compose(this.at, q.setFromAxisAngle(up, -Math.atan2(c.out[0], c.out[1])), size.set(wide, 1.7, deep));
        this.blocks.setMatrixAt(n, m);
        this.blocks.setColorAt(n++, colour.set('#1457d9').lerp(new THREE.Color('#d7261e'), clamp((people - 6) / 9, 0, 1)));
        if (people >= 8) { const p = this.screen(this.at.setY(this.yOfFloor(l) + 2.4)); this.queues.push({ ...p, text: `${people} waiting`, long: true }); }
      }
    });
    this.blocks.count = n;
    this.blocks.instanceMatrix.needsUpdate = true;
    if (this.blocks.instanceColor) this.blocks.instanceColor.needsUpdate = true;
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
/** The ground floor has more room above it than the others: it is where everybody passes. In gaps. */
const GROUND = 2.6;
