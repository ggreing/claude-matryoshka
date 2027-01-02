import * as THREE from 'three';

/** A number from 0 to 1 that is always the same for the same place and seed. */
function hash(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Smooth noise from 0 to 1: the same for the same place, changing gently between places. */
export function noise2(x: number, y: number, seed = 1): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), u = fade(x - x0), v = fade(y - y0);
  const a = hash(x0, y0, seed), b = hash(x0 + 1, y0, seed), c = hash(x0, y0 + 1, seed), d = hash(x0 + 1, y0 + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Noise laid over itself at finer and finer sizes: the look of hills, clouds, stone. From 0 to 1. `ridged` gives sharp crests. */
export function rough(x: number, y: number, o: { seed?: number; layers?: number; ridged?: boolean } = {}): number {
  let sum = 0, amp = 0.5, total = 0, f = 1;
  for (let i = 0; i < (o.layers ?? 5); i++) {
    let n = noise2(x * f, y * f, (o.seed ?? 1) + i * 17);
    if (o.ridged) n = 1 - Math.abs(n * 2 - 1);
    sum += n * amp; total += amp; amp *= 0.5; f *= 2.03;
  }
  return sum / total;
}

export type Shaper =
  /** Rolling ground everywhere: `rise` metres from lowest to highest, `across` metres from one hill to the next. */
  | { kind: 'hills'; rise: number; across: number; seed?: number; ridged?: boolean }
  /** A hollow dug at a place: a crater, a pond's bed, a pit. */
  | { kind: 'dent'; x: number; z: number; radius: number; depth: number; rim?: number }
  /** A rise at a place: a knoll, a dune. */
  | { kind: 'mound'; x: number; z: number; radius: number; height: number }
  /** Ground made level round a place, at a height, blending into what is around: where the game is played, where a house stands. */
  | { kind: 'level'; x: number; z: number; radius: number; y: number; blend?: number }
  /** A level way from one place to another, `wide` metres across: a road, a river bed when `y` is low. */
  | { kind: 'way'; from: [number, number]; to: [number, number]; wide: number; y: number; blend?: number }
  /** Small waves over everything: furrows, dunes. `along` is their direction in degrees. */
  | { kind: 'ripples'; height: number; every: number; along?: number };

const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

/** The height of the ground at every place, from a list of shapers applied in order. Later ones shape what earlier ones made. */
export function heightOf(shapers: Shaper[]): (x: number, z: number) => number {
  return (x, z) => {
    let y = 0;
    for (const s of shapers) {
      if (s.kind === 'hills') y += (rough(x / s.across, z / s.across, { seed: s.seed, ridged: s.ridged }) - 0.5) * s.rise;
      else if (s.kind === 'ripples') { const a = THREE.MathUtils.degToRad(s.along ?? 0); y += Math.sin(((x * Math.cos(a) + z * Math.sin(a)) / s.every) * Math.PI * 2) * s.height * 0.5; }
      else if (s.kind === 'dent') { const d = Math.hypot(x - s.x, z - s.z) / s.radius; if (d < 1.5) y += -s.depth * (1 - smooth(d)) + (s.rim ?? 0) * Math.exp(-((d - 1) ** 2) * 18); }
      else if (s.kind === 'mound') { const d = Math.hypot(x - s.x, z - s.z) / s.radius; if (d < 1) y += s.height * (1 - smooth(d)); }
      else if (s.kind === 'level') { const d = Math.hypot(x - s.x, z - s.z), b = s.blend ?? s.radius * 0.5; y += (s.y - y) * (1 - smooth((d - s.radius) / b)); }
      else if (s.kind === 'way') {
        const ax = s.from[0], az = s.from[1], bx = s.to[0] - ax, bz = s.to[1] - az, t = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz || 1)));
        const d = Math.hypot(x - (ax + bx * t), z - (az + bz * t)), b = s.blend ?? s.wide;
        y += (s.y - y) * (1 - smooth((d - s.wide / 2) / b));
      }
    }
    return y;
  };
}

