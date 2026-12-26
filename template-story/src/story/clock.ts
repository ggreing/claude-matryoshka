import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react';
import type { View } from './view';

/**
 * The story's clock. One loop runs while the Story is on the page; everything that moves is
 * moved from it, so the whole picture is drawn from one reading of the scroll.
 */

/**
 * How far down the page the reader is: 0 at the top, 1 at the bottom. `now` follows the page
 * smoothly; `page` is where the page really is. Read it inside useTick.
 */
export const scroll = { now: 0, page: 0 };

/**
 * Seconds since the story was first drawn, for things that keep moving by themselves (a bob,
 * a blink, a flag in the wind). It stands still for readers who asked for less motion.
 */
export const time = { now: 0 };

/**
 * The opening: 0 when the story is first drawn, 1 about a second and a half later. For things
 * that arrive when the page opens (the first chapter has no way that leads to it).
 */
export const intro = { now: 0, time: 0 };

/**
 * Where the camera is now, in the world's units. `x` and `y` are the point in the middle of
 * the picture, `k` is how many pixels one unit takes, `speed` is how fast it travels (units a
 * second, to the right is positive). `w` and `h` are the window, `upright` says it is taller
 * than wide. Read it inside useTick.
 */
export const view = { x: 0, y: 0, k: 1, speed: 0, w: 0, h: 0, cx: 0, cy: 0, near: 1, upright: false };

let calmQuery: MediaQueryList | null = null;
/** True when the reader asked their system for less motion: things then hold still, and only the scroll moves the picture. */
export function calm(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  calmQuery ??= window.matchMedia('(prefers-reduced-motion: reduce)');
  return calmQuery.matches;
}

export const clamp = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);

// ---- the chapters of the page: they are the story's clock

interface Mark {
  id: string;
  el: HTMLElement;
  /** Where on the page (0 to 1) this chapter's view is reached. */
  at: number;
}
const chapters = new Map<string, HTMLElement>();
let marks: Mark[] = [];
let stale = true;

/** Called by Chapter: this section is a chapter of the story, under this name. */
export function addChapter(id: string, el: HTMLElement): () => void {
  chapters.set(id, el);
  stale = true;
  return () => {
    if (chapters.get(id) === el) chapters.delete(id);
    stale = true;
  };
}

/** The chapters in the order they lie on the page, each with the place its view is reached. */
function measure(): void {
  stale = false;
  const tall = window.innerHeight;
  const room = Math.max(1, document.documentElement.scrollHeight - tall);
  const found = [...chapters].map(([id, el]) => ({ id, el, top: el.getBoundingClientRect().top + window.scrollY, height: el.offsetHeight })).sort((a, b) => a.top - b.top);
  marks = found.map((c, i) => {
    // The first is reached with the page at its top and the last with the page at its end; one
    // between is reached when the window is in the middle of it.
    const y = i === 0 ? 0 : i === found.length - 1 ? room : c.top + (c.height - tall) / 2;
    // A link to the chapter (#id) goes to that very place.
    const anchor = c.el.querySelector<HTMLElement>(':scope > .story-anchor');
    if (anchor) anchor.style.top = `${Math.max(0, Math.min(room, y) - c.top)}px`;
    return { id: c.id, el: c.el, at: clamp(y / room) };
  });
}

const indexOf = (id: string): number => marks.findIndex((m) => m.id === id);

const missed = new Set<string>();
/** A name no chapter has: said once, for whoever wrote it. What asked is then shown as if it had arrived. */
function miss(id: string): void {
  if (marks.length === 0 || missed.has(id)) return;
  missed.add(id);
  console.warn(`story: no chapter has the id "${id}". The chapters are: ${marks.map((m) => m.id).join(', ')}.`);
}

/** The names of the chapters, in the order of the page. */
export function chapterNames(): string[] {
  return marks.map((m) => m.id);
}

const span = (t: number, from: number, to: number): number => clamp((t - from) / Math.max(0.0001, to - from));

/**
 * 0 to 1 while the page comes to a chapter: 0 when it leaves the chapter before, 1 when this
 * chapter's view is reached, and 1 from then on. For what happens as the camera arrives.
 * `from` and `to` take one part of that way: arrive('making', 0.5, 1) is its second half.
 * The first chapter has no way to it: there it is always 1 (use `intro` for the opening).
 */
export function arrive(id: string, from = 0, to = 1): number {
  const i = indexOf(id);
  if (i < 0) miss(id);
  if (i <= 0) return 1;
  return span(span(scroll.now, marks[i - 1]!.at, marks[i]!.at), from, to);
}

/**
 * 0 to 1 while the page goes on from a chapter: 0 until its view is reached, 1 when the next
 * chapter's is. For what happens as the camera leaves. The last chapter is never left: there
 * it stays 0.
 */
export function leave(id: string, from = 0, to = 1): number {
  const i = indexOf(id);
  if (i < 0) miss(id);
  if (i < 0 || i === marks.length - 1) return 0;
  return span(span(scroll.now, marks[i]!.at, marks[i + 1]!.at), from, to);
}

/** 1 while the page is at a chapter, falling to 0 halfway to the chapters on either side. */
export function near(id: string): number {
  const i = indexOf(id);
  if (i < 0) miss(id);
  if (i < 0) return 1;
  const before = i === 0 ? 1 : span(scroll.now, (marks[i - 1]!.at + marks[i]!.at) / 2, marks[i]!.at);
  const after = i === marks.length - 1 ? 1 : 1 - span(scroll.now, marks[i]!.at, (marks[i]!.at + marks[i + 1]!.at) / 2);
  return Math.min(before, after);
}

