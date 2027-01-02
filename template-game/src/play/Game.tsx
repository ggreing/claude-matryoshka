import { useEffect, useRef, useState } from 'react';
import * as Phaser from 'phaser';
import { Feel } from './feel';
import { Keys } from './keys';
import { own } from './own';
import type { Ctx, Part } from './part';
import { Store, World } from './world';

declare const reportError: ((error: unknown) => void) | undefined;

/** Where a part was written, when the workspace's preview serves the app: it marks every part with its file and lines. */
const madeIn = (part: Part | undefined): string | null => { const at = (part as { __mx?: unknown } | undefined)?.__mx; return typeof at === 'string' ? at : null; };
type Thing = Phaser.GameObjects.GameObject & Partial<Phaser.GameObjects.Components.GetBounds & Phaser.GameObjects.Components.Visible & Phaser.GameObjects.Components.ScrollFactor> & { texture?: { key: string }; text?: string };
const MARKS = 90;

export interface GameProps {
  /** The stages of the game and the parts each is made of: `{ title: [Sky, Title], play: [Sky, Level, Player, Slimes, Hud] }`. */
  stages: Record<string, Part[]>;
  /** The stage the game opens on. Otherwise the first. */
  start?: string;
  /** The size of the game's picture, in its own pixels. The page scales it to fit. */
  width?: number;
  height?: number;
  /** How hard things fall. 0 for a game seen from above. */
  gravity?: number;
  background?: string;
  /** The colour of the page around the game, where the window is wider or taller than the picture. */
  around?: string;
  /** Pixel art: scaled without smoothing. */
  pixel?: boolean;
}

/** What the game says of itself, for the workspace and for a script that plays it: `window.__mxGame`. */
export interface Said { stage: string; state: string; seconds: number; fps: number; player: { x: number; y: number; vx: number; vy: number; floor: boolean } | null; store: Record<string, number>; /** Where the moving things of each group are. */ groups: Record<string, { x: number; y: number }[]>; grid: { tile: number; top: number; cols: number; rows: string[] } | null; errors: string[] }

/**
 * The game, as one element of the page. It runs each stage's parts in order, gives every part
 * the same `Ctx`, switches a part off when it throws (and reports it by name) so that one
 * broken part does not stop the game, and says how the game stands in `window.__mxGame`.
 */
