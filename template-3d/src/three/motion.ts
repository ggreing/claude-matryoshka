import { type ThreeEvent, useFrame } from '@react-three/fiber';
import { type RefObject, useEffect, useMemo, useRef } from 'react';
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

/**
 * Lets the reader turn a thing by dragging it sideways, with the mouse or a finger. It keeps
 * turning a little after they let go. Put what this returns on the thing:
 *
 *   const turn = useTurn(ref);
 *   return <group ref={ref} {...turn}>...</group>;
 *
 * It works together with useSpin: the slow turn goes on underneath. Dragging up and down still
 * scrolls the page.
 */
export function useTurn(ref: RefObject<Object3D | null>, weight = 1): { onPointerDown: (event: ThreeEvent<PointerEvent>) => void } {
  const at = useRef({ held: false, x: 0, speed: 0 });
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const a = at.current;
      if (!a.held || !ref.current) return;
      const by = ((event.clientX - a.x) / Math.max(320, window.innerWidth)) * Math.PI * 1.6;
      a.x = event.clientX;
      ref.current.rotation.y += by;
      // What it keeps when let go: the pace of the last moves.
      a.speed = a.speed * 0.6 + by * 24;
    };
    const drop = () => {
      at.current.held = false;
      document.body.style.cursor = '';
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', drop);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', drop);
    };
  }, [ref]);
  useFrame((_, delta) => {
    const a = at.current;
    if (a.held || !ref.current || Math.abs(a.speed) < 0.001) return;
    ref.current.rotation.y += a.speed * delta;
    a.speed *= Math.exp((-2.2 * delta) / Math.max(0.2, weight));
  });
  return useMemo(
    () => ({
      onPointerDown: (event: ThreeEvent<PointerEvent>) => {
        at.current.held = true;
        at.current.x = event.clientX;
        at.current.speed = 0;
        document.body.style.cursor = 'grabbing';
      },
    }),
    [],
  );
}