/** Which two chapters the page is between, and how far along: for the camera and the captions. */
export function between(): { from: number; to: number; part: number; count: number } {
  const n = marks.length;
  if (n < 2) return { from: 0, to: 0, part: 0, count: n };
  let i = 0;
  while (i < n - 2 && scroll.now > marks[i + 1]!.at) i += 1;
  return { from: i, to: i + 1, part: span(scroll.now, marks[i]!.at, marks[i + 1]!.at), count: n };
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/**
 * How much of a chapter's words are there: `seen` is 1 while the page is at the chapter and 0
 * while the camera travels; `shift` is -1 when the chapter is behind, 0 when it is here and 1
 * when it is still to come.
 */
export function shown(id: string): { seen: number; shift: number } {
  const i = indexOf(id);
  const b = between();
  if (i < 0 || b.count < 2) return { seen: 1, shift: 0 };
  if (i === b.from) {
    const t = smooth(span(b.part, 0.08, 0.3));
    return { seen: 1 - t, shift: -t };
  }
  if (i === b.to) {
    const t = smooth(span(b.part, 0.7, 0.92));
    return { seen: t, shift: 1 - t };
  }
  return { seen: 0, shift: i < b.from ? -1 : 1 };
}

/** The chapter the page is at, or nearest to. */
export function current(): string {
  const b = between();
  return marks[b.part < 0.5 ? b.from : b.to]?.id ?? '';
}

// ---- the story's table: one view for each chapter

let table: View[] = [];
/** Called by the Story with its views. */
export function setViews(views: View[]): void {
  table = views;
}
/** The view written for a chapter. */
export function viewOf(id: string): View | undefined {
  return table.find((v) => v.chapter === id);
}

// ---- a place in the world

/**
 * Where the Spot or the Follow around a thing is now. `x` and `y` are its place in the world
 * (a Follow's changes as the camera travels), `speed` is how fast it moves along the way, in
 * units a second, and `on` says whether it is in the picture at all.
 */
export interface Place {
  x: number;
  y: number;
  speed: number;
  on: boolean;
}
export const PlaceContext = createContext<Place | null>(null);

/**
 * The place of the Spot or Follow this thing is drawn in. Read it inside useTick:
 *
 *   const here = usePlace();
 *   useTick(() => move(body.current, { y: -36 * hop(here.x / 140) }));
 */
export function usePlace(): Place {
  return useContext(PlaceContext) ?? NOWHERE;
}
const NOWHERE: Place = { x: 0, y: 0, speed: 0, on: true };

// ---- the loop

type Tick = (delta: number) => void;
interface Entry {
  fn: { current: Tick };
  order: number;
  failed: number;
  /** The place it is drawn in: what is out of the picture is not moved. */
  place: Place | null;
}
let entries: Entry[] = [];
let running = 0;
let last = 0;
let users = 0;

function step(now: number): void {
  running = requestAnimationFrame(step);
  const delta = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (stale) measure();
  const still = calm();
  if (!still) time.now += delta;
  intro.time = Math.min(1.6, intro.time + delta);
  const t = intro.time / 1.6;
  intro.now = still ? 1 : t * t * (3 - 2 * t);
  const room = document.documentElement.scrollHeight - window.innerHeight;
  scroll.page = room > 0 ? clamp(window.scrollY / room) : 0;
  scroll.now = still || Math.abs(scroll.page - scroll.now) < 0.00002 ? scroll.page : scroll.now + (scroll.page - scroll.now) * (1 - Math.exp(-7 * delta));
  for (const entry of entries) {
    if (entry.place && !entry.place.on) continue;
    try {
      entry.fn.current(delta);
    } catch (err) {
      // One piece that fails must not stop the others. It is said once a second, where the app's errors are read.
      if (now - entry.failed > 1000) {
        entry.failed = now;
        if (typeof reportError === 'function') reportError(err);
        else console.error(err);
      }
    }
  }
}

/** Called by the Story while it is on the page. */
export function runClock(): () => void {
  users += 1;
  const again = (): void => {
    stale = true;
  };
  if (users === 1) {
    last = performance.now();
    running = requestAnimationFrame(step);
  }
  window.addEventListener('resize', again);
  const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(again);
  watch?.observe(document.documentElement);
  if (document.body) watch?.observe(document.body);
  return () => {
    users -= 1;
    window.removeEventListener('resize', again);
    watch?.disconnect();
    if (users === 0) cancelAnimationFrame(running);
  };
}

/**
 * Runs once a frame, after the scroll and the camera have been read. Move things here through
 * refs; never call a state setter here. `delta` is the seconds since the frame before. A thing
 * inside a Spot is not called while its Spot is out of the picture.
 *
 *   const body = useRef<SVGGElement>(null);
 *   useTick(() => move(body.current, { y: -30 * ease(arrive('making')) }));
 */
export function useTick(fn: Tick, order = 0): void {
  const ref = useRef(fn);
  ref.current = fn;
  const place = useContext(PlaceContext);
  // In its pose before it is first painted: a thing that is put on the page while the story
  // runs (a piece that has just been saved) does not show for a frame as it was drawn.
  useLayoutEffect(() => {
    if (!running) return;
    try {
      ref.current(0);
    } catch {
      // The loop reports it.
    }
  }, []);
  useEffect(() => {
    const entry: Entry = { fn: ref, order, failed: -Infinity, place };
    entries = [...entries, entry].sort((a, b) => a.order - b.order);
    return () => {
      entries = entries.filter((e) => e !== entry);
    };
  }, [order, place]);
}
