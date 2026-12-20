/**
 * The floor itself: oak, carpet under the desks and in the meeting rooms, the light that Blender has calculated; and the heat, which belongs to
 * the room and not to the people. One piece per wing.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Kit } from './kit';
import { WINGS } from './model';
import type { FloorPlacements } from './placements';
import { toThree } from './shapes';

/** Corners of the light pictures in the model frame, and the place of a floor in the picture of all floors (model/Skripte/build_kit.py › BOUNDS, SMALL, small). */
const BOUNDS = { x0: -50, y0: -40, x1: 42, y1: 20 };
const SHEET = { across: 4, first: 2, floors: 13 };

export interface Ground { wing: number; warm: { value: number }; hot: { value: number }; top: THREE.Mesh }
export interface GroundLook {
  /** The floor's own large light pictures; without them the small ones of all floors. */
  light?: { sky: THREE.Texture; lamps: THREE.Texture };
  /** Width of the stripes of a room that is too hot (m). */
  stripes: number;
  /** By how much the whole floor gets darker without lamps (0 … 1): from far away one does not see the lamps themselves. */
  dims: number;
  /** How far oak and carpet go towards a pale, warm white (0 … 1): among many floors only the heat may be a strong colour. */
  pale: number;
  /** Metres per pixel of the carpet's outline. */
  fine: number;
}

/** Offset and scale of a floor's picture within the sheet of all floors (v runs upwards, the first floor lies at the bottom). */
export function placeInSheet(level: number): { u: number; v: number; du: number; dv: number } {
  const i = level - SHEET.first, rows = Math.ceil(SHEET.floors / SHEET.across);
  return { u: (i % SHEET.across) / SHEET.across, v: Math.floor(i / SHEET.across) / rows, du: 1 / SHEET.across, dv: 1 / rows };
}

