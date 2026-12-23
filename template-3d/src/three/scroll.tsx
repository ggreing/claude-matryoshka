import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { calm, damp, ease } from './motion';

/**
 * How far down the page the reader is: 0 at the top, 1 at the bottom. `now` follows the page
 * smoothly; `page` is where the page really is. Read it inside useFrame:
 *
 *   useFrame(() => { ref.current.rotation.y = scroll.now * Math.PI; });
 */
export const scroll = { now: 0, page: 0 };

/**
 * The opening: 0 when the scene is first drawn, 1 about two seconds later, eased. For things
 * that arrive (rise into place, grow, light up) when the page opens:
 *
 *   useFrame(() => { ref.current.position.y = -0.4 * (1 - intro.now); });
 */
export const intro = { now: 0, time: 0 };

/** Called by the Stage once a frame. */
export function stepScroll(delta: number): void {
  if (typeof window === 'undefined') return;
  intro.time = Math.min(2.2, intro.time + Math.min(delta, 0.1));
  intro.now = calm() ? 1 : ease(intro.time / 2.2);
  const room = document.documentElement.scrollHeight - window.innerHeight;
  scroll.page = room > 0 ? Math.min(1, Math.max(0, window.scrollY / room)) : 0;
  scroll.now = calm() ? scroll.page : damp(scroll.now, scroll.page, 5, delta);
}

/**
 * How far through one stretch of the page the reader is: 0 before `from`, 1 after `to`, eased
 * in between. For things that appear, turn or open during one chapter:
 *
 *   const open = within(0.25, 0.45);
 */
export function within(from: number, to: number): number {
  return ease(Math.min(1, Math.max(0, (scroll.now - from) / Math.max(0.0001, to - from))));
}

export interface Stop {
  /** Where on the page this view is reached, 0 to 1. */
  at: number;
  /** Where the camera stands. */
  position: [number, number, number];
  /** What it looks at. */
  target: [number, number, number];
  /**
   * The same view for a window that is taller than it is wide (a phone held upright). There the
   * words sit below the subject, not beside it: aim lower, so the subject stands in the upper
   * half. Without it the wide view is used from a little further back.
   */
  tall?: { position: [number, number, number]; target: [number, number, number] };
}

/** A view said by where the camera stands around the subject. The kit works out the rest for the window. */
export interface Look {
  /** Where on the page this view is reached, 0 to 1. */
  at: number;
  /** Which way round the subject the camera stands, in degrees: 0 in front, 90 at its right, -90 at its left, 180 behind. */
  angle: number;
  /** How far above level it looks from, in degrees: 0 level, 90 from straight above. Default 12. */
  lift?: number;
  /** How much of the window's height the subject takes on a wide window, 0 to 1. Default 0.72. Closer: larger. */
  fill?: number;
  /** Which side of a wide window the subject stands on: the side the chapter's words are not. Default 'right'. */
  side?: 'left' | 'right' | 'center';
}

/** The thing the scene is about, as a ball around it: its middle and how far it reaches. */
export interface Subject {
  center: [number, number, number];
  radius: number;
}

/** The subject as the camera needs it: its middle, how far it reaches sideways, and half its height. */
type Size = { center: [number, number, number]; reach: number; half: number };

/**
 * Measures the group of that name: where its meshes are and how far they reach from its
 * upright axis. Turning the group does not change the answer. Null until the group has a mesh.
 */
function measure(scene: THREE.Object3D, name: string): Size | null {
  const root = scene.getObjectByName(name);
  if (!root) return null;
  const axis = root.getWorldPosition(new THREE.Vector3());
  const v = new THREE.Vector3();
  const m = new THREE.Matrix4();
  let low = Infinity, high = -Infinity, reach = 0;
  const take = (pad: number): void => {
    low = Math.min(low, v.y - pad);
    high = Math.max(high, v.y + pad);
    reach = Math.max(reach, Math.hypot(v.x - axis.x, v.z - axis.z) + pad);
  };
  const walk = (o: THREE.Object3D): void => {
    // Not what is hidden, and not the kit's surroundings (a shade on the ground, a pool of light).
    if (!o.visible || o.userData.around) return;
    for (const child of o.children) walk(child);
    const mesh = o as THREE.Mesh;
    const points = mesh.isMesh ? mesh.geometry?.getAttribute('position') : null;
    if (!points) return;
    const many = mesh as unknown as THREE.InstancedMesh;
    if (many.isInstancedMesh) {
      // Drawn many times: the middle of each one, and the size of the shape around it.
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      const shape = mesh.geometry.boundingSphere;
      if (!shape) return;
      for (let i = 0, step = Math.max(1, Math.floor(many.count / 200)); i < many.count; i += step) {
        many.getMatrixAt(i, m);
        m.premultiply(mesh.matrixWorld);
        v.copy(shape.center).applyMatrix4(m);
        take(shape.radius * m.getMaxScaleOnAxis());
      }
      return;
    }
    // Its own points, some of them: a ball or a box around a flat or a long shape says far too much.
    for (let i = 0, step = Math.max(1, Math.floor(points.count / 400)); i < points.count; i += step) {
      v.fromBufferAttribute(points as THREE.BufferAttribute, i).applyMatrix4(mesh.matrixWorld);
      take(0);
    }
  };
  walk(root);
  if (!(high > low) || reach <= 0) return null;
  return { center: [axis.x, (low + high) / 2, axis.z], reach, half: (high - low) / 2 };
}

