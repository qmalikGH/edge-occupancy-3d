import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { DeskState, Manifest, Place, View } from '../data/types';
import { HeatView, type WingTemperature } from './heatView';
import { convexHull, type FloorLabel, layoutLabels, leftTip } from './labels';
import { Backdrop, createPost, lanternPools, MOON, nightEnvironmentScene, type Post, RIM, WARM } from './look';
import { FrameProbe } from './quality';
import type { Daylight } from './sun';

/**
 * Imperative three.js scene. React only talks to it through the public methods.
 *
 * Model frame → three.js: (x, y, z) → (x, z, -y). The glb is exported Y-up, so its nodes already
 * follow this; only data from manifest.json has to be converted (see toThree).
 *
 * Node names in edge.glb (see docs/DATA_CONTRACT.md):
 *   Etage_NN          floor shell (facade, slab, roof on the top floor of a wing)
 *   Etage_NN_Innen    floor interior (floor finish, cores, room walls cut at 1.5 m)
 *   Atrium_*          glass (…glas…, with _Rahmen children) and interior pieces carrying extras.z_max
 *   everything else   surroundings
 */

export const STATE_COLOR: Record<DeskState, string> = {
  free: '#c3ccd6',
  used: '#2563eb',
  noshow: '#f97316',
  walkin: '#14b8a6',
  closed: '#475569',
  unknown: '#7c8794',
};

export const STATE_LABEL: Record<DeskState, string> = {
  free: 'Free',
  used: 'Booked and used',
  noshow: 'Booked, not used',
  walkin: 'Used without booking',
  closed: 'Closed',
  unknown: 'No data',
};

const GAP = 7; // metres between floors in the exploded view
const VIEW_SIZE = 185; // metres of scene height visible at zoom 1
const CAM_DIR = new THREE.Vector3(-0.62, 0.6, -0.68).normalize(); // looking from north-west, at the glass front
const DESK_H = 0.76;
/** Orbit pivot in the building view: inside the building, low enough that the island sits centred in the view. */
const BUILDING_TARGET = new THREE.Vector3(-2, 6, 8);
/** The island the model stands on (three.js frame): ±125 m square, base down to −12 m, ground at about 0. */
const ISLAND = { half: 125, bottom: -12, ground: 3 };
/** Box around the building itself (three.js frame), the only tall thing on the island. */
const TOWER = { x: [-50, 16], z: [-14, 40], top: 62 };
const MAX_PIXEL_RATIO = 1.5; // the post-processing chain is fill-rate heavy

// Day and night. Colours are mixed by Daylight.night (0 day … 1 night) and Daylight.warmth.
const SUN_DAY = new THREE.Color('#fff3e0');
const SUN_WARM = new THREE.Color('#ffaa62');
const MOON_COLOR = new THREE.Color(MOON);
const HEMI_SKY = [new THREE.Color('#ffffff'), new THREE.Color('#33408a')] as const;
const HEMI_GROUND = [new THREE.Color('#aeb8c6'), new THREE.Color('#0d0f1f')] as const;
const WINDOW_LIGHT = new THREE.Color(WARM);
const SUN_TARGET = new THREE.Vector3(0, 10, 0);
/** Moonlight from the west-south-west (lights the façades seen from the default camera), rim light from the opposite side. */
const MOON_DIR = new THREE.Vector3(-0.56, 0.77, 0.32).normalize(); // three.js frame
const RIM_DIR = new THREE.Vector3(0.85, 0.16, -0.5).normalize(); // low, so it grazes edges more than the ground
const WATER_NIGHT = new THREE.Color('#0d3a66');
/** Warm light from the atrium, model frame (2, 0, 9) and (−12, 4, 26) → three.js. */
const ATRIUM_LIGHTS = [new THREE.Vector3(2, 9, 0), new THREE.Vector3(-12, 26, -4)];
const LIGHT = {
  sun: 2.7, // directional light by day
  moon: 0.55,
  rim: 0.35,
  atrium: 1400, // point lights, candela
  hemiDay: 0.9,
  hemiNight: 0.55,
  /** Window glow at night: every open floor at least WINDOW_BASE of the full glow, busy floors up to 1. */
  window: 2.6,
  windowBase: 0.35,
  laternPool: 0.85,
};
const INTERIOR_MATERIALS = ['R_Parkett', 'R_Raumboden', 'R_Wand', 'R_Kern', 'R_Atriumboden', 'R_Holz'];
const LAMP_MATERIALS = ['R_Leuchtdecke', 'R_Lampe'];
const GLASS_MATERIALS = ['R_Glas', 'R_Glas_Innen'];

