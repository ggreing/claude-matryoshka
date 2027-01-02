import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Cam } from './camera';
import { Feel } from './feel';
import { Hud } from './hud';
import { Keys } from './keys';
import { own } from './own';
import type { Ctx, Part } from './part';
import { Store, World } from './world';

declare const reportError: ((error: unknown) => void) | undefined;

/** Where a part was written, when the workspace's preview serves the app: it marks every part with its file and lines. */
const madeIn = (part: Part | undefined): string | null => { const at = (part as { __mx?: unknown } | undefined)?.__mx; return typeof at === 'string' ? at : null; };
const MARKS = 90;

// Whatever is added to anything while a part runs is that part's.
const proto = THREE.Object3D.prototype as THREE.Object3D & { mxClaims?: boolean };
if (!proto.mxClaims) {
  proto.mxClaims = true;
  const add = proto.add;
  proto.add = function (this: THREE.Object3D, ...things: THREE.Object3D[]) {
    if (own.now) for (const t of things) if (t && !own.of.has(t)) own.of.set(t, own.now);
    return add.apply(this, things);
  };
}

const STYLE = `
@keyframes mx-banner { from { transform: scale(0.6); opacity: 0; } to { transform: scale(1); opacity: 1; } }
[data-mx-picking] [data-game-hud] [data-mx] { pointer-events: auto !important; }
`;

export interface Game3DProps {
  /** The stages of the game and the parts each is made of: `{ title: [Sky, Title], play: [Sky, Level, Player, Foes, Hud] }`. */
  stages: Record<string, Part[]>;
  /** The stage the game opens on. Otherwise the first. */
  start?: string;
  /** The shape of the picture: its width over its height. */
  shape?: number;
  /** How wide the camera sees, in degrees. */
  fov?: number;
  /** The colour before a stage gives itself a sky. */
  background?: string;
  /** The colour of the page around the game, where the window is wider or taller than the picture. */
  around?: string;
  /** Draw the picture this many pixels high and scale it up unsmoothed: a chunky, retro look (180, 240). */
  pixels?: number;
}

/** What the game says of itself, for the workspace and for a script that plays it: `window.__mxGame`. */
export interface Said3D {
  stage: string; state: string; seconds: number; fps: number;
  player: { x: number; y: number; z: number; vx: number; vy: number; vz: number; floor: boolean; facing: number } | null;
  /** Which way the camera looks, in radians: 0 along -z. The `up` key walks that way. */
  cam: { yaw: number };
  store: Record<string, number>;
  /** Where the things of each group are. */
  groups: Record<string, { x: number; y: number; z: number }[]>;
  /** What is solid: [minX, minY, minZ, maxX, maxY, maxZ] each. */
  solids: number[][];
  errors: string[];
}

/**
 * The game, as one element of the page. It runs each stage's parts in order, gives every part
 * the same `Ctx`, moves what has a body, switches a part off when it throws (and reports it by
 * name) so that one broken part does not stop the game, and says how the game stands in
 * `window.__mxGame`.
 */
