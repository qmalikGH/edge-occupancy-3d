import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { DeskState, Manifest, Place, View } from '../data/types';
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
  unknown: '#7c8794',
};

export const STATE_LABEL: Record<DeskState, string> = {
  free: 'Free',
  used: 'Booked and used',
  noshow: 'Booked, not used',
  walkin: 'Used without booking',
  unknown: 'No data',
};

const GAP = 7; // metres between floors in the exploded view
const VIEW_SIZE = 185; // metres of scene height visible at zoom 1
const CAM_DIR = new THREE.Vector3(-0.62, 0.6, -0.68).normalize(); // looking from north-west, at the glass front
const DESK_H = 0.76;

// Day and night. Colours are mixed by Daylight.night (0 day … 1 night) and Daylight.warmth.
const SKY_DAY = new THREE.Color('#e9eef4');
const SKY_WARM = new THREE.Color('#f1d8c0');
const SKY_DUSK = new THREE.Color('#6f7fa3');
const SKY_NIGHT = new THREE.Color('#0b1322');
const SUN_DAY = new THREE.Color('#fff3e0');
const SUN_WARM = new THREE.Color('#ffaa62');
const HEMI_SKY = [new THREE.Color('#ffffff'), new THREE.Color('#6d80aa')] as const;
const HEMI_GROUND = [new THREE.Color('#aeb8c6'), new THREE.Color('#161d2c')] as const;
const WINDOW_LIGHT = new THREE.Color('#ffc477');
const SUN_TARGET = new THREE.Vector3(0, 20, 0);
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
  private hemi: THREE.HemisphereLight;
  private placeMaterials: THREE.MeshStandardMaterial[] = [];
  private interiorMaterials: THREE.MeshStandardMaterial[] = [];
  private lampMaterials: { mat: THREE.MeshStandardMaterial; base: number }[] = [];
  private daylight: Daylight = { dir: [-0.6, 0.3, 0.75], sun: 1, warmth: 0, night: 0 };
  private floorLights = new Map<number, number>();
  private view: View = { mode: 'building' };
  private raf = 0;
  private disposed = false;
  private resizeObs: ResizeObserver;
  private down: { x: number; y: number } | null = null;
  private anim: null | {
    t0: number; dur: number;
    fromTarget: THREE.Vector3; toTarget: THREE.Vector3;
    fromZoom: number; toZoom: number;
    fromOff: number[]; toOff: number[];
  } = null;

  constructor(private container: HTMLElement, private cb: SceneCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color('#e9eef4');
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = THREE.MathUtils.degToRad(82);
    this.controls.minZoom = 0.35;
    this.controls.maxZoom = 6;
    this.controls.target.set(-2, 24, 8);
    this.camera.position.copy(this.controls.target).addScaledVector(CAM_DIR, 900);

    this.hemi = new THREE.HemisphereLight('#ffffff', '#aeb8c6', 0.9);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight('#fff3e0', 2.7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    const sc = sun.shadow.camera;
    sc.left = -170; sc.right = 170; sc.top = 170; sc.bottom = -170; sc.near = 10; sc.far = 900;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.35;
    sun.target.position.copy(SUN_TARGET);
    this.sun = sun;
    this.scene.add(sun, sun.target);
    this.applyDaylight();

    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.marker = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: '#111827', depthTest: false }));
    this.marker.renderOrder = 10;
    this.marker.visible = false;
    this.scene.add(this.marker);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    this.resize();

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointerup', this.onUp);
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
        if (LAMP_MATERIALS.includes(std.name)) this.lampMaterials.push({ mat: std, base: std.emissiveIntensity });
      }
    });

    for (const f of manifest.floors) {
      const group = new THREE.Group();
      group.name = `Floor_${f.level}`;
      this.scene.add(group);
      this.floors[f.level] = { level: f.level, group, shell: null, interior: null, desks: null, rooms: null, deskIds: [], roomIds: [], zFloor: f.zFloor, glass: [] };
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
    this.applyView(this.view, false);
    this.applyDaylight();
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
    const [e, n, u] = d.dir;
    this.sun.position.copy(SUN_TARGET).addScaledVector(toThree(e, n, u), 450);
    this.sun.intensity = 2.7 * d.sun;
    this.sun.color.copy(SUN_DAY).lerp(SUN_WARM, d.warmth);
    this.hemi.intensity = THREE.MathUtils.lerp(0.9, 0.16, d.night);
    this.hemi.color.copy(HEMI_SKY[0]).lerp(HEMI_SKY[1], d.night);
    this.hemi.groundColor.copy(HEMI_GROUND[0]).lerp(HEMI_GROUND[1], d.night);
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.35, 0.06, d.night);
    const sky = this.scene.background as THREE.Color;
    if (d.night <= 0.5) sky.copy(SKY_DAY).lerp(SKY_WARM, d.warmth * 0.7).lerp(SKY_DUSK, d.night * 2);
    else sky.copy(SKY_DUSK).lerp(SKY_NIGHT, (d.night - 0.5) * 2);
    for (const m of this.placeMaterials) m.emissiveIntensity = 0.55 * d.night;
    for (const m of this.interiorMaterials) { m.emissive.copy(m.color); m.emissiveIntensity = 0.28 * d.night; }
    for (const { mat, base } of this.lampMaterials) mat.emissiveIntensity = base * (0.4 + 0.6 * d.night);
    this.applyFloorLights();
  }

  private applyFloorLights(): void {
    const night = this.daylight.night;
    for (const f of this.floors) {
      if (!f) continue;
      const lit = this.floorLights.get(f.level) ?? 0;
      const glow = night * (lit > 0 ? 0.2 + 1.5 * lit : 0);
      for (const m of f.glass) m.emissiveIntensity = glow;
    }
  }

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

  setStates(states: Record<string, DeskState>): void {
    const c = new THREE.Color();
    for (const f of this.floors) {
      if (!f) continue;
      const paint = (mesh: THREE.InstancedMesh | null, ids: string[], soften: number) => {
        if (!mesh) return;
        ids.forEach((id, i) => {
          c.set(STATE_COLOR[states[id] ?? 'unknown']);
          if (soften) c.lerp(new THREE.Color('#ffffff'), soften);
          mesh.setColorAt(i, c);
        });
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      };
      paint(f.desks, f.deskIds, 0);
      paint(f.rooms, f.roomIds, 0.35);
    }
  }

  setSelected(id: string | null): void {
    const p = id ? this.places.get(id) : undefined;
    if (!p) { this.marker.visible = false; return; }
    const h = p.kind === 'desk' ? DESK_H : 1.5;
    this.placeMatrix(p, h, 0, 0.14).decompose(this.marker.position, this.marker.quaternion, this.marker.scale);
    this.marker.visible = true;
  }

  setView(view: View): void {
    this.applyView(view, true);
  }

  private applyView(view: View, animate: boolean): void {
    this.view = view;
    const open = view.mode === 'floor' ? view.level : null;
    const zOpen = open !== null ? (this.floors[open]?.zFloor ?? 0) : 0;
    for (const f of this.floors) {
      if (!f) continue;
      const shellOn = open === null || f.level < open;
      const insideOn = open !== null && f.level === open;
      if (f.shell) f.shell.visible = shellOn;
      if (f.interior) f.interior.visible = insideOn;
      if (f.desks) f.desks.visible = insideOn;
      if (f.rooms) f.rooms.visible = insideOn;
    }
    for (const o of this.atriumGlass) o.visible = view.mode === 'building';
    for (const o of this.atriumInside) {
      const zMax = typeof o.userData.z_max === 'number' ? o.userData.z_max : 999;
      o.visible = view.mode === 'building' || (open !== null && zMax <= zOpen + 1.3);
    }
    if (open === null) this.marker.visible = false;

    const toOff = this.floors.map((f) => (view.mode === 'exploded' && f ? f.level * GAP : 0));
    const top = this.floors.length;
    const toTarget =
      view.mode === 'building' ? new THREE.Vector3(-2, 24, 8)
      : view.mode === 'exploded' ? new THREE.Vector3(-2, (58 + top * GAP) / 2, 8)
      : new THREE.Vector3(-2, zOpen, 10);
    const toZoom = view.mode === 'building' ? 1 : view.mode === 'exploded' ? 0.62 : 1.5;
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

  private loop = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const a = this.anim;
    if (a) {
      const k = Math.min(1, (performance.now() - a.t0) / a.dur);
      const e = ease(k);
      this.moveTarget(a.fromTarget.clone().lerp(a.toTarget, e));
      this.camera.zoom = a.fromZoom + (a.toZoom - a.fromZoom) * e;
      this.camera.updateProjectionMatrix();
      this.floors.forEach((f, i) => f && (f.group.position.y = (a.fromOff[i] ?? 0) + ((a.toOff[i] ?? 0) - (a.fromOff[i] ?? 0)) * e));
      if (k >= 1) this.anim = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    const aspect = w / h;
    this.camera.top = VIEW_SIZE / 2; this.camera.bottom = -VIEW_SIZE / 2;
    this.camera.left = (-VIEW_SIZE / 2) * aspect; this.camera.right = (VIEW_SIZE / 2) * aspect;
    this.camera.updateProjectionMatrix();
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
    const shells = this.floors.map((f) => f?.shell).filter((o): o is THREE.Object3D => !!o);
    const hit = this.raycaster.intersectObjects([...shells, ...this.atriumGlass], true)[0];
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
    this.controls.dispose();
    this.renderer.dispose();
    el.remove();
  }
}