interface Floor {
  level: number;
  group: THREE.Group;
  shell: THREE.Object3D | null;
  interior: THREE.Object3D | null;
  desks: THREE.InstancedMesh | null;
  rooms: THREE.InstancedMesh | null;
  deskIds: string[];
  roomIds: string[];
  zFloor: number;
  /** This floor's own copies of the window materials, so each floor can glow on its own at night. */
  glass: THREE.MeshStandardMaterial[];
  /** Middle of the floor's height (three.js y, before the exploded offset): where its label points. */
  yMid: number;
}

/** One floor label in the exploded view (see labels.ts). */
interface LabelElements {
  el: HTMLButtonElement;
  mark: HTMLElement;
  text: HTMLElement;
  leader: HTMLElement;
}

/** Lets an instanced mesh glow in its own instance colour (emissive × instance colour). */
function glowInInstanceColour(mat: THREE.MeshStandardMaterial): void {
  mat.emissive.set('#ffffff');
  mat.emissiveIntensity = 0;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )\n\ttotalEmissiveRadiance *= vColor.rgb;\n#endif',
    );
  };
}

export interface SceneCallbacks {
  onViewRequest: (view: View) => void;
  onSelect: (id: string | null) => void;
  /** The browser took the WebGL context away (driver reset, too many 3D pages open); the view stays blank. */
  onContextLost?: () => void;
}

