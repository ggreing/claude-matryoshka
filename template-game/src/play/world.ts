import type * as Phaser from 'phaser';
import type { Grid } from './level';
import { own } from './own';

type Listener = (value: number, before: number) => void;

/** Numbers the parts share (score, lives, coins). The ones in `kept` outlive a stage: the score shown on the end screen. */
export class Store {
  private values = new Map<string, number>();
  private listeners = new Map<string, Listener[]>();
  get(key: string, otherwise = 0): number { return this.values.get(key) ?? otherwise; }
  set(key: string, value: number): void {
    const before = this.get(key);
    this.values.set(key, value);
    if (before !== value) for (const fn of this.listeners.get(key) ?? []) fn(value, before);
  }
  add(key: string, by = 1): number { this.set(key, this.get(key) + by); return this.get(key); }
  /** Called at once with the value as it is, and on every change after. */
  on(key: string, fn: Listener): void { this.listeners.set(key, [...(this.listeners.get(key) ?? []), fn]); fn(this.get(key), this.get(key)); }
  all(): Record<string, number> { return Object.fromEntries(this.values); }
  /** A new stage keeps the values and drops the listeners of the stage that ended. */
  quiet(): void { this.listeners.clear(); }
}

/**
 * What the parts of a stage share, so that no part imports another: named groups of things
 * (`solids`, `enemies`, `pickups`), the level's grid, the player, the numbers, and words said
 * between parts (`world.say('hurt', 1)`, `world.hear('hurt', fn)`).
 */
export class World {
  readonly store: Store;
  grid: Grid | null = null;
  player: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody | null = null;
  /** `play`, `won`, `over`, or a word of the game's own. Parts stop what they do when it is not `play`. */
  state = 'play';
  /**
   * Set from the test bar of the workspace's preview: while it is true nothing may harm the
   * player. The part that takes the player's life checks it before it does.
   */
  safe = false;
  private groups = new Map<string, Phaser.Physics.Arcade.Group | Phaser.Physics.Arcade.StaticGroup>();
  constructor(readonly scene: Phaser.Scene, store: Store) { this.store = store; }
  /** Things that move (enemies, shots). The same name gives the same group to every part. */
  group(name: string, config: Phaser.Types.Physics.Arcade.PhysicsGroupConfig = {}): Phaser.Physics.Arcade.Group {
    let g = this.groups.get(name);
    if (!g) { g = this.scene.physics.add.group(config); this.groups.set(name, g); }
    return g as Phaser.Physics.Arcade.Group;
  }
  /** Things that stand still (ground, walls, coins, spikes). */
  fixed(name: string): Phaser.Physics.Arcade.StaticGroup {
    let g = this.groups.get(name);
    if (!g) { g = this.scene.physics.add.staticGroup(); this.groups.set(name, g); }
    return g as Phaser.Physics.Arcade.StaticGroup;
  }
  /** Where the living things of every moving group are, for whoever watches the game from outside. */
  where(): Record<string, { x: number; y: number }[]> {
    const out: Record<string, { x: number; y: number }[]> = {};
    for (const [name, g] of this.groups) {
      if (!('defaults' in g)) continue;
      out[name] = (g.getChildren() as Phaser.GameObjects.Sprite[]).filter((o) => o.active).slice(0, 60).map((o) => ({ x: Math.round(o.x), y: Math.round(o.y) }));
    }
    return out;
  }
  say(word: string, ...args: unknown[]): void { this.scene.events.emit(`say:${word}`, ...args); }
  /**
   * Called whenever the word is said, for as long as this run of the stage lasts. A stage that
   * starts again starts with nobody listening: what listened in the run before is gone with it.
   */
  hear(word: string, fn: (...args: never[]) => void): void {
    const heard = own.later(fn);
    this.scene.events.on(`say:${word}`, heard);
    this.scene.events.once('shutdown', () => this.scene.events.off(`say:${word}`, heard));
  }
}
