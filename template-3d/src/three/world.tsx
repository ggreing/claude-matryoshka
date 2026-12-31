import { useFrame, useThree } from '@react-three/fiber';
import { BallCollider, CuboidCollider, Physics, RigidBody, type RapierRigidBody } from '@react-three/rapier';
import { type ReactNode, type RefObject, Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

/**
 * Real physics (Rapier): the things inside fall, roll, pile up and are knocked over. Put it
 * around the Solid, Floor and Shove parts of the scene. Keep it to 60 bodies or fewer.
 *
 *   <World>
 *     <Floor />
 *     <Solid position={[1, 0.4, 0]}><mesh geometry={cone} /></Solid>
 *     <Shove follow={zombieRef} />
 *   </World>
 */
export function World({ children, gravity = -9.81 }: { children: ReactNode; gravity?: number }) {
  return (
    <Suspense fallback={null}>
      <Physics gravity={[0, gravity, 0]} timeStep="vary" colliders={false}>
        {children}
      </Physics>
    </Suspense>
  );
}

/** Ground that things land on: a flat, endless-looking slab at `height`. It draws nothing. */
export function Floor({ height = 0, size = 200 }: { height?: number; size?: number }) {
  return (
    <RigidBody type="fixed" colliders={false} position={[0, height - 0.5, 0]}>
      <CuboidCollider args={[size / 2, 0.5, size / 2]} friction={0.9} />
    </RigidBody>
  );
}

export interface SolidProps {
  children: ReactNode;
  position?: [number, number, number];
  rotation?: [number, number, number];
  /** Its shape for collisions: a box or ball of this size around its middle. [x, y, z] half-sizes, or one radius. */
  box?: [number, number, number];
  ball?: number;
  /** How heavy, in kilograms. A cone 2, a cart 20, a car 1200 (a car is moved only by another car). */
  mass?: number;
  /** 'moves' is pushed about; 'fixed' never moves (a wall, a parked bus) and only stops other things. */
  kind?: 'moves' | 'fixed';
  /** A first shove when the scene starts: [x, y, z] metres a second. */
  push?: [number, number, number];
  bounce?: number;
  name?: string;
}

/** A thing with weight: it falls, is knocked over, comes to rest. Draw it inside, around its own middle. */
export function Solid({ children, position, rotation, box, ball, mass = 5, kind = 'moves', push, bounce = 0.1, name = 'Solid' }: SolidProps) {
  const body = useRef<RapierRigidBody>(null);
  useEffect(() => {
    if (push && body.current) body.current.setLinvel({ x: push[0], y: push[1], z: push[2] }, true);
  }, [push]);
  return (
    <RigidBody ref={body} name={name} type={kind === 'fixed' ? 'fixed' : 'dynamic'} colliders={false} position={position} rotation={rotation} linearDamping={0.2} angularDamping={0.4}>
      {ball !== undefined ? <BallCollider args={[ball]} mass={mass} restitution={bounce} friction={0.8} /> : <CuboidCollider args={box ?? [0.25, 0.25, 0.25]} mass={mass} restitution={bounce} friction={0.8} />}
      {children}
    </RigidBody>
  );
}

/**
 * Something that pushes the Solids out of its way as it moves: give it the group of a walking
 * Person, a car that drives, a door that swings. It is not pushed back.
 */
export function Shove({ follow, radius = 0.35, height = 0.9 }: { follow: RefObject<THREE.Object3D | null>; radius?: number; height?: number }) {
  const body = useRef<RapierRigidBody>(null);
  const at = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    if (!follow.current || !body.current) return;
    follow.current.getWorldPosition(at);
    body.current.setNextKinematicTranslation({ x: at.x, y: at.y + height, z: at.z });
  });
  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false}>
      <BallCollider args={[radius]} />
    </RigidBody>
  );
}

export interface CollapseProps {
  /** When it gives way: a function read every frame (a moment of the page, a shot, something reaching it). It falls once. */
  when: () => boolean;
  /** The whole thing before it falls: [wide, tall, deep] in metres, standing on `position`. */
  size?: [number, number, number];
  /** How many blocks it breaks into along each side: [across, up, deep]. 60 blocks in all at most. */
  blocks?: [number, number, number];
  /** The push that brings it down, in metres a second: [x, y, z]. */
  push?: [number, number, number];
  /** How heavy one block is, in kilograms. */
  mass?: number;
  position?: [number, number, number];
  rotation?: [number, number, number];
  /** What a block is made of: a material, such as a Surface. */
  children?: ReactNode;
  name?: string;
}

