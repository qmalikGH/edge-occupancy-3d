import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { FloorInfo } from '../data/types';
import { HeatView } from './heatView';

/** Two floors of one wing each, 20 × 10 m, the upper one lifted as in the exploded view. */
const floor = (level: number): FloorInfo => ({
  level, name: `Level ${level}`, use: 'Office', zBottom: level * 4, zTop: level * 4 + 4, zFloor: level * 4 + 0.3, desks: 0, rooms: 0,
  wings: [{ wing: 'S', outline: [[0, 0], [20, 0], [20, 10], [0, 10]] }],
});
function scene() {
  const groups = new Map([2, 3].map((level) => [level, new THREE.Group()]));
  (groups.get(3) as THREE.Group).position.y = 7;
  const heat = new HeatView();
  heat.build([floor(2), floor(3)], (level) => groups.get(level));
  heat.set([{ floor: 2, wing: 'S', celsius: 23 }, { floor: 3, wing: 'S', celsius: 25 }]);
  heat.show(() => true, null);
  for (const g of groups.values()) g.updateMatrixWorld(true);
  return heat;
}

describe('the blocks of the temperature view', () => {
  it('are clicked where they are seen, not next to their edges', () => {
    const heat = scene();
    // Looking down at 45° from the south, just under the lower front edge of level 3 (y = 12 + 7): level 2's roof is seen there.
    const down = new THREE.Vector3(0, -1, -1).normalize();
    const at = (y: number) => {
      const target = new THREE.Vector3(10, y, 0); // on the plane of the front walls (model y = 0)
      const ray = new THREE.Raycaster(target.clone().addScaledVector(down, -50), down);
      const hit = ray.intersectObjects(heat.blocks, true)[0];
      return hit?.object.userData.level as number | undefined;
    };
    expect(at(19.3)).toBe(3);
    expect(at(18.7)).toBe(2);
  });

  it('are only there while the view is on, and only for floors with a temperature', () => {
    const heat = scene();
    expect([heat.on, heat.covers(2), heat.covers(5), heat.blocks.length]).toEqual([true, true, false, 2]);
    heat.show((level) => level < 3, 3);
    expect(heat.blocks).toHaveLength(1);
    heat.set(null);
    heat.show(() => true, null);
    expect([heat.on, heat.covers(2), heat.blocks.length]).toEqual([false, false, 0]);
  });
});
