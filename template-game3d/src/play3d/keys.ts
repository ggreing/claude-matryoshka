const MAP = {
  left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'],
  jump: ['Space'], attack: ['KeyJ', 'KeyX', 'KeyZ'], dash: ['ShiftLeft', 'ShiftRight', 'KeyK', 'KeyC'], use: ['KeyF', 'Enter'],
  start: ['Space', 'Enter'], camLeft: ['KeyQ'], camRight: ['KeyE'],
} as const;
export type KeyName = keyof typeof MAP;
const NAMES = new Map<string, KeyName[]>();
for (const [name, codes] of Object.entries(MAP) as [KeyName, readonly string[]][]) for (const code of codes) NAMES.set(code, [...(NAMES.get(code) ?? []), name]);

/**
 * The game's controls by what they do. Moving is on the arrow keys and on WASD, the camera
 * turns on Q and E (and by dragging). Ask by name, never by key code.
 */
export class Keys {
  private held = new Set<string>();
  /** When each control last went down, so that a tap that begins and ends within one frame is still heard. */
  private hit = new Map<KeyName, { at: number; frame: number }>();
  private frame = 0;
  private off: () => void;
  constructor(host: HTMLElement) {
    const typing = (e: KeyboardEvent) => { const t = e.target as HTMLElement | null; return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); };
    const down = (e: KeyboardEvent) => {
      const names = NAMES.get(e.code); if (!names || typing(e)) return;
      // The arrows and the space bar move the game, not the page.
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      if (!e.repeat) for (const n of names) this.hit.set(n, { at: performance.now(), frame: this.frame });
      this.held.add(e.code);
    };
    const up = (e: KeyboardEvent) => { this.held.delete(e.code); };
    const blur = () => { this.held.clear(); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur);
    this.off = () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
    void host;
  }
  /** Held down now. */
  down(name: KeyName): boolean { return MAP[name].some((code) => this.held.has(code)); }
  /**
   * Went down just now, however short the tap. Ask once a frame: the second ask says no. A press
   * nobody asked about within a quarter of a second is forgotten (or within two frames, when frames are slow).
   */
  pressed(name: KeyName): boolean { const hit = this.hit.get(name); if (!hit) return false; this.hit.delete(name); return performance.now() - hit.at < 250 || this.frame - hit.frame <= 2; }
  /** Called by the stage once a frame. */
  tick(): void { this.frame++; }
  /** -1, 0 or 1 from left and right. */
  get x(): number { return (this.down('left') ? -1 : 0) + (this.down('right') ? 1 : 0); }
  /** -1, 0 or 1 from up (forward, -1) and down (back, 1). */
  get y(): number { return (this.down('up') ? -1 : 0) + (this.down('down') ? 1 : 0); }
  /** -1, 0 or 1 from Q and E: the camera's turn. */
  get turn(): number { return (this.down('camLeft') ? -1 : 0) + (this.down('camRight') ? 1 : 0); }
  forget(): void { this.hit.clear(); }
  destroy(): void { this.off(); }
}