export interface LandOptions {
  /** How far it reaches, in metres, and how many squares across it is cut into: more squares show finer relief. */
  size?: number; cells?: number;
  /**
   * Its colours by height and steepness, lowest first: `[[-2, '#c9b27c'], [0.5, '#6fae5a'], [6, '#8d8f94']]`
   * is sand below, grass, then stone. Steep faces take `cliff`.
   */
  bands?: [number, THREE.ColorRepresentation][]; cliff?: THREE.ColorRepresentation;
  /** The grain laid over the colours, which stay as the bands say: `'grass'`, `'sand'`, `'stone'`, `'snow'`, `'earth'`. */
  grain?: GrainKind;
  /** Or a surface of your own laid over the colours (from `skin`): keep its picture pale, because the bands colour it. */
  surface?: THREE.MeshStandardMaterial;
  /** Faces shaded flat, each its own tone: the low-poly look. Smooth otherwise. */
  flat?: boolean;
}

/**
 * Ground with real relief: hills, hollows, level places and ways, coloured by height and
 * steepness. Returns the mesh and the height at every place: give the height to
 * `world.ground` and everything with a body walks on exactly what is seen.
 *
 *   const land = ground([{ kind: 'hills', rise: 6, across: 40 }, { kind: 'level', x: 0, z: 0, radius: 8, y: 0 }, { kind: 'dent', x: 14, z: -6, radius: 5, depth: 2.5, rim: 0.4 }]);
 *   scene.add(land.mesh); world.ground(land.height);
 */
export function ground(shapers: Shaper[], o: LandOptions = {}): { mesh: THREE.Mesh; height: (x: number, z: number) => number } {
  const size = o.size ?? 160, n = o.cells ?? 128, height = heightOf(shapers);
  const g = new THREE.PlaneGeometry(size, size, n, n); g.rotateX(-Math.PI / 2);
  const at = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) at.setY(i, height(at.getX(i), at.getZ(i)));
  g.computeVertexNormals();
  const bands = (o.bands ?? [[-1.5, '#c9b27c'], [0, '#6fae5a'], [5, '#5f8f55'], [9, '#8d8f94']]).map(([y, c]) => [y, new THREE.Color(c)] as const);
  const cliff = new THREE.Color(o.cliff ?? '#7d746a'), normal = g.attributes.normal as THREE.BufferAttribute;
  const colours = new Float32Array(at.count * 3), c = new THREE.Color();
  for (let i = 0; i < at.count; i++) {
    const y = at.getY(i) + (noise2(at.getX(i) * 0.35, at.getZ(i) * 0.35, 7) - 0.5) * 0.8;
    let k = 0; while (k < bands.length - 1 && y > bands[k + 1]![0]) k++;
    const a = bands[k]!, b = bands[Math.min(k + 1, bands.length - 1)]!;
    c.copy(a[1]).lerp(b[1], b === a ? 0 : smooth((y - a[0]) / Math.max(0.001, b[0] - a[0])));
    // Steep ground is bare.
    c.lerp(cliff, smooth((0.86 - normal.getY(i)) / 0.22));
    // A little unevenness of tone, so that no stretch is one flat colour.
    const tone = 0.9 + noise2(at.getX(i) * 1.7, at.getZ(i) * 1.7, 3) * 0.2;
    colours[i * 3] = c.r * tone; colours[i * 3 + 1] = c.g * tone; colours[i * 3 + 2] = c.b * tone;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  // A grain for the ground is pale, so that the colour comes from the bands and the grain gives only the unevenness and the relief.
  const over = o.surface ?? (o.grain ? grain(o.grain, { color: '#ffffff', mark: '#a9a9a9' }) : null);
  const material = over ? over.clone() : new THREE.MeshStandardMaterial({ roughness: 0.95 });
  material.vertexColors = true; material.flatShading = o.flat ?? false; if (over) material.color.set('#ffffff');
  // Its own copies of the pictures, repeated every six metres: the surface it was given stays as it was.
  const r = size / 6, own = (t: THREE.Texture | null) => { if (!t) return null; const c = t.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping; c.repeat.set(r, r); c.needsUpdate = true; return c; };
  material.map = own(material.map); material.normalMap = own(material.normalMap); material.roughnessMap = own(material.roughnessMap);
  const mesh = new THREE.Mesh(g, material); mesh.receiveShadow = true; mesh.name = 'ground';
  return { mesh, height };
}