/**
 * A structure that stands until its moment and then comes down for real: a wall, a pillar, a
 * stack of crates, a barricade, a shop front. It is built of blocks that are held still, and
 * when `when` turns true they are let go and pushed, and fall and tumble by the physics of the
 * World it is in.
 *
 *   <World><Floor />
 *     <Collapse when={() => shot.index >= 4 && shot.t > 0.3} size={[4, 3, 0.4]} blocks={[6, 5, 1]} push={[0, 0, 3]}>
 *       <Surface of="red-brick" metres={2} />
 *     </Collapse>
 *   </World>
 */
export function Collapse({ when, size = [3, 2.4, 0.4], blocks = [5, 4, 1], push = [0, 0, 2], mass = 12, position = [0, 0, 0], rotation, children, name = 'Collapse' }: CollapseProps) {
  const count = [Math.max(1, Math.round(blocks[0])), Math.max(1, Math.round(blocks[1])), Math.max(1, Math.round(blocks[2]))];
  while (count[0] * count[1] * count[2] > 60) count[count[0] >= count[1] ? 0 : 1] -= 1;
  const each: [number, number, number] = [size[0] / count[0], size[1] / count[1], size[2] / count[2]];
  const places = useMemo(() => {
    const out: [number, number, number][] = [];
    for (let y = 0; y < count[1]; y++) for (let x = 0; x < count[0]; x++) for (let z = 0; z < count[2]; z++) {
      // Each course is shifted half a block, as bricks are laid.
      const shift = count[0] > 1 && y % 2 === 1 ? each[0] / 2 : 0;
      out.push([-size[0] / 2 + each[0] / 2 + x * each[0] + shift * (x === count[0] - 1 ? -1 : 1) * 0.5, each[1] / 2 + y * each[1], -size[2] / 2 + each[2] / 2 + z * each[2]]);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count[0], count[1], count[2], size[0], size[1], size[2]]);
  const bodies = useRef<(RapierRigidBody | null)[]>([]);
  const fallen = useRef(false);
  useFrame(() => {
    if (fallen.current || !when()) return;
    fallen.current = true;
    bodies.current.forEach((body, i) => {
      if (!body) return;
      const high = places[i][1] / size[1];
      body.setBodyType(0, true);
      body.setLinvel({ x: push[0] * (0.4 + high), y: push[1], z: push[2] * (0.4 + high) }, true);
      body.setAngvel({ x: (i % 3) - 1, y: ((i * 7) % 5) - 2, z: ((i * 3) % 4) - 1.5 }, true);
    });
  });
  return (
    <group name={name} position={position} rotation={rotation}>
      {places.map((at, i) => (
        <RigidBody key={i} ref={(b) => { bodies.current[i] = b; }} type="fixed" colliders={false} position={at} linearDamping={0.1} angularDamping={0.3}>
          <CuboidCollider args={[each[0] / 2 - 0.004, each[1] / 2 - 0.004, each[2] / 2 - 0.004]} mass={mass} friction={0.9} restitution={0.05} />
          <mesh castShadow receiveShadow>
            <boxGeometry args={[each[0] - 0.012, each[1] - 0.012, each[2]]} />
            {children ?? <meshStandardMaterial color="#8a8a86" roughness={0.9} />}
          </mesh>
        </RigidBody>
      ))}
    </group>
  );
}

export interface WetProps {
  /** How far the wet ground reaches, in units, around its place. */
  size?: [number, number];
  height?: number;
  /** How strongly it mirrors: 0.25 damp asphalt, 0.6 after rain, 1 standing water. */
  strength?: number;
  /** How much of the ground is puddle, 0 to 1, and how large the puddles are. */
  puddles?: number;
  grain?: number;
  /** How sharp the mirror image is: its size against the window's, 0.25 to 1. Lower is faster. */
  sharp?: number;
  position?: [number, number, number];
  name?: string;
}

const WET = {
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uStrength: { value: 0.6 }, uPuddles: { value: 0.5 }, uGrain: { value: 3 } },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uPuddles;
    uniform float uGrain;
    varying vec4 vUv;
    varying vec3 vWorld;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    void main() {
      vec2 p = vWorld.xz;
      float wide = noise(p / uGrain) * 0.65 + noise(p / (uGrain * 0.37)) * 0.35;
      float puddle = smoothstep(1.0 - uPuddles - 0.12, 1.0 - uPuddles + 0.12, wide);
      // Outside a puddle the asphalt's own roughness breaks the picture up.
      vec2 rough = (vec2(noise(p * 9.0), noise(p * 9.0 + 31.0)) - 0.5) * 0.05 * (1.0 - puddle);
      vec4 uv = vUv;
      uv.xy += rough * uv.w;
      vec3 seen = texture2DProj(tDiffuse, uv).rgb;
      vec3 toEye = normalize(cameraPosition - vWorld);
      float glance = pow(1.0 - clamp(toEye.y, 0.0, 1.0), 3.0);
      float amount = uStrength * mix(0.22, 1.0, puddle) * mix(0.35, 1.0, glance);
      gl_FragColor = vec4(seen * amount, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

/**
 * Wet ground that mirrors the scene: lamps, signs and people show in it, sharp in the puddles
 * and broken up on the asphalt between. Lay it just over the ground the scene already has; it
 * adds light and hides nothing. One per scene: the scene is drawn a second time for it.
 *
 *   <Wet size={[60, 40]} strength={0.7} puddles={0.45} />
 */
export function Wet({ size = [40, 40], height = 0.012, strength = 0.6, puddles = 0.5, grain = 3, sharp = 0.5, position = [0, 0, 0], name = 'Wet ground' }: WetProps) {
  const window_ = useThree((s) => s.size);
  const mirror = useMemo(() => {
    const made = new Reflector(new THREE.PlaneGeometry(size[0], size[1]), {
      textureWidth: Math.max(256, Math.round(window_.width * sharp)),
      textureHeight: Math.max(256, Math.round(window_.height * sharp)),
      clipBias: 0.003,
      shader: WET,
    });
    const material = made.material as THREE.ShaderMaterial;
    material.transparent = true;
    material.blending = THREE.AdditiveBlending;
    material.depthWrite = false;
    made.rotation.x = -Math.PI / 2;
    made.name = name;
    return made;
    // The mirror is made once for the window it opens in: a resize keeps its picture, a little softer or sharper.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size[0], size[1], sharp, name]);
  useEffect(() => {
    const u = (mirror.material as THREE.ShaderMaterial).uniforms;
    u.uStrength.value = strength;
    u.uPuddles.value = puddles;
    u.uGrain.value = grain;
  }, [mirror, strength, puddles, grain]);
  useEffect(() => () => mirror.dispose(), [mirror]);
  return <primitive object={mirror} position={[position[0], position[1] + height, position[2]]} />;
}

export interface LampProps {
  position: [number, number, number];
  /** What it is aimed at. */
  target?: [number, number, number];
  color?: string;
  /** How bright, in candela: a street lamp 400 to 1200, a torch 80 to 200. */
  power?: number;
  /** How wide the cone is, in degrees, and how soft its edge, 0 to 1. */
  cone?: number;
  soft?: number;
  reach?: number;
  /** Whether it casts shadows. At most two lights of a scene should: each draws the scene once more. */
  shadow?: boolean;
  name?: string;
}

/** A light with a cone that falls off with distance and can cast shadows: a street lamp, a torch, a headlight. */
export function Lamp({ position, target = [position[0], 0, position[2]], color = '#ffd9a8', power = 800, cone = 50, soft = 0.6, reach = 30, shadow = false, name = 'Lamp' }: LampProps) {
  const light = useRef<THREE.SpotLight>(null);
  useEffect(() => {
    const l = light.current;
    if (!l) return;
    l.target.position.set(target[0], target[1], target[2]);
    l.target.updateMatrixWorld();
  }, [target]);
  return (
    <spotLight ref={light} name={name} position={position} color={color} intensity={power} angle={(cone * Math.PI) / 360} penumbra={soft} distance={reach} decay={2} castShadow={shadow} shadow-mapSize={[1024, 1024]} shadow-bias={-0.0004} />
  );
}
