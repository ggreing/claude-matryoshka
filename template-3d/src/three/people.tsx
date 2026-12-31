import { createPortal, useFrame, useLoader } from '@react-three/fiber';
import { type ReactNode, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { rand } from './shapes';

/**
 * People. One figure with a skeleton of 65 bones and motion-captured clips comes with the kit
 * (public/models/people.glb: the Universal Animation Library 1 and 2 by Quaternius, CC0). It is
 * 1.83 units tall, stands on y = 0 and faces +z. Every clip plays in place: moving a person
 * across the ground is done by moving the group it is in.
 */
export const CLIPS = {
  Chest_Open: { loop: false, length: 1.37 },
  ClimbUp_1m: { loop: false, length: 0.67 },
  Consume: { loop: false, length: 1.33 },
  Crouch_Fwd_Loop: { loop: true, length: 2.00 },
  Crouch_Idle_Loop: { loop: true, length: 2.93 },
  Dance_Loop: { loop: true, length: 1.00 },
  Death01: { loop: false, length: 2.40 },
  Driving_Loop: { loop: true, length: 1.67 },
  Farm_Harvest: { loop: false, length: 2.50 },
  Farm_PlantSeed: { loop: false, length: 2.77 },
  Farm_Watering: { loop: false, length: 3.80 },
  Fixing_Kneeling: { loop: false, length: 5.20 },
  Hit_Chest: { loop: false, length: 0.33 },
  Hit_Head: { loop: false, length: 0.43 },
  Hit_Knockback: { loop: false, length: 0.83 },
  Idle_FoldArms_Loop: { loop: true, length: 2.50 },
  Idle_Lantern_Loop: { loop: true, length: 2.50 },
  Idle_Loop: { loop: true, length: 2.50 },
  Idle_No_Loop: { loop: true, length: 2.50 },
  Idle_Rail_Call: { loop: false, length: 2.50 },
  Idle_Rail_Loop: { loop: true, length: 2.50 },
  Idle_Shield_Break: { loop: false, length: 1.07 },
  Idle_Shield_Loop: { loop: true, length: 2.50 },
  Idle_TalkingPhone_Loop: { loop: true, length: 2.93 },
  Idle_Talking_Loop: { loop: true, length: 2.93 },
  Idle_Torch_Loop: { loop: true, length: 1.27 },
  Interact: { loop: false, length: 2.00 },
  Jog_Fwd_Loop: { loop: true, length: 0.93 },
  Jump_Land: { loop: false, length: 1.27 },
  Jump_Loop: { loop: true, length: 2.50 },
  Jump_Start: { loop: false, length: 1.33 },
  LayToIdle: { loop: false, length: 1.53 },
  Melee_Hook: { loop: false, length: 0.47 },
  Melee_Hook_Rec: { loop: false, length: 0.60 },
  NinjaJump_Idle_Loop: { loop: true, length: 2.00 },
  NinjaJump_Land: { loop: false, length: 1.27 },
  NinjaJump_Start: { loop: false, length: 0.97 },
  OverhandThrow: { loop: false, length: 1.33 },
  PickUp_Table: { loop: false, length: 0.83 },
  Pistol_Aim_Down: { loop: false, length: 0.17 },
  Pistol_Aim_Neutral: { loop: false, length: 0.17 },
  Pistol_Aim_Up: { loop: false, length: 0.17 },
  Pistol_Idle_Loop: { loop: true, length: 1.67 },
  Pistol_Reload: { loop: false, length: 1.67 },
  Pistol_Shoot: { loop: false, length: 0.63 },
  Punch_Cross: { loop: false, length: 1.00 },
  Punch_Jab: { loop: false, length: 0.87 },
  Push_Loop: { loop: true, length: 2.67 },
  Roll: { loop: false, length: 1.47 },
  Shield_Dash: { loop: false, length: 1.10 },
  Shield_OneShot: { loop: false, length: 0.83 },
  Sitting_Enter: { loop: false, length: 1.30 },
  Sitting_Exit: { loop: false, length: 1.03 },
  Sitting_Idle_Loop: { loop: true, length: 1.67 },
  Sitting_Talking_Loop: { loop: true, length: 2.93 },
  Slide_Exit: { loop: false, length: 0.50 },
  Slide_Loop: { loop: true, length: 2.00 },
  Slide_Start: { loop: false, length: 0.83 },
  Spell_Simple_Enter: { loop: false, length: 0.53 },
  Spell_Simple_Exit: { loop: false, length: 0.43 },
  Spell_Simple_Idle_Loop: { loop: true, length: 2.10 },
  Spell_Simple_Shoot: { loop: false, length: 0.50 },
  Sprint_Loop: { loop: true, length: 0.67 },
  Swim_Fwd_Loop: { loop: true, length: 1.33 },
  Swim_Idle_Loop: { loop: true, length: 3.33 },
  Sword_Attack: { loop: false, length: 1.53 },
  Sword_Block: { loop: false, length: 1.23 },
  Sword_Dash: { loop: false, length: 1.57 },
  Sword_Heavy_Combo: { loop: false, length: 4.33 },
  Sword_Idle: { loop: false, length: 1.67 },
  Sword_Regular_A: { loop: false, length: 0.43 },
  Sword_Regular_A_Rec: { loop: false, length: 0.97 },
  Sword_Regular_B: { loop: false, length: 0.53 },
  Sword_Regular_B_Rec: { loop: false, length: 1.03 },
  Sword_Regular_C: { loop: false, length: 2.00 },
  Sword_Regular_Combo: { loop: false, length: 3.00 },
  TreeChopping_Loop: { loop: true, length: 0.97 },
  Walk_Carry_Loop: { loop: true, length: 2.00 },
  Walk_Formal_Loop: { loop: true, length: 1.33 },
  Walk_Loop: { loop: true, length: 1.33 },
  Yes: { loop: false, length: 2.50 },
  Zombie_Idle_Loop: { loop: true, length: 1.33 },
  Zombie_Scratch: { loop: false, length: 1.80 },
  Zombie_Walk_Fwd_Loop: { loop: true, length: 1.33 },
} as const;

export type Clip = keyof typeof CLIPS;

const FILE = '/models/people.glb';

export interface Outfit {
  top?: string;
  bottom?: string;
  shoes?: string;
  skin?: string;
  hair?: string;
  /** Sleeves to the wrist, or to the elbow. */
  sleeves?: 'long' | 'short';
  /** Stains and wear on the clothes and the skin, 0 to 1: 0 clean, 0.4 a hard night, 0.9 the dead. */
  dirt?: number;
  /** Rain on the person, 0 to 1: darker and shinier. */
  wet?: number;
}

/** Ready outfits to start from: spread them over a crowd, change a colour for a lead. */
export const OUTFITS = {
  survivor: { top: '#39424e', bottom: '#2a3140', shoes: '#1a1a1c', skin: '#c89f84', hair: '#1c1714', dirt: 0.3 },
  office: { top: '#d9dde2', bottom: '#23272e', shoes: '#141416', skin: '#d2a98c', hair: '#15110f', dirt: 0 },
  hoodie: { top: '#6b2f2a', bottom: '#3b4a63', shoes: '#e6e6e6', skin: '#b98a6c', hair: '#2a1d14', dirt: 0.1 },
  worker: { top: '#c9872b', bottom: '#3c3a36', shoes: '#3a2a1c', skin: '#a9795c', hair: '#0f0d0c', dirt: 0.4 },
  nurse: { top: '#3f7f86', bottom: '#2f5f66', shoes: '#e8e8e8', skin: '#d9b299', hair: '#3a2416', sleeves: 'short', dirt: 0.05 },
  dead: { top: '#5d6157', bottom: '#3d3f3a', shoes: '#26221e', skin: '#8f9a86', hair: '#23211c', dirt: 0.9 },
  deadSuit: { top: '#4a4d55', bottom: '#2c2e33', shoes: '#18181a', skin: '#9aa391', hair: '#3b3a36', dirt: 0.8 },
  deadPatient: { top: '#4f6f6c', bottom: '#3a5552', shoes: '#2b2622', skin: '#8f977f', hair: '#57504a', sleeves: 'short', dirt: 0.85 },
} satisfies Record<string, Outfit>;

/** Which part of the outfit each vertex of the figure belongs to, worked out once from the bones that move it. */
function dress(mesh: THREE.SkinnedMesh) {
  const g = mesh.geometry;
  if (g.getAttribute('cloth')) return;
  const index = g.getAttribute('skinIndex');
  const weight = g.getAttribute('skinWeight');
  const position = g.getAttribute('position');
  const bones = mesh.skeleton.bones;
  const head = bones.find((b) => b.name === 'Head');
  const headAt = new THREE.Vector3();
  head?.getWorldPosition(headAt);
  const at = new THREE.Vector3();
  const cloth = new Float32Array(position.count * 4);
  const arm = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    let best = 0;
    for (let k = 1; k < 4; k++) if (weight.getComponent(i, k) > weight.getComponent(i, best)) best = k;
    const bone = bones[index.getComponent(i, best)]?.name ?? '';
    at.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    let part = -1;
    if (/^(spine|clavicle|upperarm)/.test(bone)) part = 0;
    else if (/^lowerarm/.test(bone)) { part = 0; arm[i] = 1; }
    else if (/^(pelvis|thigh|calf)/.test(bone)) part = 1;
    else if (/^(foot|ball)/.test(bone)) part = 2;
    else if (bone === 'Head' && (at.y > headAt.y + 0.115 || (at.z < headAt.z - 0.035 && at.y > headAt.y + 0.03))) part = 3;
    if (part >= 0) cloth[i * 4 + part] = 1;
  }
  g.setAttribute('cloth', new THREE.BufferAttribute(cloth, 4));
  g.setAttribute('forearm', new THREE.BufferAttribute(arm, 1));
}

