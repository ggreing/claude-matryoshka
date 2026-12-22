import { useFrame } from '@react-three/fiber';
import type { RefObject } from 'react';
import type { Object3D } from 'three';

/** True when the reader asked their system for less motion: things then hold still, and only the scroll moves the view. */
export function calm(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Moves `from` toward `to` a little each frame, the same at any frame rate. `speed` 3 is slow, 8 is quick. */
export function damp(from: number, to: number, speed: number, delta: number): number {
  return from + (to - from) * (1 - Math.exp(-speed * delta));
}

/** Slow at both ends, 0 to 1. */
export function ease(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Turns a thing slowly around its upright axis. `speed` in turns per minute. */
export function useSpin(ref: RefObject<Object3D | null>, speed = 1): void {
  useFrame((_, delta) => {
    if (ref.current && !calm()) ref.current.rotation.y += (delta * speed * Math.PI * 2) / 60;
  });
}

/** Lets a thing hang in the air: a slow rise and fall, and a slight tilt. `reach` in scene units. */
export function useFloat(ref: RefObject<Object3D | null>, reach = 0.12, seed = 0): void {
  useFrame(({ clock }) => {
    const o = ref.current;
    if (!o || calm()) return;
    const t = clock.elapsedTime * 0.6 + seed * 7.3;
    o.position.y += (Math.sin(t) * reach - (o.userData.floated ?? 0)) as number;
    o.userData.floated = Math.sin(t) * reach;
    o.rotation.z = Math.sin(t * 0.7) * 0.04;
  });
}