/** The part of the way between two views that the camera rests at each end. */
const HOLD = 0.16;

type Placed = { at: number; position: [number, number, number]; target: [number, number, number]; fitted: boolean };
const RAD = Math.PI / 180;

/** Where the camera stands and looks for one Look, in a window of this shape. */
function frame(look: Look, subject: Size, fov: number, aspect: number): Placed {
  const tan = Math.tan((fov * RAD) / 2);
  const upright = aspect < 1;
  const fill = Math.min(0.95, Math.max(0.2, look.fill ?? 0.72));
  const side = upright ? 'center' : (look.side ?? 'right');
  // Far enough that the subject takes its share of the height, and of the part of the width
  // the words leave free. Upright: the upper half is the subject's.
  // Beside the words it has a little over half the width; a closer view (a larger fill) takes more.
  const wide = side === 'center' ? 0.8 : 0.56 + Math.max(0, fill - 0.72) * 0.3;
  const a = look.angle * RAD;
  const l = Math.min(89, Math.max(-30, look.lift ?? 12)) * RAD;
  // How wide and how tall it looks from there: seen from above, its footprint adds to its height.
  const across = Math.max(0.01, subject.reach);
  const tall = Math.max(0.01, subject.half * Math.cos(l) + subject.reach * Math.abs(Math.sin(l)));
  const distance = upright ? Math.max(across / (0.88 * aspect * tan), tall / (0.44 * tan)) : Math.max(tall / (fill * tan), across / (wide * aspect * tan));
  const center = new THREE.Vector3(...subject.center);
  const from = new THREE.Vector3(Math.sin(a) * Math.cos(l), Math.sin(l), Math.cos(a) * Math.cos(l));
  const position = center.clone().addScaledVector(from, distance);
  const right = new THREE.Vector3().crossVectors(from, new THREE.Vector3(0, 1, 0)).normalize().negate();
  const up = new THREE.Vector3().crossVectors(from, right).normalize();
  // Moving the camera one way puts the subject the other way in the picture.
  const halfHeight = distance * tan;
  const shift = new THREE.Vector3();
  if (upright) shift.addScaledVector(up, -0.42 * halfHeight);
  else if (side !== 'center') shift.addScaledVector(right, (side === 'right' ? -1 : 1) * 0.4 * halfHeight * aspect);
  position.add(shift);
  center.add(shift);
  return { at: look.at, position: position.toArray(), target: center.toArray(), fitted: true };
}

/**
 * Moves the camera through a few views as the page scrolls, along one smooth line, and lets
 * it lean a little toward the mouse. One per Stage. Give it two to six stops, one for each
 * chapter of the page: the first is what the page opens on.
 *
 * Say each view by where the camera stands around the subject, and the kit frames it for the
 * window: on a wide window the subject fills its share of the height on the side the words
 * are not, on a phone held upright it stands whole in the upper half.
 *
 *   <CameraPath subject="Planetarium" stops={[
 *     { at: 0,   angle: -20, side: 'right' },
 *     { at: 0.5, angle: 55, lift: 24, fill: 0.9, side: 'left' },
 *     { at: 1,   angle: 150, lift: 8, side: 'right' },
 *   ]} />
 *
 * `subject` is the `name` of the group that holds the thing the scene is about: the kit
 * measures it, and measures again as its parts arrive. (A ball can be given instead:
 * `{ center, radius }`.) A stop can also be written out as `position` and `target` (with a
 * `tall` pair for a phone), for a view the angles cannot say.
 *
 * The camera rests on a view while its chapter is read and travels between chapters. When
 * the page opens, it comes in from a little further away.
 */
