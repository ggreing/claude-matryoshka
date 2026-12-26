/**
 * What drawn things move by. All of it is plain arithmetic on a number between 0 and 1, so a
 * movement is the same whichever way the reader scrolls and however fast.
 */

/** Slow at both ends, 0 to 1. */
export function ease(t: number): number {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return k * k * k * (k * (k * 6 - 15) + 10);
}

/** Quick away and slow to arrive: for a thing that comes to rest. */
export function settle(t: number): number {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return 1 - (1 - k) ** 3;
}

/**
 * Past the mark and back, 0 to 1: for a thing that pops into place. `over` is how far past
 * (0.1 goes to 1.1 before it settles; 0 does not go past at all).
 */
export function overshoot(t: number, over = 0.12): number {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  // The pull that gives that much: fitted to 4s^3 / 27(s + 1)^2 between 0.04 and 0.25.
  const s = over <= 0 ? 0 : 0.567 + 12.58 * over - 12.32 * over * over;
  const u = k - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
}

/** One part of a movement: 0 before `from`, 1 after `to`, straight in between. */
export function part(t: number, from: number, to: number): number {
  const k = (t - from) / Math.max(0.0001, to - from);
  return k < 0 ? 0 : k > 1 ? 1 : k;
}

/** From `a` to `b`. */
export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * A row of hops: how high off the ground (0 to 1) at this point of the way. `along` counts
 * the hops (2.5 is the top of the third), so a thing that travels hops by its own distance:
 *
 *   const up = hop(here.x / 140) * 36;   // one hop every 140 units, 36 high
 */
export function hop(along: number): number {
  const k = along - Math.floor(along);
  return 4 * k * (1 - k);
}

/**
 * How much a soft thing is squeezed at this point of a hop: below 1 as it lands and takes
 * off, above 1 in the air. Use it for the height and its inverse for the width.
 */
export function squash(along: number, by = 0.12): number {
  const k = along - Math.floor(along);
  return 1 + by * (Math.sin(k * Math.PI) * 1.6 - 0.8);
}

/** A number that is always the same for the same seed, 0 to 1. Use it in place of Math.random(). */
export function rand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** A slow, uneven sway between -1 and 1: for things that drift (a cloud, a leaf, a hand that waits). */
export function sway(t: number, seed = 0): number {
  return (Math.sin(t * 1.7 + seed * 5.1) + Math.sin(t * 0.9 + seed * 2.3) * 0.6 + Math.sin(t * 2.9 + seed * 9.7) * 0.25) / 1.85;
}

export interface Pose {
  /** To the right, in the world's units. */
  x?: number;
  /** Down, in the world's units (up is negative, as everywhere in the drawing). */
  y?: number;
  /** Clockwise, in degrees. */
  rotate?: number;
  /** 1 is its drawn size. */
  scale?: number;
  /** The same for the width alone and the height alone: a squeeze. */
  scaleX?: number;
  scaleY?: number;
  /** 0 is not there, 1 is fully there. */
  opacity?: number;
  /**
   * The point it turns and grows about. 'foot' (the middle of its lower edge, the default),
   * 'center' or 'top' of its own box; or a point of the drawing, [x, y], in the same numbers
   * the thing is drawn with: a shoulder, a hinge, an axle. Give a point to whatever has parts
   * that move: its own box changes as they do.
   */
  origin?: 'foot' | 'center' | 'top' | readonly [number, number];
}

const ORIGINS = { foot: '50% 100%', center: '50% 50%', top: '50% 0%' } as const;
const set = new WeakMap<Element, { transform: string; opacity: string; origin: string }>();

/**
 * Puts a drawn thing in a pose. Call it from useTick with the element of a ref; it writes only
 * what changed. The element must have no `transform` of its own: put what places a thing
 * (`<g transform="translate(120 -40)">`) around what moves (`<g ref={body}>`).
 *
 *   move(body.current, { y: -40 * up, rotate: 8 * lean, scaleY: squash(steps) });
 *   move(arm.current, { rotate: 30 * wave, origin: [22, -118] });
 */
export function move(el: SVGElement | HTMLElement | null | undefined, pose: Pose): void {
  if (!el) return;
  let was = set.get(el);
  if (!was) {
    was = { transform: '', opacity: '', origin: '' };
    set.set(el, was);
  }
  const about = pose.origin ?? 'foot';
  const origin = typeof about === 'string' ? (ORIGINS[about] ?? ORIGINS.foot) : `${about[0]}px ${about[1]}px`;
  if (origin !== was.origin) {
    was.origin = origin;
    // A named point is of its own box; a point in numbers is of the drawing it is part of.
    el.style.transformBox = typeof about === 'string' ? 'fill-box' : 'view-box';
    el.style.transformOrigin = origin;
  }
  const sx = (pose.scale ?? 1) * (pose.scaleX ?? 1);
  const sy = (pose.scale ?? 1) * (pose.scaleY ?? 1);
  const transform =
    `translate(${round(pose.x ?? 0)}px,${round(pose.y ?? 0)}px)` +
    (pose.rotate ? ` rotate(${round(pose.rotate)}deg)` : '') +
    (sx !== 1 || sy !== 1 ? ` scale(${round(sx, 1000)},${round(sy, 1000)})` : '');
  if (transform !== was.transform) {
    was.transform = transform;
    el.style.transform = transform;
  }
  if (pose.opacity !== undefined) {
    const opacity = String(round(pose.opacity < 0 ? 0 : pose.opacity > 1 ? 1 : pose.opacity, 100));
    if (opacity !== was.opacity) {
      was.opacity = opacity;
      el.style.opacity = opacity;
      // What is not there is not in the way of the mouse either.
      el.style.visibility = opacity === '0' ? 'hidden' : '';
    }
  }
}

function round(v: number, by = 10): number {
  return Math.round(v * by) / by;
}
