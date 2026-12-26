import { Component, createContext, type ReactNode, type SVGProps, useContext, useEffect, useMemo, useRef } from 'react';
import { between, calm, chapterNames, clamp, type Place, PlaceContext, runClock, setViews, useTick, view } from './clock';
import { ease } from './motion';
import { drift, glide, isUpright, keepIn, place, type Placed, travel, type View } from './view';
import './story.css';

interface Entry {
  el: SVGGElement | null;
  x: number;
  y: number;
  depth: number;
  scale: number;
  reach: number;
  /** A Follow: it keeps this far from the middle of the picture, between two points of the way, until a chapter. */
  follow: { dx: number; from: number; to: number; lag: number; until?: string; wide: number; own: boolean } | null;
  place: Place;
  started: boolean;
}
const StageContext = createContext<Set<Entry> | null>(null);

export interface StoryProps {
  children: ReactNode;
  /** The story's table: one view for each chapter of the page, in any order. */
  views: View[];
  /** The colour of the sky for chapters whose view names none. */
  sky?: string;
  /** The colour of every drawn line, and of the words on a caption. */
  ink?: string;
  /** The colour of a caption's panel, and the Ground's by default. */
  paper?: string;
  /** What the picture shows, in one sentence, for readers who cannot see it. */
  label?: string;
}

/**
 * The app's one drawn world: a picture that fills the window and stays put while the page
 * scrolls over it. The scroll moves the camera along the way, from one chapter's view to the
 * next, without a cut. Put the world's things inside it, each in a Spot, in the order they
 * are painted (the furthest first), and the page's chapters after it.
 *
 *   <Story views={VIEWS} label="A parcel's way from the workshop to a door">
 *     <Dots />
 *     <Spot x={1400} depth={0.3}><Hills /></Spot>
 *     <Ground />
 *     <Spot x={0}><Workshop /></Spot>
 *     <Follow dx={-240}><Parcel /></Follow>
 *   </Story>
 */
