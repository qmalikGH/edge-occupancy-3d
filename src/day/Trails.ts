/** The way somebody has just come, as a line that fades: so one sees where people go, also in a still picture. Drawn through floors and walls. */
import * as THREE from 'three';

const PIECES = 14;

export class Trails {
  readonly mesh: THREE.Mesh;
  private at: THREE.BufferAttribute; private colour: THREE.BufferAttribute;
  private n = 0;
  private side = new THREE.Vector3(); private along = new THREE.Vector3();

  constructor(private max: number) {
    const g = new THREE.BufferGeometry(), corners = max * PIECES * 6;
    this.at = new THREE.BufferAttribute(new Float32Array(corners * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    this.colour = new THREE.BufferAttribute(new Float32Array(corners * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    g.setAttribute('position', this.at).setAttribute('color', this.colour);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.userData.noAO = true;
  }
  static readonly pieces = PIECES;
  begin(): void { this.n = 0; }
  /** `points`: the newest first, `used` of them. `width` in metres; `out`: towards the camera. */
  add(points: readonly THREE.Vector3[], used: number, width: number, colour: THREE.Color, strength: number, out: THREE.Vector3): void {
    if (this.n + (used - 1) * 6 > this.max * PIECES * 6) return;
    for (let i = 0; i + 1 < used; i++) {
      const a = points[i] as THREE.Vector3, b = points[i + 1] as THREE.Vector3;
      this.along.subVectors(b, a);
      if (this.along.lengthSq() < 1e-6) continue;
      this.side.crossVectors(this.along, out).normalize().multiplyScalar(width / 2);
      // Thick in front, like a comet: that is where somebody is now.
      const taper = (k: number) => (k === 0 ? 2.1 : k === 1 ? 1.35 : 1);
      const fade = (k: number) => strength * (1 - k / (used - 1)) ** 1.3, fa = fade(i), fb = fade(i + 1), s = this.side, wa = taper(i), wb = taper(i + 1);
      for (const [p, sign, f] of [[a, wa, fa], [b, wb, fb], [a, -wa, fa], [a, -wa, fa], [b, wb, fb], [b, -wb, fb]] as const) {
        this.at.setXYZ(this.n, p.x + s.x * sign, p.y + s.y * sign, p.z + s.z * sign);
        this.colour.setXYZW(this.n++, colour.r, colour.g, colour.b, f);
      }
    }
  }
  end(): void {
    this.mesh.geometry.setDrawRange(0, this.n);
    for (const a of [this.at, this.colour]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
  }
}