export function CameraPath({ stops, subject, lean = 0.25 }: { stops: Array<Stop | Look>; subject?: Subject | string; lean?: number }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const upright = size.width < size.height;
  const aspect = size.width / Math.max(1, size.height);
  const fov = (camera as THREE.PerspectiveCamera).fov ?? 35;
  // A subject given by name is measured in the scene, now and then, as its parts arrive.
  const [found, setFound] = useState<Size | null>(null);
  const since = useRef({ wait: 0, same: 0 });
  useFrame(({ scene }, delta) => {
    if (typeof subject !== 'string') return;
    since.current.wait -= delta;
    if (since.current.wait > 0) return;
    // Often while the subject is still being made, seldom once it has kept its size.
    since.current.wait = since.current.same > 6 ? 2 : 0.5;
    const now = measure(scene, subject);
    if (!now) return;
    const far = (a: number, b: number) => Math.abs(a - b) > 0.03 * Math.max(0.5, Math.abs(b));
    if (!found || far(now.reach, found.reach) || far(now.half, found.half) || now.center.some((v, i) => Math.abs(v - found.center[i]) > 0.05)) {
      since.current.same = 0;
      setFound(now);
    } else since.current.same += 1;
  });
  const path = useMemo(() => {
    const given = typeof subject === 'object' ? { center: subject.center, reach: subject.radius, half: subject.radius } : null;
    const ball: Size = given ?? found ?? { center: [0, 1, 0], reach: 2, half: 1.5 };
    const sorted: Placed[] = [...stops]
      .sort((a, b) => a.at - b.at)
      .map((s) => ('angle' in s ? frame(s, ball, fov, aspect) : { at: s.at, position: (upright && s.tall ? s.tall : s).position, target: (upright && s.tall ? s.tall : s).target, fitted: upright && Boolean(s.tall) }));
    const line = (key: 'position' | 'target') => new THREE.CatmullRomCurve3(sorted.map((s) => new THREE.Vector3(...s[key])), false, 'centripetal');
    return { sorted, position: sorted.length > 1 ? line('position') : null, target: sorted.length > 1 ? line('target') : null, fitted: sorted.every((s) => s.fitted), ball: given || found ? ball : null };
  }, [stops, subject, found, upright, aspect, fov]);
  const haze = useRef<{ near: number; far: number } | null>(null);
  const at = useRef({ position: new THREE.Vector3(), target: new THREE.Vector3(), aim: new THREE.Vector3(), middle: new THREE.Vector3(), started: false });

  useFrame(({ pointer, scene }, delta) => {
    const { sorted, position, target } = path;
    if (sorted.length === 0) return;
    const want = at.current;
    if (!position || !target) {
      want.position.set(...sorted[0].position);
      want.target.set(...sorted[0].target);
    } else {
      // Which two stops the reader is between, and how far along.
      let i = 0;
      while (i < sorted.length - 2 && scroll.now > sorted[i + 1].at) i += 1;
      const span = Math.max(0.0001, sorted[i + 1].at - sorted[i].at);
      // It rests on a view for a while on either side of it, and travels in between.
      const part = ease(Math.min(1, Math.max(0, ((scroll.now - sorted[i].at) / span - HOLD) / (1 - 2 * HOLD))));
      const along = (i + part) / (sorted.length - 1);
      position.getPoint(along, want.position);
      target.getPoint(along, want.target);
    }
    // A tall, narrow window sees less to the sides: step back so the same things stay in view.
    // Not where the stops were written for such a window.
    if (aspect < 1.2 && !path.fitted) want.position.sub(want.target).multiplyScalar(1 + (1.2 - aspect) * 0.85).add(want.target);
    // The opening: from a little further away, and in.
    if (intro.now < 1) want.position.sub(want.target).multiplyScalar(1 + (1 - intro.now) * 0.16).add(want.target);
    if (!calm() && lean > 0) {
      want.position.x += pointer.x * lean;
      want.position.y += pointer.y * lean * 0.5;
    }
    if (!want.started) {
      camera.position.copy(want.position);
      want.aim.copy(want.target);
      want.started = true;
    } else {
      const k = calm() ? 1 : 1 - Math.exp(-4 * delta);
      camera.position.lerp(want.position, k);
      want.aim.lerp(want.target, k);
    }
    camera.lookAt(want.aim);
    // A narrow window makes the camera stand further off. The haze is for what lies behind
    // the subject: it begins beyond it, wherever the camera stands.
    const fog = scene.fog as THREE.Fog | null;
    if (fog && fog.isFog && path.ball) {
      haze.current ??= { near: fog.near, far: fog.far };
      const beyond = camera.position.distanceTo(want.middle.set(...path.ball.center)) + path.ball.reach * 1.5;
      fog.near = Math.max(haze.current.near, beyond);
      fog.far = fog.near + (haze.current.far - haze.current.near);
    }
  });
  return null;
}