const toThree = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class EdgeScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private floors: Floor[] = [];
  private atriumGlass: THREE.Object3D[] = [];
  private atriumInside: THREE.Object3D[] = [];
  private places = new Map<string, Place>();
  private marker: THREE.LineSegments;
  private sun: THREE.DirectionalLight;
  private rim: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private atrium: THREE.PointLight[];
  private pools: THREE.InstancedMesh | null = null;
  private backdrop = new Backdrop();
  private dayEnv: THREE.Texture;
  private nightEnv: THREE.Texture;
  private post: Post;
  private placeMaterials: THREE.MeshStandardMaterial[] = [];
  private interiorMaterials: THREE.MeshStandardMaterial[] = [];
  private lampMaterials: { mat: THREE.MeshStandardMaterial; base: number; dayShare: number }[] = [];
  private daylight: Daylight = { dir: [-0.6, 0.3, 0.75], sun: 1, warmth: 0, night: 0 };
  private floorLights = new Map<number, number>();
  /** Floors closed by an action: no base glow at night, only the cleaning crew lights them. */
  private closedFloors = new Set<number>();
  /** Temperature view: blocks in place of the facades (heatView.ts). */
  private heat = new HeatView();
  private states: Record<string, DeskState> = {};
  private view: View = { mode: 'building' };
  /** Zoom at which the whole island fits the view (depends on the aspect ratio). */
  private islandZoom = 1;
  /** Height in CSS pixels covered by UI at the bottom of the view; the picture is centred above it. */
  private insetBottom = 0;
  private water: { mat: THREE.MeshStandardMaterial; day: THREE.Color } | null = null;
  /** Frames still to render; the scene only renders while something changes. */
  private dirty = 2;
  private probe: FrameProbe | null = null;
  private aoMode: 'auto' | 'on' | 'off';
  private raf = 0;
  private disposed = false;
  private resizeObs: ResizeObserver;
  private down: { x: number; y: number } | null = null;
  /** Floor labels: HTML over the canvas, moved whenever a frame is drawn. */
  private labelLayer: HTMLDivElement;
  private labels = new Map<number, LabelElements>();
  /**
   * Outline of the whole tower seen from above (convex hull of all floor shells, three.js x/z). Every label is placed
   * by this one outline, lifted to its floor: the labels stay evenly spaced although the top floors are smaller.
   */
  private towerOutline: THREE.Vector2[] = [];
  private lost = false;
  private anim: null | {
    t0: number; dur: number;
    fromTarget: THREE.Vector3; toTarget: THREE.Vector3;
    fromZoom: number; toZoom: number;
    fromOff: number[]; toOff: number[];
  } = null;

  constructor(private container: HTMLElement, private cb: SceneCallbacks) {
    // The composer does the anti-aliasing (multisampled render target), so the canvas itself does not need it.
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);
    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'floor-labels';
    this.labelLayer.hidden = true;
    // The floor list in the side panel has the same content for keyboards and screen readers.
    this.labelLayer.setAttribute('aria-hidden', 'true');
    container.appendChild(this.labelLayer);

    this.scene.background = this.backdrop.texture;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.dayEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.nightEnv = pmrem.fromScene(nightEnvironmentScene(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.dayEnv;

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false; // the pivot stays on the building
    this.controls.maxPolarAngle = THREE.MathUtils.degToRad(76); // never look from below the base
    this.controls.maxZoom = 6;
    this.controls.target.copy(BUILDING_TARGET);
    this.camera.position.copy(this.controls.target).addScaledVector(CAM_DIR, 900);
    this.controls.addEventListener('change', this.invalidate);

    this.hemi = new THREE.HemisphereLight('#ffffff', '#aeb8c6', LIGHT.hemiDay);
    this.scene.add(this.hemi);
    // One shadow-casting light that is the sun by day and the moon by night.
    const sun = new THREE.DirectionalLight('#fff3e0', LIGHT.sun);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    const sc = sun.shadow.camera;
    const reach = ISLAND.half * Math.SQRT2 + 8; // the whole island, whatever the light direction
    sc.left = -reach; sc.right = reach; sc.top = reach; sc.bottom = -reach; sc.near = 10; sc.far = 1000;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.35;
    sun.target.position.copy(SUN_TARGET);
    this.sun = sun;
    this.scene.add(sun, sun.target);
    this.rim = new THREE.DirectionalLight(RIM, 0);
    this.rim.position.copy(SUN_TARGET).addScaledVector(RIM_DIR, 300);
    this.rim.target.position.copy(SUN_TARGET);
    this.scene.add(this.rim, this.rim.target);
    this.atrium = ATRIUM_LIGHTS.map((p) => {
      const light = new THREE.PointLight(WARM, 0, 160, 2);
      light.position.copy(p);
      this.scene.add(light);
      return light;
    });

    const ao = new URLSearchParams(window.location.search).get('ao');
    this.aoMode = ao === '0' ? 'off' : ao === '1' ? 'on' : 'auto';
    this.post = createPost(this.renderer, this.scene, this.camera);
    this.post.gtao.enabled = this.aoMode !== 'off';
    this.applyDaylight();

    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.marker = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: '#111827', depthTest: false }));
    this.marker.renderOrder = 10;
    this.marker.visible = false;
    this.scene.add(this.marker);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    this.resize();

    // Development only: lets the browser console grab a full-resolution image (window.__edge.capture()).
    if (import.meta.env.DEV) (window as unknown as { __edge?: EdgeScene }).__edge = this;

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('webglcontextlost', this.onContextLost);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.loop();
  }

  async load(modelUrl: string, manifest: Manifest): Promise<void> {
    const gltf = await new GLTFLoader().loadAsync(modelUrl);
    if (this.disposed) return;
    const root = gltf.scene;
    this.scene.add(root);
    root.updateMatrixWorld(true);

    const seen = new Set<THREE.Material>();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (mat.name === 'R_Glas_Atrium') {
          mat.transparent = true;
          mat.opacity = 0.2;
          mat.depthWrite = false;
          mat.side = THREE.DoubleSide;
          m.castShadow = false;
          m.receiveShadow = false;
        }
        if (seen.has(mat) || !(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) continue;
        seen.add(mat);
        const std = mat as THREE.MeshStandardMaterial;
        if (INTERIOR_MATERIALS.includes(std.name)) this.interiorMaterials.push(std);
        if (LAMP_MATERIALS.includes(std.name)) this.lampMaterials.push({ mat: std, base: std.emissiveIntensity, dayShare: 0.4 });
        if (std.name === 'R_Laterne') this.lampMaterials.push({ mat: std, base: std.emissiveIntensity, dayShare: 0.05 });
        if (std.name === 'R_Wasser') {
          std.roughness = 0.08;
          std.envMapIntensity = 3.5;
          this.water = { mat: std, day: std.color.clone() };
        }
        if (GLASS_MATERIALS.includes(std.name)) std.envMapIntensity = 1.2;
      }
    });

    // Street lamps: their positions come with the model (extras "orte": flat x, y list in model metres).
    const lamps = root.getObjectByName('Laternen');
    const spots = lamps?.userData.orte as number[] | undefined;
    if (spots && spots.length >= 2) {
      const positions: THREE.Vector3[] = [];
      for (let i = 0; i + 1 < spots.length; i += 2) positions.push(toThree(spots[i] as number, spots[i + 1] as number, 0.12));
      this.pools = lanternPools(positions, 9);
      this.scene.add(this.pools);
    }

    for (const f of manifest.floors) {
      const group = new THREE.Group();
      group.name = `Floor_${f.level}`;
      this.scene.add(group);
      this.floors[f.level] = { level: f.level, group, shell: null, interior: null, desks: null, rooms: null, deskIds: [], roomIds: [], zFloor: f.zFloor, glass: [], yMid: (f.zBottom + f.zTop) / 2 };
    }
    // Sort the top-level nodes into floors / atrium. Collect first: attach() changes root.children.
    for (const o of [...root.children]) {
      const floor = /^Etage_(\d\d)(_Innen)?$/.exec(o.name);
      if (floor) {
        const f = this.floors[Number(floor[1])];
        if (!f) continue;
        f.group.attach(o);
        o.traverse((c) => (c.userData.level = f.level));
        if (floor[2]) f.interior = o;
        else {
          f.shell = o;
          // Give this floor its own window materials (shared ones would light every floor at once).
          const copies = new Map<THREE.Material, THREE.MeshStandardMaterial>();
          o.traverse((c) => {
            const m = c as THREE.Mesh;
            if (!m.isMesh) return;
            const swap = (mat: THREE.Material) => {
              if (!GLASS_MATERIALS.includes(mat.name) || !(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) return mat;
              let copy = copies.get(mat);
              if (!copy) {
                copy = (mat as THREE.MeshStandardMaterial).clone();
                copy.emissive.copy(WINDOW_LIGHT);
                copy.emissiveIntensity = 0;
                copies.set(mat, copy);
                f.glass.push(copy);
              }
              return copy;
            };
            m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
          });
        }
      } else if (o.name.startsWith('Atrium_') && o.name !== 'Atrium_Boden') {
        (/glas/i.test(o.name) ? this.atriumGlass : this.atriumInside).push(o);
      }
    }

    // The tower's outline seen from above, for the labels in the exploded view (groups are not offset yet).
    const v = new THREE.Vector3();
    const outline: { x: number; y: number }[] = [];
    for (const f of this.floors) {
      if (!f?.shell) continue;
      f.shell.updateWorldMatrix(true, true);
      f.shell.traverse((c) => {
        const m = c as THREE.Mesh;
        const pos = m.isMesh ? m.geometry.getAttribute('position') : undefined;
        if (!pos) return;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
          outline.push({ x: v.x, y: v.z });
        }
      });
    }
    this.towerOutline = convexHull(outline).map((q) => new THREE.Vector2(q.x, q.y));

    // Desks and rooms are drawn here from the catalogue so they can be coloured by state.
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (const p of manifest.places) this.places.set(p.id, p);
    for (const f of this.floors) {
      if (!f) continue;
      const make = (kind: Place['kind'], height: number, lift: number) => {
        const list = manifest.places.filter((p) => p.floor === f.level && p.kind === kind);
        if (!list.length) return { mesh: null, ids: [] as string[] };
        const mat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0 });
        glowInInstanceColour(mat);
        this.placeMaterials.push(mat);
        const mesh = new THREE.InstancedMesh(box, mat, list.length);
        const m4 = new THREE.Matrix4();
        list.forEach((p, i) => {
          m4.copy(this.placeMatrix(p, height, lift));
          mesh.setMatrixAt(i, m4);
          mesh.setColorAt(i, new THREE.Color(STATE_COLOR.unknown));
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.castShadow = kind === 'desk';
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        f.group.add(mesh);
        return { mesh, ids: list.map((p) => p.id) };
      };
      const d = make('desk', DESK_H, 0);
      const r = make('room', 0.06, 0.05);
      f.desks = d.mesh; f.deskIds = d.ids;
      f.rooms = r.mesh; f.roomIds = r.ids;
    }
    this.heat.build(manifest.floors, (level) => this.floors[level]?.group);
    this.applyView(this.view, false);
    this.applyDaylight();
    // Measure the frame rate for a moment; ambient occlusion goes off if the machine struggles.
    if (this.aoMode === 'auto') this.probe = new FrameProbe();
  }

  /** Sun, sky and lamps for a moment of the day (see sun.ts). */
  setDaylight(d: Daylight): void {
    this.daylight = d;
    this.applyDaylight();
  }

  /** How lit each floor is, 0…1 (people or cleaning). Only visible when it is dark. */
  setFloorLights(lights: Map<number, number>): void {
    this.floorLights = lights;
    this.applyFloorLights();
  }

  private applyDaylight(): void {
    const d = this.daylight;
    const n = d.night;
    // Sun by day, moon by night: one light, direction and colour blend over the twilight.
    const [de, dn, du] = d.dir;
    const dir = toThree(de, dn, du).lerp(MOON_DIR, n).normalize();
    this.sun.position.copy(SUN_TARGET).addScaledVector(dir, 450);
    this.sun.intensity = LIGHT.sun * d.sun + LIGHT.moon * n;
    this.sun.color.copy(SUN_DAY).lerp(SUN_WARM, d.warmth).lerp(MOON_COLOR, n);
    this.sun.shadow.radius = THREE.MathUtils.lerp(2, 7, n); // softer shadows by night
    this.rim.intensity = LIGHT.rim * n;
    // With a floor open the desks are the point: keep the atrium light and the glow low so they stay readable.
    const focus = this.view.mode === 'floor';
    for (const l of this.atrium) l.intensity = LIGHT.atrium * n * (focus ? 0.12 : 1);
    this.hemi.intensity = THREE.MathUtils.lerp(LIGHT.hemiDay, LIGHT.hemiNight, n);
    this.hemi.color.copy(HEMI_SKY[0]).lerp(HEMI_SKY[1], n);
    this.hemi.groundColor.copy(HEMI_GROUND[0]).lerp(HEMI_GROUND[1], n);
    // Reflections: the bright studio fades out over dusk, the coloured night room fades in.
    if (n < 0.5) {
      this.scene.environment = this.dayEnv;
      this.scene.environmentIntensity = 0.35 * (1 - 2 * n);
    } else {
      this.scene.environment = this.nightEnv;
      this.scene.environmentIntensity = 0.3 * (2 * n - 1); // water and glass have a higher envMapIntensity
    }
    this.backdrop.paint(d);
    for (const m of this.placeMaterials) m.emissiveIntensity = 0.55 * n;
    for (const m of this.interiorMaterials) { m.emissive.copy(m.color); m.emissiveIntensity = 0.28 * n; }
    for (const { mat, base, dayShare } of this.lampMaterials) mat.emissiveIntensity = base * (dayShare + (1 - dayShare) * n);
    if (this.pools) (this.pools.material as THREE.MeshBasicMaterial).opacity = LIGHT.laternPool * n;
    // Dark water at night, so the reflections of the coloured lights read.
    if (this.water) {
      this.water.mat.color.copy(this.water.day).lerp(WATER_NIGHT, n);
      this.water.mat.envMapIntensity = THREE.MathUtils.lerp(1.2, 2.2, n);
    }
    this.post?.setMood(d, focus, this.heat.on);
    this.applyFloorLights();
  }

  /** Floors closed by an action at the shown time: their windows stay dark at night. */
  setClosedFloors(floors: Set<number>): void {
    this.closedFloors = floors;
    this.applyFloorLights();
  }

  private applyFloorLights(): void {
    const night = this.daylight.night;
    for (const f of this.floors) {
      if (!f) continue;
      const lit = Math.min(1, this.floorLights.get(f.level) ?? 0);
      const base = this.closedFloors.has(f.level) ? 0 : LIGHT.windowBase;
      const glow = night * LIGHT.window * (base + (1 - base) * lit);
      for (const m of f.glass) m.emissiveIntensity = glow;
    }
    this.invalidate();
  }

  /**
   * Labels next to the floors in the exploded view: name, utilisation and whether the floor would stay open.
   * A click opens the floor.
   */
  setFloorLabels(labels: FloorLabel[]): void {
    const keep = new Set(labels.map((l) => l.level));
    for (const [level, l] of this.labels) {
      if (keep.has(level)) continue;
      l.el.remove();
      this.labels.delete(level);
    }
    for (const label of labels) {
      let l = this.labels.get(label.level);
      if (!l) {
        const el = document.createElement('button');
        el.type = 'button';
        el.tabIndex = -1;
        const mark = document.createElement('i');
        const text = document.createElement('span');
        const leader = document.createElement('span');
        leader.className = 'leader';
        el.append(mark, text, leader);
        el.addEventListener('click', () => this.cb.onViewRequest({ mode: 'floor', level: label.level }));
        this.labelLayer.appendChild(el);
        l = { el, mark, text, leader };
        this.labels.set(label.level, l);
      }
      l.el.className = `floor-label${label.mark ? ` ${label.mark}` : ''}`;
      l.mark.className = `mark${label.mark ? ` ${label.mark}` : ''}`;
      l.mark.textContent = label.mark === 'open' ? '●' : label.mark === 'closable' ? '○' : '';
      l.text.textContent = `${label.name} · ${label.value}`;
    }
    this.invalidate();
  }

  /** Moves the labels to their floors (exploded view only). Called for every frame that is drawn. */
  private placeLabels(): void {
    const layer = this.labelLayer;
    if (this.view.mode !== 'exploded' || this.lost || this.labels.size === 0 || this.towerOutline.length === 0) {
      layer.hidden = true;
      return;
    }
    this.camera.updateMatrixWorld();
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const v = new THREE.Vector3();
    const tips: { level: number; tip: { x: number; y: number } }[] = [];
    for (const f of this.floors) {
      if (!f || !this.labels.has(f.level)) continue;
      const points = this.towerOutline.map((p) => {
        v.set(p.x, f.yMid + f.group.position.y, p.y).project(this.camera);
        return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
      });
      tips.push({ level: f.level, tip: leftTip(points) });
    }
    const layout = layoutLabels(tips);
    layer.hidden = !layout;
    if (!layout) return;
    for (const item of layout.items) {
      const l = this.labels.get(item.level);
      if (!l) continue;
      l.el.style.transform = `translate(${layout.x.toFixed(1)}px, ${item.y.toFixed(1)}px) translate(-100%, -50%)`;
      l.leader.style.width = `${Math.max(0, item.tipX - layout.x - 2).toFixed(1)}px`;
    }
  }

  /** Renders one frame now and returns it as a PNG data URL. */
  capture(): string {
    this.post.render();
    return this.renderer.domElement.toDataURL('image/png');
  }

  /** Ask for a few more frames (damping and post-processing settle over a couple of frames). */
  private invalidate = (): void => {
    this.dirty = Math.max(this.dirty, 3);
  };

  /** Box that covers a place: unit cube scaled to the outline, standing on the floor. */
  private placeMatrix(p: Place, height: number, lift: number, grow = 0): THREE.Matrix4 {
    const [p0, p1, , p3] = p.outline as [[number, number], [number, number], [number, number], [number, number]];
    const along = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const across = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
    const angle = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
    const pos = toThree(p.center[0], p.center[1], p.z + lift + height / 2);
    const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    return new THREE.Matrix4().compose(pos, rot, new THREE.Vector3(along + grow, height + grow, across + grow));
  }

  /**
   * Temperature view: the temperature of every wing at the shown time, or null for the normal look. The wings are plain
   * blocks then, desks and rooms are neutral, and glow and ambient occlusion are off so the colours match the scale.
   */
  setTemperatures(temperatures: readonly WingTemperature[] | null): void {
    const switched = this.heat.on !== (temperatures !== null);
    this.heat.set(temperatures);
    if (switched) {
      this.applyVisibility();
      this.applyDaylight();
      this.setStates(this.states);
    }
    this.invalidate();
  }

  setStates(states: Record<string, DeskState>): void {
    this.states = states;
    const c = new THREE.Color();
    for (const f of this.floors) {
      if (!f) continue;
      const paint = (mesh: THREE.InstancedMesh | null, ids: string[], soften: number) => {
        if (!mesh) return;
        ids.forEach((id, i) => {
          c.set(STATE_COLOR[this.heat.on ? 'free' : (states[id] ?? 'unknown')]);
          if (soften) c.lerp(new THREE.Color('#ffffff'), soften);
          mesh.setColorAt(i, c);
        });
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      };
      paint(f.desks, f.deskIds, 0);
      paint(f.rooms, f.roomIds, 0.35);
    }
    this.invalidate();
  }

  setSelected(id: string | null): void {
    this.invalidate();
    const p = id ? this.places.get(id) : undefined;
    if (!p) { this.marker.visible = false; return; }
    const h = p.kind === 'desk' ? DESK_H : 1.5;
    this.placeMatrix(p, h, 0, 0.14).decompose(this.marker.position, this.marker.quaternion, this.marker.scale);
    this.marker.visible = true;
  }

  setView(view: View): void {
    this.applyView(view, true);
  }

  /** Which floors, interiors and parts of the atrium the view shows. */
  private applyVisibility(): void {
    const { view } = this;
    const open = view.mode === 'floor' ? view.level : null;
    const zOpen = open !== null ? (this.floors[open]?.zFloor ?? 0) : 0;
    const closedUp = (level: number) => open === null || level < open;
    this.heat.show(closedUp, open);
    for (const f of this.floors) {
      if (!f) continue;
      const insideOn = open !== null && f.level === open;
      if (f.shell) f.shell.visible = closedUp(f.level) && !this.heat.covers(f.level);
      if (f.interior) f.interior.visible = insideOn;
      if (f.desks) f.desks.visible = insideOn;
      if (f.rooms) f.rooms.visible = insideOn;
    }
    // The glass in front of them would change the colours of the temperature view.
    for (const o of this.atriumGlass) o.visible = view.mode === 'building' && !this.heat.on;
    for (const o of this.atriumInside) {
      const zMax = typeof o.userData.z_max === 'number' ? o.userData.z_max : 999;
      o.visible = view.mode === 'building' || (open !== null && zMax <= zOpen + 1.3);
    }
    if (open === null) this.marker.visible = false;
  }

  private applyView(view: View, animate: boolean): void {
    this.view = view;
    const zOpen = view.mode === 'floor' ? (this.floors[view.level]?.zFloor ?? 0) : 0;
    this.applyVisibility();

    const toOff = this.floors.map((f) => (view.mode === 'exploded' && f ? f.level * GAP : 0));
    const top = this.floors.length;
    const toTarget =
      view.mode === 'building' ? BUILDING_TARGET.clone()
      : view.mode === 'exploded' ? new THREE.Vector3(-2, (58 + top * GAP) / 2, 8)
      : new THREE.Vector3(-2, zOpen, 10);
    const toZoom = view.mode === 'building' ? this.islandZoom : view.mode === 'exploded' ? Math.max(0.62, this.islandZoom) : 1.5;
    this.applyDaylight(); // light depends on the view (see focus)
    if (!animate) {
      this.floors.forEach((f, i) => f && (f.group.position.y = toOff[i] ?? 0));
      this.moveTarget(toTarget);
      this.camera.zoom = toZoom;
      this.camera.updateProjectionMatrix();
      return;
    }
    this.anim = {
      t0: performance.now(), dur: 650,
      fromTarget: this.controls.target.clone(), toTarget,
      fromZoom: this.camera.zoom, toZoom,
      fromOff: this.floors.map((f) => (f ? f.group.position.y : 0)), toOff,
    };
  }

  /** Move the orbit target and the camera together so the viewing angle stays the same. */
  private moveTarget(t: THREE.Vector3): void {
    const delta = t.clone().sub(this.controls.target);
    this.controls.target.copy(t);
    this.camera.position.add(delta);
  }

  private loop = (now: number = performance.now()): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const a = this.anim;
    if (a) {
      const k = Math.min(1, (now - a.t0) / a.dur);
      const e = ease(k);
      this.moveTarget(a.fromTarget.clone().lerp(a.toTarget, e));
      this.camera.zoom = a.fromZoom + (a.toZoom - a.fromZoom) * e;
      this.camera.updateProjectionMatrix();
      this.floors.forEach((f, i) => f && (f.group.position.y = (a.fromOff[i] ?? 0) + ((a.toOff[i] ?? 0) - (a.fromOff[i] ?? 0)) * e));
      if (k >= 1) this.anim = null;
      this.invalidate();
    }
    if (this.controls.update()) this.invalidate();
    if (this.probe) this.measure(now);
    if (this.dirty <= 0) return;
    this.dirty--;
    this.placeLabels();
    this.post.render();
  };

  /**
   * Right after loading, render frames in a row and time them (quality.ts: the first three are not timed, the
   * verdict comes after 60 frames or 2 seconds). Slower than about 35 per second: ambient occlusion (the most
   * expensive effect) goes off and the test runs again; if it is still slow, the scene renders at pixel ratio 1.
   * Under 10 per second both happen at once. ?ao=0 / ?ao=1 in the URL force ambient occlusion off / on.
   */
  private measure(now: number): void {
    const probe = this.probe;
    if (!probe || document.visibilityState !== 'visible') return;
    this.invalidate();
    const result = probe.tick(now);
    if (!result) return;
    this.probe = null;
    if (result.verdict === 'fast') return;
    const fps = Math.round(1000 / result.msPerFrame);
    const sharp = this.renderer.getPixelRatio() > 1;
    let lowerRatio = false;
    if (result.verdict === 'very-slow') {
      this.post.gtao.enabled = false;
      lowerRatio = sharp;
      console.info(`Ambient occlusion switched off${sharp ? ' and rendering at pixel ratio 1' : ''} to keep the frame rate (${fps} fps).`);
    } else if (this.post.gtao.enabled) {
      this.post.gtao.enabled = false;
      this.probe = new FrameProbe();
      console.info(`Ambient occlusion switched off to keep the frame rate (${fps} fps).`);
    } else if (sharp) {
      lowerRatio = true;
      console.info(`Rendering at pixel ratio 1 to keep the frame rate (${fps} fps).`);
    }
    if (lowerRatio) {
      this.renderer.setPixelRatio(1);
      this.resize();
    }
    this.invalidate();
  }

  /** A hidden tab pauses the frames; time spent hidden must not count as a slow frame. */
  private onVisibility = (): void => {
    if (this.probe) this.probe = new FrameProbe();
  };

  /** three.js keeps the context restorable; the app tells the visitor and offers a reload. */
  private onContextLost = (): void => {
    this.probe = null;
    this.lost = true;
    this.labelLayer.hidden = true;
    this.cb.onContextLost?.();
  };

  /** Tell the scene how much of the view is covered by UI at the bottom (CSS pixels). */
  setInsets(bottom: number): void {
    if (Math.abs(bottom - this.insetBottom) < 1) return;
    this.insetBottom = bottom;
    this.resize();
  }

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.post.setSize(w, h, this.renderer.getPixelRatio());
    const aspect = w / h;
    this.camera.top = VIEW_SIZE / 2; this.camera.bottom = -VIEW_SIZE / 2;
    this.camera.left = (-VIEW_SIZE / 2) * aspect; this.camera.right = (VIEW_SIZE / 2) * aspect;
    // Centre the picture in the free area above the UI at the bottom.
    const covered = Math.min(this.insetBottom, h * 0.6);
    if (covered > 0) this.camera.setViewOffset(w, h, 0, covered / 2, w, h);
    else this.camera.clearViewOffset();
    // Zoom at which the island (with a margin) fits, for any turn around the building.
    const zoomBefore = this.islandZoom;
    this.islandZoom = this.fitIsland(aspect, (h - covered) / h);
    this.controls.minZoom = this.islandZoom * 0.9;
    if (this.view.mode === 'building' && !this.anim && Math.abs(this.camera.zoom - zoomBefore) < 1e-6) this.camera.zoom = this.islandZoom;
    this.camera.zoom = Math.max(this.camera.zoom, this.controls.minZoom);
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  /**
   * Largest zoom at which all corners of the island stay in view, checked for every 10° of rotation.
   * `free` is the share of the view height not covered by UI.
   */
  private fitIsland(aspect: number, free: number): number {
    const up = new THREE.Vector3(0, 1, 0);
    const elevation = Math.asin(CAM_DIR.y);
    const corners: THREE.Vector3[] = [];
    for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [ISLAND.bottom, ISLAND.ground]) {
      corners.push(new THREE.Vector3(x * ISLAND.half, y, z * ISLAND.half).sub(BUILDING_TARGET));
    }
    for (const x of TOWER.x) for (const z of TOWER.z) corners.push(new THREE.Vector3(x, TOWER.top, z).sub(BUILDING_TARGET));
    let halfW = 0, halfH = 0;
    for (let deg = 0; deg < 360; deg += 10) {
      const az = THREE.MathUtils.degToRad(deg);
      const back = new THREE.Vector3(Math.cos(elevation) * Math.sin(az), Math.sin(elevation), Math.cos(elevation) * Math.cos(az));
      const right = up.clone().cross(back).normalize();
      const camUp = back.clone().cross(right);
      for (const c of corners) {
        halfW = Math.max(halfW, Math.abs(c.dot(right)));
        halfH = Math.max(halfH, Math.abs(c.dot(camUp)));
      }
    }
    const margin = 1.06;
    return Math.min((VIEW_SIZE * free) / (2 * halfH), (VIEW_SIZE * aspect) / (2 * halfW)) / margin;
  }

  private onDown = (e: PointerEvent): void => { this.down = { x: e.clientX, y: e.clientY }; };

  private onUp = (e: PointerEvent): void => {
    const d = this.down; this.down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return; // it was a drag, not a click
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const v = this.view;
    if (v.mode === 'floor') {
      const f = this.floors[v.level];
      const targets = [f?.desks, f?.rooms].filter((m): m is THREE.InstancedMesh => !!m);
      const hit = this.raycaster.intersectObjects(targets, false)[0];
      if (hit && hit.instanceId !== undefined && f) {
        const ids = hit.object === f.desks ? f.deskIds : f.roomIds;
        this.cb.onSelect(ids[hit.instanceId] ?? null);
      } else this.cb.onSelect(null);
      return;
    }
    const shells = this.floors.map((f) => f?.shell).filter((o): o is THREE.Object3D => !!o?.visible);
    // The glass belongs to the building view only; a click on the atrium counts there, also while the temperature view hides it.
    const glass = v.mode === 'building' ? this.atriumGlass : [];
    const hit = this.raycaster.intersectObjects([...shells, ...this.heat.blocks, ...glass], true)[0];
    if (!hit) return;
    if (v.mode === 'building') this.cb.onViewRequest({ mode: 'exploded' });
    else if (typeof hit.object.userData.level === 'number') this.cb.onViewRequest({ mode: 'floor', level: hit.object.userData.level });
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onDown);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('webglcontextlost', this.onContextLost);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.controls.removeEventListener('change', this.invalidate);
    this.controls.dispose();
    this.heat.dispose();
    this.post.dispose();
    this.backdrop.texture.dispose();
    this.dayEnv.dispose();
    this.nightEnv.dispose();
    this.renderer.dispose();
    el.remove();
    this.labelLayer.remove();
  }
}
