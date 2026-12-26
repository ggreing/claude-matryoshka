/**
 * The story's table: one view for each chapter. A view is said by what must be in the picture
 * while the chapter is read; the kit works out the rest for whatever window there is: beside
 * the words on a wide one, above them on a phone held upright.
 */

export interface View {
  /** The `id` of the chapter this view belongs to. */
  chapter: string;
  /** The point of the way the camera looks at: the middle of what must be seen, along the ground. */
  x: number;
  /** How long a stretch of the way must be seen, from side to side, in the world's units. */
  wide: number;
  /** How much must be seen above the ground. Default: 0.6 of `wide`. */
  tall?: number;
  /** What must still be seen, from side to side, on a phone held upright. Default: 0.84 of `wide` (all of it but the margin), around the same middle. */
  narrow?: number;
  /** Lifts the camera: how many units above the ground it looks. Default 0: the ground lies low in the window. */
  lift?: number;
  /**
   * Where what travels with the reader (a `Follow`) stands while this chapter is read: this far
   * from `x` along the way, negative to the left. Default: the Follow's own `dx`. Every Follow
   * takes it but one that says `own`.
   */
  follow?: number;
  /**
   * Where the chapter's words sit on a wide window; the picture takes the rest.
   * 'left' and 'right': a column beside the subject. 'top': across the top, the subject below.
   * 'low': a line at the foot of the window, on the ground, with the whole width for the picture.
   * On a phone the words are always below the picture. Default 'left'.
   */
  words?: 'left' | 'right' | 'top' | 'low';
  /** How long the chapter is on the page, in windows: how much scrolling it takes to pass. Default 1.5. */
  length?: number;
  /** The colour of the sky while this chapter is read. The page goes from one chapter's to the next as it scrolls. Default: the one before. */
  sky?: string;
  /** What the chapter is called where the chapters are listed (the Way). Default: its id. */
  label?: string;
}

/** A view worked out for one window. */
export interface Placed {
  /** The world's point that is drawn at (cx, cy). */
  x: number;
  y: number;
  /** Pixels to a unit. */
  k: number;
  /** Where in the window that point is drawn. cy is where the ground lies when `lift` is 0. */
  cx: number;
  cy: number;
}

/** A window that has no side for the words: taller than wide, or as narrow as a phone. Keep in step with story.css. */
export function isUpright(w: number, h: number): boolean {
  return w <= h || w <= 640;
}

/** How far down a wide window the ground lies, and an upright one: the words of a phone are below it. */
export const GROUND_WIDE = 0.8;
export const GROUND_UPRIGHT = 0.5;

/** One view, for a window of this size. */
export function place(v: View, w: number, h: number): Placed {
  const upright = isUpright(w, h);
  const bar = Math.min(76, h * 0.1);
  const wide = Math.max(1, v.wide);
  const tall = Math.max(1, v.tall ?? wide * 0.6);
  const y = -(v.lift ?? 0);
  if (upright) {
    const cy = h * GROUND_UPRIGHT;
    const above = Math.max(40, cy - bar - h * 0.02);
    const across = Math.max(1, Math.min(wide, v.narrow ?? wide * 0.84));
    return { x: v.x, y, k: Math.min((w - 24) / across, above / tall), cx: w / 2, cy };
  }
  const cy = h * GROUND_WIDE;
  const words = v.words ?? 'left';
  const pad = w * 0.04;
  // Under the bar, or under the words that lie across the top.
  const top = words === 'top' ? Math.max(bar, h * 0.34) : bar;
  const above = Math.max(40, cy - top - h * 0.03);
  // Beside the words the subject has a little over half the width.
  const room = words === 'left' || words === 'right' ? w * 0.58 - pad : w * 0.88;
  const cx = words === 'left' ? w - pad - room / 2 : words === 'right' ? pad + room / 2 : w / 2;
  return { x: v.x, y, k: Math.min(room / wide, above / tall), cx, cy };
}

/**
 * How far from the view's point a thing that travels with the camera may keep, so that all of
 * it stays in the window: `dx` as it was asked for, or as much of it as leaves the thing, `wide`
 * units from side to side, a little inside the edge. A close view, or a phone, brings it in
 * toward the middle.
 */
export function keepIn(dx: number, at: Placed, w: number, wide = 160): number {
  const edge = Math.min(0.45 * w, (Math.max(0, wide) / 2) * at.k + 0.03 * w);
  return Math.min((w - edge - at.cx) / at.k, Math.max((edge - at.cx) / at.k, dx));
}

/** The part of the way between two views that the camera rests at each end. */
export const HOLD = 0.1;

const smooth = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** How far the camera has come between two views, 0 to 1, when the page is `part` of the way: it rests a little at each end. */
export function glide(part: number): number {
  return smooth(Math.min(1, Math.max(0, (part - HOLD) / (1 - 2 * HOLD))));
}

/** Between two views: `part` is 0 at the first and 1 at the second. It rests a little at each end and travels in between. */
export function travel(a: Placed, b: Placed, part: number): Placed {
  const t = glide(part);
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    // Closer and further by equal steps of size, not of pixels: a pull back does not rush at its start.
    k: Math.exp(Math.log(a.k) + (Math.log(b.k) - Math.log(a.k)) * t),
    cx: a.cx + (b.cx - a.cx) * t,
    cy: a.cy + (b.cy - a.cy) * t,
  };
}

/**
 * How much less (or more) a thing at this depth moves than the world's own things. Things far
 * away pass slowly while the camera is close; when it pulls back to take in the whole way,
 * everything is seen where it stands.
 */
export function drift(depth: number, k: number, nearest: number): number {
  return 1 + (depth - 1) * Math.min(1, k / Math.max(0.0001, nearest));
}
