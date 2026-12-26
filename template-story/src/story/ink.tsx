import { type ReactNode, type SVGProps, useId, useRef } from 'react';
import { time, useTick, view } from './clock';
import { move, overshoot, type Pose } from './motion';
import { drift } from './view';

/**
 * What a drawn world is made with. The look of a drawing comes from a few habits kept
 * everywhere: one weight of line, flat colour, a darker shape for the side away from the light,
 * a lighter one for the side toward it. These parts and the `ink` classes of story.css keep them.
 */

/** The weight of the line, in the world's units. `className="ink"` draws with it. */
export const INK = 6;

type Fn = () => number;
type G = Omit<SVGProps<SVGGElement>, 'ref' | 'origin'>;

/**
 * The ground the world stands on: a band from the ground line to the bottom of the window,
 * with the line drawn along its top and small marks that pass as the camera travels, so the
 * reader sees the way go by. One in a Story, written before the things that stand on it.
 */
export function Ground({ color = 'var(--story-paper)', marks = 'var(--story-ink)', ...rest }: { color?: string; marks?: string | false } & G) {
  const id = `ground-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const g = useRef<SVGGElement>(null);
  const tile = useRef<SVGPatternElement>(null);
  const strip = useRef<SVGRectElement>(null);
  const line = useRef<SVGLineElement>(null);
  useTick(() => {
    const y = view.cy - view.y * view.k;
    if (g.current) g.current.style.transform = `translateY(${y.toFixed(1)}px)`;
    tile.current?.setAttribute('patternTransform', `translate(${(view.cx - view.x * view.k).toFixed(1)} 0) scale(${view.k.toFixed(4)})`);
    strip.current?.setAttribute('height', (150 * view.k).toFixed(1));
    if (line.current) line.current.style.strokeWidth = `${(INK * view.k).toFixed(2)}px`;
  }, -900);
  return (
    <g ref={g} className="story-ground" {...rest}>
      <defs>
        <pattern id={id} ref={tile} width="620" height="150" patternUnits="userSpaceOnUse">
          {marks ? (
            <g stroke={marks} strokeWidth={INK * 0.6} strokeLinecap="round" fill="none" opacity="0.55">
              <path d="M40 34h46M210 78h22M330 30h70M468 96h34M560 52h18M120 118h60" />
            </g>
          ) : null}
        </pattern>
      </defs>
      <rect x="0" y="0" width="100%" height="200%" fill={color} />
      <rect ref={strip} x="0" y="0" width="100%" height="150" fill={`url(#${id})`} />
      <line ref={line} x1="0" y1="0" x2="100%" y2="0" stroke="var(--story-ink)" strokeLinecap="round" />
    </g>
  );
}

/**
 * A field of printed dots in the sky, far away: it passes slowly as the camera travels and
 * fades out toward the top. It is part of the sky: put it first in the Story.
 */
