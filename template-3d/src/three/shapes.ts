import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** A number from 0 to 1 that is always the same for the same seed: use it instead of Math.random, so the scene is the same on every visit. */
export function rand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** `count` places spread through a box of the given size around the middle, the same every time for the same seed. */
export function scatter(count: number, seed: number, size: [number, number, number]): [number, number, number][] {
  return Array.from({ length: count }, (_, i) => [(rand(seed + i * 3) - 0.5) * size[0], (rand(seed + i * 3 + 1) - 0.5) * size[1], (rand(seed + i * 3 + 2) - 0.5) * size[2]]);
}

/** A crystal: a six-sided column with a pointed tip, standing on its base at the origin. */
export function shard(height = 2, radius = 0.3, sides = 6): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(radius, radius * 1.08, height, sides, 1).toNonIndexed();
  body.translate(0, height / 2, 0);
  const tip = new THREE.ConeGeometry(radius, radius * 1.7, sides, 1).toNonIndexed();
  tip.translate(0, height + radius * 0.85, 0);
  const made = mergeGeometries([body, tip]) ?? body;
  made.computeVertexNormals();
  return made;
}

/** A lump: a rock, a block of ice, a seed. Rounder with more `detail`, rougher with more `rough` (0 to 0.5). */
export function lump(radius = 1, seed = 1, rough = 0.25, detail = 2): THREE.BufferGeometry {
  const made = new THREE.IcosahedronGeometry(radius, detail);
  const at = made.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) {
    v.fromBufferAttribute(at, i);
    // The same point of the surface is moved the same way wherever it appears, so the faces stay joined.
    const n = Math.sin(v.x * 3.1 + seed) * Math.sin(v.y * 2.7 + seed * 1.7) * Math.sin(v.z * 3.3 + seed * 0.6);
    v.multiplyScalar(1 + n * rough);
    at.setXYZ(i, v.x, v.y, v.z);
  }
  made.computeVertexNormals();
  return made;
}

/** A box with soft edges: a device, a card, a slab. */
export function slab(width = 1, height = 1, depth = 1, round = 0.08): THREE.BufferGeometry {
  return new RoundedBoxGeometry(width, height, depth, 4, Math.min(round, width / 2, height / 2, depth / 2));
}
