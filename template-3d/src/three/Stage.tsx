import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, Noise, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing';
import { type EffectComposer as Composer, ToneMappingMode } from 'postprocessing';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { stepScroll } from './scroll';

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

