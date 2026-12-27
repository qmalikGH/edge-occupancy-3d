/**
 * What is around the building: the sun on its way through the day, clouds, rain, and the shadow on the ground. Sun and clouds hang behind the building like a
 * backdrop, measured in pixels: right is east as long as one looks from the south, up is high. Light and shadow come from where the sun really is.
 */
import * as THREE from 'three';
import { convexHull } from '../viewer/labels';
import { sunPosition } from '../viewer/sun';
import { dateOf } from './climate';
import type { Outdoors } from './format';

export interface Frame { left: number; right: number; top: number; bottom: number; w: number; h: number }
const CLOUDS = [ // x 0 … 1 at the start, height 0 … 1 from the top, size in pixels, how fast it drifts, from how much cover on it is there
  [0.86, 0.1, 74, 1, 0.1], [0.2, 0.02, 92, 0.8, 0.3], [0.55, 0.0, 84, 1.15, 0.45], [0.02, 0.24, 66, 0.95, 0.55], [0.98, 0.33, 80, 0.85, 0.6], [0.38, 0.07, 70, 1.05, 0.72], [0.72, 0.03, 96, 0.9, 0.8],
] as const;
const PUFFS = [[0, 0, 1], [-0.95, -0.2, 0.68], [0.92, -0.16, 0.74], [-1.65, -0.42, 0.42], [1.62, -0.4, 0.46], [0.35, 0.32, 0.72], [-0.42, 0.22, 0.7]] as const;
const DROPS = 420, STEPS = 72;
const clamp = THREE.MathUtils.clamp, glide = (a: number, b: number, k: number) => (Math.abs(b - a) < 0.002 ? b : a + (b - a) * Math.min(1, k));

export class Sky {
  readonly group = new THREE.Group();
  /** Shares of 1, gliding: cover of clouds, rain. */
  cover = 0;
  rain = 0;
  /** Where the sun is on the page, in pixels; null while it is down. */
  at: { x: number; y: number } | null = null;
  private back = new THREE.Group(); private front = new THREE.Group();
  private disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
  private halo: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private path: THREE.Line<THREE.BufferGeometry, THREE.LineDashedMaterial>;
  private puffs: THREE.InstancedMesh; private paper = new THREE.MeshStandardMaterial({ roughness: 1 });
  private drops: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>; private fall = { value: 0 }; private size = { value: new THREE.Vector2(1, 1) };
  private shadow = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#1f2c46', transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  private drawn = ''; private cast = '';

