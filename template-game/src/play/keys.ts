import * as Phaser from 'phaser';

const MAP = {
  left: ['LEFT', 'A'], right: ['RIGHT', 'D'], up: ['UP', 'W'], down: ['DOWN', 'S'],
  jump: ['SPACE', 'UP', 'W'], attack: ['X', 'J', 'Z'], dash: ['SHIFT', 'K', 'C'], start: ['SPACE', 'ENTER'],
} as const;
export type KeyName = keyof typeof MAP;

/** The game's controls by what they do, each on the arrow keys and on WASD. Ask by name, never by key code. */
export class Keys {
  private keys = new Map<KeyName, Phaser.Input.Keyboard.Key[]>();
  /** When each control last went down. Kept here because a tap that begins and ends within one frame leaves no trace in the engine's own keys. */
  private hit = new Map<KeyName, number>();
  constructor(scene: Phaser.Scene) {
    const kb = scene.input.keyboard;
    if (!kb) return;
    for (const [name, codes] of Object.entries(MAP) as [KeyName, readonly string[]][]) {
      const keys = codes.map((code) => kb.addKey(code, true, false)), went = () => { this.hit.set(name, performance.now()); };
      this.keys.set(name, keys);
      for (const k of keys) k.on('down', went);
      scene.events.once('shutdown', () => { for (const k of keys) k.off('down', went); });
    }
  }
  /** Held down now. */
  down(name: KeyName): boolean { return (this.keys.get(name) ?? []).some((k) => k.isDown); }
  /** Went down just now, however short the tap. Ask once a frame: the second ask says no. A press nobody asked about within a quarter of a second is forgotten. */
  pressed(name: KeyName): boolean { const at = this.hit.get(name); if (at === undefined) return false; this.hit.delete(name); return performance.now() - at < 250; }
  /** -1, 0 or 1 from left and right. */
  get x(): number { return (this.down('left') ? -1 : 0) + (this.down('right') ? 1 : 0); }
  /** -1, 0 or 1 from up and down. */
  get y(): number { return (this.down('up') ? -1 : 0) + (this.down('down') ? 1 : 0); }
}
