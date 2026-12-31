import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, Noise, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing';
import { type EffectComposer as Composer, ToneMappingMode } from 'postprocessing';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PeopleClock } from './people';
import { scroll, stepScroll } from './scroll';

export interface StageProps {
  children: ReactNode;
  /** The colour of empty space, and of the haze that far things fade into. */
  background?: string;
  /** Where the haze starts and where nothing is seen any more, in scene units. `false` for none. */
  haze?: [near: number, far: number] | false;
  /** How brightly the picture is developed. 1 is neutral. */
  exposure?: number;
  /** How much the soft studio light around the scene adds. Reflections on glass, ice and metal come from it. */
  surround?: number;
  /** Glow around the brightest things. 0 turns it off. */
  bloom?: number;
  /** Film grain, 0 to 0.08. */
  grain?: number;
  /** Darkening toward the corners, 0 to 1. */
  vignette?: number;
  /** The lens, in degrees. 28 to 38 reads as a product shot, 45 and up as a wide space. */
  lens?: number;
}

/**
 * The app's one 3D canvas: it fills the window and stays put behind the page while the page
 * scrolls over it. Put the things of the scene inside it, and the page's own sections after it.
 * Whatever is laid over the scene must have no background of its own, or it hides the scene.
 *
 *   <Stage background="#05070b" haze={[8, 24]}>
 *     <Lighting />
 *     <CameraPath stops={[...]} />
 *     <Crystals />
 *   </Stage>
 */
export function Stage({ children, background = '#06080c', haze = [9, 26], exposure = 1, surround = 0.6, bloom = 0.7, grain = 0.03, vignette = 0.5, lens = 35, ...rest }: StageProps) {
  const effects = useRef<Composer>(null);
  // The scene comes up out of the page's colour once it is really drawn, not half-made.
  const [drawn, setDrawn] = useState(false);
  // The canvas lies behind the page, so nothing between it and the window may be painted: a
  // background on the body, or on anything the Stage is inside, would cover the whole scene.
  // The colour goes on the root of the page, and those are cleared, whatever the app's CSS says.
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--scene-bg', background);
    root.style.background = background;
    document.body.style.background = 'transparent';
    let el: HTMLElement | null = canvas.current;
    while (el && getComputedStyle(el).position !== 'fixed') el = el.parentElement;
    for (el = el?.parentElement ?? null; el && el !== document.body && el !== root; el = el.parentElement) {
      const painted = getComputedStyle(el);
      if (painted.backgroundColor !== 'rgba(0, 0, 0, 0)' || painted.backgroundImage !== 'none') el.style.background = 'transparent';
    }
  }, [background, drawn]);
  return (
    <Canvas
      ref={canvas}
      style={{ position: 'fixed', inset: 0, zIndex: -10, background, opacity: drawn ? 1 : 0, transition: 'opacity 900ms ease' }}
      dpr={[1, 1.75]}
      camera={{ position: [0, 0.6, 8], fov: lens, near: 0.1, far: 120 }}
      gl={{ antialias: false, powerPreference: 'high-performance' }}
      shadows="soft"
      // The page lies over the canvas, so presses and the mouse are listened for on the page.
      eventSource={typeof document === 'undefined' ? undefined : document.body}
      eventPrefix="client"
      {...rest}
    >
      <color attach="background" args={[background]} />
      {haze ? <fog attach="fog" args={[background, haze[0], haze[1]]} /> : null}
      <Surround amount={surround} />
      <Clock />
      {children}
      <EffectComposer ref={effects} multisampling={0}>
        <Bloom intensity={bloom} luminanceThreshold={1} luminanceSmoothing={0.2} mipmapBlur radius={0.75} />
        <ToneMapping mode={ToneMappingMode.AGX} />
        <SMAA />
        <Noise opacity={grain} />
        <Vignette darkness={vignette} offset={0.28} />
      </EffectComposer>
      <Exposure value={exposure} />
      <Pace effects={effects} />
      <Meter />
      <PeopleClock />
      <Seen />
      <Drawn then={() => setDrawn(true)} />
    </Canvas>
  );
}

/** A soft studio around the scene, made in code: nothing is downloaded. */
function Surround({ amount }: { amount: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const maker = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const texture = maker.fromScene(room, 0.03).texture;
    scene.environment = texture;
    return () => {
      scene.environment = null;
      texture.dispose();
      room.dispose();
      maker.dispose();
    };
  }, [gl, scene]);
  useEffect(() => {
    scene.environmentIntensity = amount;
  }, [scene, amount]);
  return null;
}

function Exposure({ value }: { value: number }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    gl.toneMappingExposure = value;
  }, [gl, value]);
  return null;
}

/**
 * Keeps the page smooth on a slow graphics card: when frames take too long for a while, the
 * scene is drawn with fewer pixels, a step at a time. It does not go back up, so it settles.
 */