function carpetMask({ carpets, rooms }: FloorPlacements, fine: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = Math.round((BOUNDS.x1 - BOUNDS.x0) / fine / 4) * 4;
  c.height = Math.round((BOUNDS.y1 - BOUNDS.y0) / fine / 4) * 4;
  const g = c.getContext('2d');
  if (g) {
    const kx = c.width / (BOUNDS.x1 - BOUNDS.x0), ky = c.height / (BOUNDS.y1 - BOUNDS.y0);
    g.fillRect(0, 0, c.width, c.height);
    g.setTransform(kx, 0, 0, -ky, -BOUNDS.x0 * kx, BOUNDS.y1 * ky);
    g.fillStyle = '#fff';
    for (const s of carpets) {
      g.save();
      g.translate(s.x, s.y);
      g.rotate(-s.angle);
      g.fillRect(-s.length / 2, -s.width / 2, s.length, s.width);
      g.restore();
    }
    for (const r of rooms) {
      g.beginPath();
      r.forEach(([x, y]) => g.lineTo(x, y));
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.format = THREE.RedFormat;
  t.anisotropy = 8;
  return t;
}

export function layGround(kit: Kit, floor: FloorPlacements, look: GroundLook, into: THREE.Object3D): { grounds: Ground[]; dispose: () => void } {
  const mask = carpetMask(floor, look.fine), sheet = placeInSheet(floor.level);
  const part = look.light ? 'uvL' : `vec2(${sheet.u.toFixed(5)}, ${sheet.v.toFixed(5)}) + clamp(uvL, 0.002, 0.998) * vec2(${sheet.du.toFixed(5)}, ${sheet.dv.toFixed(5)})`;
  const used: { dispose: () => void }[] = [mask];
  const grounds = floor.outlines.map(({ wing, outline }): Ground => {
    const warm = { value: 0 }, hot = { value: 0 };
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.62 });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        uWood: { value: kit.wood }, uCarpet: { value: kit.carpet }, uMask: { value: mask }, uLamp: kit.lamp, uWarm: warm, uHot: hot,
        uSky: { value: look.light?.sky ?? kit.sky }, uLamps: { value: look.light?.lamps ?? kit.lamps },
      });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFloor;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloor = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vFloor;
        uniform sampler2D uWood, uCarpet, uMask, uSky, uLamps;
        uniform float uLamp, uWarm, uHot;
        float floorLamps;`)
        .replace('#include <map_fragment>', `
        vec2 place = vec2(vFloor.x, -vFloor.z), uvL = (place - vec2(${BOUNDS.x0.toFixed(1)}, ${BOUNDS.y0.toFixed(1)})) / vec2(${(BOUNDS.x1 - BOUNDS.x0).toFixed(1)}, ${(BOUNDS.y1 - BOUNDS.y0).toFixed(1)});
        vec2 uvLight = ${part};
        float soft = texture2D(uMask, uvL).r;
        vec3 ground = mix(texture2D(uWood, place / 2.4).rgb, texture2D(uCarpet, place).rgb, soft);
        ground = mix(ground, vec3(1.0, 0.95, 0.86), ${look.pale.toFixed(2)});
        ground *= 1.0 - ${look.dims.toFixed(2)} * clamp((1.0 - uLamp) / 0.4, 0.0, 1.0);
        // Above 26° the room glows red, with broad stripes that can be told without colour.
        float stripe = smoothstep(0.42, 0.50, abs(fract((place.x + place.y) / ${look.stripes.toFixed(1)}) - 0.5) * 2.0);
        ground = mix(ground, ground * vec3(1.25, 0.82, 0.50), uWarm * 0.8 * (1.0 - uHot));
        float grey = dot(ground, vec3(0.3, 0.59, 0.11));
        vec3 red = mix(vec3(1.0, 0.36, 0.28), vec3(0.62, 0.05, 0.03), stripe) * (0.55 + grey);
        ground = mix(ground, red, uHot * 0.86);
        float open = texture2D(uSky, uvLight).r;
        floorLamps = texture2D(uLamps, uvLight).r;
        diffuseColor.rgb = ground * mix(0.16, 0.72, open * open);`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += ground * vec3(1.0, 0.80, 0.55) * floorLamps * uLamp * 0.5;');
    };
    mat.customProgramCacheKey = () => `ground ${part} ${look.stripes} ${look.dims} ${look.pale}`;
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    const top = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), mat);
    top.receiveShadow = true;
    top.userData.level = floor.level;
    const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.34, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.35, 0), kit.slab);
    slab.receiveShadow = slab.castShadow = true; // otherwise the sun would shine through the floor
    into.add(top, slab);
    used.push(mat, top.geometry, slab.geometry);
    return { wing: WINGS.findIndex((w) => w.floor === floor.level && w.wing === wing), warm, hot, top };
  });
  return { grounds, dispose: () => used.forEach((x) => x.dispose()) };
}

/** Height of the sill and of the head of the windows above the floor. */
export const SILL = 0.95, HEAD = 2.95;
/** The middle of the outer wall lies outside the line of the outline: some chairs stand close to it. */
export const WALL_OUT = 0.12;
const CUT = 1.5, CORE = 1.15;

/** `seen`: one looks at it from inside now. */
export interface Facade { out: THREE.Vector3; seen: boolean }
interface Bar { from: THREE.Vector3; to: THREE.Vector3; height: number; thick: number; color?: string; facade?: Facade }

const UNIT = new THREE.BoxGeometry(1, 1, 1), NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);
const place = ({ from, to, height, thick }: Bar): THREE.Matrix4 => {
  const x = to.clone().sub(from);
  return new THREE.Matrix4().compose(from.clone().add(to).multiplyScalar(0.5), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(x.z, x.x)), new THREE.Vector3(x.length(), height, thick));
};
const WHITE = '#dcd9d2', DARK = '#2b3038', DOOR = '#8b929b', CUT_OPEN = new THREE.Color('#8f949b'), CORE_WALL = new THREE.Color('#cfcbc2');

/**
 * Meeting rooms with glass walls, cores with lift doors, the railing to the atrium, parapets and windows. Everything of one material is one mesh:
 * 13 floors of single walls would cost half of every picture. `turn(camera)` shows posts, heads and panes only where one looks at them from inside.
 */
export function buildWalls(kit: Kit, { rooms, cores, railings, windows }: FloorPlacements, into: THREE.Object3D): { facades: Facade[]; turn: (camera: THREE.Vector3) => void; dispose: () => void } {
  const used: { dispose: () => void }[] = [];
  const bars = (mat: THREE.Material, list: Bar[], shadow: boolean): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(UNIT, mat, list.length), c = new THREE.Color();
    list.forEach((b, i) => {
      mesh.setMatrixAt(i, place(b));
      if (b.color) mesh.setColorAt(i, c.set(b.color));
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    into.add(mesh);
    used.push(mesh);
    return mesh;
  };
  const sides = (p: [number, number][], y: number) => p.map((a, i) => {
    const b = p[(i + 1) % p.length] as [number, number];
    return { from: toThree(a[0], a[1], y), to: toThree(b[0], b[1], y) };
  });

  const walls = rooms.flatMap((r) => sides(r, 0));
  const lift = (y: number, height: number, thick: number, color?: string) => walls.map(({ from, to }): Bar => ({ from: from.clone().setY(y), to: to.clone().setY(y), height, thick, color }));
  const rail = (y: number, height: number, thick: number, color?: string) => railings.map((r): Bar => ({ from: toThree(r.from[0], r.from[1], y), to: toThree(r.to[0], r.to[1], y), height, thick, color }));
  // Lift doors, two pairs on every long side of a core.
  const doors = cores.flatMap((c) => sides(c, CORE / 2 - 0.04)).filter(({ from, to }) => from.distanceTo(to) > 7).flatMap(({ from, to }) => [0.3, 0.7].flatMap((t) => [-0.56, 0.56].map((s): Bar => {
    const along = to.clone().sub(from).normalize(), middle = from.clone().lerp(to, t).addScaledVector(along, s);
    return { from: middle.clone().addScaledVector(along, -0.5), to: middle.clone().addScaledVector(along, 0.5), height: CORE - 0.1, thick: 0.08, color: DOOR };
  })));
  // The outer wall: a low parapet everywhere; posts, head and glass only as a backdrop.
  const end = (w: (typeof windows)[number], side: number, y: number) =>
    toThree(w.x + Math.sin(w.angle) * WALL_OUT + Math.cos(w.angle) * side * w.width / 2, w.y + Math.cos(w.angle) * WALL_OUT - Math.sin(w.angle) * side * w.width / 2, y);
  const parapet = windows.map((w): Bar => ({ from: end(w, -1, SILL / 2), to: end(w, 1, SILL / 2), height: SILL, thick: 0.22, color: WHITE }));
  bars(kit.matte, [...lift(0.2, 0.4, 0.1, WHITE), ...rail(-0.17, 0.36, 0.1, WHITE), ...parapet], true);
  bars(kit.sleek, [...lift(CUT - 0.025, 0.05, 0.07, DARK), ...rail(1.08, 0.05, 0.06, DARK), ...doors], false);
  bars(kit.glass, [...lift(0.4 + (CUT - 0.45) / 2, CUT - 0.45, 0.02), ...rail(0.55, 1, 0.02)], false);

  if (cores.length) {
    const block = mergeGeometries(cores.map((c) => {
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(c.map(([x, y]) => new THREE.Vector2(x, y))), { depth: CORE, bevelEnabled: false }).rotateX(-Math.PI / 2);
      const up = g.getAttribute('normal'), colour = new Float32Array(up.count * 3);
      for (let i = 0; i < up.count; i++) (up.getY(i) > 0.5 ? CUT_OPEN : CORE_WALL).toArray(colour, i * 3);
      return g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    }));
    const mesh = new THREE.Mesh(block, kit.painted);
    mesh.castShadow = mesh.receiveShadow = true;
    into.add(mesh);
    used.push(block);
  }

  const facades = new Map<number, Facade>();
  for (const { angle } of windows) if (!facades.has(angle)) facades.set(angle, { out: toThree(Math.sin(angle), Math.cos(angle), 0), seen: true });
  const frame = windows.flatMap((w): Bar[] => {
    const facade = facades.get(w.angle), across = toThree(Math.cos(w.angle), -Math.sin(w.angle), 0).multiplyScalar(0.07);
    return [
      ...[-1, 1].map((s): Bar => { const p = end(w, s, (SILL + HEAD) / 2); return { from: p.clone().sub(across), to: p.clone().add(across), height: HEAD - SILL, thick: 0.2, color: WHITE, facade }; }),
      { from: end(w, -1, HEAD + 0.12), to: end(w, 1, HEAD + 0.12), height: 0.24, thick: 0.22, color: WHITE, facade },
    ];
  });
  const panes = windows.map((w): Bar => ({ from: end(w, -1, (SILL + HEAD) / 2), to: end(w, 1, (SILL + HEAD) / 2), height: HEAD - SILL, thick: 0.01, facade: facades.get(w.angle) }));
  const tall = [{ mesh: bars(kit.matte, frame, false), list: frame }, { mesh: bars(kit.pane, panes, false), list: panes }];
  const turn = (camera: THREE.Vector3) => {
    let changed = false;
    for (const f of facades.values()) {
      const seen = f.out.dot(camera) < 0.15;
      changed ||= seen !== f.seen;
      f.seen = seen;
    }
    if (!changed) return;
    for (const { mesh, list } of tall) {
      list.forEach((b, i) => mesh.setMatrixAt(i, b.facade?.seen ? place(b) : NOWHERE));
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
  return { facades: [...facades.values()], turn, dispose: () => used.forEach((x) => x.dispose()) };
}
