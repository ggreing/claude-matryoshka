import * as Phaser from 'phaser';

const MAP = {
  left: ['LEFT', 'A'], right: ['RIGHT', 'D'], up: ['UP', 'W'], down: ['DOWN', 'S'],
  jump: ['SPACE', 'UP', 'W'], attack: ['X', 'J', 'Z'], dash: ['SHIFT', 'K', 'C'], start: ['SPACE', 'ENTER'],
} as const;
export type KeyName = keyof typeof MAP;

/** The game's controls by what they do, each on the arrow keys and on WASD. Ask by name, never by key code. */
export class Keys {
  private keys = new Map<KeyName, Phaser.Input.Keyboard.Key[]>();
  constructor(scene: Phaser.Scene) {
    const kb = scene.input.keyboard;
    if (!kb) return;
    for (const [name, codes] of Object.entries(MAP) as [KeyName, readonly string[]][]) this.keys.set(name, codes.map((code) => kb.addKey(code, true, false)));
  }
  /** Held down now. */
  down(name: KeyName): boolean { return (this.keys.get(name) ?? []).some((k) => k.isDown); }
  /** Went down since the last frame. Ask once a frame: the second ask says no. */
  pressed(name: KeyName): boolean { let hit = false; for (const k of this.keys.get(name) ?? []) if (Phaser.Input.Keyboard.JustDown(k)) hit = true; return hit; }
  /** -1, 0 or 1 from left and right. */
  get x(): number { return (this.down('left') ? -1 : 0) + (this.down('right') ? 1 : 0); }
  /** -1, 0 or 1 from up and down. */
  get y(): number { return (this.down('up') ? -1 : 0) + (this.down('down') ? 1 : 0); }
}