function Pace({ effects }: { effects: RefObject<Composer | null> }) {
  const setDpr = useThree((s) => s.setDpr);
  const size = useThree((s) => s.size);
  const at = useRef({ dpr: 0, frames: 0, time: 0 });
  useFrame((state, delta) => {
    const a = at.current;
    if (a.dpr === 0) a.dpr = state.viewport.dpr;
    // A tab that was in the background comes back with one very long frame: that says nothing.
    if (delta > 1) {
      a.frames = 0;
      a.time = 0;
      return;
    }
    a.frames += 1;
    a.time += delta;
    if (a.time < 2) return;
    const slow = a.frames / a.time < 24;
    a.frames = 0;
    a.time = 0;
    if (!slow || a.dpr <= 0.75) return;
    a.dpr = Math.max(0.75, a.dpr - 0.25);
    setDpr(a.dpr);
    effects.current?.setSize(size.width, size.height);
  });
  return null;
}

/** What the page has measured of itself: read it in the console as `window.__scene`. */
const measured = { fps: 0, worst: 0, calls: 0, triangles: 0, dpr: 0 };

/**
 * A frame meter. Add `?fps` to the page's address (or press Shift+F) and it shows, top right:
 * frames a second over the last second, the slowest frame, draw calls, triangles and the pixel
 * ratio the Pace settled on. 30 frames a second is the floor a scene is built to keep.
 */
function Meter() {
  const gl = useThree((s) => s.gl);
  const at = useRef({ frames: 0, time: 0, worst: 0 });
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    (window as unknown as { __scene?: typeof measured }).__scene = measured;
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;top:8px;right:8px;z-index:9999;padding:6px 9px;font:12px/1.35 ui-monospace,monospace;color:#d7ffd9;background:rgba(0,0,0,.72);border-radius:4px;white-space:pre;pointer-events:none;display:none';
    document.body.appendChild(el);
    box.current = el;
    const show = () => { el.style.display = el.style.display === 'none' ? 'block' : 'none'; };
    if (new URLSearchParams(window.location.search).has('fps')) show();
    const key = (e: KeyboardEvent) => { if (e.shiftKey && e.code === 'KeyF') show(); };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); el.remove(); };
  }, []);
  // The effects draw several passes a frame: the counts are kept for the whole frame and cleared at its start.
  useEffect(() => {
    gl.info.autoReset = false;
    return () => { gl.info.autoReset = true; };
  }, [gl]);
  const seen = useRef({ calls: 0, triangles: 0 });
  useFrame(() => {
    seen.current.calls = gl.info.render.calls;
    seen.current.triangles = gl.info.render.triangles;
    gl.info.reset();
  }, -200);
  useFrame((state, delta) => {
    const a = at.current;
    if (delta > 1) return;
    a.frames += 1;
    a.time += delta;
    a.worst = Math.max(a.worst, delta);
    if (a.time < 1) return;
    measured.fps = Math.round(a.frames / a.time);
    measured.worst = Math.round(a.worst * 1000);
    measured.calls = seen.current.calls;
    measured.triangles = seen.current.triangles;
    measured.dpr = state.viewport.dpr;
    a.frames = 0;
    a.time = 0;
    a.worst = 0;
    const el = box.current;
    if (el && el.style.display !== 'none') {
      el.style.color = measured.fps >= 30 ? '#d7ffd9' : '#ffb4a8';
      el.textContent = `${measured.fps} fps  (slowest ${measured.worst} ms)\n${measured.calls} calls  ${Math.round(measured.triangles / 1000)}k triangles\npixel ratio ${measured.dpr.toFixed(2)}`;
    }
  });
  return null;
}

/**
 * Looks at what was really drawn. A scene that comes out almost black (a night with no light on
 * the subject, a camera inside a wall) is an error like any other: it is thrown, so the
 * workspace shows it and an agent is sent to it. Looked at once the opening is over, and again
 * after each stretch of scrolling.
 */
function Seen() {
  const gl = useThree((s) => s.gl);
  const at = useRef({ wait: 3, page: -1, told: new Set<number>() });
  useFrame((_, delta) => {
    const a = at.current;
    const page = Math.round(scroll.page * 20);
    if (page !== a.page) {
      a.page = page;
      a.wait = 1.2;
      return;
    }
    if (a.wait <= 0) return;
    a.wait -= Math.min(delta, 0.1);
    if (a.wait > 0 || a.told.has(page)) return;
    const ctx = gl.getContext();
    const w = ctx.drawingBufferWidth;
    const h = ctx.drawingBufferHeight;
    const px = new Uint8Array(4);
    let sum = 0;
    let most = 0;
    for (let y = 1; y <= 6; y++) {
      for (let x = 1; x <= 8; x++) {
        ctx.readPixels(Math.floor((w * x) / 9), Math.floor((h * y) / 7), 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
        const luma = 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2];
        sum += luma;
        most = Math.max(most, luma);
      }
    }
    if (sum / 48 < 6 && most < 28) {
      a.told.add(page);
      const where = Math.round(scroll.page * 100);
      // Thrown outside the frame, so the scene goes on drawing.
      setTimeout(() => {
        throw new Error(`The scene is almost black at ${where}% of the page: nothing lit is in the camera's view there. Light the subject of that view, or aim the camera at it.`);
      }, 0);
    }
  }, 10);
  return null;
}

/** Says when the scene has been drawn a few times: its shaders are made and its light is in place. */
function Drawn({ then }: { then: () => void }) {
  const frames = useRef(0);
  useFrame(() => {
    frames.current += 1;
    if (frames.current === 4) then();
  });
  return null;
}

/** Follows the page's scroll once a frame, before anything else moves. */
function Clock() {
  useFrame((_, delta) => stepScroll(delta), -100);
  return null;
}

