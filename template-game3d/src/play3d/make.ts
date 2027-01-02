import * as THREE from 'three';

export type Colour = number | string;
export interface LookOptions {
  /** 0 mirror-smooth, 1 chalk. */
  rough?: number;
  metal?: number;
  /** Lit from within: a lamp, lava, a pickup. */
  glow?: Colour;
  glowBy?: number;
  /** Seen through: 0 to 1. */
  clear?: number;
  /** Faces shaded flat, each its own tone: the low-poly look. */
  flat?: boolean;
  map?: THREE.Texture;
}

const looks = new Map<string, THREE.MeshStandardMaterial>();
/** A surface, by its colour. The same colour and options give the same material, so a thousand crates share one. */
export function look(color: Colour, o: LookOptions = {}): THREE.MeshStandardMaterial {
  const key = o.map ? '' : JSON.stringify([color, o.rough, o.metal, o.glow, o.glowBy, o.clear, o.flat]);
  const had = key && looks.get(key);
  if (had) return had;
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: o.rough ?? 0.8, metalness: o.metal ?? 0, flatShading: o.flat ?? false, map: o.map ?? null });
  if (o.glow !== undefined) { m.emissive = new THREE.Color(o.glow); m.emissiveIntensity = o.glowBy ?? 1; }
  if (o.clear !== undefined) { m.transparent = true; m.opacity = 1 - o.clear; }
  if (key) looks.set(key, m);
  return m;
}
const surface = (c: Colour | THREE.Material, o?: LookOptions) => (c instanceof THREE.Material ? c : look(c, o));
const lit = <T extends THREE.Mesh>(m: T): T => { m.castShadow = true; m.receiveShadow = true; return m; };

/** A box, placed by its middle. `box(2, 1, 2, '#8a5')` */
export function box(w: number, h: number, d: number, color: Colour | THREE.Material, o?: LookOptions): THREE.Mesh { return lit(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), surface(color, o))); }
/** A ball. Fewer `sides` for a faceted rock, more for a smooth ball. */
export function ball(r: number, color: Colour | THREE.Material, o?: LookOptions & { sides?: number }): THREE.Mesh { const n = o?.sides ?? 20; return lit(new THREE.Mesh(new THREE.SphereGeometry(r, n, Math.max(3, Math.round(n * 0.7))), surface(color, o))); }
/** A cylinder standing up, by the radius of its top and of its bottom: a pillar, a trunk, a coin on its side when turned. A top of 0 is a cone. */
export function tube(top: number, bottom: number, h: number, color: Colour | THREE.Material, o?: LookOptions & { sides?: number }): THREE.Mesh { return lit(new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, h, o?.sides ?? 16), surface(color, o))); }
/** A pill standing up: a body, a finger, a cloud. */
export function pill(r: number, h: number, color: Colour | THREE.Material, o?: LookOptions): THREE.Mesh { return lit(new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, h - r * 2), 6, 14), surface(color, o))); }
/** A ring lying flat: a halo, a hoop, a marker on the ground. */
export function hoop(r: number, thick: number, color: Colour | THREE.Material, o?: LookOptions): THREE.Mesh { const m = lit(new THREE.Mesh(new THREE.TorusGeometry(r, thick, 10, 28), surface(color, o))); m.rotation.x = Math.PI / 2; return m; }
/** A flat piece lying on the ground, seen from above: a floor, a rug, water. */
export function slab(w: number, d: number, color: Colour | THREE.Material, o?: LookOptions): THREE.Mesh { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), surface(color, o)); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; return m; }

/** Several things as one, moved and turned together: a character of a body, a head and two eyes. */
export function join(...things: THREE.Object3D[]): THREE.Group { const g = new THREE.Group(); for (const t of things) g.add(t); return g; }
/** Put a thing somewhere, and turn it (in degrees round the up axis). Returns it. */
export function put<T extends THREE.Object3D>(thing: T, x: number, y: number, z: number, turn = 0): T { thing.position.set(x, y, z); if (turn) thing.rotation.y = THREE.MathUtils.degToRad(turn); return thing; }

