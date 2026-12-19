/**
 * The "lit model on a base" look: backdrop gradient, reflection environments, lantern light pools and the
 * post-processing chain (ambient occlusion, bloom, output). EdgeScene decides when to use what.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Daylight } from './sun';

export const WARM = '#ffb35c';
export const MOON = '#5b7cff';
export const RIM = '#ff4fa3';

// Backdrop: centre and edge colour of a radial gradient (the edge doubles as a soft vignette).
const BG = {
  day: ['#f6f8fb', '#d7dee9'],
  warm: ['#f8e6d2', '#e2cbb6'],
  dusk: ['#3d4a7d', '#151a35'],
  night: ['#0b1030', '#04050d'],
} as const;

const mix = (a: THREE.Color, b: string, t: number) => a.lerp(new THREE.Color(b), Math.min(1, Math.max(0, t)));

/** A screen-filling radial gradient as scene background, repainted when the light changes. */
export class Backdrop {
  readonly texture: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private last = '';

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas not available');
    this.ctx = ctx;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
  }

  paint(d: Daylight): void {
    const [inner, outer] = [0, 1].map((i) => {
      const c = new THREE.Color(BG.day[i]);
      mix(c, BG.warm[i] as string, d.warmth * (1 - d.night));
      mix(c, BG.dusk[i] as string, d.night * 2);
      mix(c, BG.night[i] as string, d.night * 2 - 1);
      return `#${c.getHexString()}`;
    }) as [string, string];
    const key = inner + outer;
    if (key === this.last) return;
    this.last = key;
    const g = this.ctx.createRadialGradient(128, 112, 0, 128, 112, 190);
    g.addColorStop(0, inner);
    g.addColorStop(0.55, inner);
    g.addColorStop(1, outer);
    this.ctx.fillStyle = g;
    this.ctx.fillRect(0, 0, 256, 256);
    this.texture.needsUpdate = true;
  }
}

/**
 * A night sky as reflection environment: a blue band where the water reflects the sky (the camera looks down
 * at about 33°), scattered small warm lights like a distant city, one pink and one moon accent. Water and
 * glass then reflect blue with warm glints instead of a bright studio.
 */
export function nightEnvironmentScene(): THREE.Scene {
  const scene = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(100, 100, 100), new THREE.MeshBasicMaterial({ color: '#070a22', side: THREE.BackSide }));
  scene.add(room);
  const glow = (color: string, strength: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide });
  const panel = (w: number, h: number, azimuthDeg: number, height: number, mat: THREE.Material, distance = 47) => {
    const a = THREE.MathUtils.degToRad(azimuthDeg);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    p.position.set(Math.sin(a) * distance, height, Math.cos(a) * distance);
    p.lookAt(0, height, 0);
    scene.add(p);
  };
  // Sky band all around, 15°–45° up.
  for (let i = 0; i < 12; i++) panel(26, 30, i * 30, 28, glow(i % 2 ? '#24357e' : '#2c428f', 1.1), 48);
  // Small warm lights in front of the band (kept away from the moon so they do not smear into the water).
  const lights = [[95, 33], [130, 24], [160, 31], [200, 22], [235, 29], [270, 34], [300, 23], [330, 30]];
  for (const [az, h] of lights) panel(5, 3.5, az as number, h as number, glow(WARM, 6), 44);
  panel(16, 8, 120, 30, glow(RIM, 2.5), 44);
  // The moon sits where the water reflects the sky in the default view (azimuth ~42°, ~33° up), so the
  // water shows a shimmering moon path.
  const moon = new THREE.Mesh(new THREE.CircleGeometry(3.6, 32), glow('#dfe6ff', 3.6));
  const a = THREE.MathUtils.degToRad(42), e = THREE.MathUtils.degToRad(33);
  moon.position.set(Math.sin(a) * Math.cos(e) * 44, Math.sin(e) * 44, Math.cos(a) * Math.cos(e) * 44);
  moon.lookAt(0, 0, 0);
  scene.add(moon);
  return scene;
}

/** Soft warm light pools on the ground under the street lamps (additive discs instead of 25 real lights). */
export function lanternPools(positions: THREE.Vector3[], radius: number): THREE.InstancedMesh {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    map: texture, color: WARM, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, positions.length);
  const m = new THREE.Matrix4();
  positions.forEach((p, i) => mesh.setMatrixAt(i, m.compose(p, new THREE.Quaternion(), new THREE.Vector3(radius, 1, radius))));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.userData.noAO = true;
  mesh.name = 'Laternen_Lichtkreise';
  return mesh;
}

export interface Post {
  composer: EffectComposer;
  gtao: GTAOPass;
  bloom: UnrealBloomPass;
  setSize(width: number, height: number, pixelRatio: number): void;
  /**
   * Bloom and ambient occlusion follow the light: strong at night, subtle by day, low when a floor is open. `plain`: neither
   * of them, for exact colours; whether the passes run at all stays with the frame-rate probe (EdgeScene.measure).
   */
  setMood(d: Daylight, focus: boolean, plain: boolean): void;
  render(): void;
  dispose(): void;
}

/** RenderPass → ambient occlusion (half resolution) → bloom → OutputPass (tone mapping and colour space). */
export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Post {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));

  const gtao = new GTAOPass(scene, camera, 1, 1);
  gtao.updateGtaoMaterial({ radius: 2.2, distanceExponent: 1.4, thickness: 2, scale: 1, samples: 12 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  // Half resolution: the composer passes the full size; the pass works on half of it and blends back up.
  const gtaoSetSize = gtao.setSize.bind(gtao);
  gtao.setSize = (w: number, h: number) => gtaoSetSize(Math.max(1, Math.ceil(w / 2)), Math.max(1, Math.ceil(h / 2)));
  // Transparent things (atrium glass, light pools) must not cast ambient occlusion.
  const hidden: THREE.Object3D[] = [];
  const internals = gtao as unknown as { _overrideVisibility: () => void; _restoreVisibility: () => void };
  const hide = internals._overrideVisibility.bind(gtao);
  const show = internals._restoreVisibility.bind(gtao);
  internals._overrideVisibility = () => {
    hide();
    scene.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      const transparent = Array.isArray(mat) ? mat.some((m) => m.transparent) : !!mat?.transparent;
      if (o.visible && ((o as THREE.Mesh).isMesh && transparent || o.userData.noAO)) {
        o.visible = false;
        hidden.push(o);
      }
    });
  };
  internals._restoreVisibility = () => {
    show();
    for (const o of hidden) o.visible = true;
    hidden.length = 0;
  };
  composer.addPass(gtao);

  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.8, 0.55, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  return {
    composer,
    gtao,
    bloom,
    setSize(width, height, pixelRatio) {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
    },
    setMood(d, focus, plain) {
      bloom.strength = plain ? 0 : THREE.MathUtils.lerp(0.12, 0.85, d.night) * (focus ? 0.35 : 1);
      bloom.threshold = THREE.MathUtils.lerp(2.4, 0.85, d.night) * (focus ? 1.6 : 1);
      bloom.radius = THREE.MathUtils.lerp(0.3, 0.6, d.night);
      gtao.blendIntensity = plain ? 0 : THREE.MathUtils.lerp(0.7, 0.85, d.night);
    },
    render() {
      composer.render();
    },
    dispose() {
      composer.dispose();
      gtao.dispose();
      bloom.dispose();
      target.dispose();
    },
  };
}
