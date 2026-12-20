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
  it('has every thing the floors need', () => {
    const needed = ['Person_Shirt', 'Person_Trousers', 'Person_Shoes', 'Person_Head', 'Person_Hair_Short', 'Person_Hair_Long', 'Person_Hair_Bun', 'Person_Arm', 'Person_Hand', 'Fan',
      'Desk', 'Desk_Divider', 'Screen', 'Screen_Picture', 'Keyboard', 'Things_A', 'Things_B', 'Chair', 'Lamp', 'Lamp_Light', 'Table', 'Plant',
      'Far_Desk', 'Far_Chair', 'Far_Shirt', 'Far_Trousers', 'Far_Head', 'Far_Hair', 'Cooler', 'Cooler_Fan'];
    expect(gltf.nodes.map((n) => n.name).sort()).toEqual(needed.sort());
    expect(gltf.materials.map((m) => m.name)).toEqual(expect.arrayContaining(['Tint_Shirt', 'Tint_Skin', 'Tint_Hair', 'Tint_Case', 'Lamp', 'Screen']));
    expect(gltf.images ?? []).toEqual([]);
  });

  it('keeps a person, as drawn with one cut of hair, under 3,000 triangles and a desk with its chair under 2,700', () => {
    const person = ['Person_Shirt', 'Person_Trousers', 'Person_Shoes', 'Person_Head', 'Person_Hair_Short', 'Person_Arm', 'Person_Arm', 'Person_Hand', 'Person_Hand', 'Fan'];
    expect(person.reduce((s, n) => s + triangles(n), 0)).toBeLessThan(3000);
    expect(['Desk', 'Desk_Divider', 'Screen', 'Screen_Picture', 'Keyboard', 'Things_B', 'Chair'].reduce((s, n) => s + triangles(n), 0)).toBeLessThan(2700);
  });

  it('keeps a person in the whole building under 250 triangles, a desk with its chair under 130', () => {
    expect(['Far_Shirt', 'Far_Trousers', 'Far_Head', 'Far_Hair'].reduce((s, n) => s + triangles(n), 0)).toBeLessThan(250);
    expect(triangles('Far_Desk') + triangles('Far_Chair')).toBeLessThan(130);
  });

  const size = (f: string) => statSync(f).size;
  it('makes a first visit with everything the whole building needs smaller than 3 MB, without the program', () => {
    const files = ['kit.glb', 'wood.webp', 'carpet.webp', 'floors-sky.webp', 'floors-lamps.webp'].map((f) => ASSETS + f);
    expect([...files, 'public/edge.glb', 'public/manifest.json'].reduce((s, f) => s + size(f), 0)).toBeLessThan(3_000_000);
  });

  it('has the light of every floor, and looking at one adds less than 150 kB', () => {
    for (let level = 2; level <= 14; level++) {
      const both = ['sky', 'lamps'].map((k) => size(`${ASSETS}floor-${String(level).padStart(2, '0')}-${k}.webp`));
      expect(both[0]! + both[1]!).toBeLessThan(150_000);
    }
  });
});