/** A picture drawn in code, for a surface: a face, a sign, a checkered floor. `repeat` tiles it. */
export function paint(width: number, height: number, draw: (pen: CanvasRenderingContext2D, w: number, h: number) => void, o: { repeat?: [number, number]; pixel?: boolean } = {}): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d')!, width, height);
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace;
  if (o.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...o.repeat); }
  if (o.pixel) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  return t;
}
/** A picture file of the app (`/art/wall.png`) as a surface's picture. */
export function picture(url: string, o: { repeat?: [number, number]; pixel?: boolean } = {}): THREE.Texture {
  const t = new THREE.TextureLoader().load(url); t.colorSpace = THREE.SRGBColorSpace;
  if (o.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...o.repeat); }
  if (o.pixel) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  return t;
}
/** A flat picture that always faces the camera: a flame, a sign over a head, a drawn character in a 3D world. */
export function card(map: THREE.Texture, w: number, h: number): THREE.Sprite { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true })); s.scale.set(w, h, 1); return s; }

export interface SkyOptions {
  /** The colour overhead and the colour at the horizon. */
  top?: Colour; bottom?: Colour;
  /** The sun (or moon): its colour, how strong, and where it stands, as a direction towards it. */
  sun?: Colour; sunBy?: number; from?: [number, number, number];
  /** The light that fills the shadows: the colour from above and from the ground. */
  fill?: Colour; ground?: Colour; fillBy?: number;
  /** Where the distance fades into the horizon's colour: nearest and farthest, in metres. */
  fog?: [number, number];
}
/**
 * The sky and the light of a stage, in one call: a sky of two colours, a sun that casts
 * shadows, a soft light that fills them, and a haze in the distance. A stage with no call to
 * this is dark.
 */
export function sky(scene: THREE.Scene, o: SkyOptions = {}): { sun: THREE.DirectionalLight; fill: THREE.HemisphereLight } {
  const top = new THREE.Color(o.top ?? '#5aa7e8'), bottom = new THREE.Color(o.bottom ?? '#cfe8f7');
  scene.background = paint(4, 256, (pen, w, h) => { const g = pen.createLinearGradient(0, 0, 0, h); g.addColorStop(0, `#${top.getHexString()}`); g.addColorStop(0.62, `#${bottom.getHexString()}`); g.addColorStop(1, `#${bottom.getHexString()}`); pen.fillStyle = g; pen.fillRect(0, 0, w, h); });
  if (o.fog !== null) scene.fog = new THREE.Fog(bottom, o.fog?.[0] ?? 40, o.fog?.[1] ?? 140);
  const fill = new THREE.HemisphereLight(new THREE.Color(o.fill ?? top).lerp(new THREE.Color('#ffffff'), 0.5), new THREE.Color(o.ground ?? '#6b6257'), o.fillBy ?? 1.5);
  const sun = new THREE.DirectionalLight(new THREE.Color(o.sun ?? '#fff3d6'), o.sunBy ?? 2.6);
  sun.position.set(...(o.from ?? [30, 50, 20])); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  const c = sun.shadow.camera; c.left = -26; c.right = 26; c.top = 26; c.bottom = -26; c.near = 1; c.far = 160;
  sun.userData.mxSun = sun.position.clone().normalize();
  scene.add(fill, sun, sun.target);
  return { sun, fill };
}
/** A lamp at a place: lights what is near it. `far` is how far its light reaches. A few per stage; each one costs. */
export function lamp(color: Colour, by = 12, far = 10): THREE.PointLight { return new THREE.PointLight(new THREE.Color(color), by, far, 1.6); }

/** The ground as low hills: a height for every place, and the mesh of it. Pass the height to `world.ground`. */
export function hills(size: number, height: (x: number, z: number) => number, color: Colour | THREE.Material, o: LookOptions & { cells?: number } = {}): THREE.Mesh {
  const n = o.cells ?? 64, g = new THREE.PlaneGeometry(size, size, n, n); g.rotateX(-Math.PI / 2);
  const at = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) at.setY(i, height(at.getX(i), at.getZ(i)));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, surface(color, { flat: true, ...o })); m.receiveShadow = true; return m;
}
