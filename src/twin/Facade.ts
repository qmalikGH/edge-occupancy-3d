/**
 * What the sun does at the walls: blinds, and the light that falls in where none is down. On the closed building the windows show it, in the open one there
 * are cloths at the outer walls and patches of light on the floors. Where the blinds are is worked out by climate.ts, as for the temperatures.
 */
import * as THREE from 'three';
import { climateWings } from '../data/climate';
import type { Manifest } from '../data/types';
import { blindDown, sunAt } from './climate';
import type { Outdoors } from './format';

interface Wall { level: number; from: [number, number]; to: [number, number]; facing: number }
export interface Pane { /** Per wing: colour and how much of it. */ warmth: THREE.Vector4[]; shut: { value: number }; hover: { value: number } }

const CLOTH = '#cfa468', SUNLIGHT = '#ffc95c';
const clamp = THREE.MathUtils.clamp, smooth = THREE.MathUtils.smoothstep;
/** Height of a window, and where it ends below the ceiling. */
const WINDOW = 2.6, HEAD = 2.75;

export class Facade {
  readonly group = new THREE.Group();
  /** The directions outer walls face, degrees from north. */
  readonly facings: number[] = [];
  /** How far down the blinds of every direction are, 0 … 1: glides. */
  readonly down: number[] = [];
  private walls: Wall[] = [];
  private toWall = { value: [] as THREE.Vector3[] }; private uDown = { value: [] as number[] };
  private cloth: THREE.InstancedMesh; private light: THREE.InstancedMesh;
  private beam: THREE.InstancedBufferAttribute; private inward = { value: new THREE.Vector3() };