export function Game3D({ stages, start, shape = 16 / 9, fov = 55, background = '#14151c', around = '#0b0b10', pixels }: Game3DProps) {
  const host = useRef<HTMLDivElement>(null);
  const marks = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const latest = useRef(stages);
  const names = Object.keys(stages).join('|');
  // A part that was written again (an agent saved its file) is a new object: the game starts
  // again with it, on the stage it was on, so that what was just changed is what is seen.
  const version = useRef(0), on = useRef<string | null>(null);
  const flat = (s: Record<string, Part[]>) => Object.values(s).flat();
  if (latest.current !== stages) { const a = flat(latest.current), b = flat(stages); if (a.length !== b.length || a.some((p, i) => p !== b[i])) version.current++; latest.current = stages; }
  // The test bar of the workspace's preview: shown only there, where the parts are marked.
  const inWorkspace = flat(stages).some((p) => madeIn(p));
  const [test, setTest] = useState({ paused: false, slow: false, safe: false });
  const testNow = useRef(test); testNow.current = test;
  const live = useRef<{ go: (stage: string) => void; stage: () => string } | null>(null);

  useEffect(() => {
    const el = host.current, layer = over.current;
    if (!el || !layer) return;
    const store = new Store(), errors: string[] = [], told = new Set<string>();
    const tell = (part: string, when: string, err: unknown) => {
      const line = `${part} (${when}): ${err instanceof Error ? err.message : String(err)}`;
      if (told.has(line)) return; told.add(line); errors.push(line);
      const error = err instanceof Error ? err : new Error(String(err)); error.message = `Game part "${part}" failed in ${when}: ${error.message}`;
      if (typeof reportError === 'function') reportError(error); else console.error(error);
    };
    own.failed = (part, err) => tell(part.name, 'a later call', err);
    const all = names.split('|');
    const first = on.current && all.includes(on.current) ? on.current : start && all.includes(start) ? start : all[0]!;

    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: !pixels, powerPreference: 'high-performance' }); }
    catch (err) { tell('Game3D', 'start', err); const note = document.createElement('p'); note.textContent = 'This browser cannot draw 3D (WebGL is off).'; note.style.cssText = 'position:absolute;inset:0;display:grid;place-items:center;color:#fff;font:600 16px system-ui'; el.appendChild(note); return () => note.remove(); }
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    const canvas = renderer.domElement;
    canvas.style.cssText = `position:absolute;inset:0;width:100%;height:100%;display:block;outline:none;${pixels ? 'image-rendering:pixelated;' : ''}`; canvas.tabIndex = -1;
    el.insertBefore(canvas, el.firstChild);
    const size = () => { const w = el.clientWidth || 960, h = el.clientHeight || 540; renderer.setPixelRatio(pixels ? Math.min(1, pixels / h) : Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(w, h, false); };
    const sized = new ResizeObserver(size); sized.observe(el); size();
    const style = document.createElement('style'); style.textContent = STYLE; document.head.appendChild(style);
    const keys = new Keys(el);
    // The keys go to the game when it is pressed: inside the workspace's preview the frame has to be given the keyboard.
    const focus = () => { window.focus(); canvas.focus({ preventScroll: true }); };
    el.addEventListener('pointerdown', focus);

    interface Run { name: string; scene: THREE.Scene; camera: THREE.PerspectiveCamera; c: Ctx; cam: Cam; off: Set<string>; began: number; hud: Hud }
    let run: Run | null = null, next: string | null = null, last = performance.now(), frames = 0, fpsAt = last, fps = 60, raf = 0, clock = 0, lastMarks = 0;
    const pool: HTMLElement[] = [];
    const parts = (name: string): Part[] => latest.current[name] ?? [];
    const each = (r: Run, when: 'create' | 'update', dt = 0) => {
      for (const part of parts(r.name)) {
        if (r.off.has(part.name)) continue;
        try { own.run(part, () => { if (when === 'update') part.update?.(r.c, dt); else part.create?.(r.c); }); } catch (err) { r.off.add(part.name); tell(part.name, when, err); }
      }
    };
    const dispose = (r: Run) => {
      r.cam.destroy(); r.hud.clear(); layer.replaceChildren();
      r.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
      if (r.scene.background instanceof THREE.Texture) r.scene.background.dispose();
    };
    const begin = (name: string) => {
      if (run) dispose(run);
      store.quiet(); keys.forget(); on.current = name;
      const scene = new THREE.Scene(); scene.background = new THREE.Color(background);
      const camera = new THREE.PerspectiveCamera(fov, shape, 0.1, 400); camera.position.set(0, 4, 10); camera.lookAt(0, 1, 0);
      const world = new World(scene, store), cam = new Cam(camera, world, keys, el);
      const hud = new Hud(layer, (node) => { const at = madeIn(own.now ?? undefined); if (at) { node.setAttribute('data-mx', at); node.setAttribute('aria-label', `${own.now!.name}: ${node.textContent?.slice(0, 40) ?? ''}`); } });
      layer.setAttribute('data-game-hud', '');
      const feel = new Feel(scene, world, cam, camera, layer);
      const c: Ctx = { scene, world, keys, cam, feel, hud, go: (stage) => { next = stage; } };
      run = { name, scene, camera, c, cam, off: new Set(), began: clock, hud };
      each(run, 'create');
    };

    /**
     * For the workspace: an unseen mark over each thing of the game that a marked part made,
     * saying which file made it. A memo left on an enemy then goes to the file of the enemies,
     * and the pointer of the agent writing that file stands on one.
     */
    const box = new THREE.Box3(), corner = new THREE.Vector3();
    const mark = (r: Run) => {
      const into = marks.current; if (!into || performance.now() - lastMarks < 140) return; lastMarks = performance.now();
      const roots: THREE.Object3D[] = [];
      const walk = (o: THREE.Object3D, parent: Part | undefined) => { for (const child of o.children) { if (!child.visible) continue; const by = own.of.get(child); if (by && by !== parent && madeIn(by)) roots.push(child); else walk(child, parent); } };
      walk(r.scene, undefined);
      const seen: { at: string; label: string; l: number; t: number; w: number; h: number }[] = [];
      for (const o of roots) {
        if ((o as THREE.Light).isLight) continue;
        box.setFromObject(o); if (box.isEmpty()) continue;
        let l = 1, t = 1, rr = -1, b = -1, front = false;
        for (let i = 0; i < 8; i++) {
          corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(r.camera);
          if (corner.z < 1 && corner.z > -1) front = true; else continue;
          l = Math.min(l, corner.x); rr = Math.max(rr, corner.x); t = Math.min(t, -corner.y); b = Math.max(b, -corner.y);
        }
        if (!front) continue;
        l = Math.max(-1, l); rr = Math.min(1, rr); t = Math.max(-1, t); b = Math.min(1, b);
        if (rr - l < 0.01 || b - t < 0.01) continue;
        const by = own.of.get(o)!;
        seen.push({ at: madeIn(by)!, label: `${by.name}: ${o.name || o.type}`, l: (l + 1) * 50, t: (t + 1) * 50, w: (rr - l) * 50, h: (b - t) * 50 });
      }
      // The smaller of two things that overlap is the one meant: a coin before the hill it lies on.
      seen.sort((a, z) => a.w * a.h - z.w * z.h);
      let n = 0;
      for (const s of seen.slice(0, MARKS)) {
        let node = pool[n]; if (!node) { node = document.createElement('figure'); node.style.cssText = 'position:absolute;margin:0;'; into.appendChild(node); pool[n] = node; }
        n++; node.style.display = ''; node.style.left = `${s.l}%`; node.style.top = `${s.t}%`; node.style.width = `${s.w}%`; node.style.height = `${s.h}%`;
        node.style.zIndex = String(MARKS - n + 1);
        if (node.getAttribute('data-mx') !== s.at) node.setAttribute('data-mx', s.at);
        if (node.getAttribute('aria-label') !== s.label) node.setAttribute('aria-label', s.label);
      }
      for (let i = n; i < pool.length; i++) pool[i]!.style.display = 'none';
    };

    const sunAt = new THREE.Vector3();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const t = testNow.current, rate = t.slow ? 0.35 : 1, real = (Math.min(now - last, 50) / 1000) * rate; last = now;
      frames++; if (now - fpsAt >= 500) { fps = Math.round((frames * 1000) / (now - fpsAt)); frames = 0; fpsAt = now; }
      if (next !== null || !run) { const to = next ?? first; next = null; begin(to); }
      const r = run!;
      keys.tick();
      if (!t.paused) {
        clock += real;
        r.c.world.safe = t.safe;
        if (!r.c.feel.held) { each(r, 'update', real); try { r.c.world.step(real); } catch (err) { tell('world', 'step', err); } }
        r.c.feel.update(real); r.cam.update(real);
        // The sun's shadows stay round what the camera follows.
        const p = r.c.world.player;
        for (const o of r.scene.children) { const dir = o.userData.mxSun as THREE.Vector3 | undefined; if (!dir) continue; const sun = o as THREE.DirectionalLight; sunAt.copy(p ? p.position : r.camera.position); sun.target.position.copy(sunAt); sun.position.copy(sunAt).addScaledVector(dir, 70); }
      }
      renderer.render(r.scene, r.camera);
      if (inWorkspace) mark(r);
      const w = r.c.world, p = w.player, b = p ? w.bodyOf(p) : null, round = (n: number) => Math.round(n * 100) / 100;
      const said: Said3D = {
        stage: r.name, state: w.state, seconds: clock - r.began, fps,
        player: p && p.parent ? { x: round(p.position.x), y: round(p.position.y), z: round(p.position.z), vx: round(b?.v.x ?? 0), vy: round(b?.v.y ?? 0), vz: round(b?.v.z ?? 0), floor: b?.floor ?? false, facing: round(p.rotation.y) } : null,
        cam: { yaw: round(r.cam.yaw) }, store: store.all(), groups: w.where(), solids: w.boxes(), errors,
      };
      (window as unknown as { __mxGame?: Said3D }).__mxGame = said;
      // A player that is no longer anywhere is a part's mistake that no exception shows.
      if (p && p.parent && !(Number.isFinite(p.position.x) && Number.isFinite(p.position.y) && Number.isFinite(p.position.z))) tell('player', 'update', new Error('the player has no place any more (its position is not a number)'));
    };
    raf = requestAnimationFrame(frame);
    live.current = { go: (stage) => { next = stage; }, stage: () => on.current ?? first };
    // In the workspace's memo mode the marks take the press; otherwise presses go through to the game.
    const root = document.documentElement, picking = () => { if (marks.current) marks.current.style.pointerEvents = root.hasAttribute('data-mx-picking') ? 'auto' : 'none'; };
    const watch = new MutationObserver(picking); watch.observe(root, { attributes: true, attributeFilter: ['data-mx-picking'] }); picking();
    return () => {
      cancelAnimationFrame(raf); watch.disconnect(); sized.disconnect(); live.current = null; own.failed = null;
      el.removeEventListener('pointerdown', focus); keys.destroy(); if (run) dispose(run);
      for (const node of pool) node.remove(); style.remove(); canvas.remove(); renderer.dispose();
    };
  }, [names, start, shape, fov, background, pixels, version.current]);

  const jump = (stage: string) => { setTest((t) => ({ ...t, paused: false })); live.current?.go(stage); host.current?.querySelector('canvas')?.focus(); };
  const button = (lit: boolean) => ({ font: '600 12px system-ui, sans-serif', padding: '4px 9px', border: '1px solid #3a3a46', background: lit ? '#e8e6df' : '#17161d', color: lit ? '#111' : '#c9c7d1', cursor: 'pointer' }) as const;
  // The picture keeps its shape and is as large as the window lets it be; the rest of the window is the surround.
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: around }}>
      <div ref={host} data-game data-game-3d tabIndex={0} style={{ position: 'relative', width: '100%', maxWidth: `calc(100vh * ${shape})`, aspectRatio: `${shape}`, background, outline: 'none', overflow: 'hidden', containerType: 'size' }}>
        <div ref={over} style={{ position: 'absolute', inset: 0, zIndex: 1, pointerEvents: 'none', containerType: 'size' }} />
        <div ref={marks} data-game-marks style={{ position: 'absolute', inset: 0, zIndex: 2, pointerEvents: 'none' }} />
      </div>
      {inWorkspace && (
        <div data-game-test style={{ position: 'fixed', left: 8, bottom: 8, zIndex: 3, display: 'flex', gap: 4, alignItems: 'center', opacity: 0.92 }}>
          <span style={{ font: '600 11px system-ui, sans-serif', color: '#8d8b98', marginRight: 2 }}>Test</span>
          <button type="button" style={button(test.paused)} aria-pressed={test.paused} onClick={() => setTest((t) => ({ ...t, paused: !t.paused }))}>Pause</button>
          <button type="button" style={button(test.slow)} aria-pressed={test.slow} onClick={() => setTest((t) => ({ ...t, slow: !t.slow }))}>Slow</button>
          <button type="button" style={button(test.safe)} aria-pressed={test.safe} onClick={() => setTest((t) => ({ ...t, safe: !t.safe }))}>No harm</button>
          {names.split('|').map((stage) => <button key={stage} type="button" style={button(false)} onClick={() => jump(stage)}>{`Go to ${stage}`}</button>)}
        </div>
      )}
    </div>
  );
}
