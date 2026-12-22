import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { calm, damp, ease } from './motion';

/**
 * How far down the page the reader is: 0 at the top, 1 at the bottom. `now` follows the page
 * smoothly; `page` is where the page really is. Read it inside useFrame:
 *
 *   useFrame(() => { ref.current.rotation.y = scroll.now * Math.PI; });
 */
export const scroll = { now: 0, page: 0 };

/** Called by the Stage once a frame. */
export function stepScroll(delta: number): void {
  if (typeof window === 'undefined') return;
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
}

/**
 * Moves the camera through a few views as the page scrolls, along one smooth line, and lets
 * it lean a little toward the mouse. One per Stage. Give it two to six stops, each a
 * composed view: the first is what the page opens on.
 *
 *   <CameraPath stops={[
 *     { at: 0,   position: [0, 0.6, 8],  target: [0, 0.4, 0] },
 *     { at: 0.5, position: [5, 1.4, 4],  target: [0, 0.6, 0] },
 *     { at: 1,   position: [0, 4, 3],    target: [0, 0, 0] },
 *   ]} />
 */
export function CameraPath({ stops, lean = 0.25 }: { stops: Stop[]; lean?: number }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const path = useMemo(() => {
    const sorted = [...stops].sort((a, b) => a.at - b.at);
    const line = (key: 'position' | 'target') => new THREE.CatmullRomCurve3(sorted.map((s) => new THREE.Vector3(...s[key])), false, 'centripetal');
    return { sorted, position: sorted.length > 1 ? line('position') : null, target: sorted.length > 1 ? line('target') : null };
  }, [stops]);
  const at = useRef({ position: new THREE.Vector3(), target: new THREE.Vector3(), aim: new THREE.Vector3(), started: false });

  useFrame(({ pointer }, delta) => {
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
      const part = ease(Math.min(1, Math.max(0, (scroll.now - sorted[i].at) / span)));
      const along = (i + part) / (sorted.length - 1);
      position.getPoint(along, want.position);
      target.getPoint(along, want.target);
    }
    // A tall, narrow window sees less to the sides: step back so the same things stay in view.
    const aspect = size.width / Math.max(1, size.height);
    if (aspect < 1.2) want.position.sub(want.target).multiplyScalar(1 + (1.2 - aspect) * 0.85).add(want.target);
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
  });
  return null;
}
