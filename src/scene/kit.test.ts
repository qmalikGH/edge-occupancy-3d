/** The files that model/Skripte/build_kit.py writes: are all things in them, and do they stay within the limits of the spec? */
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ASSETS = 'src/scene/assets/';
const b = readFileSync(`${ASSETS}kit.glb`);
interface Gltf {
  nodes: { name: string; mesh?: number; children?: number[] }[];
  meshes: { primitives: { indices: number; material: number }[] }[];
  accessors: { count: number }[];
  materials: { name: string }[];
  images?: unknown[];
}
const gltf = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')) as Gltf;
const triangles = (name: string) => {
  const node = gltf.nodes.find((n) => n.name === name);
  if (node?.mesh === undefined) throw new Error(`No ${name}`);
  return (gltf.meshes[node.mesh]?.primitives ?? []).reduce((s, p) => s + (gltf.accessors[p.indices]?.count ?? 0) / 3, 0);
};

describe('kit.glb', () => {
  it('has every thing the fine floor needs', () => {
    const needed = ['Person_Shirt', 'Person_Trousers', 'Person_Shoes', 'Person_Head', 'Person_Hair_Short', 'Person_Hair_Long', 'Person_Hair_Bun', 'Person_Arm', 'Person_Hand', 'Fan',
      'Desk', 'Desk_Divider', 'Screen', 'Screen_Picture', 'Keyboard', 'Things_A', 'Things_B', 'Chair', 'Lamp', 'Lamp_Light', 'Table', 'Plant'];
    expect(gltf.nodes.map((n) => n.name).sort()).toEqual(needed.sort());
    expect(gltf.materials.map((m) => m.name)).toEqual(expect.arrayContaining(['Tint_Shirt', 'Tint_Skin', 'Tint_Hair', 'Lamp', 'Screen']));
    expect(gltf.images ?? []).toEqual([]);
  });

  it('keeps a person, as drawn with one cut of hair, under 3,000 triangles and a desk with its chair under 2,700', () => {
    const person = ['Person_Shirt', 'Person_Trousers', 'Person_Shoes', 'Person_Head', 'Person_Hair_Short', 'Person_Arm', 'Person_Arm', 'Person_Hand', 'Person_Hand', 'Fan'];
    expect(person.reduce((s, n) => s + triangles(n), 0)).toBeLessThan(3000);
    expect(['Desk', 'Desk_Divider', 'Screen', 'Screen_Picture', 'Keyboard', 'Things_B', 'Chair'].reduce((s, n) => s + triangles(n), 0)).toBeLessThan(2700);
  });

  it('and all pictures together are smaller than half a megabyte', () => {
    const files = ['kit.glb', 'wood.webp', 'carpet.webp', 'floor-07-sky.webp', 'floor-07-lamps.webp'];
    expect(files.reduce((s, f) => s + statSync(ASSETS + f).size, 0)).toBeLessThan(500_000);
  });
});
