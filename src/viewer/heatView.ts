import * as THREE from 'three';
import type { Manifest, Wing } from '../data/types';
import { beforeToneMapping, heatColor } from './heat';

/** Temperature of one wing of a floor at the shown time. */
export interface WingTemperature {
  floor: number;
  wing: Wing;
  celsius: number;
}

const GAP = 0.35; // metres left free below the next floor, so the floors stay apart
const LIFT = 0.03; // the plate lies on the floor finish, below the desks and the room plates
const EDGE = '#1b0714';

interface Part {
  level: number;
  wing: Wing;
  material: THREE.MeshBasicMaterial;
  /** The wing as a plain block in place of the facade. */
  block: THREE.Mesh;
  /** Its floor, for the view into an open floor. */
  plate: THREE.Mesh;
}

/**
 * The temperature view of the building (roadmap step 9): every wing of a floor with a temperature as a plain block in its
 * colour, like the picture of a thermal camera. The blocks are not lit and their colours are corrected for the tone mapping,
 * so they match the scale by day and by night. Made once; afterwards only colours and visibility change.
 */
export class HeatView {
  private parts: Part[] = [];
  private current: readonly WingTemperature[] | null = null;

  /** Puts the blocks into the groups of their floors, so they move with them in the exploded view. */
  build(floors: Manifest['floors'], group: (level: number) => THREE.Group | undefined): void {
    for (const f of floors) {
      for (const { wing, outline } of f.wings) {
        const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
        // Drawn in the model frame (x east, y north) and turned: (x, y, z) → (x, z, −y).
        const solid = new THREE.ExtrudeGeometry(shape, { depth: f.zTop - f.zBottom - GAP, bevelEnabled: false }).rotateX(-Math.PI / 2);
        const material = new THREE.MeshBasicMaterial();
        const block = new THREE.Mesh(solid, material);
        block.position.y = f.zBottom;
        block.castShadow = true;
        block.userData.level = f.level;
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(solid), new THREE.LineBasicMaterial({ color: EDGE }));
        edges.raycast = () => {}; // three.js counts a click up to 1 m beside a line as a hit; the block itself is enough
        block.add(edges);
        const plate = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), material);
        plate.position.y = f.zFloor + LIFT;
        block.visible = plate.visible = false;
        group(f.level)?.add(block, plate);
        this.parts.push({ level: f.level, wing, material, block, plate });
      }
    }
  }

  get on(): boolean {
    return this.current !== null;
  }

  /** Whether a floor is shown as blocks: it has a temperature and the view is on. */
  covers(level: number): boolean {
    return this.current?.some((t) => t.floor === level) ?? false;
  }

  /** Null: the view is off. */
  set(temperatures: readonly WingTemperature[] | null): void {
    this.current = temperatures;
    for (const t of temperatures ?? []) {
      const part = this.parts.find((p) => p.level === t.floor && p.wing === t.wing);
      if (!part) continue;
      const c = part.material.color.set(heatColor(t.celsius)); // three.js keeps it linear
      c.setRGB(...beforeToneMapping([c.r, c.g, c.b]), THREE.LinearSRGBColorSpace);
    }
  }

  /** Which blocks and plates are visible: the facades' place is taken where `shell` is true, the open floor gets its plate. */
  show(shell: (level: number) => boolean, open: number | null): void {
    for (const p of this.parts) {
      const covered = this.covers(p.level);
      p.block.visible = covered && shell(p.level);
      p.plate.visible = covered && p.level === open;
    }
  }

  /** The blocks a click can hit. */
  get blocks(): THREE.Object3D[] {
    return this.parts.map((p) => p.block).filter((b) => b.visible);
  }

  dispose(): void {
    for (const p of this.parts) {
      p.block.geometry.dispose();
      p.plate.geometry.dispose();
      p.material.dispose();
      for (const edge of p.block.children) {
        (edge as THREE.LineSegments).geometry.dispose();
        ((edge as THREE.LineSegments).material as THREE.Material).dispose();
      }
    }
    this.parts = [];
  }
}