  constructor(private outline: { x: number; y: number }[], private height: number) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    if (g) {
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      for (const [k, a] of [[0, 0.75], [0.2, 0.42], [0.5, 0.12], [1, 0]] as const) r.addColorStop(k, `rgba(255,255,255,${a})`);
      g.fillStyle = r;
      g.fillRect(0, 0, 128, 128);
    }
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    this.path = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(STEPS * 3), 3)), new THREE.LineDashedMaterial({ transparent: true, dashSize: 2, gapSize: 7, depthWrite: false }));
    this.puffs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 28, 20), this.paper, CLOUDS.length * PUFFS.length);
    const at = new Float32Array(DROPS * 6);
    for (let i = 0; i < DROPS; i++) { const x = (i * 0.61803) % 1, y = (i * 0.75488 + 0.13) % 1, l = 0.6 + ((i * 0.5698) % 1) * 0.6; at.set([x, y, 0, x, y, l], i * 6); }
    this.drops = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(at, 3)), new THREE.LineBasicMaterial({ transparent: true, depthTest: false, depthWrite: false }));
    this.drops.material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uFall: this.fall, uSize: this.size });
      // z tells the foot (0) from the head of a drop, and how long it is.
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uFall; uniform vec2 uSize;').replace('#include <begin_vertex>', `float down = fract(position.y - uFall * (0.8 + 0.4 * fract(position.x * 91.7)));
          vec3 transformed = vec3(position.x * uSize.x + down * 46.0 + position.z * 3.0, down * (uSize.y + 40.0) + position.z * 19.0, 0.0);`);
    };
    // Room for the largest outline the shadow can have: a fan of triangles from its first corner.
    const most = outline.length * 2;
    this.shadow.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(most * 3), 3));
    this.shadow.geometry.setIndex(Array.from({ length: most - 2 }, (_, i) => [0, i + 1, i + 2]).flat());
    this.back.add(this.path, this.halo, this.disc, this.puffs);
    this.front.add(this.drops);
    this.path.renderOrder = -3; this.halo.renderOrder = -2; this.disc.renderOrder = -1; this.drops.renderOrder = 20; this.shadow.renderOrder = -1;
    this.group.add(this.back, this.front, this.shadow);
    this.group.traverse((o) => { o.frustumCulled = false; o.userData.noAO = true; });
  }

  /** Where the sun belongs on the backdrop, from the middle of the page, y up. */
  private spot(sun: { elevation: number; azimuth: number }, azimuth: number, f: Frame): [number, number] {
    const wide = (f.w - f.left - f.right) / 2, high = (f.h - f.top - f.bottom) * 0.52, e = THREE.MathUtils.degToRad(sun.elevation);
    return [(f.left - f.right) / 2 + Math.sin(THREE.MathUtils.degToRad(azimuth - sun.azimuth)) * Math.cos(e * 0.75) * Math.max(40, wide - 26), f.h / 2 - f.top + 4 - high * (1 - Math.sin(Math.max(0, e)) / 0.875)];
  }

  /** `view`: the camera; `azimuth`: from where it looks; `ground`: height of the ground; `shown` 0 … 1: how far one sees the whole building. */
  draw(o: Outdoors, t: number, seconds: number, still: boolean, view: { target: THREE.Vector3; out: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; zoom: number; azimuth: number }, f: Frame, ground: number, night: number, shown: number): void {
    const k = still ? 1 : seconds * 1.6;
    this.cover = glide(this.cover, o.sky === 'clear' ? 0 : 1, k);
    this.rain = glide(this.rain, o.sky === 'rain' ? 1 : 0, k);
    const sun = sunPosition(dateOf(o), t / 60), warmth = 1 - THREE.MathUtils.smoothstep(sun.elevation, 3, 28), up = THREE.MathUtils.smoothstep(sun.elevation, -2, 2);
    this.shade(sun, ground, up * (1 - this.cover) * shown);
    this.back.visible = this.front.visible = shown > 0.02;
    this.at = null;
    if (shown <= 0.02) return;
    for (const [g, s] of [[this.back, -1], [this.front, 1]] as const) {
      g.position.copy(view.target).addScaledVector(view.out, s * 700);
      g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(view.right, view.up, view.out));
      g.scale.setScalar(1 / view.zoom);
    }
    // Sun and its path
    const [x, y] = this.spot(sun, view.azimuth, f), r = f.w < 761 ? 15 : 22, dull = this.cover;
    this.disc.position.set(x, y, 1);
    this.disc.scale.setScalar(r);
    this.disc.material.color.set('#ffc02e').lerp(new THREE.Color('#ff7a2e'), warmth).lerp(new THREE.Color('#f4f2ea'), dull * 0.85);
    this.disc.material.opacity = up * shown * (1 - 0.35 * dull - 0.45 * this.rain);
    this.halo.position.set(x, y, 0);
    this.halo.scale.setScalar(r * (5.2 + clamp((o.high - 25) / 15, 0, 1) * 3));
    this.halo.material.color.set('#ffcf57').lerp(new THREE.Color('#ff8a45'), warmth);
    this.halo.material.opacity = up * shown * (1 - 0.8 * dull);
    if (sun.elevation > -1 && shown > 0.9) this.at = { x: f.w / 2 + x, y: f.h / 2 - y };
    const key = [o.season, Math.round(view.azimuth * 2), f.w, f.h, Math.round(f.left), Math.round(f.right), Math.round(f.top), Math.round(f.bottom)].join();
    if (key !== this.drawn) {
      this.drawn = key;
      const a = this.path.geometry.getAttribute('position') as THREE.BufferAttribute;
      let n = 0;
      for (let i = 0; i < STEPS; i++) { const s = sunPosition(dateOf(o), 240 + (i * 1140) / (STEPS - 1)); if (s.elevation > -0.8) a.setXYZ(n++, ...this.spot(s, view.azimuth, f), -1); }
      this.path.geometry.setDrawRange(0, n);
      a.needsUpdate = true;
      this.path.computeLineDistances();
    }
    this.path.material.color.set('#8a7a55').lerp(new THREE.Color('#93a3c4'), night);
    this.path.material.opacity = shown * (0.75 - 0.5 * dull);

    // Clouds drift with the clock
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), wide = f.w - f.left - f.right, small = f.w < 761 ? 0.55 : clamp(wide / 960, 0.7, 1.2);
    let n = 0;
    CLOUDS.forEach(([x0, y0, size, speed, from], i) => {
      const there = clamp((this.cover - from * 0.6) / 0.4, 0, 1) * shown, s = size * small * (0.4 + 0.6 * there) * (there > 0.01 ? 1 : 0), span = wide + 420 * small;
      const cx = (((x0 * span + (t / 60) * 1.1 * speed * small) % span) + span) % span - 210 * small + f.left - f.w / 2, cy = f.h / 2 - f.top + 10 - y0 * (f.h - f.top - f.bottom);
      // At the edges of the free part a cloud gets smaller instead of going behind the words.
      const edge = clamp(Math.min(cx + f.w / 2 - f.left + 120 * small, f.w - f.right + 120 * small - cx - f.w / 2) / (150 * small), 0, 1);
      for (const [px, py, pr] of PUFFS) this.puffs.setMatrixAt(n++, m.compose(new THREE.Vector3(cx + px * s * 0.72 * edge, cy + py * s * 0.62 * edge, 60 + i * 130), q, new THREE.Vector3(pr * s * 0.62, pr * s * 0.46, pr * s * 0.5).multiplyScalar(edge)));
    });
    this.puffs.instanceMatrix.needsUpdate = true;
    this.puffs.visible = this.cover > 0.02;
    this.paper.color.set('#ffffff').lerp(new THREE.Color('#aeb7c4'), this.rain * 0.8).lerp(new THREE.Color('#3f4a63'), night * 0.8);

    // Rain
    const x1 = f.w < 761 ? 0 : 330;
    this.drops.visible = this.rain > 0.02;
    this.drops.position.set(x1 - f.w / 2 - 46, -f.h / 2 + f.bottom * 0.7, 0);
    this.size.value.set(f.w - x1, f.h - f.bottom * 0.7);
    this.drops.material.color.set('#5b7190').lerp(new THREE.Color('#a9bfe4'), night);
    this.drops.material.opacity = 0.5 * this.rain * shown;
    if (!still) this.fall.value = (this.fall.value + seconds * 1.5) % 1000;
  }

  /** The shadow of the building as it stands there, floors together. */
  private shade(sun: { elevation: number; azimuth: number }, ground: number, strength: number): void {
    this.shadow.visible = strength > 0.02 && sun.elevation > 1;
    if (!this.shadow.visible) return;
    const long = Math.min(this.height / Math.tan(THREE.MathUtils.degToRad(sun.elevation)), 95), a = THREE.MathUtils.degToRad(sun.azimuth), dx = -Math.sin(a) * long, dy = -Math.cos(a) * long;
    const key = `${dx.toFixed(2)} ${dy.toFixed(2)}`;
    if (key !== this.cast) {
      this.cast = key;
      const hull = convexHull([...this.outline, ...this.outline.map((p) => ({ x: p.x + dx, y: p.y + dy }))]), g = this.shadow.geometry, at = g.getAttribute('position') as THREE.BufferAttribute;
      hull.forEach((p, i) => at.setXYZ(i, p.x, 0, -p.y));
      at.needsUpdate = true;
      g.setDrawRange(0, (hull.length - 2) * 3);
    }
    this.shadow.position.y = ground - 0.5;
    this.shadow.material.opacity = 0.17 * strength;
  }
}
