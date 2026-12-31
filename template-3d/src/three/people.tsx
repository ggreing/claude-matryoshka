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

export interface PersonProps {
  /** The clip to play, or a function that says which one now (read `scroll`, `shot` or the time in it). A change is blended. */
  clip?: Clip | (() => Clip);
  /** How fast the clip runs. 1 is as recorded; a zombie drags at 0.6 to 0.8. */
  speed?: number;
  /** Where in the clip it starts, in seconds: give each person of a group another, or they move as one. */
  offset?: number;
  /** How long one clip blends into the next, in seconds. */
  fade?: number;
  /** The colour of the body, and of the joints and seams. */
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
export function Person({ clip = 'Idle_Loop', speed = 1, offset = 0, fade = 0.35, body = '#8b8f97', joints = '#2b2e34', rough = 0.6, hand, head, name = 'Person', children, ...place }: PersonProps) {
  const file = useLoader(GLTFLoader, FILE);
  const figure = useMemo(() => {
    const copy = clone(file.scene);
    const skin = new THREE.MeshStandardMaterial({ color: body, roughness: rough, metalness: 0.05 });
    const seams = new THREE.MeshStandardMaterial({ color: joints, roughness: Math.min(1, rough + 0.2), metalness: 0.1 });
    copy.traverse((part) => {
      const mesh = part as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      mesh.material = (mesh.material as THREE.Material).name === 'M_Joints' ? seams : skin;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // A skinned mesh is culled by where it stood in its first pose: it would vanish when it walks away.
      mesh.frustumCulled = false;
    });
    return copy;
  }, [file, body, joints, rough]);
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
  /** The colours they are dealt. */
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
export function Crowd({ count = 18, area = [10, 6], clips = ['Zombie_Walk_Fwd_Loop', 'Zombie_Idle_Loop', 'Zombie_Scratch'], drift = [0, 0], bodies = ['#6f7a72', '#7d7468', '#5f6670', '#8a8377'], joints = '#22252a', speed = [0.6, 1], seed = 1, name = 'Crowd', ...place }: CrowdProps) {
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
          turn: (rand(seed + i * 4.1) - 0.5) * 0.5,
          tall: 0.94 + rand(seed + i * 8.3) * 0.12,
          moving,
        };
      }),
    [many, area, clips, speed, bodies, seed],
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
          <Person name={`${name} ${i + 1}`} clip={p.clip} speed={p.pace} offset={p.offset} body={p.body} joints={joints} scale={p.tall} />
        </group>
      ))}
    </group>
  );
}