export function Game({ stages, start, width = 960, height = 540, gravity = 1500, background = '#1d1b33', around = '#0c0b12', pixel = false }: GameProps) {
  const host = useRef<HTMLDivElement>(null);
  const marks = useRef<HTMLDivElement>(null);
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
  const live = useRef<{ game: Phaser.Game; stage: () => string } | null>(null);
  useEffect(() => {
    if (!host.current) return;
    const store = new Store(), errors: string[] = [];
    const told = new Set<string>();
    const tell = (part: string, when: string, err: unknown) => {
      const line = `${part} (${when}): ${err instanceof Error ? err.message : String(err)}`;
      if (told.has(line)) return; told.add(line); errors.push(line);
      const error = err instanceof Error ? err : new Error(String(err)); error.message = `Game part "${part}" failed in ${when}: ${error.message}`;
      if (typeof reportError === 'function') reportError(error); else console.error(error);
    };
    own.failed = (part, err) => tell(part.name, 'a later call', err);
    const all = names.split('|'), first = on.current && all.includes(on.current) ? on.current : start && all.includes(start) ? start : all[0];
    let lastMarks = 0; const pool: HTMLElement[] = [];
    // The stage the game opens on is the first the engine is given.
    const scenes = [first, ...all.filter((n) => n !== first)].map((name) => {
      return class extends Phaser.Scene {
        private c!: Ctx; private off = new Set<string>(); private began = 0;
        constructor() { super(name); }
        private parts(): Part[] { return latest.current[name] ?? []; }
        private each(when: 'preload' | 'create' | 'update', dt = 0) {
          for (const part of this.parts()) {
            if (this.off.has(part.name)) continue;
            try { own.run(part, () => { if (when === 'update') part.update?.(this.c, dt); else part[when]?.(this.c); }); } catch (err) { this.off.add(part.name); tell(part.name, when, err); }
          }
        }
        init() {
          this.off.clear(); store.quiet(); this.began = this.time.now; on.current = name;
          // Whatever is added to the scene belongs to the part that is running, also when it runs later.
          this.events.off('addedtoscene', this.claim, this).on('addedtoscene', this.claim, this);
          const add = this.physics.add as unknown as Record<string, unknown> & { mx?: boolean };
          if (!add.mx) {
            add.mx = true;
            for (const kind of ['overlap', 'collider']) { const was = (add[kind] as (...a: unknown[]) => unknown).bind(add); add[kind] = (a: unknown, b: unknown, hit: unknown, ask: unknown, scope: unknown) => was(a, b, own.later(hit), own.later(ask), scope); }
            const wait = this.time.delayedCall.bind(this.time); this.time.delayedCall = ((ms: number, fn: () => void, args?: unknown[], scope?: unknown) => wait(ms, own.later(fn), args, scope)) as typeof this.time.delayedCall;
          }
          this.c = { scene: this, world: new World(this, store), keys: new Keys(this), feel: new Feel(this), go: (stage) => { if (stage === name) this.scene.restart(); else this.scene.start(stage); } };
        }
        private claim(thing: object) { if (own.now && !own.of.has(thing)) own.of.set(thing, own.now); }
        /**
         * For the workspace: an unseen mark over each thing of the game that a marked part made,
         * saying which file made it. A memo left on a slime then goes to the file of the slimes,
         * and the pointer of the agent writing that file stands on a slime.
         */
        private mark() {
          const layer = marks.current; if (!layer || performance.now() - lastMarks < 120) return; lastMarks = performance.now();
          const cam = this.cameras.main, k = layer.clientWidth / width; let n = 0;
          for (const o of this.children.list as Thing[]) {
            if (n >= MARKS) break;
            const at = madeIn(own.of.get(o)); if (!at || !o.active || o.visible === false || typeof o.getBounds !== 'function' || o.type === 'ParticleEmitter') continue;
            const b = o.getBounds(), x = b.x - cam.scrollX * (o.scrollFactorX ?? 1), y = b.y - cam.scrollY * (o.scrollFactorY ?? 1);
            const l = Math.max(0, x), t = Math.max(0, y), r = Math.min(width, x + b.width), d = Math.min(height, y + b.height);
            if (r - l < 2 || d - t < 2) continue;
            let el = pool[n]; if (!el) { el = document.createElement('figure'); el.style.cssText = 'position:absolute;margin:0;'; layer.appendChild(el); pool[n] = el; }
            n++; el.style.display = ''; el.style.left = `${l * k}px`; el.style.top = `${t * k}px`; el.style.width = `${(r - l) * k}px`; el.style.height = `${(d - t) * k}px`;
            // The smaller of two things that overlap is the one meant: a wisp before the night it floats in.
            el.style.zIndex = String(1_000_000 - Math.min(999_999, Math.round((r - l) * (d - t))));
            if (el.getAttribute('data-mx') !== at) el.setAttribute('data-mx', at);
            const label = `${own.of.get(o)!.name}: ${typeof o.text === 'string' ? o.text.slice(0, 40) : o.texture?.key ?? o.type}`; if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
          }
          for (let i = n; i < pool.length; i++) pool[i]!.style.display = 'none';
        }
        preload() { this.each('preload'); }
        create() { this.cameras.main.fadeIn(220); this.each('create'); }
        update(_t: number, delta: number) {
          // The test bar: slower, and nothing harms the player.
          const rate = testNow.current.slow ? 0.35 : 1;
          if (this.tweens.timeScale !== rate) { this.tweens.timeScale = rate; this.time.timeScale = rate; this.anims.globalTimeScale = rate; this.physics.world.timeScale = 1 / rate; }
          this.c.world.safe = testNow.current.safe;
          this.each('update', (Math.min(delta, 50) / 1000) * rate); this.c.feel.update(); this.mark();
          const w = this.c.world, p = w.player, said: Said = {
            stage: name, state: w.state, seconds: (this.time.now - this.began) / 1000, fps: Math.round(this.game.loop.actualFps),
            player: p && p.active ? { x: p.x, y: p.y, vx: p.body.velocity.x, vy: p.body.velocity.y, floor: p.body.blocked.down } : null,
            store: store.all(), groups: w.where(), grid: w.grid ? { tile: w.grid.tile, top: w.grid.top, cols: w.grid.cols, rows: w.grid.rows.map((r) => r.join('')) } : null, errors,
          };
          (window as unknown as { __mxGame?: Said }).__mxGame = said;
          // A player that is no longer anywhere is a part's mistake that no exception shows.
          if (p && p.active && !(Number.isFinite(p.x) && Number.isFinite(p.y))) tell('player', 'update', new Error('the player has no place any more (its x or y is not a number)'));
        }
      };
    });
    const game = new Phaser.Game({
      type: Phaser.AUTO, parent: host.current, width, height, backgroundColor: background, pixelArt: pixel, banner: false,
      // The game never takes the keyboard by itself: in the workspace it is made again each time a part is
      // saved, and would take the keys from a memo the user is in the middle of writing.
      autoFocus: false,
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      physics: { default: 'arcade', arcade: { gravity: { x: 0, y: gravity } } },
      scene: scenes,
    });
    // The keys go to the game when it is pressed, and only then: inside the workspace's preview the frame
    // has to be given the keyboard, which a press on a canvas does not do by itself.
    const focus = () => { window.focus(); const canvas = host.current?.querySelector('canvas'); if (canvas) { canvas.tabIndex = -1; canvas.style.outline = 'none'; canvas.focus({ preventScroll: true }); } };
    host.current.addEventListener('pointerdown', focus);
    live.current = { game, stage: () => on.current ?? first! };
    // In the workspace's memo mode the marks take the press; otherwise presses go through to the game.
    const root = document.documentElement, picking = () => { if (marks.current) marks.current.style.pointerEvents = root.hasAttribute('data-mx-picking') ? 'auto' : 'none'; };
    const watch = new MutationObserver(picking); watch.observe(root, { attributes: true, attributeFilter: ['data-mx-picking'] }); picking();
    return () => { watch.disconnect(); live.current = null; for (const el of pool) el.remove(); game.destroy(true); };
  }, [names, start, width, height, gravity, background, pixel, version.current]);
  const pause = (paused: boolean) => { const l = live.current; if (l) { if (paused) l.game.scene.pause(l.stage()); else l.game.scene.resume(l.stage()); } setTest((t) => ({ ...t, paused })); };
  const jump = (stage: string) => { const l = live.current; if (!l) return; const from = l.stage(); setTest((t) => ({ ...t, paused: false })); if (from === stage) l.game.scene.getScene(from)?.scene.restart(); else { l.game.scene.stop(from); l.game.scene.start(stage); } host.current?.querySelector('canvas')?.focus(); };
  const button = (lit: boolean) => ({ font: '600 12px system-ui, sans-serif', padding: '4px 9px', border: '1px solid #3a3a46', background: lit ? '#e8e6df' : '#17161d', color: lit ? '#111' : '#c9c7d1', cursor: 'pointer' }) as const;
  // The picture keeps its shape and is as large as the window lets it be; the rest of the window is the surround.
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: around }}>
      <div ref={host} data-game tabIndex={0} style={{ position: 'relative', width: '100%', maxWidth: `calc(100vh * ${width / height})`, aspectRatio: `${width} / ${height}`, background, outline: 'none', overflow: 'hidden' }}>
        <div ref={marks} data-game-marks style={{ position: 'absolute', inset: 0, zIndex: 2, pointerEvents: 'none' }} />
      </div>
      {inWorkspace && (
        <div data-game-test style={{ position: 'fixed', left: 8, bottom: 8, zIndex: 3, display: 'flex', gap: 4, alignItems: 'center', opacity: 0.92 }}>
          <span style={{ font: '600 11px system-ui, sans-serif', color: '#8d8b98', marginRight: 2 }}>Test</span>
          <button type="button" style={button(test.paused)} aria-pressed={test.paused} onClick={() => pause(!test.paused)}>Pause</button>
          <button type="button" style={button(test.slow)} aria-pressed={test.slow} onClick={() => setTest((t) => ({ ...t, slow: !t.slow }))}>Slow</button>
          <button type="button" style={button(test.safe)} aria-pressed={test.safe} onClick={() => setTest((t) => ({ ...t, safe: !t.safe }))}>No harm</button>
          {names.split('|').map((stage) => <button key={stage} type="button" style={button(false)} onClick={() => jump(stage)}>{`Go to ${stage}`}</button>)}
        </div>
      )}
    </div>
  );
}
