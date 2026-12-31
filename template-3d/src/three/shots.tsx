import { useFrame, useThree } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { ease } from './motion';
import { scroll } from './scroll';

type Vec = [number, number, number];

/** One camera set-up, held for a stretch of the page. The next one is cut to, not glided to. */
export interface Shot {
  /** The stretch of the page it is held for, 0 to 1. Shots follow one another without gaps. */
  from: number;
  to: number;
  /** Where the camera stands and what it looks at when the shot begins. */
  position: Vec;
  target: Vec;
  /** Where it has moved to when the shot ends: a dolly, a crane, a pan. Without it the camera is locked off. */
  move?: { position?: Vec; target?: Vec };
  /** The lens for this shot, in degrees: 20 a long lens that flattens, 35 normal, 60 wide and close. */
  lens?: number;
  /** A hand-held camera: how much it sways, 0 to 1. 0 is a tripod. */
  shake?: number;
  /** Tilted horizon, in degrees. */
  roll?: number;
  /** The same shot for a window taller than it is wide. Without it the lens is opened up to keep the sides in view. */
  tall?: { position: Vec; target: Vec; move?: { position?: Vec; target?: Vec } };
  name?: string;
}

/** Which shot is on now, and how far through it the page is (0 to 1): for things that act on a cut. */
export const shot = { index: 0, t: 0, name: '' };

const a = new THREE.Vector3();
const b = new THREE.Vector3();
const lerp = (from: Vec, to: Vec | undefined, t: number, out: THREE.Vector3) => out.set(from[0] + ((to?.[0] ?? from[0]) - from[0]) * t, from[1] + ((to?.[1] ?? from[1]) - from[1]) * t, from[2] + ((to?.[2] ?? from[2]) - from[2]) * t);

/**
 * Several cameras, cut between as the page scrolls: each shot has its own place, lens and move.
 * Use it in place of CameraPath when the scene is filmed, not toured.
 *
 *   <Shots shots={[
 *     { from: 0, to: 0.2, position: [0, 40, 60], target: [0, 20, 0], move: { position: [0, 30, 40] }, lens: 24 },
 *     { from: 0.2, to: 0.4, position: [3, 1.5, 6], target: [0, 1.4, 0], lens: 50, shake: 0.4 },
 *   ]} />
 */
export function Shots({ shots }: { shots: Shot[] }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const time = useRef(0);
  useFrame((_, delta) => {
    if (shots.length === 0) return;
    time.current += Math.min(delta, 0.1);
    // The page as it really is, not eased: a cut happens on a frame.
    const at = scroll.page;
    let index = shots.findIndex((s) => at >= s.from && at < s.to);
    if (index < 0) index = at >= shots[shots.length - 1].to ? shots.length - 1 : 0;
    const s = shots[index];
    const t = Math.min(1, Math.max(0, (scroll.now - s.from) / Math.max(0.0001, s.to - s.from)));
    shot.index = index;
    shot.t = t;
    shot.name = s.name ?? '';
    const upright = size.height > size.width;
    const view = upright && s.tall ? s.tall : s;
    const k = ease(t);
    lerp(view.position, view.move?.position, k, a);
    lerp(view.target, view.move?.target, k, b);
    const sway = (s.shake ?? 0) * 0.06;
    if (sway > 0) {
      const n = time.current;
      a.x += Math.sin(n * 1.7) * sway + Math.sin(n * 4.3) * sway * 0.35;
      a.y += Math.sin(n * 2.3 + 1) * sway * 0.8 + Math.sin(n * 5.1) * sway * 0.3;
      b.x += Math.sin(n * 1.1 + 2) * sway * 1.4;
      b.y += Math.sin(n * 1.9 + 4) * sway * 1.1;
    }
    camera.position.copy(a);
    camera.up.set(0, 1, 0);
    camera.lookAt(b);
    if (s.roll) camera.rotateZ((s.roll * Math.PI) / 180);
    const lens = (s.lens ?? 35) * (upright && !s.tall ? Math.min(1.9, size.height / size.width) : 1);
    if (Math.abs(camera.fov - lens) > 0.01) {
      camera.fov = Math.min(100, lens);
      camera.updateProjectionMatrix();
    }
  }, -50);
  return null;
}