/**
 * Water that moves: a sheet at a height whose surface swells and ripples, a little see-through,
 * catching the light. It is not solid: what walks into it stands on the ground beneath.
 */
export function water(o: { size?: number; y?: number; color?: THREE.ColorRepresentation; swell?: number; every?: number; speed?: number; clear?: number } = {}): THREE.Mesh {
  const size = o.size ?? 160, g = new THREE.PlaneGeometry(size, size, 96, 96); g.rotateX(-Math.PI / 2);
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(o.color ?? '#3d8fb8'), roughness: 0.18, metalness: 0.1, transparent: true, opacity: 1 - (o.clear ?? 0.25) });
  const time = { value: 0 }, swell = o.swell ?? 0.12, every = o.every ?? 5, speed = o.speed ?? 1;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.mxTime = time;
    shader.vertexShader = `uniform float mxTime;\n${shader.vertexShader}`
      .replace('#include <beginnormal_vertex>', `
        float mxK = ${(Math.PI * 2 / every).toFixed(4)};
        float mxA = position.x * mxK + mxTime * ${speed.toFixed(3)}, mxB = position.z * mxK * 0.8 - mxTime * ${(speed * 1.3).toFixed(3)}, mxC = (position.x + position.z) * mxK * 2.3 + mxTime * ${(speed * 2.1).toFixed(3)};
        float mxDx = ${swell.toFixed(4)} * (cos(mxA) * mxK + 0.35 * cos(mxC) * mxK * 2.3), mxDz = ${swell.toFixed(4)} * (0.8 * mxK * cos(mxB) + 0.35 * cos(mxC) * mxK * 2.3);
        vec3 objectNormal = normalize(vec3(-mxDx, 1.0, -mxDz));`)
      .replace('#include <begin_vertex>', `vec3 transformed = vec3(position); transformed.y += ${swell.toFixed(4)} * (sin(mxA) + sin(mxB) + 0.35 * sin(mxC));`);
  };
  const mesh = new THREE.Mesh(g, m); mesh.position.y = o.y ?? 0; mesh.receiveShadow = true; mesh.name = 'water';
  mesh.onBeforeRender = () => { time.value = performance.now() / 1000; };
  return mesh;
}

/**
 * Give any shape an uneven surface: every point is pushed in or out along its own direction by
 * noise. A ball becomes a boulder, a tube a gnarled trunk, a box a worn block.
 * `by` is how far at most, in metres; `across` the size of the lumps.
 */
export function lumpy<T extends THREE.Mesh>(mesh: T, by = 0.15, across = 0.6, seed = 1): T {
  const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  const at = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(), nrm = new THREE.Vector3();
  g.computeVertexNormals(); const normal = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    v.fromBufferAttribute(at, i); nrm.copy(v).normalize(); if (nrm.lengthSq() < 0.5) nrm.fromBufferAttribute(normal, i);
    // The same place is pushed the same way, so that faces that share a point stay joined.
    const k = (rough(v.x / across + 31.7, v.y / across + v.z / across * 1.7 + 11.3, { seed, layers: 3 }) - 0.5) * 2 * by;
    at.setXYZ(i, v.x + nrm.x * k, v.y + nrm.y * k, v.z + nrm.z * k);
  }
  g.computeVertexNormals(); mesh.geometry.dispose(); mesh.geometry = g;
  return mesh;
}

export type GrainKind = 'stone' | 'grass' | 'sand' | 'earth' | 'wood' | 'brick' | 'metal' | 'cloth' | 'snow';
export interface GrainOptions {
  /** Its main colour and the colour of its specks, cracks or lines. */
  color?: THREE.ColorRepresentation; mark?: THREE.ColorRepresentation;
  /** How deep its relief looks: 0 flat, 1 the usual, 2 very rough. */
  depth?: number;
  /** How many times it repeats across a thing. */
  repeat?: [number, number];
  seed?: number;
}

