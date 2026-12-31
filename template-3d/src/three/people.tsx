import { createPortal, useFrame, useLoader } from '@react-three/fiber';
import { type ReactNode, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { rand } from './shapes';

/**
 * People. Six people come with the kit (public/models/people/): each has a face, photographed
 * skin, hair, clothes with their own cloth textures and shoes, a skeleton, and a face that can
 * change expression. They were made with MakeHuman (CC0) and play the motion-captured clips of
 * the Universal Animation Library by Quaternius (CC0). A person is about 1.7 units tall, stands
 * on y = 0 and faces +z. Every clip plays in place: moving a person across the ground is done
 * by moving the group it is in.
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

/** The people of the kit. */
export const PEOPLE = {
  man: 'a young man in a blue sweatshirt and jeans',
  woman: 'a young woman in casual clothes, hair to the chin',
  suit: 'a middle-aged man in a dark suit',
  worker: 'a heavy-set man in work overalls and boots',
  office: 'a middle-aged woman in a trouser suit, hair tied back',
  elder: 'an old man in a casual jacket',
} as const;
export type Who = keyof typeof PEOPLE;

/** What the face shows. It is blended into over a third of a second; the eyes blink by themselves. */
export const MOODS = {
  calm: {},
  afraid: { browInnerUp: 1, eyeWideLeft: 0, eyeWideRight: 0, jawOpen: 0.25, mouthStretchLeft: 0.6, mouthStretchRight: 0.6 },
  shocked: { browInnerUp: 0.8, browOuterUpLeft: 0.8, browOuterUpRight: 0.8, eyeWideLeft: 0, eyeWideRight: 0, jawOpen: 0.6 },
  pain: { browDownLeft: 0.8, browDownRight: 0.8, eyeSquintLeft: 1, eyeSquintRight: 1, noseSneerLeft: 0.8, noseSneerRight: 0.8, jawOpen: 0.3, mouthStretchLeft: 0.8, mouthStretchRight: 0.8 },
  angry: { browDownLeft: 1, browDownRight: 1, eyeSquintLeft: 0.5, eyeSquintRight: 0.5, noseSneerLeft: 0.7, noseSneerRight: 0.7, mouthFrownLeft: 0.7, mouthFrownRight: 0.7 },
  grim: { browDownLeft: 0.5, browDownRight: 0.5, eyeSquintLeft: 0.3, eyeSquintRight: 0.3, mouthFrownLeft: 0.5, mouthFrownRight: 0.5 },
  relieved: { browInnerUp: 0.4, mouthSmileLeft: 0.5, mouthSmileRight: 0.5, eyeSquintLeft: 0.2, eyeSquintRight: 0.2 },
  panting: { jawOpen: 0.45, browInnerUp: 0.5, mouthStretchLeft: 0.3, mouthStretchRight: 0.3 },
  dead: { jawOpen: 0.55, eyeWideLeft: 0, eyeWideRight: 0, mouthFrownLeft: 0.6, mouthFrownRight: 0.6, browDownLeft: 0.3, browDownRight: 0.3 },
} as const;
export type Mood = keyof typeof MOODS;

const file = (who: Who) => `/models/people/${who}.glb`;
// One clock for every person's cloth.
const clock = { value: 0 };

type Kind = 'skin' | 'cloth' | 'other';
interface Look { dead: { value: number }; dirt: { value: number }; wet: { value: number }; wind: { value: number }; tint: { value: THREE.Color } }

function finish(source: THREE.Material, kind: Kind, look: Look) {
  const made = source.clone() as THREE.MeshStandardMaterial;
  made.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uDead: look.dead, uDirt: look.dirt, uWet: look.wet, uWind: look.wind, uTint: look.tint, uTime: clock });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;\nuniform float uTime;\nvarying vec3 vBind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vBind = position;
        ${kind === 'cloth' ? 'transformed += normal * (sin(uTime * 6.0 + position.y * 18.0 + position.x * 9.0) * 0.5 + sin(uTime * 9.7 + position.z * 23.0) * 0.5) * 0.007 * uWind;' : ''}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uDead; uniform float uDirt; uniform float uWet; uniform vec3 uTint;
        varying vec3 vBind;
        float kitHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float kitNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(kitHash(i), kitHash(i + vec3(1,0,0)), f.x), mix(kitHash(i + vec3(0,1,0)), kitHash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(kitHash(i + vec3(0,0,1)), kitHash(i + vec3(1,0,1)), f.x), mix(kitHash(i + vec3(0,1,1)), kitHash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          float worn = kitNoise(vBind * 11.0) * 0.6 + kitNoise(vBind * 37.0) * 0.4;
          float stain = smoothstep(1.0 - uDirt * 0.7, 1.08 - uDirt * 0.4, worn);
          ${kind === 'skin' ? `
          float grey = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey) * vec3(0.66, 0.74, 0.62), uDead * 0.85);
          float veins = smoothstep(0.52, 0.5, abs(kitNoise(vBind * 26.0) - 0.5) * 2.0 + 0.42) * uDead;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.12, 0.2), veins * 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.05, 0.04), stain * 0.7);` : ''}
          ${kind === 'cloth' ? `
          diffuseColor.rgb *= uTint;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.3, 0.22, 0.18), stain * 0.85);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))) * 0.8, uDead * 0.35);` : ''}
          diffuseColor.rgb *= 1.0 - 0.3 * uWet;
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= mix(1.0, 0.45, uWet);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        ${kind === 'cloth' ? `{
          // The creases of cloth, which the model does not carry.
          float crease = kitNoise(vBind * vec3(38.0, 11.0, 38.0)) * 0.6 + kitNoise(vBind * vec3(13.0, 31.0, 13.0) + 4.0) * 0.4;
          float high = (crease - 0.5) * 0.006;
          vec3 kdx = dFdx(vViewPosition), kdy = dFdy(vViewPosition);
          float khx = dFdx(high), khy = dFdy(high);
          vec3 kr1 = cross(kdy, normal), kr2 = cross(normal, kdx);
          float kdet = dot(kdx, kr1);
          if (abs(kdet) > 1e-12) normal = normalize(abs(kdet) * normal - sign(kdet) * (khx * kr1 + khy * kr2));
        }` : ''}`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          float edge = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
          ${kind === 'skin' ? `
          // Light that goes into skin and comes out red at the edges and in the half shade.
          reflectedLight.directDiffuse *= mix(vec3(1.0), vec3(1.1, 0.95, 0.9), 1.0 - uDead);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.9, 0.3, 0.2) * edge * 0.45 * (1.0 - uDead);` : ''}
          ${kind === 'cloth' ? 'reflectedLight.indirectDiffuse += diffuseColor.rgb * edge * 0.3;' : ''}
        }`,
      );
  };
  made.customProgramCacheKey = () => `kit-person-4-${kind}`;
  if (kind === 'skin') made.roughness = Math.min(made.roughness, 0.5);
  return made;
}

