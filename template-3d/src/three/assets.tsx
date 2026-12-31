import { useLoader, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { Solid } from './world';

/**
 * What the kit brings that code cannot make: photographed surfaces, scanned things and real
 * skies, all from Poly Haven (polyhaven.com, CC0). They are files in public/, served by the app
 * itself.
 */

/** The photographed surfaces: colour, relief and roughness, each a metre or two across before it repeats. */
export const SURFACES = ['asphalt', 'concrete-pavers', 'concrete-wall', 'red-brick', 'grey-plaster', 'granite-tile', 'metal-plate', 'rusty-metal', 'denim-fabric', 'cotton-jersey', 'brown-leather'] as const;
export type SurfaceName = (typeof SURFACES)[number];

export interface SurfaceProps {
  of: SurfaceName;
  /** How many metres of the world one tile of the photograph covers. Asphalt and walls 2 to 4, cloth 0.3. */
  metres?: number;
  /** A colour laid over the photograph: '#ffffff' leaves it as it was taken. */
  tint?: string;
  /** Rain on it, 0 to 1: darker and shinier. */
  wet?: number;
  /** How deep the relief reads, 0 to 2. */
  relief?: number;
}

/**
 * A photographed surface, as a material: put it inside a mesh, after its geometry. It is laid
 * over the mesh by where the mesh is in the world, so a wall, a kerb and a road of any size and
 * shape get the right scale with no thought for UVs, and two meshes side by side continue each
 * other's pattern.
 *
 *   <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[60, 40]} /><Surface of="asphalt" metres={3} wet={0.6} /></mesh>
 */
export function Surface({ of, metres = 2, tint = '#ffffff', wet = 0, relief = 1 }: SurfaceProps) {
  const gl = useThree((s) => s.gl);
  const [color, normal, arm] = useLoader(THREE.TextureLoader, [`/textures/${of}-color.webp`, `/textures/${of}-normal.webp`, `/textures/${of}-arm.webp`]);
  const material = useMemo(() => {
    for (const t of [color, normal, arm]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
      t.needsUpdate = true;
    }
    color.colorSpace = THREE.SRGBColorSpace;
    const made = new THREE.MeshStandardMaterial({ map: color, normalMap: normal, aoMap: arm, roughnessMap: arm, metalnessMap: arm, metalness: 1 });
    const tile = { value: metres };
    made.userData.tile = tile;
    made.onBeforeCompile = (shader) => {
      shader.uniforms.uTile = tile;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTile;')
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          {
            vec4 wp = vec4(position, 1.0);
            vec3 wn = normal;
            #ifdef USE_INSTANCING
              wp = instanceMatrix * wp;
              wn = mat3(instanceMatrix) * wn;
            #endif
            wp = modelMatrix * wp;
            wn = abs(normalize(mat3(modelMatrix) * wn));
            vec2 flat_ = wn.y > wn.x && wn.y > wn.z ? wp.xz : (wn.x > wn.z ? wp.zy : wp.xy);
            flat_ /= uTile;
            vMapUv = flat_; vNormalMapUv = flat_; vAoMapUv = flat_; vRoughnessMapUv = flat_; vMetalnessMapUv = flat_;
          }`,
        );
    };
    made.customProgramCacheKey = () => 'kit-surface';
    return made;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [color, normal, arm, gl]);
  useEffect(() => {
    material.userData.tile.value = metres;
    material.color.set(tint).multiplyScalar(1 - 0.45 * wet);
    material.roughness = 1 - 0.8 * wet;
    material.normalScale.setScalar(relief * (1 - 0.5 * wet));
    material.envMapIntensity = 1 + 0.5 * wet;
  }, [material, metres, tint, wet, relief]);
  useEffect(() => () => material.dispose(), [material]);
  return <primitive object={material} attach="material" />;
}

/** The scanned things, with their size in metres [wide, tall, deep]. */
export const PROPS = {
  'barrel': { size: [0.56, 0.88, 0.56], min: [-0.28, -0.01, -0.28] },
  'wetfloorsign': { size: [0.3, 0.63, 0.36], min: [-0.15, 0, -0.19] },
  'cardboard-box': { size: [0.39, 0.34, 0.52], min: [-0.19, -0.01, -0.23] },
  'concrete-road-barrier': { size: [1.54, 0.83, 0.64], min: [-0.77, -0.01, -0.29] },
  'covered-car': { size: [1.79, 1.41, 4.38], min: [-0.85, 0, -2.17] },
  'fire-hydrant': { size: [0.87, 0.8, 0.32], min: [-0.44, 0, -0.13] },
  'hand-truck': { size: [0.59, 1.4, 0.69], min: [-0.3, 0, -0.1] },
  'metal-trash-can': { size: [1.78, 0.91, 0.56], min: [-0.95, 0, -0.28] },
  'modular-street-seating': { size: [4.34, 0.95, 0.77], min: [-2.36, 0, -0.37] },
  'plastic-crate': { size: [0.3, 0.26, 0.41], min: [-0.15, 0, -0.2] },
  'signal-flashlight': { size: [0.07, 0.15, 0.04], min: [-0.04, 0, -0.02] },
  'street-lamp': { size: [0.7, 3.87, 0.39], min: [-0.35, 0, -0.19] },
  'trashbag': { size: [0.53, 0.57, 0.46], min: [-0.26, 0, -0.24] },
  'utility-box': { size: [0.52, 1.12, 0.43], min: [-0.26, 0, -0.21] },
  'wooden-crate': { size: [0.53, 0.46, 1.17], min: [-0.26, -0.01, -0.58] },
} as const;
export type PropName = keyof typeof PROPS;

export interface PropProps {
  of: PropName;
  /** Where its foot stands: it is put with its base on this point. */
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  /** Give it weight: it can be knocked over (inside a World). The number is its mass in kilograms. */
  solid?: number;
  name?: string;
}

/**
 * A scanned thing from the street: a barrel, a road barrier, a bin, crates and boxes, a rubbish
 * bag, a hydrant, a street lamp, a hand truck, a bench, a car under a cover, a flashlight.
 * It is the real size and stands on its base.
 *
 *   <Prop of="concrete-road-barrier" position={[2, 0, -1]} rotation={[0, 0.3, 0]} />
 *   <World><Floor /><Prop of="barrel" position={[0, 0, 2]} solid={18} /></World>
 */
export function Prop({ of, position = [0, 0, 0], rotation, scale = 1, solid, name }: PropProps) {
  const file = useLoader(GLTFLoader, `/models/props/${of}.glb`);
  const { size, min } = PROPS[of];
  const thing = useMemo(() => {
    const copy = file.scene.clone(true);
    copy.traverse((part) => {
      const mesh = part as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    return copy;
  }, [file]);
  // The scan's own origin is wherever it was scanned: move its middle over the foot.
  const middle: [number, number, number] = [-(min[0] + size[0] / 2) * scale, -(min[1] + size[1] / 2) * scale, -(min[2] + size[2] / 2) * scale];
  const half = (size[1] / 2) * scale;
  if (solid !== undefined) {
    return (
      <Solid name={name ?? of} position={[position[0], position[1] + half, position[2]]} rotation={rotation} box={[(size[0] / 2) * scale, half, (size[2] / 2) * scale]} mass={solid}>
        <primitive object={thing} position={middle} scale={scale} />
      </Solid>
    );
  }
  return (
    <group name={name ?? of} position={[position[0], position[1] + half, position[2]]} rotation={rotation}>
      <primitive object={thing} position={middle} scale={scale} />
    </group>
  );
}

export const SKIES = ['night-city', 'overcast-day'] as const;

export interface SkyProps {
  /** 'night-city': a city square at night under its lamps. 'overcast-day': a grey day in a car park. */
  of?: (typeof SKIES)[number];
  /** How strongly it lights the scene. A night 0.15 to 0.4 (the lamps of the scene do the rest), a day 0.8 to 1.2. */
  light?: number;
  /** Show the photograph itself behind the scene, this bright (0 hides it and keeps the Stage's colour), and this blurred. */
  show?: number;
  blur?: number;
  /** Turn it about the scene, in degrees: bring its lamps to the side the scene is lit from. */
  turn?: number;
}

/**
 * A real sky, photographed all around: it lights every surface of the scene and is what shiny
 * things mirror. It replaces the Stage's own plain surround. One per scene.
 *
 *   <Sky of="night-city" light={0.3} show={0.15} blur={0.3} />
 */
export function Sky({ of = 'night-city', light = 0.3, show = 0, blur = 0.25, turn = 0 }: SkyProps) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const photo = useLoader(HDRLoader, `/sky/${of}.hdr`);
  useEffect(() => {
    photo.mapping = THREE.EquirectangularReflectionMapping;
    const maker = new THREE.PMREMGenerator(gl);
    const around = maker.fromEquirectangular(photo).texture;
    const before = { environment: scene.environment, background: scene.background, amount: scene.environmentIntensity };
    scene.environment = around;
    return () => {
      scene.environment = before.environment;
      scene.background = before.background;
      scene.environmentIntensity = before.amount;
      around.dispose();
      maker.dispose();
    };
  }, [gl, scene, photo]);
  useEffect(() => {
    scene.environmentIntensity = light;
    scene.environmentRotation.set(0, (turn * Math.PI) / 180, 0);
    scene.backgroundRotation.set(0, (turn * Math.PI) / 180, 0);
    if (show > 0) {
      scene.background = photo;
      scene.backgroundIntensity = show;
      scene.backgroundBlurriness = blur;
    }
  }, [scene, photo, light, show, blur, turn]);
  return null;
}
