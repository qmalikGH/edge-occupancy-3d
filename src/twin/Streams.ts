/**
 * People as streams: on every piece of the ways a ribbon per direction, on the right-hand side, as wide as people pass there in a minute, with marks that
 * move the way they go. Drawn through floors and walls. Below them, pale, the streams of the normal day where they differ. Also in the shafts and stairs.
 */
import * as THREE from 'three';
import type { TwinFile } from './format';
import type { Core } from './plan';
import type { Run } from './track';

const WIDE = 128;

/** Corners of a way made round, once. */
function round(line: readonly number[]): [number, number][] {
  const p: [number, number][] = [];
  for (let i = 0; i < line.length; i += 2) p.push([(line[i] as number) / 10, (line[i + 1] as number) / 10]);
  if (p.length < 3) return p;
  const out: [number, number][] = [p[0] as [number, number]];
  for (let i = 0; i + 1 < p.length; i++) {
    const [a, b] = p[i] as [number, number], [c, d] = p[i + 1] as [number, number];
    if (i > 0) out.push([a + (c - a) * 0.25, b + (d - b) * 0.25]);
    if (i + 2 < p.length) out.push([a + (c - a) * 0.75, b + (d - b) * 0.75]);
  }
  out.push(p[p.length - 1] as [number, number]);
  return out;
}

export class Streams {
  readonly group = new THREE.Group();
  private now: THREE.DataTexture; private normal: THREE.DataTexture;
  private flow: Float32Array; private stairs: Float32Array; private lift: Float32Array;
  private uniforms: Record<string, THREE.IUniform>;
  private ghost: THREE.Mesh;
  private mapped: { kind: 'stairs' | 'lift'; from: number }[];

  constructor(file: TwinFile, cores: readonly Core[], levels: number) {
    const a: number[] = [], b: number[] = [], more: number[] = []; // per piece: ends (x, level, z), then [index of the value, metres before it, 1 in a shaft]
    const add = (points: [number, number, number][], value: number, shaft: number) => {
      let far = 0;
      for (let i = 0; i + 1 < points.length; i++) {
        const p = points[i] as [number, number, number], q = points[i + 1] as [number, number, number];
        a.push(...p); b.push(...q); more.push(value, far, shaft);
        far += Math.hypot(p[0] - q[0], p[2] - q[2], (p[1] - q[1]) * 8);
      }
    };
    file.edges.forEach((e, i) => {
      const p = round(e.line).map(([x, y]): [number, number, number] => [x, e.level, -y]);
      add(p, i * 2, 0);
      add([...p].reverse(), i * 2 + 1, 0);
    });
    const per = cores.length * (levels - 1) * 2, base = file.edges.length * 2;
    this.mapped = [{ kind: 'stairs', from: base }, { kind: 'lift', from: base + per }];
    cores.forEach((c, k) => {
      const mid = [(c.cars[0]?.[0] ?? 0) + (c.cars[1]?.[0] ?? 0), (c.cars[0]?.[1] ?? 0) + (c.cars[1]?.[1] ?? 0)].map((v) => v / 2) as [number, number];
      for (const { kind, from } of this.mapped) for (let l = 0; l + 1 < levels; l++) {
        const [x, y] = kind === 'stairs' ? c.stairs : mid, i = from + (k * (levels - 1) + l) * 2;
        add([[x, l, -y], [x, l + 1, -y]], i, 1);
        add([[x, l + 1, -y], [x, l, -y]], i + 1, 1);
      }
    });
    const n = base + per * 2, texture = () => { const t = new THREE.DataTexture(new Float32Array(WIDE * Math.ceil(n / WIDE)), WIDE, Math.ceil(n / WIDE), THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; };
    this.now = texture();
    this.normal = texture();
    this.flow = new Float32Array(base);
    this.stairs = new Float32Array(per);
    this.lift = new Float32Array(per);
    this.uniforms = {
      uNow: { value: this.now }, uNormal: { value: this.normal }, uY: { value: new Float32Array(16) }, uSize: { value: new THREE.Vector2(1, 1) }, uScale: { value: 1 }, uPpm: { value: 1 },
      uTime: { value: 0 }, uOnly: { value: -1 }, uShafts: { value: 1 }, uColour: { value: new THREE.Color('#1457d9') }, uStrength: { value: 1 }, uStreet: { value: 0 },
    };
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(a), 3)).setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(b), 3)).setAttribute('aMore', new THREE.InstancedBufferAttribute(new Float32Array(more), 3));
    g.instanceCount = more.length / 3;
    const mesh = (ghost: boolean) => {
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: ghost ? { GHOST: 1 } : {}, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
      m.frustumCulled = false;
      m.renderOrder = ghost ? 9 : 10;
      m.userData.noAO = true;
      this.group.add(m);
      return m;
    };
    this.ghost = mesh(true);
    mesh(false);
  }

  private fill(run: Run, t: number, into: THREE.DataTexture): void {
    const d = into.image.data as unknown as Float32Array;
    run.smooth('flow', t, this.flow);
    d.set(this.flow, 0);
    for (const { kind, from } of this.mapped) { const a = kind === 'stairs' ? this.stairs : this.lift; run.smooth(kind, t, a); d.set(a, from); }
    into.needsUpdate = true;
  }

  /** `street`: only what is in front of the building, for the closed one. `only`: a level, or -1 for the whole building. `ys`: height of every level. */
  draw(run: Run, normal: Run | null, t: number, seconds: number, ys: readonly number[], only: number, size: { w: number; h: number; ppm: number }, night: number, still: boolean, street = false): void {
    const u = this.uniforms as Record<'uTime' | 'uOnly' | 'uPpm' | 'uScale' | 'uStrength' | 'uShafts', THREE.IUniform<number>>;
    this.fill(run, t, this.now);
    this.ghost.visible = Boolean(normal);
    if (normal) this.fill(normal, t, this.normal);
    ys.forEach((y, i) => { (this.uniforms.uY as THREE.IUniform<Float32Array>).value[i] = y; });
    (this.uniforms.uY as THREE.IUniform<Float32Array>).value[ys.length] = ys[ys.length - 1] ?? 0;
    (this.uniforms.uSize as THREE.IUniform<THREE.Vector2>).value.set(size.w, size.h);
    u.uPpm.value = size.ppm;
    u.uScale.value = THREE.MathUtils.clamp(0.55 + size.ppm / 16, 0.6, 1.7);
    u.uOnly.value = only;
    u.uShafts.value = only < 0 ? 1 : 0;
    (this.uniforms.uStreet as THREE.IUniform<number>).value = street ? 1 : 0;
    if (!still) u.uTime.value = (u.uTime.value + seconds) % 1000;
    (this.uniforms.uColour as THREE.IUniform<THREE.Color>).value.set('#1457d9').lerp(new THREE.Color('#7fb0ff'), night);
  }
}

