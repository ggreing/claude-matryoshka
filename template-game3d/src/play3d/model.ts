import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { look, type Colour } from './make';

export interface ModelOptions {
  /**
   * The room it takes, in metres: `[width, height, depth]`. The shape is fitted inside it and
   * stands on its floor. Until the file has loaded, a plain box of this size stands there, and
   * this box is what is solid: nothing moves when the shape arrives.
   */
  size?: [number, number, number];
  /** Its surface when the file brings none (a shape made of a picture has no colours): a colour, or `grain(...)`, or `skin(...)`. */
  surface?: Colour | THREE.Material;
  /** Turn the shape inside its room, in degrees about the upright axis: a shape made of a picture does not know which way is forward. */
  turn?: number;
  /** Keep the surfaces the file brings. False lays `surface` over them. */
  keep?: boolean;
}

const loader = new GLTFLoader();
const loaded = new Map<string, Promise<THREE.Object3D>>();

/** Every face given a place on a picture by the side it faces: what lets a surface with a picture lie on a shape that came without one. */
function wrap(geometry: THREE.BufferGeometry, every = 1): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.computeVertexNormals();
  const at = g.attributes.position as THREE.BufferAttribute, normal = g.attributes.normal as THREE.BufferAttribute, uv = new Float32Array(at.count * 2);
  for (let i = 0; i < at.count; i += 3) {
    // One side for the whole face, so that a picture does not tear across it.
    const nx = Math.abs(normal.getX(i) + normal.getX(i + 1) + normal.getX(i + 2)), ny = Math.abs(normal.getY(i) + normal.getY(i + 1) + normal.getY(i + 2)), nz = Math.abs(normal.getZ(i) + normal.getZ(i + 1) + normal.getZ(i + 2));
    for (let k = i; k < i + 3 && k < at.count; k++) {
      const x = at.getX(k), y = at.getY(k), z = at.getZ(k);
      if (ny >= nx && ny >= nz) { uv[k * 2] = x / every; uv[k * 2 + 1] = z / every; }
      else if (nx >= nz) { uv[k * 2] = z / every; uv[k * 2 + 1] = y / every; }
      else { uv[k * 2] = x / every; uv[k * 2 + 1] = y / every; }
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/**
 * A thing whose shape comes from a file of the app (`/art/golem.glb`, made of a sketch with
 * make_model, or one the user put in `public/`). It is there at once, as a plain box of its
 * size, and takes its shape when the file has loaded; a file that cannot be read leaves the box.
 *
 *   const statue = put(model('/art/golem.glb', { size: [1.6, 2.4, 1.6], surface: grain('stone') }), 4, 0, -6);
 *   scene.add(statue); world.solid(statue);
 */
export function model(url: string, o: ModelOptions = {}): THREE.Group {
  const [w, h, d] = o.size ?? [1, 1, 1];
  const surface = o.surface instanceof THREE.Material ? o.surface : look(o.surface ?? '#9a9da3');
  const group = new THREE.Group();
  group.name = url.replace(/^.*\//, '').replace(/\.\w+$/, '');
  const stand = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), surface);
  stand.position.y = h / 2; stand.castShadow = stand.receiveShadow = true; stand.name = 'stand-in';
  group.add(stand);
  let file = loaded.get(url);
  if (!file) { file = loader.loadAsync(url).then((gltf) => gltf.scene); loaded.set(url, file); }
  file.then((scene) => {
    const shape = scene.clone(true);
    shape.rotation.y = THREE.MathUtils.degToRad(o.turn ?? 0);
    shape.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(shape), size = box.getSize(new THREE.Vector3());
    if (!(size.x > 0 && size.y > 0 && size.z > 0)) return;
    // Fitted inside its room, standing on the floor, in the middle.
    const k = Math.min(w / size.x, h / size.y, d / size.z), holder = new THREE.Group();
    holder.scale.setScalar(k);
    holder.position.set(-(box.min.x + size.x / 2) * k, -box.min.y * k, -(box.min.z + size.z / 2) * k);
    holder.add(shape);
    shape.traverse((part) => {
      const mesh = part as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = mesh.receiveShadow = true;
      const own = mesh.material as THREE.MeshStandardMaterial;
      if ((o.keep ?? true) && own?.map) return;
      // No picture of its own: the surface it was given, laid on by the side each face looks to.
      mesh.geometry = wrap(mesh.geometry, 1 / k);
      mesh.material = surface;
    });
    group.remove(stand); stand.geometry.dispose();
    group.add(holder);
  }).catch((err) => console.warn(`[play3d] ${url} could not be loaded, so its stand-in box stays:`, err));
  return group;
}