export function Dots({ color = 'var(--story-ink)', opacity = 0.14, size = 22, depth = 0.12, ...rest }: { color?: string; opacity?: number; size?: number; depth?: number } & G) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, '');
  const tile = useRef<SVGPatternElement>(null);
  const field = useRef<SVGRectElement>(null);
  useTick(() => {
    const d = drift(depth, view.k, view.near);
    tile.current?.setAttribute('patternTransform', `translate(${(view.cx - view.x * d * view.k).toFixed(1)} ${(view.cy - view.y * view.k).toFixed(1)}) scale(${Math.max(0.3, view.k).toFixed(4)})`);
    field.current?.setAttribute('height', Math.max(0, view.cy - view.y * view.k).toFixed(1));
  }, -900);
  return (
    <g className="story-dots" {...rest}>
      <defs>
        <pattern id={`dots-${raw}`} ref={tile} width={size} height={size} patternUnits="userSpaceOnUse">
          <circle cx={size / 2} cy={size / 2} r={size * 0.17} fill={color} />
        </pattern>
        <linearGradient id={`fade-${raw}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.25" stopColor="var(--story-bg)" stopOpacity="1" />
          <stop offset="1" stopColor="var(--story-bg)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect ref={field} x="0" y="0" width="100%" height="60%" fill={`url(#dots-${raw})`} opacity={opacity} />
      <rect x="0" y="0" width="100%" height="60%" fill={`url(#fade-${raw})`} />
    </g>
  );
}

/**
 * The place of a thing that is not drawn yet: a dashed outline of the room it will take, on
 * the ground, with its name. A thing's file holds this until the thing is drawn. It is drawn
 * in the colour of what is written on the sky, so it shows by day and by night.
 *
 *   export function Workshop() { return <Soon name="Workshop" wide={520} tall={400} />; }
 */
export function Soon({ name, wide = 300, tall = 300, ...rest }: { name?: string; wide?: number; tall?: number } & G) {
  const colour = 'var(--story-over, var(--story-ink))';
  return (
    <g {...rest}>
      <rect x={-wide / 2} y={-tall} width={wide} height={tall} rx="14" fill="none" stroke={colour} strokeWidth="3.5" strokeDasharray="4 16" strokeLinecap="round" opacity="0.45" />
      {name ? (
        <text className="story-hand" x="0" y={-tall / 2 + 10} textAnchor="middle" fontSize={Math.max(22, Math.min(40, wide / 9))} fill={colour} opacity="0.55">
          {name}
        </text>
      ) : null}
    </g>
  );
}

/** The soft shape a thing leaves on the ground under it, so it does not seem to hover. Around its own zero: put it first inside the thing. */
export function Shadow({ wide = 120, ...rest }: { wide?: number } & Omit<SVGProps<SVGEllipseElement>, 'ref'>) {
  return <ellipse cx="0" cy="4" rx={wide / 2} ry={Math.max(5, wide * 0.07)} fill="var(--story-ink)" opacity="0.16" {...rest} />;
}

/**
 * Printed dots as a fill, for the shaded side of a thing or a patch of pattern. Put it inside
 * the thing once, with an `id` that begins with the name of your piece, and fill with it:
 *
 *   <Halftone id="van-dots" color="#161615" />
 *   <path d="..." fill="url(#van-dots)" opacity="0.25" />
 */
export function Halftone({ id, color = 'var(--story-ink)', size = 12 }: { id: string; color?: string; size?: number }) {
  return (
    <pattern id={id} width={size} height={size} patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
      <circle cx={size / 2} cy={size / 2} r={size * 0.22} fill={color} />
    </pattern>
  );
}

/**
 * What someone in the world says: a panel with a tail, and a few words in the hand-lettered
 * face. `lines` are the lines as they are to break. (x, y) is the point the tail comes from:
 * the mouth of whoever speaks. `side` is the side of that point the panel stands on.
 */
export function Bubble({ x = 0, y = 0, lines, side = 'right', size = 34, fill = 'var(--story-paper)', ...rest }: { x?: number; y?: number; lines: string[]; side?: 'left' | 'right'; size?: number; fill?: string } & G) {
  const longest = lines.reduce((most, l) => Math.max(most, l.length), 1);
  const w = Math.round(longest * size * 0.52 + size * 1.5);
  const h = Math.round(lines.length * size * 1.22 + size * 0.9);
  const dir = side === 'right' ? 1 : -1;
  // The panel stands up and to the side of the mouth; the tail comes down to it.
  const left = side === 'right' ? 26 : -26 - w;
  const top = -h - 34;
  const r = Math.min(22, h / 3);
  // It starts inside the panel, so that it covers the panel's line where it joins.
  const tail = `M${dir * 44} ${top + h - 4}L0 0L${dir * 82} ${top + h - 4}`;
  return (
    <g transform={`translate(${x} ${y})`} {...rest}>
      <rect className="ink" x={left} y={top} width={w} height={h} rx={r} fill={fill} />
      <path d={`${tail}Z`} fill={fill} />
      <path className="ink" d={tail} fill="none" />
      {lines.map((text, i) => (
        <text key={i} className="story-hand" x={left + w / 2} y={top + size * 0.45 + (i + 0.78) * size * 1.22} textAnchor="middle" fontSize={size} fill="var(--story-ink)">
          {text}
        </text>
      ))}
    </g>
  );
}

/** Short lines flying out from a point: something has just happened here. Around its own zero. */
export function Burst({ rays = 9, from = 46, to = 78, ...rest }: { rays?: number; from?: number; to?: number } & G) {
  const d = Array.from({ length: rays }, (_, i) => {
    const a = (i / rays) * Math.PI * 2 - Math.PI / 2;
    const far = to * (i % 2 ? 0.82 : 1);
    return `M${(Math.cos(a) * from).toFixed(1)} ${(Math.sin(a) * from).toFixed(1)}L${(Math.cos(a) * far).toFixed(1)} ${(Math.sin(a) * far).toFixed(1)}`;
  }).join('');
  return (
    <g {...rest}>
      <path className="ink" d={d} fill="none" />
    </g>
  );
}

/**
 * A line that is drawn as the story goes: `when` is called every frame and says how much of
 * it is there, 0 to 1.
 *
 *   <Draw d="M0 0C80 -60 160 -60 240 0" when={() => arrive('making', 0.4, 0.9)} />
 */
export function Draw({ when, className, style, ...rest }: { when: Fn } & Omit<SVGProps<SVGPathElement>, 'ref'>) {
  const ref = useRef<SVGPathElement>(null);
  const fn = useRef(when);
  fn.current = when;
  const was = useRef(-1);
  useTick(() => {
    const el = ref.current;
    if (!el) return;
    const p = Math.round(Math.min(1, Math.max(0, fn.current())) * 1000) / 1000;
    if (p === was.current) return;
    was.current = p;
    el.style.strokeDashoffset = String(1 - p);
    // A line of no length still shows its round end: it is not there at all.
    el.style.visibility = p <= 0 ? 'hidden' : '';
  });
  // Not there until the first frame has said how much of it is.
  return <path ref={ref} className={className ?? 'ink'} fill="none" pathLength={1} strokeDasharray="1 1" style={{ strokeDashoffset: 1, visibility: 'hidden', ...style }} {...rest} />;
}

/**
 * What is inside pops into place as the story goes: `when` is called every frame and says how
 * far it has come, 0 (not there) to 1 (there). It grows from its foot, a little past its size
 * and back. Wrap it around a thing drawn around its own zero.
 *
 *   <Pop when={() => arrive('team', 0.3 + i * 0.08, 0.6 + i * 0.08)}><Hat /></Pop>
 */
export function Pop({ when, origin = 'foot', children, ...rest }: { when: Fn; origin?: Pose['origin']; children: ReactNode } & G) {
  const ref = useRef<SVGGElement>(null);
  const fn = useRef(when);
  fn.current = when;
  useTick(() => {
    const p = Math.min(1, Math.max(0, fn.current()));
    move(ref.current, { scale: p <= 0 ? 0.001 : overshoot(p), opacity: p <= 0 ? 0 : 1, origin });
  });
  return (
    <g ref={ref} {...rest}>
      {children}
    </g>
  );
}

/**
 * What is inside keeps moving a little by itself: it rises and falls by `by` units once every
 * `every` seconds, and leans by `lean` degrees. Give neighbours different `seed`s so they do
 * not move together. It holds still for readers who asked for less motion.
 */
export function Bob({ by = 8, lean = 0, every = 2.6, seed = 0, origin = 'foot', children, ...rest }: { by?: number; lean?: number; every?: number; seed?: number; origin?: Pose['origin']; children: ReactNode } & G) {
  const ref = useRef<SVGGElement>(null);
  useTick(() => {
    const t = (time.now / Math.max(0.2, every) + seed * 0.37) * Math.PI * 2;
    move(ref.current, { y: -by * (0.5 + 0.5 * Math.sin(t)), rotate: lean * Math.sin(t * 0.5 + seed), origin });
  });
  return (
    <g ref={ref} {...rest}>
      {children}
    </g>
  );
}
