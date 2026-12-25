/** People as the normal day draws them: any number, sitting or walking, each group in one draw call. Their shirt says what they are doing. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Kit } from '../scene/kit';

const SHIRT = 0, SKIN = 1, HAIR = 2, TROUSERS = 3, SHOES = 4;
/** `pivot`: height it swings about; `swing`: which way and how far. */
function part(g: THREE.BufferGeometry, kind: number, pivot = 0, swing = 0): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g.clone(), n = flat.getAttribute('position').count;
  for (const name of Object.keys(flat.attributes)) if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
  return flat.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1))
    .setAttribute('aSwing', new THREE.BufferAttribute(Float32Array.from({ length: n * 2 }, (_, i) => (i % 2 ? swing : pivot)), 2));
}

/** Somebody on their feet, 1.75 m, looking along −z. */
function standing(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const torso = new THREE.LatheGeometry([[0, 0.8], [0.155, 0.82], [0.165, 0.95], [0.15, 1.08], [0.19, 1.32], [0.17, 1.42], [0.07, 1.49], [0, 1.5]].map(([x = 0, y = 0]) => new THREE.Vector2(x, y)), 12).scale(1.08, 1, 0.68);
  parts.push(part(torso, SHIRT));
  parts.push(part(new THREE.SphereGeometry(0.105, 12, 10).scale(0.92, 1.18, 1).translate(0, 1.63, -0.01), SKIN));
  parts.push(part(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8).translate(0, 1.5, 0), SKIN));
  parts.push(part(new THREE.SphereGeometry(0.115, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.94, 1.12, 1.04).rotateX(0.35).translate(0, 1.645, 0.012), HAIR));
  for (const side of [-1, 1]) {
    parts.push(part(new THREE.CylinderGeometry(0.075, 0.052, 0.8, 8).translate(side * 0.085, 0.46, 0), TROUSERS, 0.86, side));
    parts.push(part(new THREE.BoxGeometry(0.095, 0.075, 0.25).translate(side * 0.085, 0.04, -0.05), SHOES, 0.86, side));
    parts.push(part(new THREE.CylinderGeometry(0.048, 0.038, 0.58, 7).rotateZ(side * 0.1).translate(side * 0.232, 1.1, 0), SHIRT, 1.38, -side * 0.8));
    parts.push(part(new THREE.SphereGeometry(0.042, 7, 6).translate(side * 0.262, 0.79, 0), SKIN, 1.38, -side * 0.8));
  }
  return mergeGeometries(parts);
}
function sitting(kit: Kit): THREE.BufferGeometry {
  return mergeGeometries(([['Far_Shirt', SHIRT], ['Far_Trousers', TROUSERS], ['Far_Head', SKIN], ['Far_Hair', HAIR]] as const)
    .flatMap(([name, kind]) => kit.meshes(name).map((m) => part(m.geometry, kind))));
}

/** One pose, for up to `max` people at a time. */
class Pool {
  readonly mesh: THREE.InstancedMesh;
  private shirt: THREE.InstancedBufferAttribute; private skin: THREE.InstancedBufferAttribute; private hair: THREE.InstancedBufferAttribute; private step: THREE.InstancedBufferAttribute;
  private n = 0;
  constructor(geometry: THREE.BufferGeometry, private max: number, glow: { value: number }) {
    const each = (size: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * size), size); a.setUsage(THREE.DynamicDrawUsage); return a; };
    geometry.setAttribute('iShirt', (this.shirt = each(3))).setAttribute('iSkin', (this.skin = each(3))).setAttribute('iHair', (this.hair = each(3))).setAttribute('iStep', (this.step = each(1)));
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uGlow = glow;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute float aPart, iStep; attribute vec2 aSwing; attribute vec3 iShirt, iSkin, iHair; varying vec3 vTint;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float turn = aSwing.y * sin(iStep) * 0.55 * step(0.0001, abs(iStep));
          float below = transformed.y - aSwing.x;
          transformed.yz = vec2(aSwing.x + below * cos(turn) - transformed.z * sin(turn), below * sin(turn) + transformed.z * cos(turn));
          vTint = aPart < 0.5 ? iShirt : aPart < 1.5 ? iSkin : aPart < 2.5 ? iHair : aPart < 3.5 ? vec3(0.030, 0.036, 0.050) : vec3(0.012);`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTint; uniform float uGlow;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vTint;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uGlow;');
    };
    this.mesh = new THREE.InstancedMesh(geometry, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
  }
  begin(): void { this.n = 0; }
  add(m: THREE.Matrix4, shirt: THREE.Color, skin: THREE.Color, hair: THREE.Color, step: number): void {
    if (this.n >= this.max) return;
    const i = this.n++;
    m.toArray(this.mesh.instanceMatrix.array, i * 16);
    shirt.toArray(this.shirt.array, i * 3);
    skin.toArray(this.skin.array, i * 3);
    hair.toArray(this.hair.array, i * 3);
    this.step.array[i] = step;
  }
  end(): void {
    this.mesh.count = this.n;
    for (const a of [this.mesh.instanceMatrix, this.shirt, this.skin, this.hair, this.step]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
  }
}

export class Crowd {
  readonly group = new THREE.Group();
  /** How much people shine by themselves: at night, when only lit rooms have people. */
  readonly glow = { value: 0 };
  private seated: Pool; private upright: Pool;
  private spots: THREE.InstancedMesh; private nSpots = 0;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private up = new THREE.Vector3(0, 1, 0);

  constructor(kit: Kit, max: number) {
    this.seated = new Pool(sitting(kit), max, this.glow);
    this.upright = new Pool(standing(), max, this.glow);
    this.spots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.34, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#10151f', transparent: true, opacity: 0.2, depthWrite: false }), max);
    this.spots.frustumCulled = false;
    this.spots.userData.noAO = true;
    this.group.add(this.seated.mesh, this.upright.mesh, this.spots);
  }
  begin(): void { this.seated.begin(); this.upright.begin(); this.nSpots = 0; }
  /** `at`: the feet. `step`: how far through a step, radians; 0 stands. */
  add(at: THREE.Vector3, angle: number, size: number, sits: boolean, step: number, shirt: THREE.Color, skin: THREE.Color, hair: THREE.Color, shadow: boolean): void {
    this.m.compose(at, this.q.setFromAxisAngle(this.up, -angle), this.v.setScalar(size));
    (sits ? this.seated : this.upright).add(this.m, shirt, skin, hair, step);
    if (!sits && shadow) {
      this.m.elements[13] = (this.m.elements[13] as number) + 0.03;
      this.spots.setMatrixAt(this.nSpots++, this.m);
    }
  }
  end(): void {
    this.seated.end();
    this.upright.end();
    this.spots.count = this.nSpots;
    this.spots.instanceMatrix.needsUpdate = true;
  }
}
