import type * as Phaser from 'phaser';
import type { Feel } from './feel';
import type { Keys } from './keys';
import type { World } from './world';

/** What every part of a game is given: the scene it is in, what the parts share, the keys, the effects. */
export interface Ctx {
  scene: Phaser.Scene;
  world: World;
  keys: Keys;
  feel: Feel;
  /** Leave this stage for another (`'play'`, `'title'`, ...). Starting the stage you are in starts it again. */
  go: (stage: string) => void;
}

/**
 * One part of a game, in one file: the player, a kind of enemy, the level, the HUD, the rules.
 * The stage runs the parts in the order it lists them: all `preload`, then all `create`, then
 * `update` every frame. A part that throws is switched off and reported by its name, and the
 * rest of the game goes on.
 */
export interface Part {
  name: string;
  preload?: (c: Ctx) => void;
  create?: (c: Ctx) => void;
  /** `dt` is the frame's time in seconds. */
  update?: (c: Ctx, dt: number) => void;
}
