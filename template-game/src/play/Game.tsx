import { useEffect, useRef } from 'react';
import * as Phaser from 'phaser';
import { Feel } from './feel';
import { Keys } from './keys';
import type { Ctx, Part } from './part';
import { Store, World } from './world';

declare const reportError: ((error: unknown) => void) | undefined;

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
  const latest = useRef(stages); latest.current = stages;
  const names = Object.keys(stages).join('|');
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
    const all = names.split('|'), first = start && all.includes(start) ? start : all[0];
    // The stage the game opens on is the first the engine is given.
    const scenes = [first, ...all.filter((n) => n !== first)].map((name) => {
      return class extends Phaser.Scene {
        private c!: Ctx; private off = new Set<string>(); private began = 0;
        constructor() { super(name); }
        private parts(): Part[] { return latest.current[name] ?? []; }
        private each(when: 'preload' | 'create' | 'update', dt = 0) {
          for (const part of this.parts()) {
            if (this.off.has(part.name)) continue;
            try { if (when === 'update') part.update?.(this.c, dt); else part[when]?.(this.c); } catch (err) { this.off.add(part.name); tell(part.name, when, err); }
          }
        }
        init() {
          this.off.clear(); store.quiet(); this.began = this.time.now;
          this.c = { scene: this, world: new World(this, store), keys: new Keys(this), feel: new Feel(this), go: (stage) => { if (stage === name) this.scene.restart(); else this.scene.start(stage); } };
        }
        preload() { this.each('preload'); }
        create() { this.cameras.main.fadeIn(220); this.each('create'); }
        update(_t: number, delta: number) {
          this.each('update', Math.min(delta, 50) / 1000); this.c.feel.update();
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
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      physics: { default: 'arcade', arcade: { gravity: { x: 0, y: gravity } } },
      scene: scenes,
    });
    // The keys go to the game as soon as it is pressed or pointed at, without a click on it first.
    const focus = () => host.current?.querySelector('canvas')?.focus();
    host.current.addEventListener('pointerdown', focus);
    return () => { game.destroy(true); };
  }, [names, start, width, height, gravity, background, pixel]);
  // The picture keeps its shape and is as large as the window lets it be; the rest of the window is the surround.
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: around }}>
      <div ref={host} data-game tabIndex={0} style={{ width: '100%', maxWidth: `calc(100vh * ${width / height})`, aspectRatio: `${width} / ${height}`, background, outline: 'none', overflow: 'hidden' }} />
    </div>
  );
}