/** Turn a picture of heights (light is high) into the picture of slopes a surface needs to catch the light as if it had relief. */
function slopes(heights: Float32Array, n: number, strength: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = n;
  const pen = canvas.getContext('2d')!, img = pen.createImageData(n, n), at = (x: number, y: number) => heights[((y + n) % n) * n + ((x + n) % n)]!;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength, len = Math.hypot(dx, dy, 1), i = (y * n + x) * 4;
    img.data[i] = (-dx / len * 0.5 + 0.5) * 255; img.data[i + 1] = (dy / len * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / len * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  pen.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(canvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function greys(values: Float32Array, n: number, lo: number, hi: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = n;
  const pen = canvas.getContext('2d')!, img = pen.createImageData(n, n);
  for (let i = 0; i < n * n; i++) { const v = (lo + (hi - lo) * values[i]!) * 255; img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
  pen.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(canvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
/** Noise that joins up at the edges of a square of `n`, so that a surface repeats without a seam. */
function tiled(n: number, cells: number, seed: number, layers = 4, ridged = false): Float32Array {
  const out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let sum = 0, amp = 0.5, total = 0, f = cells;
    for (let l = 0; l < layers; l++) {
      const px = (x / n) * f, py = (y / n) * f, x0 = Math.floor(px), y0 = Math.floor(py), u = fade(px - x0), v = fade(py - y0), w = (a: number) => ((a % f) + f) % f;
      const a = hash(w(x0), w(y0), seed + l), b = hash(w(x0 + 1), w(y0), seed + l), c = hash(w(x0), w(y0 + 1), seed + l), d = hash(w(x0 + 1), w(y0 + 1), seed + l);
      let v1 = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; if (ridged) v1 = 1 - Math.abs(v1 * 2 - 1);
      sum += v1 * amp; total += amp; amp *= 0.5; f *= 2;
    }
    out[y * n + x] = sum / total;
  }
  return out;
}

const GRAINS: Record<GrainKind, { color: string; mark: string; rough: [number, number]; metal: number; cells: number; ridged: boolean; depth: number }> = {
  stone: { color: '#8c8f96', mark: '#55585f', rough: [0.75, 1], metal: 0, cells: 5, ridged: true, depth: 2.6 },
  grass: { color: '#6fae5a', mark: '#3f7a3c', rough: [0.85, 1], metal: 0, cells: 18, ridged: false, depth: 1.6 },
  sand: { color: '#d9c38f', mark: '#b79f6a', rough: [0.9, 1], metal: 0, cells: 24, ridged: false, depth: 1 },
  earth: { color: '#7a5a3e', mark: '#4c3624', rough: [0.85, 1], metal: 0, cells: 9, ridged: false, depth: 2 },
  wood: { color: '#9a6b3f', mark: '#5f3e22', rough: [0.6, 0.85], metal: 0, cells: 4, ridged: false, depth: 1.4 },
  brick: { color: '#a5533c', mark: '#d8cdbf', rough: [0.8, 0.95], metal: 0, cells: 8, ridged: false, depth: 2.4 },
  metal: { color: '#9aa3ad', mark: '#5d6670', rough: [0.25, 0.55], metal: 0.9, cells: 10, ridged: false, depth: 0.5 },
  cloth: { color: '#b8584a', mark: '#8a3d33', rough: [0.9, 1], metal: 0, cells: 6, ridged: false, depth: 0.8 },
  snow: { color: '#f2f5f8', mark: '#c9d6e2', rough: [0.55, 0.8], metal: 0, cells: 7, ridged: false, depth: 0.9 },
};
const made = new Map<string, THREE.MeshStandardMaterial>();

/**
 * A surface with grain: its colour is uneven the way the real thing's is, and it catches the
 * light as if it had relief (cracks in stone, the weave of cloth, the courses of brick),
 * without a single file. Made once for each set of options and shared.
 *
 *   box(4, 1, 4, grain('stone'))          lumpy(ball(1.2, grain('stone', { color: '#6d6a75' })), 0.25)
 */
export function grain(kind: GrainKind, o: GrainOptions = {}): THREE.MeshStandardMaterial {
  const key = JSON.stringify([kind, o.color, o.mark, o.depth, o.repeat, o.seed]);
  const had = made.get(key); if (had) return had;
  const spec = GRAINS[kind], n = 256, seed = o.seed ?? 1;
  const base = new THREE.Color(o.color ?? spec.color), mark = new THREE.Color(o.mark ?? spec.mark);
  const h = tiled(n, spec.cells, seed, 4, spec.ridged);
  if (kind === 'wood') { const warp = tiled(n, 3, seed + 9, 2); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; h[i] = 0.5 + 0.5 * Math.sin((x / n) * Math.PI * 2 * 9 + warp[i]! * 9 + h[i]! * 2); } }
  if (kind === 'cloth') for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; h[i] = 0.5 + 0.25 * Math.sin((x / n) * Math.PI * 2 * 40) + 0.25 * Math.sin((y / n) * Math.PI * 2 * 40) + (h[i]! - 0.5) * 0.3; }
  if (kind === 'brick') for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, row = Math.floor((y / n) * 8), bx = ((x / n) * 4 + (row % 2) * 0.5) % 1, by = ((y / n) * 8) % 1;
    const joint = bx < 0.045 || by < 0.1; h[i] = joint ? 0.12 : 0.7 + (h[i]! - 0.5) * 0.5 + (hash(Math.floor((x / n) * 4 + (row % 2) * 0.5), row, seed) - 0.5) * 0.2;
  }
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = n;
  const pen = canvas.getContext('2d')!, img = pen.createImageData(n, n), c = new THREE.Color(), fine = tiled(n, 48, seed + 5, 2);
  for (let i = 0; i < n * n; i++) {
    // Low places take the colour of the marks: the crack, the joint, the shadow between blades.
    const t = kind === 'brick' ? (h[i]! < 0.3 ? 0 : 1) : smooth((h[i]! - 0.25) / 0.5);
    c.copy(mark).lerp(base, t).multiplyScalar(0.88 + fine[i]! * 0.24);
    img.data[i * 4] = Math.min(255, c.r * 255); img.data[i * 4 + 1] = Math.min(255, c.g * 255); img.data[i * 4 + 2] = Math.min(255, c.b * 255); img.data[i * 4 + 3] = 255;
  }
  // The colours are stored as the screen shows them.
  for (let i = 0; i < n * n * 4; i += 4) for (let k = 0; k < 3; k++) img.data[i + k] = Math.pow(img.data[i + k]! / 255, 1 / 2.2) * 255;
  pen.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const normalMap = slopes(h, n, spec.depth * (o.depth ?? 1) * 3), roughnessMap = greys(h, n, spec.rough[1], spec.rough[0]);
  for (const t of [map, normalMap, roughnessMap]) { t.repeat.set(...(o.repeat ?? [1, 1])); t.anisotropy = 4; }
  const m = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, roughness: 1, metalness: spec.metal });
  made.set(key, m); return m;
}