export function Story({ children, views, sky = '#f4efe4', ink = '#161615', paper = '#fbf8f1', label, ...rest }: StoryProps) {
  const spots = useMemo(() => new Set<Entry>(), []);
  const at = useRef({ w: 0, h: 0, names: '', list: [] as string[], views: null as View[] | null, sky: '', placed: [] as Placed[], stands: [] as (number | undefined)[], colours: [] as string[], lights: [] as number[], bg: '', dark: null as boolean | null, first: true });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('story-page');
    return () => {
      root.classList.remove('story-page');
      root.removeAttribute('data-sky');
      for (const name of ['--story-bg', '--story-over', '--story-ink', '--story-paper']) root.style.removeProperty(name);
    };
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--story-ink', ink);
    root.style.setProperty('--story-paper', paper);
    // The sky is read again with these.
    at.current.names = '\n';
  }, [ink, paper]);
  useEffect(() => runClock(), []);

  useTick((delta) => {
    const a = at.current;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const names = chapterNames();
    const key = names.join('\n');
    if (w !== a.w || h !== a.h || key !== a.names || views !== a.views || sky !== a.sky) {
      Object.assign(a, { w, h, names: key, list: names, views, sky });
      setViews(views);
      // Each chapter's view, in the order of the page. A chapter without one keeps the view before it.
      let kept: View | undefined = views[0];
      const list = names.length > 0 ? names.map((name) => (kept = views.find((v) => v.chapter === name) ?? kept)) : [kept];
      const seen = list.filter((v): v is View => Boolean(v));
      a.placed = seen.map((v) => place(v, w, h));
      a.stands = seen.map((v) => v.follow);
      let colour = sky;
      a.colours = list.map((v) => (colour = v?.sky ?? colour));
      a.lights = a.colours.map(light);
      view.near = a.placed.reduce((most, p) => Math.max(most, p.k), 0.0001);
      a.bg = '';
    }
    if (a.placed.length === 0) return;
    const b = between();
    const last = a.placed.length - 1;
    const from = a.placed[Math.min(b.from, last)]!;
    const to = a.placed[Math.min(b.to, last)]!;
    const now = b.count < 2 ? from : travel(from, to, b.part);
    const moved = a.first || delta <= 0 ? 0 : (now.x - view.x) / delta;
    view.speed = a.first ? 0 : view.speed + (moved - view.speed) * (1 - Math.exp(-10 * delta));
    Object.assign(view, { x: now.x, y: now.y, k: now.k, cx: now.cx, cy: now.cy, w, h, upright: isUpright(w, h) });
    a.first = false;

    for (const s of spots) {
      const el = s.el;
      if (!el) continue;
      const p = s.place;
      if (s.follow) {
        // Once the page is at the chapter it goes to, it stays there, wherever the camera goes next.
        const end = s.follow.until === undefined ? -1 : Math.min(a.list.indexOf(s.follow.until), last);
        const stays = end >= 0 && b.from >= end;
        const lead = (stays ? a.placed[end] : undefined) ?? now;
        // Where it stands in the picture: its own `dx`, or what the views say, from one chapter's to the next's as the camera travels.
        const said = (i: number) => (s.follow!.own ? undefined : a.stands[i]) ?? s.follow!.dx;
        const d1 = said(stays ? end : Math.min(b.from, last));
        const d2 = said(Math.min(b.to, last));
        const dx = stays || b.count < 2 ? d1 : d1 + (d2 - d1) * glide(b.part);
        // It never leaves the picture: a close view, or a narrow window, brings it in toward the middle.
        const want = Math.min(s.follow.to, Math.max(s.follow.from, lead.x + keepIn(dx, lead, w, s.follow.wide * s.scale)));
        const was = p.x;
        if (!s.started || calm() || s.follow.lag <= 0) p.x = want;
        else p.x += (want - p.x) * (1 - Math.exp(-delta / s.follow.lag));
        p.speed = !s.started || delta <= 0 ? 0 : p.speed + ((p.x - was) / delta - p.speed) * (1 - Math.exp(-10 * delta));
      } else {
        p.x = s.x;
      }
      p.y = s.y;
      s.started = true;
      const d = drift(s.depth, view.k, view.near);
      const k = view.k * s.scale;
      // What is far passes slowly, and sinks less when the camera is lifted; its own height is not changed by its depth.
      const px = view.cx + (p.x - view.x) * d * view.k;
      const py = view.cy + (p.y - view.y * d) * view.k;
      const reach = s.reach * k;
      const on = px + reach > -80 && px - reach < w + 80;
      if (on !== p.on || !el.hasAttribute('data-placed')) {
        p.on = on;
        // Out of the picture it is not painted, but it keeps its place: a tool that asks where it is gets an answer.
        el.style.visibility = on ? '' : 'hidden';
        el.setAttribute('data-placed', '');
      }
      el.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) scale(${k.toFixed(4)})`;
    }

    // The colour of the page: this chapter's, on its way to the next one's.
    const most = a.colours.length - 1;
    const c1 = a.colours[Math.min(b.from, most)] ?? sky;
    const c2 = a.colours[Math.min(b.to, most)] ?? c1;
    const mixed = b.count < 2 || c1 === c2 ? 0 : Math.round(ease(clamp((b.part - 0.1) / 0.8)) * 200) / 2;
    const bg = mixed <= 0 ? c1 : mixed >= 100 ? c2 : `color-mix(in oklab, ${c2} ${mixed}%, ${c1})`;
    if (bg !== a.bg) {
      a.bg = bg;
      const root = document.documentElement;
      root.style.setProperty('--story-bg', bg);
      // What is written straight on the sky is ink on a light sky and paper on a dark one.
      const l1 = a.lights[Math.min(b.from, most)] ?? 1;
      const l2 = a.lights[Math.min(b.to, most)] ?? l1;
      const dark = l1 + ((l2 - l1) * mixed) / 100 < 0.42;
      if (dark !== a.dark) {
        a.dark = dark;
        root.setAttribute('data-sky', dark ? 'dark' : 'light');
        root.style.setProperty('--story-over', dark ? 'var(--story-paper)' : 'var(--story-ink)');
      }
    }
  }, -1000);

  return (
    <div className="story-stage" {...rest}>
      <svg className="story-world" role="img" aria-label={label} aria-hidden={label ? undefined : true}>
        <rect className="story-sky" width="100%" height="100%" />
        <StageContext value={spots}>{children}</StageContext>
      </svg>
    </div>
  );
}

let probe: { el: HTMLElement; ctx: CanvasRenderingContext2D | null } | null = null;
/** How light a colour is, 0 to 1, whatever way it is written (a name, a hex, oklch(), a var()). 1 when it cannot be told. */
function light(colour: string): number {
  try {
    if (!probe) {
      const el = document.createElement('i');
      el.style.display = 'none';
      document.documentElement.append(el);
      probe = { el, ctx: document.createElement('canvas').getContext('2d', { willReadFrequently: true }) };
    }
    if (!probe.ctx) return 1;
    probe.el.style.color = '';
    probe.el.style.color = colour;
    probe.ctx.fillStyle = '#ffffff';
    probe.ctx.fillStyle = getComputedStyle(probe.el).color;
    probe.ctx.fillRect(0, 0, 1, 1);
    const [r = 255, g = 255, b = 255] = probe.ctx.getImageData(0, 0, 1, 1).data;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  } catch {
    return 1;
  }
}

/**
 * One thing's error stays its own. A thing that throws while it is drawn is left out, and the
 * rest of the picture is drawn as before; the error is told where the app's errors are read.
 * While the app is being built, the next save of that thing's file brings it back.
 */
class Keep extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    if (typeof reportError === 'function') reportError(error);
    else console.error(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export interface SpotProps extends Omit<SVGProps<SVGGElement>, 'x' | 'y' | 'scale' | 'ref'> {
  children: ReactNode;
  /** Where along the way it stands: the camera's `x` at which it is in the middle of the picture. */
  x: number;
  /** How far below the ground line its own zero lies (up is negative). Default 0: it stands on the ground. */
  y?: number;
  /**
   * How near it is. 1 is the world itself. Below 1 is far away and passes slowly (0.3 for
   * hills on the horizon); above 1 is close to the lens and rushes past (1.4 for grass in front).
   */
  depth?: number;
  /** Drawn this many times its own size. */
  scale?: number;
  /** How far from its zero it reaches, to either side, in its own units: beyond the window by that much, it is not drawn. Default 1000. */
  reach?: number;
}

function useEntry(props: { x: number; y: number; depth: number; scale: number; reach: number; follow: Entry['follow'] }) {
  const stage = useContext(StageContext);
  const ref = useRef<SVGGElement>(null);
  const entry = useMemo<Entry>(() => ({ el: null, x: 0, y: 0, depth: 1, scale: 1, reach: 1000, follow: null, place: { x: props.x, y: props.y, speed: 0, on: false }, started: false }), []);
  Object.assign(entry, props);
  useEffect(() => {
    entry.el = ref.current;
    stage?.add(entry);
    return () => {
      stage?.delete(entry);
    };
  }, [stage, entry]);
  return { ref, entry };
}

/**
 * A place in the world. What is inside is drawn around its own zero: the point on the ground
 * it stands on, with up as negative `y`. The Spot puts that point at `x` along the way.
 *
 *   <Spot x={2400}><Workshop /></Spot>
 *   <Spot x={1800} y={-420} depth={0.2}><Sun /></Spot>
 */
export function Spot({ children, x, y = 0, depth = 1, scale = 1, reach = 1000, className, ...rest }: SpotProps) {
  const { ref, entry } = useEntry({ x, y, depth, scale, reach, follow: null });
  return (
    <PlaceContext value={entry.place}>
      <g ref={ref} className={`story-spot${className ? ` ${className}` : ''}`} {...rest}>
        <Keep>{children}</Keep>
      </g>
    </PlaceContext>
  );
}

export interface FollowProps extends Omit<SpotProps, 'x'> {
  /**
   * How far from the point the camera looks at it keeps, along the way: negative is behind (to
   * the left). Default 0. A view that says `follow` puts it there instead while its chapter is
   * read. Where it would be outside the window (a close view, a phone), it keeps just inside.
   */
  dx?: number;
  /** It does not go before this point of the way, */
  from?: number;
  /** nor beyond this one: there it stays while the camera goes on. */
  to?: number;
  /** The chapter it goes to: once the page is there it stays at its place in that view, wherever the camera goes next (a last view of the whole way). */
  until?: string;
  /** How long it takes to catch up, in seconds: it trails the camera a little, and settles. 0 keeps it exactly in place. Default 0.16. */
  lag?: number;
  /** How wide what is inside is, in its own units: the kit keeps all of it inside the window. Default 160. */
  wide?: number;
  /** It keeps its own `dx` in every chapter, whatever the views say: for a second thing that goes along (a bird overhead, a cart behind). */
  own?: boolean;
}

/**
 * A thing that goes along with the reader: it keeps its place in the picture while the camera
 * travels, so it moves along the way as the page scrolls. What is inside reads how far it has
 * come from usePlace(), and walks, hops or rolls by that.
 *
 *   <Follow dx={-260} from={0} until="door"><Parcel /></Follow>
 */
export function Follow({ children, dx = 0, from = -Infinity, to = Infinity, until, lag = 0.16, wide = 160, own = false, y = 0, depth = 1, scale = 1, reach = 1000, className, ...rest }: FollowProps) {
  const { ref, entry } = useEntry({ x: 0, y, depth, scale, reach, follow: { dx, from, to, lag, until, wide, own } });
  return (
    <PlaceContext value={entry.place}>
      <g ref={ref} className={`story-spot${className ? ` ${className}` : ''}`} {...rest}>
        <Keep>{children}</Keep>
      </g>
    </PlaceContext>
  );
}