// One audio context for every breath. A browser lets it sound only after the visitor did something.
let heard: AudioContext | null = null;
let hiss: AudioBuffer | null = null;
function ears(): AudioContext | null {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return null;
  if (!heard) {
    heard = new AudioContext();
    hiss = heard.createBuffer(1, heard.sampleRate * 2, heard.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const wake = () => void heard?.resume();
    for (const on of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(on, wake, { passive: true });
  }
  return heard;
}

/** A breath: air through the mouth, in (higher) and out (lower), as loud as it is told. The dead rasp. */
class Voice {
  private gain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  constructor() {
    const ctx = ears();
    if (!ctx || !hiss) return;
    this.source = ctx.createBufferSource();
    this.source.buffer = hiss;
    this.source.loop = true;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'bandpass';
    this.filter.Q.value = 1.1;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.source.connect(this.filter).connect(this.gain).connect(ctx.destination);
    this.source.start();
  }
  /** `wave` runs from -1 to 1 with the chest: rising is the breath in. */
  set(loud: number, wave: number, rasp: boolean) {
    if (!this.gain || !this.filter || !heard) return;
    const t = heard.currentTime;
    this.gain.gain.setTargetAtTime(loud * 0.16 * Math.pow(Math.abs(wave), 1.5), t, 0.04);
    this.filter.frequency.setTargetAtTime(rasp ? 260 : wave > 0 ? 1500 : 800, t, 0.08);
  }
  stop() {
    this.source?.stop();
    this.gain?.disconnect();
  }
}

// The clips were recorded on the first person's skeleton. Every person has the same bones, but each
// body's bones rest at their own angles and lengths, so a clip played as it is folds another body's
// neck and fingers. Each clip is fitted to a person once: every turn is kept as a turn away from
// rest, and the hips rise and fall in proportion to how tall the person stands.
const fits = new Map<Who, THREE.AnimationClip[]>();
interface Loaded { scene: THREE.Object3D; animations: THREE.AnimationClip[] }
function fitted(who: Who, motion: Loaded, model: Loaded): THREE.AnimationClip[] {
  if (who === 'man') return motion.animations;
  const had = fits.get(who);
  if (had) return had;
  const q = new THREE.Quaternion();
  // How high the hips stand tells how big the person's steps and rises are beside the first person's.
  const hipsFrom = motion.scene.getObjectByName('Root')?.position.y ?? 1;
  const hipsTo = model.scene.getObjectByName('Root')?.position.y ?? hipsFrom;
  const high = hipsFrom > 0 ? hipsTo / hipsFrom : 1;
  const made = motion.animations.map((clip) => {
    const tracks = clip.tracks.map((track) => {
      const dot = track.name.lastIndexOf('.');
      const from = motion.scene.getObjectByName(track.name.slice(0, dot));
      const to = model.scene.getObjectByName(track.name.slice(0, dot));
      const next = track.clone();
      if (!from || !to) return next;
      const values = next.values;
      if (track.name.endsWith('.quaternion')) {
        const turn = from.quaternion.clone().invert().multiply(to.quaternion);
        for (let i = 0; i < values.length; i += 4) {
          q.fromArray(values, i).multiply(turn).toArray(values, i);
        }
      } else if (track.name.endsWith('.position')) {
        const tall = high;
        for (let i = 0; i < values.length; i += 3) {
          values[i] = to.position.x + (values[i] - from.position.x) * tall;
          values[i + 1] = to.position.y + (values[i + 1] - from.position.y) * tall;
          values[i + 2] = to.position.z + (values[i + 2] - from.position.z) * tall;
        }
      }
      return next;
    });
    return new THREE.AnimationClip(clip.name, clip.duration, tracks);
  });
  fits.set(who, made);
  return made;
}

export interface PersonProps {
  /** Which of the kit's people. */
  who?: Who;
  /** The clip to play, or a function that says which one now (read `scroll`, `shot` or the time in it). A change is blended. */
  clip?: Clip | (() => Clip);
  /** What the face shows, or a function that says it now: the face follows what happens to the person. */
  mood?: Mood | (() => Mood);
  /** How fast the clip runs. 1 is as recorded; the dead drag at 0.6 to 0.8. */
  speed?: number;
  /** Where in the clip it starts, in seconds: give each person of a group another, or they move as one. */
  offset?: number;
  /** How long one clip blends into the next, in seconds. */
  fade?: number;
  /** How hard the person breathes, 0 to 1, or a function: 0.15 at rest, 0.5 after a run, 1 in terror. The chest and shoulders move with it. */
  breath?: number | (() => number);
  /** A colour laid over the clothes: '#ffffff' leaves them as they are; a crowd of the same person is told apart by it. */
  tint?: string;
  /** One of the dead, 0 to 1: grey skin with dark veins, drained clothes. */
  dead?: number;
  /** Blood and grime on skin and clothes, 0 to 1. */
  dirt?: number;
  /** Rain on the person, 0 to 1: darker and shinier. */
  wet?: number;
  /** Wind in the clothes, 0 to 1: the cloth ripples. */
  wind?: number;
  /** The person moves forward by its own steps, on the way it faces: the feet that stand do not slide. For someone who walks or runs across the set. */
  walk?: boolean;
  /** Told every frame how far the feet carried the person forward, in metres: move the person by it yourself (along a path, round a corner). */
  stride?: (metres: number) => void;
  /** The breath is heard, 0 to 1: a quiet sound that follows `breath`. It starts with the visitor's first click, key or scroll, as browsers require. */
  sound?: number;
  /** A thing held in the right hand (a flashlight, a bat): it moves with the hand. */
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
 * One person: who it is, what it does, what its face shows.
 *
 *   <Person who="man" wet={0.6}
 *     clip={() => (shot.index < 2 ? 'Crouch_Fwd_Loop' : 'Sprint_Loop')}
 *     mood={() => (shot.index < 2 ? 'grim' : 'afraid')}
 *     breath={() => (shot.index < 2 ? 0.3 : 0.9)} />
 */
export function Person({ who = 'man', clip = 'Idle_Loop', mood = 'calm', speed = 1, offset = 0, fade = 0.35, breath = 0.15, tint = '#ffffff', dead = 0, dirt = 0, wet = 0, wind = 0, walk = false, stride, sound = 0, hand, head, name = 'Person', children, ...place }: PersonProps) {
  // The clips are in the first person's file and fit every person: their skeletons have the same bones.
  const motion = useLoader(GLTFLoader, file('man'));
  const model = useLoader(GLTFLoader, file(who));
  const look = useMemo<Look>(() => ({ dead: { value: 0 }, dirt: { value: 0 }, wet: { value: 0 }, wind: { value: 0 }, tint: { value: new THREE.Color('#ffffff') } }), []);
  const clips = useMemo(() => fitted(who, motion, model), [who, motion, model]);
  const figure = useMemo(() => {
    const copy = clone(model.scene);
    const made: THREE.Material[] = [];
    copy.traverse((part) => {
      const mesh = part as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const source = mesh.material as THREE.Material;
      const kind: Kind = /body/i.test(source.name) ? 'skin' : /eye|brow|lash|teeth|tongue|hair|short|long|bob|afro|braid|ponytail/i.test(source.name) ? 'other' : 'cloth';
      mesh.material = finish(source, kind, look);
      made.push(mesh.material as THREE.Material);
      mesh.castShadow = !/brow|lash/i.test(source.name);
      mesh.receiveShadow = true;
      // A skinned mesh is culled by where it stood in its first pose: it would vanish when it walks away.
      mesh.frustumCulled = false;
    });
    copy.userData.made = made;
    return copy;
  }, [model, look]);
  useEffect(() => () => (figure.userData.made as THREE.Material[]).forEach((m) => m.dispose()), [figure]);
  useEffect(() => {
    look.dead.value = dead;
    look.dirt.value = dirt;
    look.wet.value = wet;
    look.wind.value = wind;
    look.tint.value.set(tint);
  }, [look, dead, dirt, wet, wind, tint]);
  const mixer = useMemo(() => new THREE.AnimationMixer(figure), [figure]);
  const face = useMemo(() => {
    let found: THREE.SkinnedMesh | null = null;
    figure.traverse((part) => {
      const mesh = part as THREE.SkinnedMesh;
      if (mesh.isSkinnedMesh && mesh.morphTargetDictionary && mesh.morphTargetInfluences) found = mesh;
    });
    return found as THREE.SkinnedMesh | null;
  }, [figure]);
  const chest = useMemo(() => figure.getObjectByName('spine_03') ?? null, [figure]);
  const playing = useRef<{ name: Clip; action: THREE.AnimationAction } | null>(null);
  const life = useRef({ time: offset * 7.3, blink: 2 + rand(offset * 31.7 + 1) * 3, phase: 0 });
  useFrame((_, delta) => {
    const step = Math.min(delta, 0.1);
    const want = typeof clip === 'function' ? clip() : clip;
    if (want !== playing.current?.name) {
      const source = THREE.AnimationClip.findByName(clips, want);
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
    mixer.update(step * speed);
    // The standing foot does not slide: the person goes forward by as much as that foot went back.
    if ((walk || stride) && feet.length === 2 && outer.current && /Walk|Jog|Sprint|Run|Fwd|Crawl|Chase/.test(playing.current?.name ?? '')) {
      figure.updateWorldMatrix(true, true);
      const at = feet.map((foot) => outer.current!.worldToLocal(foot.getWorldPosition(new THREE.Vector3())));
      const down = at[0].y <= at[1].y ? 0 : 1;
      const was = planted.current;
      if (was && was.foot === down) {
        const metres = Math.min(0.25, Math.max(0, was.z - at[down].z)) * (outer.current.scale.z || 1);
        if (metres > 0) {
          if (walk) outer.current.translateZ(metres);
          stride?.(metres);
        }
      }
      // After the person moved, the same foot is read again from where the body now is.
      planted.current = { foot: down, z: at[down].z };
    } else planted.current = null;
    const now = life.current;
    now.time += step;
    // Breath: the chest fills and empties, faster and deeper the harder the person breathes.
    const hard = Math.min(1, Math.max(0, typeof breath === 'function' ? breath() : breath));
    now.phase += step * (1.4 + hard * 7.5);
    voice.current?.set(Math.max(0, Math.min(1, sound)) * (0.25 + hard * 0.75), Math.sin(now.phase), feelingDead.current);
    if (chest) {
      const fill = (Math.sin(now.phase) * 0.5 + 0.5) * (0.012 + hard * 0.05);
      chest.scale.set(1 + fill * 0.6, 1 + fill * 0.25, 1 + fill);
    }
    // The face: the mood, and a blink every few seconds (the dead do not blink).
    if (face?.morphTargetDictionary && face.morphTargetInfluences) {
      const feeling = typeof mood === 'function' ? mood() : mood;
      feelingDead.current = feeling === 'dead';
      const shape = MOODS[feeling] as Record<string, number>;
      now.blink -= step;
      if (now.blink < -0.14) now.blink = 1.8 + rand(now.time) * 4;
      const shut = feeling === 'dead' || now.blink > 0 ? 0 : 1;
      const ease = 1 - Math.exp(-step * 9);
      for (const key in face.morphTargetDictionary) {
        const i = face.morphTargetDictionary[key];
        let to = shape[key] ?? 0;
        if (key === 'jawOpen') to += (Math.sin(now.phase) * 0.5 + 0.5) * hard * 0.25;
        if (key === 'eyeBlinkLeft' || key === 'eyeBlinkRight') {
          face.morphTargetInfluences[i] = shut;
          continue;
        }
        face.morphTargetInfluences[i] += (Math.min(1, to) - face.morphTargetInfluences[i]) * ease;
      }
    }
  });
  const feet = useMemo(() => ['foot_l', 'foot_r'].map((n) => figure.getObjectByName(n)).filter((x): x is THREE.Object3D => Boolean(x)), [figure]);
  const outer = useRef<THREE.Group>(null);
  const planted = useRef<{ foot: number; z: number } | null>(null);
  const feelingDead = useRef(false);
  const voice = useRef<Voice | null>(null);
  useEffect(() => {
    if (sound <= 0) return;
    const made = new Voice();
    voice.current = made;
    return () => { made.stop(); voice.current = null; };
  }, [sound > 0]);
  const handBone = useMemo(() => figure.getObjectByName('hand_r') ?? null, [figure]);
  const headBone = useMemo(() => figure.getObjectByName('head') ?? null, [figure]);
  return (
    <group ref={outer} name={name} {...place}>
      <primitive object={figure} />
      {hand && handBone ? createPortal(hand, handBone) : null}
      {head && headBone ? createPortal(head, headBone) : null}
      {children}
    </group>
  );
}

/** Keeps the cloth of every person moving: the Stage holds one. */
export function PeopleClock() {
  useFrame((_, delta) => {
    clock.value += Math.min(delta, 0.1);
  });
  return null;
}

export interface CrowdProps {
  /** How many people. Each is a whole person of eight meshes: keep a scene to 20 or fewer, or the page falls under 30 frames a second. */
  count?: number;
  /** The patch of ground they are spread over: its width (x) and depth (z), around the group's place. */
  area?: [number, number];
  /** Who they are, dealt in turn: all six unless told. */
  who?: Who[];
  /** The clips they are dealt, in turn. A crowd of one clip reads as copies: give three or more. */
  clips?: Clip[];
  /** What their faces show, dealt in turn. */
  moods?: Mood[];
  /** Which way the ones who walk go: [x, z]. Their own steps carry them, so no foot slides; how fast is the clip's and `speed`'s doing. One who leaves the patch comes back in at the other side. */
  drift?: [number, number];
  /** The dead, 0 to 1, with blood and grime, rain and wind as for a Person. */
  dead?: number;
  dirt?: number;
  wet?: number;
  wind?: number;
  /** Colours laid over their clothes, dealt in turn, so that two of the same person differ. */
  tints?: string[];
  /** Slowest and fastest clip speed. */
  speed?: [number, number];
  seed?: number;
  name?: string;
  position?: [number, number, number];
  rotation?: [number, number, number];
}

/**
 * Many people over a patch of ground, each its own person, clip, pace, face and place in its clip.
 *
 *   <Crowd count={16} area={[14, 8]} dead={0.9} dirt={0.6} clips={['Zombie_Walk_Fwd_Loop', 'Zombie_Idle_Loop', 'Zombie_Scratch']} moods={['dead', 'angry']} drift={[0, 0.45]} />
 */
export function Crowd({ count = 12, area = [10, 6], who = ['man', 'woman', 'suit', 'worker', 'office', 'elder'], clips = ['Walk_Loop', 'Idle_Loop', 'Idle_Talking_Loop'], moods = ['calm'], drift = [0, 0], dead = 0, dirt = 0, wet = 0, wind = 0, tints = ['#ffffff', '#c9b8a8', '#a8b4c4', '#d4c4b0', '#b4a4a4'], speed = [0.7, 1], seed = 1, name = 'Crowd', ...place }: CrowdProps) {
  const many = Math.min(24, Math.max(1, Math.round(count)));
  const people = useMemo(
    () =>
      Array.from({ length: many }, (_, i) => {
        const clip = clips[Math.floor(rand(seed + i * 7.1) * clips.length) % clips.length];
        return {
          clip,
          who: who[i % who.length],
          mood: moods[i % moods.length],
          tint: tints[Math.floor(rand(seed + i * 2.9) * tints.length) % tints.length],
          x: (rand(seed + i * 3.3) - 0.5) * area[0],
          z: (rand(seed + i * 5.7) - 0.5) * area[1],
          pace: speed[0] + rand(seed + i * 9.9) * (speed[1] - speed[0]),
          offset: rand(seed + i * 1.3) * 3,
          turn: (rand(seed + i * 4.1) - 0.5) * 0.5,
          tall: 0.96 + rand(seed + i * 8.3) * 0.08,
          grime: dirt * (0.6 + rand(seed + i * 6.1) * 0.4),
          moving: /Walk|Jog|Sprint|Crouch_Fwd/.test(clip),
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [many, area[0], area[1], clips.join(), who.join(), moods.join(), tints.join(), speed[0], speed[1], dirt, seed],
  );
  const refs = useRef<(THREE.Group | null)[]>([]);
  const heading = Math.atan2(drift[0], drift[1]);
  useFrame((_, delta) => {
    const step = Math.min(delta, 0.1);
    void step;
    people.forEach((p, i) => {
      const g = refs.current[i];
      if (!g || !p.moving) return;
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
          <Person name={`${name} ${i + 1}`} who={p.who} clip={p.clip} mood={p.mood} speed={p.pace} offset={p.offset} tint={p.tint} dead={dead} dirt={p.grime} wet={wet} wind={wind} breath={dead > 0.5 ? 0 : 0.2} scale={p.tall}
            stride={p.moving && (drift[0] !== 0 || drift[1] !== 0) ? (metres) => { const g = refs.current[i]; if (g) { g.position.x += Math.sin(heading) * metres; g.position.z += Math.cos(heading) * metres; } } : undefined} />
        </group>
      ))}
    </group>
  );
}
