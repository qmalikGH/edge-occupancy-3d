/**
 * What all floors share: the things of kit.glb (model/Skripte/build_kit.py), oak and carpet, the small light pictures of all floors, and the
 * brightness of the lamps, which is set anew before each half is drawn.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import carpetUrl from './assets/carpet.webp?url';
import lampsUrl from './assets/floors-lamps.webp?url';
import skyUrl from './assets/floors-sky.webp?url';
import kitUrl from './assets/kit.glb?url';
import woodUrl from './assets/wood.webp?url';
import type { Spot } from './placements';
import { toThree } from './shapes';

export const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
/** Where something stands: `y` metres above the floor, looking along its angle. */
export const at = (s: Spot, y = 0) => new THREE.Matrix4().compose(toThree(s.x, s.y, y), new THREE.Quaternion().setFromAxisAngle(UP, -s.angle), ONE);

export const FLUSH = new THREE.Color('#e0452c'), RED = new THREE.Color('#c81e14');
/** Blinds are grey: only temperature has a strong colour. */
export const BLIND = '#8b95a5';
const LAMP = new THREE.Color('#ffd9a0');

/** A grey picture of light (one channel), or a pattern that repeats. */
export async function picture(url: string, kind: 'light' | 'pattern'): Promise<THREE.Texture> {
  const t = await new THREE.TextureLoader().loadAsync(url);
  if (kind === 'light') t.format = THREE.RedFormat; // a quarter of the memory
  else {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
  }
  t.anisotropy = 8;
  return t;
}

export class Kit {
  /** How bright the lamps are, 0 … 1: for all materials. */
  readonly lamp = { value: 1 };
  /** For what is built and not modelled: walls, rails, glass. Their colours are set per piece, so that a floor needs few meshes. */
  readonly matte = this.lit(new THREE.MeshStandardMaterial({ roughness: 0.85 }));
  readonly sleek = this.lit(new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.45 }));
  readonly painted = this.lit(new THREE.MeshStandardMaterial({ roughness: 0.88, vertexColors: true }));
  readonly slab = new THREE.MeshStandardMaterial({ color: '#e9e7e3', roughness: 0.9 });
  readonly glass = new THREE.MeshStandardMaterial({ color: '#cfe8f2', roughness: 0.08, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
  readonly pane = new THREE.MeshBasicMaterial({ color: '#dff1fb', transparent: true, opacity: 0.35, depthWrite: false });
  private materials = new Map<string, THREE.MeshStandardMaterial>();
  private glow: THREE.MeshStandardMaterial | null = null;
  /** Other colours for materials of kit.glb, by name. */
  private colours: Readonly<Record<string, string>> = {};

  private constructor(private parts: Map<string, THREE.Mesh[]>, readonly wood: THREE.Texture, readonly carpet: THREE.Texture, readonly sky: THREE.Texture, readonly lamps: THREE.Texture) {}

  static async load(): Promise<Kit> {
    const [glb, wood, carpet, sky, lamps] = await Promise.all([
      new GLTFLoader().loadAsync(kitUrl), picture(woodUrl, 'pattern'), picture(carpetUrl, 'pattern'), picture(skyUrl, 'light'), picture(lampsUrl, 'light'),
    ]);
    const parts = new Map<string, THREE.Mesh[]>();
    for (const node of glb.scene.children) {
      const meshes: THREE.Mesh[] = [];
      node.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
      parts.set(node.name, meshes);
    }
    return new Kit(parts, wood, carpet, sky, lamps);
  }

  /** The same things with materials and lamps of their own, for a floor whose light goes on and off by itself. */
  sibling(colours: Readonly<Record<string, string>> = {}): Kit {
    const kit = new Kit(this.parts, this.wood, this.carpet, this.sky, this.lamps);
    kit.colours = colours;
    return kit;
  }
  /** The meshes of a thing, for whoever wants to build with them. */
  meshes(name: string): readonly THREE.Mesh[] { return this.parts.get(name) ?? []; }

  setLamps(light: number): void {
    this.lamp.value = light;
    if (this.glow) this.glow.emissiveIntensity = 2.6 * light ** 3;
  }

  /** Light of the lamps on things: from above, warm, as bright as the lamps are. */
  lit<T extends THREE.MeshStandardMaterial>(mat: T, share = 0.2): T {
    mat.onBeforeCompile = (s) => {
      s.uniforms.uLamp = this.lamp;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLamp;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.80, 0.55) * uLamp * ${share.toFixed(2)} * max(0.0, inverseTransformDirection(normal, viewMatrix).y);`);
    };
    mat.customProgramCacheKey = () => `lit${share}`;
    return mat;
  }

  /** One material per name; what stands on the roof has its own, because it is not under the lamps. */
  private material(original: THREE.MeshStandardMaterial, roof: boolean): THREE.MeshStandardMaterial {
    const key = `${original.name}${roof ? ' roof' : ''}`, known = this.materials.get(key);
    if (known) return known;
    const m = original.clone(), colour = this.colours[m.name];
    if (colour) { m.color.set(colour); m.emissive.set('#000000'); }
    if (m.name === 'Lamp') {
      m.emissive.copy(LAMP);
      this.glow = m;
    } else if (m.name === 'Screen') m.emissiveIntensity = 0.55;
    else if (!roof) this.lit(m);
    this.materials.set(key, m);
    return m;
  }

  /** The same thing at many places: one mesh per material of the thing. */
  put(name: string, places: readonly THREE.Matrix4[], into: THREE.Object3D, shadow = true): THREE.InstancedMesh[] {
    const parts = this.parts.get(name);
    if (!parts) throw new Error(`kit.glb has no ${name}.`);
    return parts.map((m) => {
      const mesh = new THREE.InstancedMesh(m.geometry, this.material(m.material as THREE.MeshStandardMaterial, name.startsWith('Cooler')), places.length);
      places.forEach((p, i) => mesh.setMatrixAt(i, p));
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      into.add(mesh);
      return mesh;
    });
  }
}
