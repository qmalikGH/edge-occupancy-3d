/** The simple shapes and patterns of the scene (step 1: nothing from Blender yet). */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Place } from '../data/types';

/** Model frame (x east, y north, z up) → three.js. */
export const toThree = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

/** Places the unit cube as a desk top. */
export function deskMatrix(p: Place): THREE.Matrix4 {
  const [p0, p1, , p3] = p.outline as [[number, number], [number, number], [number, number], [number, number]];
  const along = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), across = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(p1[1] - p0[1], p1[0] - p0[0]));
  return new THREE.Matrix4().compose(toThree(p.center[0], p.center[1], p.z + 0.7), q, new THREE.Vector3(along, 0.08, across));
}

/** Somebody sitting, under 100 triangles, looking along −z. Vertex colours make the head a little lighter than the body. */
export function figureGeometry(): THREE.BufferGeometry {
  const paint = (geometry: THREE.BufferGeometry, v: number) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(v), 3));
    return g;
  };
  return mergeGeometries([
    paint(new THREE.CapsuleGeometry(0.25, 0.36, 2, 6).translate(0, 0.85, 0), 1),
    paint(new THREE.IcosahedronGeometry(0.18, 0).translate(0, 1.44, 0), 1.6),
    paint(new THREE.BoxGeometry(0.36, 0.16, 0.5).translate(0, 0.52, -0.25), 0.8),
  ]);
}

function pattern(width: number, height: number, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  if (g) paint(g);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Red with dark diagonal stripes: a room above 26° can be told without colour. One tile is 5 m. */
export function stripes(): THREE.Texture {
  const t = pattern(64, 64, (g) => {
    g.fillStyle = '#ff6b5e';
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#b3120c';
    g.lineWidth = 15;
    for (const x of [-64, 0, 64]) {
      g.beginPath();
      g.moveTo(x - 8, 72);
      g.lineTo(x + 72, -8);
      g.stroke();
    }
  });
  t.repeat.set(1 / 5, 1 / 5);
  return t;
}

/** Slats of a blind. */
export const slats = () => pattern(64, 16, (g) => {
  g.fillStyle = '#5f7fae';
  g.fillRect(0, 0, 64, 16);
  g.fillStyle = '#2f4a75';
  g.fillRect(0, 11, 64, 5);
});

/** A flat arrow, 14 m long, pointing along +x. */
export function arrowGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape([[0, -1], [9, -1], [9, -2.4], [14, 0], [9, 2.4], [9, 1], [0, 1]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: 0.8, bevelEnabled: false }).translate(0, 0, -0.4);
}

export interface CoolingUnit {
  object: THREE.Group;
  box: THREE.MeshStandardMaterial;
  fan: THREE.Group;
  cross: THREE.Group;
}

/** A cooling unit, 5 × 3.5 m, with its fan on top and the cross that shows it has stopped. */
export function coolingUnit(): CoolingUnit {
  const object = new THREE.Group(), fan = new THREE.Group(), cross = new THREE.Group();
  const box = new THREE.MeshStandardMaterial({ color: '#dbeafe', roughness: 0.5 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.4, 3.5), box);
  body.position.y = 1.2;
  body.castShadow = true;
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.2, 28), new THREE.MeshStandardMaterial({ color: '#1e3a5f', roughness: 0.6 }));
  ring.position.y = 2.45;
  fan.position.y = 2.6;
  const blade = new THREE.BoxGeometry(1.35, 0.08, 0.5).translate(0.68, 0, 0);
  const blue = new THREE.MeshStandardMaterial({ color: '#60a5fa', roughness: 0.5 });
  for (let b = 0; b < 4; b++) {
    const m = new THREE.Mesh(blade, blue);
    m.rotation.y = (b * Math.PI) / 2;
    fan.add(m);
  }
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.25, 0.7), new THREE.MeshBasicMaterial({ color: '#ef4444' }));
    bar.rotation.y = a;
    cross.add(bar);
  }
  cross.position.y = 2.9;
  cross.visible = false;
  object.add(body, ring, fan, cross);
  return { object, box, fan, cross };
}