/**
 * A surface from a picture file of the app (`/art/cliff.png`, made from a sketch or by the
 * user): the picture is its colour, and its light and dark are read as relief, so that it
 * catches the light instead of lying flat. `depth` is how deep the relief looks.
 */
export function skin(url: string, o: { depth?: number; repeat?: [number, number]; rough?: number; metal?: number } = {}): THREE.MeshStandardMaterial {
  const key = JSON.stringify(['skin', url, o]); const had = made.get(key); if (had) return had;
  const m = new THREE.MeshStandardMaterial({ roughness: o.rough ?? 0.85, metalness: o.metal ?? 0 });
  new THREE.TextureLoader().load(url, (map) => {
    map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(...(o.repeat ?? [1, 1])); m.map = map;
    const n = 256, canvas = document.createElement('canvas'); canvas.width = canvas.height = n;
    const pen = canvas.getContext('2d', { willReadFrequently: true })!; pen.drawImage(map.image as CanvasImageSource, 0, 0, n, n);
    const px = pen.getImageData(0, 0, n, n).data, h = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) h[i] = (px[i * 4]! * 0.3 + px[i * 4 + 1]! * 0.59 + px[i * 4 + 2]! * 0.11) / 255;
    m.normalMap = slopes(h, n, (o.depth ?? 1) * 5); m.normalMap.repeat.copy(map.repeat); m.needsUpdate = true;
  });
  made.set(key, m); return m;
}
