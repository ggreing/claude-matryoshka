import type * as Phaser from 'phaser';

export type Pen = CanvasRenderingContext2D;

/**
 * A sheet of frames drawn in code, once, before the game starts: `draw` is called for each
 * frame with the pen moved to that frame's corner. Draw with gradients, curves and round
 * corners, a highlight and a shadow: flat rectangles read as placeholders.
 */
export function sheet(scene: Phaser.Scene, key: string, frameWidth: number, frameHeight: number, frames: number, draw: (pen: Pen, frame: number) => void): void {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, frameWidth * frames, frameHeight);
  if (!tex) return;
  const pen = tex.getContext();
  for (let i = 0; i < frames; i++) { pen.save(); pen.translate(i * frameWidth, 0); pen.beginPath(); pen.rect(0, 0, frameWidth, frameHeight); pen.clip(); draw(pen, i); pen.restore(); tex.add(i, 0, i * frameWidth, 0, frameWidth, frameHeight); }
  tex.refresh();
}

/**
 * A picture from a file, in a part's `preload`: one made of the user's sketch by `make_art`
 * (`/art/slime.png`), or a file the user put in `public/`. With `frame`, the file is a row of
 * frames of that size. Use it like a sheet drawn in code: `scene.add.sprite(x, y, key)`.
 */
export function file(scene: Phaser.Scene, key: string, url: string, frame?: { width: number; height: number }): void {
  if (scene.textures.exists(key)) return;
  if (frame) scene.load.spritesheet(key, url, { frameWidth: frame.width, frameHeight: frame.height }); else scene.load.image(key, url);
}

/** One picture drawn in code. */
export const picture = (scene: Phaser.Scene, key: string, width: number, height: number, draw: (pen: Pen) => void): void => sheet(scene, key, width, height, 1, draw);

/** An animation over frames of a sheet. `repeat` -1 goes round for ever. */
export function anim(scene: Phaser.Scene, key: string, sheetKey: string, from: number, to: number, rate = 10, repeat = -1): void {
  if (scene.anims.exists(key)) return;
  scene.anims.create({ key, frames: scene.anims.generateFrameNumbers(sheetKey, { start: from, end: to }), frameRate: rate, repeat });
}

/** A rounded box as a path, ready for `pen.fill()`. */
export const box = (pen: Pen, x: number, y: number, w: number, h: number, r: number): void => { pen.beginPath(); pen.roundRect(x, y, w, h, r); };
/** A top-to-bottom gradient as a fill style. */
export const shade = (pen: Pen, y0: number, y1: number, top: string, bottom: string): CanvasGradient => { const g = pen.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, top); g.addColorStop(1, bottom); return g; };
