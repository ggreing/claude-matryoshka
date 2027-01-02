import type * as THREE from 'three';
import type { Cam } from './camera';
import type { Feel } from './feel';
import type { Hud } from './hud';
import type { Keys } from './keys';
import type { World } from './world';

/** What every part of a 3D game is given: the scene, what the parts share, the keys, the camera, the effects, the words on the screen. */
export interface Ctx {
  scene: THREE.Scene;
  world: World;
  keys: Keys;
  cam: Cam;
  feel: Feel;
  hud: Hud;
  /** Leave this stage for another (`'play'`, `'title'`, ...). Starting the stage you are in starts it again. */
  go: (stage: string) => void;
}

/**
 * One part of a game, in one file: the player, a kind of enemy, the level, the HUD, the rules.
 * The stage runs the parts in the order it lists them: all `create`, then `update` every frame.
 * A part that throws is switched off and reported by its name, and the rest of the game goes on.
 */
export interface Part {
  name: string;
  create?: (c: Ctx) => void;
  /** `dt` is the frame's time in seconds. Not called while the world holds still on a blow (`feel.stop`). */
  update?: (c: Ctx, dt: number) => void;
}