function clothes(outfit: Outfit) {
  const u = {
    uTop: { value: new THREE.Color(outfit.top ?? '#39424e') },
    uBottom: { value: new THREE.Color(outfit.bottom ?? '#2a3140') },
    uShoes: { value: new THREE.Color(outfit.shoes ?? '#1a1a1c') },
    uSkin: { value: new THREE.Color(outfit.skin ?? '#c89f84') },
    uHair: { value: new THREE.Color(outfit.hair ?? '#1c1714') },
    uShort: { value: outfit.sleeves === 'short' ? 1 : 0 },
    uDirt: { value: outfit.dirt ?? 0 },
    uWet: { value: outfit.wet ?? 0 },
  };
  const made = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  made.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 cloth;\nattribute float forearm;\nvarying vec4 vCloth;\nvarying float vForearm;\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCloth = cloth; vForearm = forearm; vBind = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uTop; uniform vec3 uBottom; uniform vec3 uShoes; uniform vec3 uSkin; uniform vec3 uHair;
        uniform float uShort; uniform float uDirt; uniform float uWet;
        varying vec4 vCloth; varying float vForearm; varying vec3 vBind;
        float kitHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float kitNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(kitHash(i), kitHash(i + vec3(1,0,0)), f.x), mix(kitHash(i + vec3(0,1,0)), kitHash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(kitHash(i + vec3(0,0,1)), kitHash(i + vec3(1,0,1)), f.x), mix(kitHash(i + vec3(0,1,1)), kitHash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        float kitRough = 1.0;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec4 c = vCloth;
          float sleeve = step(0.5, vForearm) * uShort;
          c.x *= 1.0 - sleeve;
          float bare = clamp(1.0 - c.x - c.y - c.z - c.w, 0.0, 1.0);
          vec3 base = uTop * c.x + uBottom * c.y + uShoes * c.z + uHair * c.w + uSkin * bare;
          float weave = kitNoise(vBind * 900.0) * 0.5 + kitNoise(vBind * 260.0) * 0.5;
          float worn = kitNoise(vBind * 9.0) * 0.6 + kitNoise(vBind * 31.0) * 0.4;
          float stain = smoothstep(1.0 - uDirt * 0.75, 1.05 - uDirt * 0.35, worn + (1.0 - vBind.z * 0.0) * 0.0);
          float clothed = c.x + c.y;
          base *= mix(1.0, 0.7 + 0.45 * weave, clothed);
          base = mix(base, base * vec3(0.32, 0.25, 0.2), stain * (0.55 + 0.35 * clothed));
          base *= 1.0 - 0.35 * uWet;
          diffuseColor.rgb = base;
          kitRough = mix(0.5, 0.92, clothed) * (1.0 - 0.3 * c.z) * mix(1.0, 0.85, c.w);
          kitRough = mix(kitRough, kitRough * 0.45, uWet);
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = kitRough;');
  };
  made.customProgramCacheKey = () => 'kit-clothes';
  return made;
}

export interface PersonProps {
  /** The clip to play, or a function that says which one now (read `scroll`, `shot` or the time in it). A change is blended. */
  clip?: Clip | (() => Clip);
  /** How fast the clip runs. 1 is as recorded; a zombie drags at 0.6 to 0.8. */
  speed?: number;
  /** Where in the clip it starts, in seconds: give each person of a group another, or they move as one. */
  offset?: number;
  /** How long one clip blends into the next, in seconds. */
  fade?: number;
  /**
   * What the person wears: the colours of the top, the trousers, the shoes, the skin and the hair.
   * Without it the figure is a bare mannequin in `body` and `joints`: give every person of a story an outfit.
   */
  outfit?: Outfit;
  /** The colour of the bare mannequin's body, and of its joints and seams (when there is no outfit). */
  body?: string;
  joints?: string;
  /** How rough the surface is: 0.35 wet skin or leather, 0.8 cloth. */
  rough?: number;
  /** A thing held in the right hand (a flashlight, a bat): it moves with the hand. Its +y points along the fingers. */
  hand?: ReactNode;
  /** A thing worn on the head (a cap, a helmet, a headlamp). */
  head?: ReactNode;
  name?: string;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  children?: ReactNode;
}

/**
 * One person, playing a clip.
 *
 *   <Person clip={() => (within(0.4, 0.5) > 0.5 ? 'Sprint_Loop' : 'Crouch_Fwd_Loop')} hand={<Torch />} body="#5a6068" />
 */
export function Person({ clip = 'Idle_Loop', speed = 1, offset = 0, fade = 0.35, outfit, body = '#8b8f97', joints = '#2b2e34', rough = 0.6, hand, head, name = 'Person', children, ...place }: PersonProps) {
  const file = useLoader(GLTFLoader, FILE);
  const figure = useMemo(() => {
    const copy = clone(file.scene);
    copy.updateMatrixWorld(true);
    const worn = outfit ? clothes(outfit) : null;
    const skin = new THREE.MeshStandardMaterial({ color: body, roughness: rough, metalness: 0.05 });
    const seams = new THREE.MeshStandardMaterial({ color: joints, roughness: Math.min(1, rough + 0.2), metalness: 0.1 });
    copy.traverse((part) => {
      const mesh = part as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      if (worn) dress(mesh);
      mesh.material = worn ?? ((mesh.material as THREE.Material).name === 'M_Joints' ? seams : skin);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // A skinned mesh is culled by where it stood in its first pose: it would vanish when it walks away.
      mesh.frustumCulled = false;
    });
    return copy;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, body, joints, rough, JSON.stringify(outfit ?? null)]);
  const mixer = useMemo(() => new THREE.AnimationMixer(figure), [figure]);
  const playing = useRef<{ name: Clip; action: THREE.AnimationAction } | null>(null);
  useFrame((_, delta) => {
    const want = typeof clip === 'function' ? clip() : clip;
    if (want !== playing.current?.name) {
      const source = THREE.AnimationClip.findByName(file.animations, want);
      if (source) {
        const next = mixer.clipAction(source);
        const first = playing.current === null;
        next.reset();
        next.setLoop(CLIPS[want].loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
        next.clampWhenFinished = true;
        if (first) next.time = offset % CLIPS[want].length;
        next.fadeIn(first ? 0 : fade).play();
        playing.current?.action.fadeOut(fade);
        playing.current = { name: want, action: next };
      }
    }
    mixer.update(Math.min(delta, 0.1) * speed);
  });
  const handBone = useMemo(() => figure.getObjectByName('hand_r') ?? null, [figure]);
  const headBone = useMemo(() => figure.getObjectByName('Head') ?? null, [figure]);
  return (
    <group name={name} {...place}>
      <primitive object={figure} />
      {hand && handBone ? createPortal(hand, handBone) : null}
      {head && headBone ? createPortal(head, headBone) : null}
      {children}
    </group>
  );
}

export interface CrowdProps {
  /** How many people. Each is a whole skinned figure: keep a crowd to 30 or fewer, or the page falls under 30 frames a second. */
  count?: number;
  /** The patch of ground they are spread over: its width (x) and depth (z), around the group's place. */
  area?: [number, number];
  /** The clips they are dealt, in turn. A crowd of one clip reads as copies: give three or more. */
  clips?: Clip[];
  /** Which way they drift, and how fast, in units a second: [x, z]. One who leaves the patch comes back in at the other side. */
  drift?: [number, number];
  /** The outfits they are dealt, in turn: give three or more. Without them they are bare mannequins in `bodies`. */
  outfits?: Outfit[];
  bodies?: string[];
  joints?: string;
  /** Slowest and fastest clip speed. */
  speed?: [number, number];
  seed?: number;
  name?: string;
  position?: [number, number, number];
  rotation?: [number, number, number];
}

/**
 * Many people over a patch of ground, each with its own clip, pace, colour and place in its clip.
 *
 *   <Crowd count={24} area={[14, 8]} clips={['Zombie_Walk_Fwd_Loop', 'Zombie_Idle_Loop', 'Zombie_Scratch']} drift={[0, 0.45]} />
 */
export function Crowd({ count = 18, area = [10, 6], clips = ['Zombie_Walk_Fwd_Loop', 'Zombie_Idle_Loop', 'Zombie_Scratch'], drift = [0, 0], outfits, bodies = ['#6f7a72', '#7d7468', '#5f6670', '#8a8377'], joints = '#22252a', speed = [0.6, 1], seed = 1, name = 'Crowd', ...place }: CrowdProps) {
  const many = Math.min(40, Math.max(1, Math.round(count)));
  const people = useMemo(
    () =>
      Array.from({ length: many }, (_, i) => {
        const clip = clips[Math.floor(rand(seed + i * 7.1) * clips.length) % clips.length];
        const moving = /Walk|Jog|Sprint|Crouch_Fwd/.test(clip);
        return {
          clip,
          x: (rand(seed + i * 3.3) - 0.5) * area[0],
          z: (rand(seed + i * 5.7) - 0.5) * area[1],
          pace: speed[0] + rand(seed + i * 9.9) * (speed[1] - speed[0]),
          offset: rand(seed + i * 1.3) * 3,
          body: bodies[i % bodies.length],
          outfit: outfits && outfits.length ? outfits[i % outfits.length] : undefined,
          turn: (rand(seed + i * 4.1) - 0.5) * 0.5,
          tall: 0.94 + rand(seed + i * 8.3) * 0.12,
          moving,
        };
      }),
    [many, area, clips, speed, bodies, outfits, seed],
  );
  const refs = useRef<(THREE.Group | null)[]>([]);
  const heading = Math.atan2(drift[0], drift[1]);
  useFrame((_, delta) => {
    const step = Math.min(delta, 0.1);
    people.forEach((p, i) => {
      const g = refs.current[i];
      if (!g || !p.moving) return;
      g.position.x += drift[0] * p.pace * step;
      g.position.z += drift[1] * p.pace * step;
      if (g.position.x > area[0] / 2) g.position.x -= area[0];
      if (g.position.x < -area[0] / 2) g.position.x += area[0];
      if (g.position.z > area[1] / 2) g.position.z -= area[1];
      if (g.position.z < -area[1] / 2) g.position.z += area[1];
    });
  });
  return (
    <group name={name} {...place}>
      {people.map((p, i) => (
        <group key={i} ref={(g) => { refs.current[i] = g; }} position={[p.x, 0, p.z]} rotation={[0, heading + p.turn, 0]}>
          <Person name={`${name} ${i + 1}`} clip={p.clip} speed={p.pace} offset={p.offset} outfit={p.outfit} body={p.body} joints={joints} scale={p.tall} />
        </group>
      ))}
    </group>
  );
}