const VERTEX = `
  attribute vec3 aA, aB, aMore;
  uniform sampler2D uNow, uNormal; uniform float uY[16]; uniform vec2 uSize; uniform float uScale, uPpm, uOnly, uShafts;
  varying float vAlong, vSide, vWide, vMany, vZ;
  float y(float level) { int i = int(floor(level)); return mix(uY[i], uY[i + 1], fract(level)); }
  float value(sampler2D from) { int i = int(aMore.x); return texelFetch(from, ivec2(i % ${WIDE}, i / ${WIDE}), 0).r; }
  float wide(float n) { return n < 0.12 ? 0.0 : min(17.0, 1.0 + 2.1 * sqrt(n)) * uScale; }
  void main() {
    float now = value(uNow), w = wide(now);
    #ifdef GHOST
      float was = value(uNormal);
      w = was - now > 0.35 + 0.25 * now ? wide(was) : 0.0;
      now = was;
    #endif
    if (w == 0.0 || (uOnly >= 0.0 && abs(aA.y - uOnly) > 0.02) || (aMore.z > 0.5 && uShafts < 0.5)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec4 a = projectionMatrix * viewMatrix * vec4(aA.x, y(aA.y) + 0.35, aA.z, 1.0), b = projectionMatrix * viewMatrix * vec4(aB.x, y(aB.y) + 0.35, aB.z, 1.0);
    vec2 d = (b.xy - a.xy) * uSize * 0.5;
    float l = max(length(d), 0.001);
    vec2 along = d / l, side = vec2(along.y, -along.x);
    vec4 p = mix(a, b, position.x);
    p.xy += (side * (position.y * w * 0.5 + w * 0.5 + 0.7) + along * (position.x - 0.5) * w * 0.35) * 2.0 / uSize;
    vAlong = aMore.y * uPpm + position.x * l;
    vSide = position.y;
    vWide = w;
    vMany = now;
    vZ = aA.y > 0.5 || aMore.z > 0.5 ? 0.0 : mix(aA.z, aB.z, position.x);
    gl_Position = p;
  }`;
const FRAGMENT = `
  uniform vec3 uColour; uniform float uTime, uStreet;
  varying float vAlong, vSide, vWide, vMany, vZ;
  void main() {
    if (uStreet > 0.5 && vZ < 37.0) discard;
    #ifdef GHOST
      gl_FragColor = vec4(vec3(0.42, 0.46, 0.55), 0.3);
    #else
      // Marks like arrow heads that move the way people go.
      float gap = 16.0 + vWide * 1.6, k = fract((vAlong + abs(vSide) * vWide * 0.55 - uTime * 46.0) / gap);
      float mark = smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.42, 0.56, k));
      gl_FragColor = vec4(uColour, 0.42 + 0.5 * mark);
    #endif
    #include <colorspace_fragment>
  }`;