  constructor(manifest: Manifest) {
    for (const w of climateWings(manifest, manifest.floors.map((f) => f.level))) for (const x of w.walls) {
      let facing = this.facings.findIndex((a) => Math.abs(a - x.azimuth) < 3);
      if (facing < 0) facing = this.facings.push(x.azimuth) - 1;
      this.walls.push({ level: w.floor, from: x.from as [number, number], to: x.to as [number, number], facing });
    }
    this.toWall.value = this.facings.map((a) => new THREE.Vector3(Math.sin(THREE.MathUtils.degToRad(a)), 0, -Math.cos(THREE.MathUtils.degToRad(a))));
    this.down = this.facings.map(() => 0);
    this.uDown.value = this.down;

    const n = this.walls.length;
    this.cloth = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ color: CLOTH, side: THREE.DoubleSide, transparent: true, opacity: 0.7, depthWrite: false }), n);
    // A patch of light: from the foot of the wall along the rays, with the shadows of the window frames in it.
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0.5), mat = new THREE.MeshBasicMaterial({ color: SUNLIGHT, side: THREE.DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    g.setAttribute('iBeam', (this.beam = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2)));
    mat.onBeforeCompile = (s) => {
      s.uniforms.uInward = this.inward;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 iBeam; uniform vec3 uInward; varying vec4 vPatch;')
        // The matrix lays the patch along the wall; its depth goes with the rays, not at a right angle.
        .replace('#include <project_vertex>', `vec3 along = instanceMatrix[0].xyz;
          vPatch = vec4(position.x * length(along), position.z, iBeam.x, 0.0);
          vec4 mvPosition = modelViewMatrix * vec4(instanceMatrix[3].xyz + along * position.x + uInward * iBeam.y * position.z, 1.0);
          gl_Position = projectionMatrix * mvPosition;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vPatch;').replace('#include <color_fragment>', `#include <color_fragment>
          float bay = abs(fract(vPatch.x / 2.7) - 0.5);
          diffuseColor.a = vPatch.z * 0.8 * (1.0 - smoothstep(0.4, 0.44, bay)) * smoothstep(0.0, 0.05, vPatch.y) * (1.0 - 0.65 * vPatch.y) * (1.0 - smoothstep(0.93, 1.0, vPatch.y));`);
    };
    this.light = new THREE.InstancedMesh(g, mat, n);
    for (const m of [this.cloth, this.light]) { m.frustumCulled = false; m.userData.noAO = true; m.renderOrder = 2; this.group.add(m); }
  }

  /** The glass of a level on the closed building: too warm, too cold, blinds, closed, pointed at. `foot`, `head`: heights of its windows. */
  glaze(m: THREE.MeshStandardMaterial, pane: Pane, foot: number, head: number): void {
    const n = this.facings.length;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uToWall: this.toWall, uDown: this.uDown, uWarmth: { value: pane.warmth }, uShut: pane.shut, uHover: pane.hover });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vAt; uniform vec3 uToWall[${n}]; uniform float uDown[${n}]; uniform vec4 uWarmth[3]; uniform float uShut; uniform float uHover;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 wall = normalize(cross(dFdx(vAt), dFdy(vAt)));
          if (dot(wall.xz, vAt.xz - vec2(-3.0, 12.0)) < 0.0) wall = -wall;
          float best = 0.9, drawn = 0.0;
          for (int i = 0; i < ${n}; i++) { float d = dot(wall, uToWall[i]); if (d > best) { best = d; drawn = uDown[i]; } }
          vec4 warmth = vAt.x < -14.0 ? uWarmth[0] : vAt.x < 13.0 ? uWarmth[1] : uWarmth[2];
          diffuseColor.rgb = mix(diffuseColor.rgb, warmth.rgb, warmth.a);
          float high = (vAt.y - ${foot.toFixed(2)}) / ${(head - foot).toFixed(2)}, blind = step(1.0 - drawn, high) * step(0.01, drawn);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.84, 0.78, 0.67), warmth.rgb, warmth.a * 0.75) * (0.93 + 0.07 * step(0.5, fract(vAt.y * 2.4))), blind * 0.92);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.17, 0.22), uShut);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.11, 0.7), uHover * 0.6);`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = mix(totalEmissiveRadiance, totalEmissiveRadiance * warmth.rgb * 1.6, warmth.a * 0.8) * (1.0 - 0.6 * blind);');
    };
    m.customProgramCacheKey = () => `glaze ${foot} ${head}`;
  }

  /** `alone`: the one floor shown, or -1; `open`: whether one can see the floors; `towards`: from the building to the camera. */
  draw(o: Outdoors, t: number, sun: { elevation: number; azimuth: number }, seconds: number, still: boolean, yOf: (level: number) => number, open: boolean, alone: number, towards: THREE.Vector3): void {
    const on = sunAt(o, t), step = still ? 1 : seconds / 1.1, onWall = this.facings.map((a) => on(a));
    onWall.forEach((w, i) => { const d = this.down[i] as number; this.down[i] = d + clamp((blindDown(o, w) ? 1 : 0) - d, -step, step); });
    this.group.visible = open;
    if (!open) return;
    const a = THREE.MathUtils.degToRad(sun.azimuth), m = new THREE.Matrix4(), none = new THREE.Matrix4().makeScale(0, 0, 0), along = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), out = new THREE.Vector3(), p = new THREE.Vector3();
    this.inward.value.set(-Math.sin(a), 0, Math.cos(a));
    this.walls.forEach((w, i) => {
      const down = this.down[w.facing] as number, seen = alone < 0 || alone === w.level, y = yOf(w.level), facing = this.toWall.value[w.facing] as THREE.Vector3;
      p.set(w.from[0], y, -w.from[1]);
      along.set(w.to[0] - w.from[0], 0, w.from[1] - w.to[1]);
      const met = clamp(-this.inward.value.dot(facing), 0, 1), strength = sun.elevation > 1 ? met ** 0.4 * smooth(onWall[w.facing] as number, 110, 420) * (1 - down) : 0;
      this.beam.setXY(i, strength, Math.min(HEAD / Math.tan(THREE.MathUtils.degToRad(Math.max(3, sun.elevation))), 7.5 / Math.max(0.35, met), 13));
      this.light.setMatrixAt(i, seen && strength > 0.02 ? m.makeBasis(along, up, facing).setPosition(p.x, y + 0.03, p.z) : none);
      // Cloths between the visitor and the floors would hide them: with all floors shown those are shorter.
      const front = towards.dot(facing) > 0.05, long = (front && alone < 0 ? 0.5 : 1) * WINDOW * down;
      this.cloth.setMatrixAt(i, seen && down > 0.01 ? m.makeBasis(along, out.copy(up).multiplyScalar(long), facing).setPosition(p.x + along.x / 2 + facing.x * 0.06, y + HEAD, p.z + along.z / 2 + facing.z * 0.06) : none);
    });
    this.beam.needsUpdate = this.light.instanceMatrix.needsUpdate = this.cloth.instanceMatrix.needsUpdate = true;
  }
}
