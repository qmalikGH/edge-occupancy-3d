import * as THREE from 'three';

/** Model frame (x east, y north, z up) → three.js. */
export const toThree = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
