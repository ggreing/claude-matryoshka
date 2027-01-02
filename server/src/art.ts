import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

/**
 * Pictures for the app from the user's own sketches.
 *
 * The user puts drawings in `sketches/` (a scan, a phone photo of paper, a rough PNG). A
 * sketch becomes a picture the app can use: the paper is taken away, the drawing is cut to its
 * edges and sized, and a row of poses becomes the frames of an animation. With ComfyUI running
 * on the user's computer, the sketch can first be redrawn as an illustration that keeps its
 * shapes. Nothing here needs a program besides Node; ComfyUI is used only when asked for.
 */

/** A picture in memory: RGBA, four bytes a pixel. */
export interface Pic {
  width: number;
  height: number;
  data: Uint8Array;
}

export class ArtError extends Error {}

export const SKETCHES = 'sketches';
export const MADE = 'public/art';
const KINDS = /\.(png|jpe?g)$/i;

export function decode(buf: Buffer): Pic {
  try {
    if (buf[0] === 0x89 && buf[1] === 0x50) {
      const png = PNG.sync.read(buf);
      return { width: png.width, height: png.height, data: new Uint8Array(png.data) };
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      const img = jpeg.decode(buf, { useTArray: true, maxMemoryUsageInMB: 512 });
      return { width: img.width, height: img.height, data: new Uint8Array(img.data) };
    }
  } catch (err) {
    throw new ArtError(`The picture could not be read: ${err instanceof Error ? err.message : String(err)}`);
  }
  throw new ArtError('The picture is neither a PNG nor a JPEG.');
}

export function encode(pic: Pic): Buffer {
  const png = new PNG({ width: pic.width, height: pic.height });
  png.data = Buffer.from(pic.data.buffer, pic.data.byteOffset, pic.data.byteLength);
  return PNG.sync.write(png);
}

const blank = (width: number, height: number): Pic => ({ width, height, data: new Uint8Array(width * height * 4) });

/** Is some of it see-through already? Then its maker cut it out, and the paper is not looked for. */
function cutAlready(pic: Pic): boolean {
  let clear = 0;
  for (let i = 3; i < pic.data.length; i += 4) if (pic.data[i]! < 250) clear++;
  return clear > (pic.width * pic.height) / 100;
}

/**
 * Takes the paper away. The paper's colour is what most of the border is; from the border
 * inward, everything near that colour goes. A photo of paper is lighter on one side than the
 * other, so a pixel also counts as paper when it is close to the paper pixel beside it. What
 * is enclosed by the drawing's lines stays, also where it is as white as the paper: the white
 * of an eye, the inside of an outlined figure.
 */
export function cutOut(pic: Pic, tolerance = 42): Pic {
  if (cutAlready(pic)) return pic;
  const { width: w, height: h } = pic;
  const d = new Uint8Array(pic.data);
  const border: number[][] = [[], [], []];
  const take = (x: number, y: number) => { const i = (y * w + x) * 4; for (let c = 0; c < 3; c++) border[c]!.push(d[i + c]!); };
  for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 200))) { take(x, 0); take(x, h - 1); }
  for (let y = 0; y < h; y += Math.max(1, Math.floor(h / 200))) { take(0, y); take(w - 1, y); }
  const paper = border.map((list) => list.sort((a, b) => a - b)[list.length >> 1]!);
  const far = (i: number, r: number, g: number, b: number) => Math.abs(d[i]! - r) + Math.abs(d[i + 1]! - g) + Math.abs(d[i + 2]! - b);
  const gone = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const visit = (p: number, from: number) => {
    if (gone[p]) return;
    const i = p * 4;
    const toPaper = far(i, paper[0]!, paper[1]!, paper[2]!);
    const near = toPaper < tolerance * 3 || (from >= 0 && toPaper < tolerance * 7 && far(i, d[from * 4]!, d[from * 4 + 1]!, d[from * 4 + 2]!) < 14);
    if (!near) return;
    gone[p] = 1;
    queue[tail++] = p;
  };
  for (let x = 0; x < w; x++) { visit(x, -1); visit((h - 1) * w + x, -1); }
  for (let y = 0; y < h; y++) { visit(y * w, -1); visit(y * w + w - 1, -1); }
  while (head < tail) {
    const p = queue[head++]!;
    const x = p % w;
    if (x > 0) visit(p - 1, p);
    if (x < w - 1) visit(p + 1, p);
    if (p >= w) visit(p - w, p);
    if (p < w * (h - 1)) visit(p + w, p);
  }
  for (let p = 0; p < w * h; p++) {
    if (gone[p]) { d[p * 4 + 3] = 0; continue; }
    // The edge of what stays is softened where it is nearly paper, so no pale rim is left.
    const x = p % w;
    const edge = (x > 0 && gone[p - 1]) || (x < w - 1 && gone[p + 1]) || (p >= w && gone[p - w]) || (p < w * (h - 1) && gone[p + w]);
    if (edge) d[p * 4 + 3] = Math.min(255, Math.round((255 * far(p * 4, paper[0]!, paper[1]!, paper[2]!)) / (tolerance * 6)));
  }
  return { width: w, height: h, data: d };
}

/** The box around everything that is not see-through, or null when nothing is there. */
export function boxOf(pic: Pic): { x: number; y: number; w: number; h: number } | null {
  let x0 = pic.width;
  let y0 = pic.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < pic.height; y++) {
    for (let x = 0; x < pic.width; x++) {
      if (pic.data[(y * pic.width + x) * 4 + 3]! < 24) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function crop(pic: Pic, x: number, y: number, w: number, h: number): Pic {
  const out = blank(w, h);
  for (let row = 0; row < h; row++) {
    const sy = y + row;
    if (sy < 0 || sy >= pic.height) continue;
    const sx0 = Math.max(0, x);
    const sx1 = Math.min(pic.width, x + w);
    if (sx1 <= sx0) continue;
    out.data.set(pic.data.subarray((sy * pic.width + sx0) * 4, (sy * pic.width + sx1) * 4), (row * w + (sx0 - x)) * 4);
  }
  return out;
}

/** To another size. Colours are weighed by how solid they are, so a see-through edge does not darken. */
export function resize(pic: Pic, width: number, height: number): Pic {
  width = Math.max(1, Math.round(width));
  height = Math.max(1, Math.round(height));
  if (width === pic.width && height === pic.height) return pic;
  const out = blank(width, height);
  const fx = pic.width / width;
  const fy = pic.height / height;
  for (let y = 0; y < height; y++) {
    const y0 = y * fy;
    const y1 = Math.max(y0 + 1e-6, (y + 1) * fy);
    for (let x = 0; x < width; x++) {
      const x0 = x * fx;
      const x1 = Math.max(x0 + 1e-6, (x + 1) * fx);
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      // Every source pixel the new one covers, by how much of it is covered. Made larger, that is the one pixel under it.
      for (let sy = Math.floor(y0); sy < Math.min(pic.height, Math.ceil(y1)); sy++) {
        const wy = Math.min(y1, sy + 1) - Math.max(y0, sy);
        for (let sx = Math.floor(x0); sx < Math.min(pic.width, Math.ceil(x1)); sx++) {
          const weight = wy * (Math.min(x1, sx + 1) - Math.max(x0, sx));
          const i = (sy * pic.width + sx) * 4;
          const alpha = pic.data[i + 3]! * weight;
          r += pic.data[i]! * alpha;
          g += pic.data[i + 1]! * alpha;
          b += pic.data[i + 2]! * alpha;
          a += alpha;
          n += weight;
        }
      }
      const o = (y * width + x) * 4;
      if (a > 0) { out.data[o] = Math.round(r / a); out.data[o + 1] = Math.round(g / a); out.data[o + 2] = Math.round(b / a); }
      out.data[o + 3] = n > 0 ? Math.round(a / n) : 0;
    }
  }
  return out;
}

/** On white paper, with nothing see-through: what an image model is given. */
export function onWhite(pic: Pic): Pic {
  const out = blank(pic.width, pic.height);
  for (let i = 0; i < pic.data.length; i += 4) {
    const a = pic.data[i + 3]! / 255;
    for (let c = 0; c < 3; c++) out.data[i + c] = Math.round(pic.data[i + c]! * a + 255 * (1 - a));
    out.data[i + 3] = 255;
  }
  return out;
}

/**
 * Makes a picture repeat without a seam. The picture is laid over itself moved by half its
 * size: near its edges, where it would not meet its neighbour, the moved copy shows, whose own
 * edges lie in the middle, under the unmoved picture. Its left edge then goes on from its
 * right, and its top from its bottom.
 */
export function seamless(pic: Pic, band = 0.28): Pic {
  const { width: w, height: h } = pic;
  const out = blank(w, h);
  const ramp = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };
  for (let y = 0; y < h; y++) {
    const wy = ramp(Math.min(y + 0.5, h - y - 0.5) / (h * band));
    const sy = (y + (h >> 1)) % h;
    for (let x = 0; x < w; x++) {
      const k = Math.min(wy, ramp(Math.min(x + 0.5, w - x - 0.5) / (w * band)));
      const a = (y * w + x) * 4;
      const b = (sy * w + ((x + (w >> 1)) % w)) * 4;
      for (let c = 0; c < 4; c++) out.data[a + c] = Math.round(pic.data[a + c]! * k + pic.data[b + c]! * (1 - k));
    }
  }
  return out;
}

export type ArtKind = 'sprite' | 'background' | 'tile' | 'texture';
export interface Made {
  pic: Pic;
  /** The size of one frame, and how many there are side by side. */
  frameWidth: number;
  frameHeight: number;
  frames: number;
}

/**
 * A picture the app can use, from a sketch or from an illustration made of one.
 * - `sprite`: the paper goes, the drawing is cut to its edges and fits inside `width` by `height`.
 *   With `frames`, the sketch is a row of that many poses of equal width: each becomes a frame,
 *   all cut by the same box, so what moves between poses still moves.
 * - `background`: fills `width` by `height`, cut at the sides or at top and bottom.
 * - `tile`: exactly `width` by `height`, to be repeated.
 * - `texture`: a surface for a 3D thing: fills `width` by `height` and is made to repeat without a seam.
 */
export function make(source: Pic, o: { kind: ArtKind; width?: number; height?: number; frames?: number; tolerance?: number }): Made {
  if (o.kind === 'background') {
    const width = o.width ?? 960;
    const height = o.height ?? 540;
    const k = Math.max(width / source.width, height / source.height);
    const sized = resize(source, Math.ceil(source.width * k), Math.ceil(source.height * k));
    return { pic: crop(sized, Math.floor((sized.width - width) / 2), Math.floor((sized.height - height) / 2), width, height), frameWidth: width, frameHeight: height, frames: 1 };
  }
  if (o.kind === 'texture') {
    const width = o.width ?? 512;
    const height = o.height ?? width;
    const k = Math.max(width / source.width, height / source.height);
    const sized = resize(onWhite(source), Math.ceil(source.width * k), Math.ceil(source.height * k));
    return { pic: seamless(crop(sized, Math.floor((sized.width - width) / 2), Math.floor((sized.height - height) / 2), width, height)), frameWidth: width, frameHeight: height, frames: 1 };
  }
  if (o.kind === 'tile') {
    const width = o.width ?? 64;
    const height = o.height ?? width;
    return { pic: resize(source, width, height), frameWidth: width, frameHeight: height, frames: 1 };
  }
  const frames = Math.max(1, Math.min(32, Math.floor(o.frames ?? 1)));
  const clean = cutOut(source, o.tolerance);
  const cell = Math.floor(clean.width / frames);
  if (cell < 4) throw new ArtError(`The sketch is too narrow for ${frames} frames.`);
  const poses = Array.from({ length: frames }, (_, i) => crop(clean, i * cell, 0, cell, clean.height));
  // One box for all the poses: the smallest that holds every one of them.
  let box: { x: number; y: number; w: number; h: number } | null = null;
  for (const pose of poses) {
    const b = boxOf(pose);
    if (!b) continue;
    if (!box) { box = b; continue; }
    const x = Math.min(box.x, b.x);
    const y = Math.min(box.y, b.y);
    box = { x, y, w: Math.max(box.x + box.w, b.x + b.w) - x, h: Math.max(box.y + box.h, b.y + b.h) - y };
  }
  if (!box) throw new ArtError('Nothing is left of the sketch once the paper is taken away. Is it drawn in a colour close to the paper? Try a lower tolerance, or a darker line.');
  const k = Math.min((o.width ?? 96) / box.w, (o.height ?? 96) / box.h);
  const fw = Math.max(1, Math.round(box.w * k));
  const fh = Math.max(1, Math.round(box.h * k));
  const out = blank(fw * frames, fh);
  poses.forEach((pose, i) => {
    const frame = resize(crop(pose, box!.x, box!.y, box!.w, box!.h), fw, fh);
    for (let y = 0; y < fh; y++) out.data.set(frame.data.subarray(y * fw * 4, (y + 1) * fw * 4), (y * fw * frames + i * fw) * 4);
  });
  return { pic: out, frameWidth: fw, frameHeight: fh, frames };
}

// ---- the project's folders

const safeName = (name: string): string => {
  const clean = name.trim().toLowerCase().replace(/\.(png|jpe?g)$/i, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!clean) throw new ArtError('The picture needs a name of letters and digits ("hero", "slime", "night-sky").');
  return clean.slice(0, 40);
};

/** A file of the sketches folder by its name, never one outside it. */
function sketchFile(projectDir: string, sketch: string): string {
  const dir = path.join(projectDir, SKETCHES);
  const file = path.resolve(dir, sketch);
  if (path.dirname(file) !== dir || !KINDS.test(file) || !fs.existsSync(file)) {
    throw new ArtError(`There is no sketch "${sketch}" in ${SKETCHES}/. Call list_sketches for the ones there are. A sketch is a PNG or a JPEG.`);
  }
  return file;
}

export interface SketchInfo { file: string; width: number; height: number; made: string[] }

/** The sketches the user put in the project, and the pictures already made of each. */
export function listSketches(projectDir: string): SketchInfo[] {
  const dir = path.join(projectDir, SKETCHES);
  if (!fs.existsSync(dir)) return [];
  const made = readManifest(projectDir);
  return fs.readdirSync(dir).filter((f) => KINDS.test(f)).sort().slice(0, 200).map((file) => {
    let width = 0;
    let height = 0;
    try { ({ width, height } = decode(fs.readFileSync(path.join(dir, file)))); } catch { /* listed all the same: the tool says why when it is used */ }
    return { file, width, height, made: Object.values(made).filter((m) => m.sketch === file).map((m) => m.file) };
  });
}

export interface MadeRecord { name: string; file: string; sketch: string; kind: ArtKind; width: number; height: number; frameWidth: number; frameHeight: number; frames: number; with: 'sketch' | 'comfy'; prompt?: string; candidates?: string[] }

const manifestFile = (projectDir: string) => path.join(projectDir, MADE, 'art.json');
export function readManifest(projectDir: string): Record<string, MadeRecord> {
  try { return JSON.parse(fs.readFileSync(manifestFile(projectDir), 'utf8')) as Record<string, MadeRecord>; } catch { return {}; }
}

export interface MakeOptions {
  /** The sketch it is made of. Without one, ComfyUI draws a surface from the words alone (`texture` only). */
  sketch?: string;
  name?: string;
  kind?: ArtKind;
  width?: number;
  height?: number;
  frames?: number;
  tolerance?: number;
  with?: 'sketch' | 'comfy';
  /** What the illustration should be, for ComfyUI: "a small green slime, flat colours, thick outline". */
  prompt?: string;
  /** How far ComfyUI may go from the sketch: 0.3 keeps it closely, 0.8 keeps little. */
  freedom?: number;
  candidates?: number;
  /** Use an earlier candidate (2, 3, ...) of this name as the picture, without making anything new. */
  pick?: number;
}

/** Makes the picture and writes it where the app serves it from: `public/art/<name>.png`, at `/art/<name>.png`. */
export async function makeArt(projectDir: string, o: MakeOptions, comfyUrl: string): Promise<MadeRecord> {
  const kind = o.kind ?? 'sprite';
  if (!o.sketch && !o.name) throw new ArtError('The picture needs a sketch, or a name and words to be drawn from.');
  const name = safeName(o.name ?? o.sketch!);
  const dir = path.join(projectDir, MADE);
  const manifest = readManifest(projectDir);
  const rel = `${MADE}/${name}.png`;
  const others = path.join(dir, 'candidates');
  const shape = { kind, width: o.width, height: o.height, frames: o.frames, tolerance: o.tolerance };
  fs.mkdirSync(dir, { recursive: true });

  if (o.pick !== undefined) {
    const before = manifest[name];
    const from = before?.candidates?.[o.pick - 1];
    if (!before || !from || !fs.existsSync(path.join(projectDir, from))) throw new ArtError(`There is no candidate ${o.pick} of "${name}". ${before?.candidates?.length ? `It has ${before.candidates.length}.` : 'Candidates come from make_art with "comfy".'}`);
    fs.copyFileSync(path.join(projectDir, from), path.join(projectDir, rel));
    return before;
  }

  if (!o.sketch && !(kind === 'texture' && o.with === 'comfy')) throw new ArtError('Only a texture can be made without a sketch, and only by ComfyUI (kind "texture", with "comfy", and a prompt). Draw a sketch first with draw_sketch, or use one of the user\'s.');
  const source = o.sketch ? decode(fs.readFileSync(sketchFile(projectDir, o.sketch))) : null;
  let made: Made;
  let candidates: string[] | undefined;
  if ((o.with ?? 'sketch') === 'comfy') {
    const count = Math.max(1, Math.min(4, Math.floor(o.candidates ?? 3)));
    const words = o.prompt ?? name.replace(/-/g, ' ');
    let pictures: Pic[];
    if (source) {
      const found = flowFor(projectDir, 'illustrate')!;
      const lines = found.own ? null : await linesFlow(projectDir, comfyUrl);
      // With a model that follows lines, the sketch's lines are the frame and everything else is drawn anew: the more freedom, the looser the hold.
      pictures = lines
        ? await comfy({ url: comfyUrl, sketch: source, prompt: words, size: drawSize(source), hold: Math.max(0.3, Math.min(1.2, 1.4 - (o.freedom ?? 0.6))), count, workflow: lines, own: false })
        : await comfy({ url: comfyUrl, sketch: source, prompt: words, freedom: o.freedom ?? 0.6, count, workflow: found.own ? found.flow : null });
    } else {
      const found = flowFor(projectDir, 'texture');
      if (!found) throw new ArtError(`Matryoshka's workflow for surfaces (comfy/texture.json) is not there. Put one of your own in ${SKETCHES}/workflows/texture.json.`);
      pictures = await comfy({ url: comfyUrl, prompt: words, count, workflow: found.flow, own: found.own });
    }
    const all = pictures.map((p) => make(p, shape));
    fs.mkdirSync(others, { recursive: true });
    candidates = all.map((m, i) => { const file = `${MADE}/candidates/${name}-${i + 1}.png`; fs.writeFileSync(path.join(projectDir, file), encode(m.pic)); return file; });
    made = all[0]!;
  } else {
    made = make(source!, shape);
  }
  fs.writeFileSync(path.join(projectDir, rel), encode(made.pic));
  const record: MadeRecord = { name, file: rel, sketch: o.sketch ?? '', kind, width: made.pic.width, height: made.pic.height, frameWidth: made.frameWidth, frameHeight: made.frameHeight, frames: made.frames, with: o.with ?? 'sketch', ...(o.prompt ? { prompt: o.prompt } : {}), ...(candidates ? { candidates } : {}) };
  manifest[name] = record;
  fs.writeFileSync(manifestFile(projectDir), `${JSON.stringify(manifest, null, 2)}\n`);
  return record;
}

// ---- ComfyUI, on the user's own computer

export const COMFY_DEFAULT = 'http://127.0.0.1:8188';

/** The address ComfyUI is asked at: the user's own setting, or the program's usual place on this computer. */
export function comfyAddress(env: NodeJS.ProcessEnv = process.env): string {
  const set = env.MATRYOSHKA_COMFY_URL?.trim();
  if (!set) return COMFY_DEFAULT;
  try {
    const url = new URL(set);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin;
  } catch { /* below */ }
  throw new ArtError('MATRYOSHKA_COMFY_URL is not an http address.');
}

async function ask(url: string, init?: RequestInit, ms = 8000): Promise<Response> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: stop.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Is ComfyUI running there? Answers quickly either way. */
export async function comfyUp(url: string): Promise<boolean> {
  try {
    return (await ask(`${url}/system_stats`, undefined, 1500)).ok;
  } catch {
    return false;
  }
}

export type Flow = Record<string, { class_type?: string; inputs?: Record<string, unknown> }>;
/** What a workflow is for: words to a sketch, a sketch to an illustration, words to a surface, a picture to a 3D shape. */
export type Purpose = 'sketch' | 'illustrate' | 'lines' | 'texture' | 'shape';
export const PURPOSES: Purpose[] = ['sketch', 'illustrate', 'lines', 'texture', 'shape'];

let flowsDir: string | null = null;
/** Where the workflows that come with Matryoshka are (its `comfy/` folder). */
export function setFlowsDir(dir: string | null): void {
  flowsDir = dir;
}

function parseFlow(file: string, called: string): Flow {
  try {
    const flow = JSON.parse(fs.readFileSync(file, 'utf8')) as Flow;
    if (Object.values(flow).some((node) => typeof node?.class_type === 'string')) return flow;
  } catch { /* below */ }
  throw new ArtError(`${called} is not a ComfyUI workflow in API format. In ComfyUI, export it with "Save (API Format)".`);
}

/**
 * The workflow for a purpose: the user's own when the project has one
 * (`sketches/workflows/<purpose>.json`, or `sketches/workflow.json` for an illustration),
 * otherwise the one that comes with Matryoshka.
 */
export function flowFor(projectDir: string, purpose: Purpose): { flow: Flow; own: boolean } | null {
  const own = [`${SKETCHES}/workflows/${purpose}.json`, ...(purpose === 'illustrate' ? [`${SKETCHES}/workflow.json`] : [])];
  for (const rel of own) if (fs.existsSync(path.join(projectDir, rel))) return { flow: parseFlow(path.join(projectDir, rel), rel), own: true };
  const file = flowsDir ? path.join(flowsDir, `${purpose}.json`) : null;
  if (file && fs.existsSync(file)) return { flow: parseFlow(file, `comfy/${purpose}.json`), own: false };
  return purpose === 'illustrate' ? { flow: defaultWorkflow('{model}'), own: false } : null;
}

/** The size a sketch is drawn at: about a million points, its own proportions, in steps of 64. */
export function drawSize(pic: { width: number; height: number }): [number, number] {
  const by = Math.sqrt((1024 * 1024) / Math.max(1, pic.width * pic.height));
  const step = (n: number) => Math.max(512, Math.min(1536, Math.round((n * by) / 64) * 64));
  return [step(pic.width), step(pic.height)];
}

/**
 * The workflow that draws along a sketch's lines (`comfy/lines.json`), when this ComfyUI can run it:
 * it has the nodes and a ControlNet model for lines. Otherwise null, and the sketch is drawn over instead.
 */
export async function linesFlow(projectDir: string, url: string): Promise<Flow | null> {
  const found = flowFor(projectDir, 'lines');
  if (!found) return null;
  try {
    if ((await missingNodes(url, found.flow)).length) return null;
    await withModels(url, found.flow);
    return found.flow;
  } catch { return null; }
}

const NEGATIVE = 'photo, photograph, 3d render, text, watermark, signature, frame, border, blurry, cropped, extra limbs, busy background';

/**
 * The graph for an illustration when no file is at hand: the sketch is the start of the picture
 * (image to image), so its shapes and its place on the paper are kept, on a plain background
 * that can be taken away afterwards. `comfy/illustrate.json` is this graph.
 */
export function defaultWorkflow(model: string): Flow {
  return {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: model } },
    '2': { class_type: 'LoadImage', inputs: { image: '' } },
    '3': { class_type: 'VAEEncode', inputs: { pixels: ['2', 0], vae: ['1', 2] } },
    '4': { class_type: 'CLIPTextEncode', inputs: { text: '{prompt}', clip: ['1', 1] } },
    '5': { class_type: 'CLIPTextEncode', inputs: { text: '{negative}', clip: ['1', 1] } },
    '6': { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['4', 0], negative: ['5', 0], latent_image: ['3', 0], seed: 0, steps: 24, cfg: 6.5, sampler_name: 'euler', scheduler: 'normal', denoise: 0.6 } },
    '7': { class_type: 'VAEDecode', inputs: { samples: ['6', 0], vae: ['1', 2] } },
    '8': { class_type: 'SaveImage', inputs: { images: ['7', 0], filename_prefix: 'matryoshka' } },
  };
}

/** The workflow with this run's picture, words and seed put in: every LoadImage, every `{prompt}` and `{negative}`, every seed. */
export function fillWorkflow(flow: Flow, o: { image?: string; prompt: string; seed: number; freedom?: number; size?: [number, number]; hold?: number }): Record<string, unknown> {
  const out = JSON.parse(JSON.stringify(flow)) as Flow;
  for (const node of Object.values(out)) {
    if (!node || typeof node !== 'object' || !node.inputs) continue;
    if (node.class_type === 'LoadImage' && o.image !== undefined) node.inputs.image = o.image;
    if (node.class_type === 'ImageScale' && o.size) { node.inputs.width = o.size[0]; node.inputs.height = o.size[1]; }
    if (node.class_type === 'ControlNetApplyAdvanced' && o.hold !== undefined) node.inputs.strength = o.hold;
    for (const [key, value] of Object.entries(node.inputs)) {
      if (typeof value === 'string' && (value.includes('{prompt}') || value.includes('{negative}'))) node.inputs[key] = value.replaceAll('{prompt}', o.prompt).replaceAll('{negative}', NEGATIVE);
      else if ((key === 'seed' || key === 'noise_seed') && typeof value === 'number') node.inputs[key] = o.seed;
      else if (key === 'denoise' && typeof value === 'number' && o.freedom !== undefined) node.inputs[key] = o.freedom;
    }
  }
  return out;
}

const MODEL = /^\{model(?::([^}]+))?\}$/;

/** The names ComfyUI offers for one input of one kind of node: its list of model files. */
async function offered(url: string, kind: string, input: string): Promise<string[]> {
  type Spec = Record<string, unknown[]>;
  const info = (await (await ask(`${url}/object_info/${encodeURIComponent(kind)}`)).json()) as Record<string, { input?: { required?: Spec; optional?: Spec } }>;
  const entry = info[kind]?.input?.required?.[input] ?? info[kind]?.input?.optional?.[input];
  const names = Array.isArray(entry?.[0]) ? entry[0] : (entry?.[1] as { options?: unknown } | undefined)?.options;
  return Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string') : [];
}

/** Every `{model}` of a workflow becomes a model file ComfyUI has: the one the user named, or the first that fits. */
export async function withModels(url: string, flow: Flow): Promise<Flow> {
  const out = JSON.parse(JSON.stringify(flow)) as Flow;
  const wanted = process.env.MATRYOSHKA_COMFY_MODEL?.trim();
  for (const node of Object.values(out)) {
    for (const [key, value] of Object.entries(node?.inputs ?? {})) {
      const m = typeof value === 'string' ? MODEL.exec(value) : null;
      if (!m || !node.class_type) continue;
      const names = await offered(url, node.class_type, key);
      const words = m[1]?.toLowerCase().split('|');
      const fit = words ? names.filter((n) => words.some((w) => n.toLowerCase().includes(w))) : names;
      const model = wanted && fit.includes(wanted) ? wanted : fit[0];
      if (!model) {
        throw new ArtError(
          words
            ? `ComfyUI has no model for this step: ${node.class_type} needs a file whose name contains "${words.join('" or "')}" (it has ${names.length === 0 ? 'none' : names.slice(0, 6).join(', ')}). comfy/README.md of Matryoshka says which to download, or export a workflow of your own to ${SKETCHES}/workflows/.`
            : `ComfyUI has no model to draw with (${node.class_type}). Put one in its models/checkpoints folder, or export a workflow of your own to ${SKETCHES}/workflows/ ("Save (API Format)").`,
        );
      }
      node.inputs![key] = model;
    }
  }
  return out;
}

/** The kinds of node a workflow uses that this ComfyUI does not have. */
export async function missingNodes(url: string, flow: Flow): Promise<string[]> {
  const kinds = [...new Set(Object.values(flow).map((node) => node?.class_type).filter((k): k is string => typeof k === 'string'))];
  const there = await Promise.all(kinds.map(async (kind) => { try { const r = await ask(`${url}/object_info/${encodeURIComponent(kind)}`); return r.ok && kind in ((await r.json()) as object); } catch { return false; } }));
  return kinds.filter((_, i) => !there[i]);
}

async function upload(url: string, pic: Pic): Promise<string> {
  // The model is given the picture on white, no larger than 1024 on its long side, in sizes it can work with.
  const k = Math.min(1, 1024 / Math.max(pic.width, pic.height));
  const round8 = (v: number) => Math.max(64, Math.round((v * k) / 8) * 8);
  const given = encode(onWhite(resize(pic, round8(pic.width), round8(pic.height))));
  const form = new FormData();
  form.append('image', new Blob([new Uint8Array(given)], { type: 'image/png' }), `matryoshka-${Date.now()}.png`);
  form.append('overwrite', 'true');
  const up = await ask(`${url}/upload/image`, { method: 'POST', body: form }, 30_000);
  if (!up.ok) throw new ArtError(`ComfyUI did not take the picture (${up.status}).`);
  const uploaded = (await up.json()) as { name: string; subfolder?: string };
  return uploaded.subfolder ? `${uploaded.subfolder}/${uploaded.name}` : uploaded.name;
}

async function queue(url: string, prompt: Record<string, unknown>): Promise<string> {
  const queued = await ask(`${url}/prompt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt, client_id: 'matryoshka' }) }, 30_000);
  if (!queued.ok) throw new ArtError(`ComfyUI refused the workflow (${queued.status}): ${(await queued.text()).slice(0, 600)}`);
  return ((await queued.json()) as { prompt_id: string }).prompt_id;
}

const WANTED = { picture: /\.(png|jpe?g)$/i, shape: /\.glb$/i };

/** What a queued workflow saved, once it has: null while it is still running at `until`. */
async function saved(url: string, id: string, want: keyof typeof WANTED, until: number, every = 500): Promise<Buffer | null> {
  type File = { filename: string; subfolder?: string; type?: string };
  for (;;) {
    // While ComfyUI loads a large model or builds a shape it may not answer for a while: that is not a failure.
    let history: Record<string, { outputs?: Record<string, Record<string, unknown>>; status?: { status_str?: string } }>;
    try { history = (await (await ask(`${url}/history/${id}`)).json()) as typeof history; } catch {
      if (Date.now() > until) return null;
      await new Promise((done) => setTimeout(done, Math.max(every, 1000)));
      continue;
    }
    const entry = history[id];
    if (entry?.status?.status_str === 'error') throw new ArtError('ComfyUI could not run the workflow. Its own window says why.');
    if (entry?.outputs) {
      // Whatever node saved it, under whatever name: the first file of the kind that is wanted.
      const files = Object.values(entry.outputs).flatMap((node) => Object.values(node)).flatMap((list) => (Array.isArray(list) ? list : [])).filter((f): f is File => typeof (f as File)?.filename === 'string');
      const found = files.find((f) => WANTED[want].test(f.filename));
      if (!found) throw new ArtError(want === 'shape' ? 'The workflow ran and saved no .glb file. It needs a SaveGLB node.' : 'The workflow ran and saved no picture. It needs a SaveImage node.');
      const view = await ask(`${url}/view?${new URLSearchParams({ filename: found.filename, subfolder: found.subfolder ?? '', type: found.type ?? 'output' })}`, undefined, 60_000);
      if (!view.ok) throw new ArtError(`ComfyUI did not hand over the file (${view.status}).`);
      return Buffer.from(await view.arrayBuffer());
    }
    if (Date.now() > until) return null;
    await new Promise((done) => setTimeout(done, every));
  }
}

const unreachable = (url: string) => `ComfyUI did not answer at ${url}. Start it on this computer (or set MATRYOSHKA_COMFY_URL).`;

/** Pictures drawn by the ComfyUI on the user's computer: as many as `count`, each from another seed. With a `sketch`, the workflow starts from it. */
export async function comfy(o: { url: string; sketch?: Pic; prompt: string; freedom?: number; size?: [number, number]; hold?: number; count: number; workflow: Flow | null; own?: boolean; waitMs?: number }): Promise<Pic[]> {
  if (!(await comfyUp(o.url))) throw new ArtError(`${unreachable(o.url)}${o.sketch ? ' Or make the picture from the sketch itself with "sketch".' : ''}`);
  const own = o.own ?? o.workflow !== null;
  const flow = await withModels(o.url, o.workflow ?? defaultWorkflow('{model}'));
  const image = o.sketch ? await upload(o.url, o.sketch) : undefined;
  const out: Pic[] = [];
  // One call may not take longer than the tool is allowed to: what is drawn by then is what is given.
  const until = Date.now() + (o.waitMs ?? 100_000);
  for (let n = 0; n < o.count; n++) {
    const id = await queue(o.url, fillWorkflow(flow, { image, prompt: o.prompt, seed: Math.floor(Math.random() * 2 ** 31), ...(own || o.freedom === undefined ? {} : { freedom: o.freedom }), ...(o.size ? { size: o.size } : {}), ...(o.hold === undefined ? {} : { hold: o.hold }) }));
    const file = await saved(o.url, id, 'picture', until);
    if (!file) {
      if (out.length > 0) return out;
      throw new ArtError('ComfyUI took too long to draw the picture. It may still be loading the model: try again in a moment, or ask for one candidate.');
    }
    out.push(decode(file));
  }
  return out;
}

// ---- sketches drawn from words

/**
 * A drawing as ink on paper: what is dark becomes black, everything else white. A model asked for a line
 * drawing still shades it and tints the paper; a sketch is what the user draws on and what shapes are made of,
 * so it has to be lines only.
 */
export function inked(pic: Pic): Pic {
  const data = new Uint8Array(pic.data.length);
  const dark = 88;
  const light = 144;
  for (let i = 0; i < pic.data.length; i += 4) {
    const lum = 0.299 * pic.data[i]! + 0.587 * pic.data[i + 1]! + 0.114 * pic.data[i + 2]!;
    const v = lum <= dark ? 0 : lum >= light ? 255 : Math.round(((lum - dark) / (light - dark)) * 255);
    data[i] = data[i + 1] = data[i + 2] = v;
    data[i + 3] = 255;
  }
  return { width: pic.width, height: pic.height, data };
}

const SKETCH_WORDS = 'black ink line drawing, clean bold outline, plain white background, no shading, no colour';
const drawnFile = (projectDir: string) => path.join(projectDir, SKETCHES, 'drawn', 'drawn.json');
export interface DrawnRecord { name: string; file: string; prompt: string; candidates: string[] }
export function readDrawn(projectDir: string): Record<string, DrawnRecord> {
  try { return JSON.parse(fs.readFileSync(drawnFile(projectDir), 'utf8')) as Record<string, DrawnRecord>; } catch { return {}; }
}

export interface DrawOptions {
  name: string;
  /** What the sketch shows: "a stone golem with a lantern for a head, seen from the front". */
  prompt?: string;
  /** Draw it again from this sketch, changed as the words say. */
  from?: string;
  candidates?: number;
  /** Use an earlier candidate as the sketch, without drawing anything new. */
  pick?: number;
}

/**
 * A sketch drawn by ComfyUI from words, for the user to look at, change and approve before
 * anything is made of it. It is written to `sketches/<name>.png`, where the user's own sketches
 * are, and is theirs from then on: they can draw over it or put their own in its place. A
 * sketch the user made themselves is never written over.
 */
export async function drawSketch(projectDir: string, o: DrawOptions, comfyUrl: string): Promise<DrawnRecord> {
  const name = safeName(o.name);
  const dir = path.join(projectDir, SKETCHES);
  const drawn = readDrawn(projectDir);
  const rel = `${SKETCHES}/${name}.png`;
  const theirs = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => KINDS.test(f) && f.replace(KINDS, '').toLowerCase() === name) : undefined;
  if (theirs && !drawn[name]) throw new ArtError(`${SKETCHES}/${theirs} is the user's own sketch, and it is not drawn over. Give the new sketch another name, or make the picture of theirs with make_art.`);

  if (o.pick !== undefined) {
    const before = drawn[name];
    const from = before?.candidates[o.pick - 1];
    if (!before || !from || !fs.existsSync(path.join(projectDir, from))) throw new ArtError(`There is no candidate ${o.pick} of the sketch "${name}". ${before ? `It has ${before.candidates.length}.` : 'Candidates come from draw_sketch with a prompt.'}`);
    fs.copyFileSync(path.join(projectDir, from), path.join(projectDir, rel));
    return before;
  }
  if (!o.prompt?.trim()) throw new ArtError('The sketch needs words for what it shows ("a stone golem with a lantern for a head, seen from the front").');
  const count = Math.max(1, Math.min(4, Math.floor(o.candidates ?? 3)));
  let pictures: Pic[];
  if (o.from) {
    // Drawn again from a sketch that is there: the same way a sketch is redrawn as an illustration, with a sketch's words.
    const found = flowFor(projectDir, 'illustrate')!;
    pictures = await comfy({ url: comfyUrl, sketch: decode(fs.readFileSync(sketchFile(projectDir, o.from))), prompt: `${SKETCH_WORDS}, ${o.prompt}`, freedom: 0.55, count, workflow: found.flow, own: found.own });
  } else {
    const found = flowFor(projectDir, 'sketch');
    if (!found) throw new ArtError(`Matryoshka's workflow for sketches (comfy/sketch.json) is not there. Put one of your own in ${SKETCHES}/workflows/sketch.json.`);
    pictures = await comfy({ url: comfyUrl, prompt: o.prompt, count, workflow: found.flow, own: found.own });
  }
  fs.mkdirSync(path.join(dir, 'drawn'), { recursive: true });
  pictures = pictures.map(inked);
  const candidates = pictures.map((p, i) => { const file = `${SKETCHES}/drawn/${name}-${i + 1}.png`; fs.writeFileSync(path.join(projectDir, file), encode(p)); return file; });
  if (theirs && theirs !== `${name}.png`) fs.rmSync(path.join(dir, theirs));
  fs.writeFileSync(path.join(projectDir, rel), encode(pictures[0]!));
  const record: DrawnRecord = { name, file: rel, prompt: o.prompt, candidates };
  drawn[name] = record;
  fs.writeFileSync(drawnFile(projectDir), `${JSON.stringify(drawn, null, 2)}\n`);
  return record;
}

// ---- 3D shapes made of a picture

export interface ModelRecord { name: string; file: string | null; from: string; bytes: number; id: string | null; startedAt: string }
const modelsFile = (projectDir: string) => path.join(projectDir, MADE, 'models.json');
export function readModels(projectDir: string): Record<string, ModelRecord> {
  try { return JSON.parse(fs.readFileSync(modelsFile(projectDir), 'utf8')) as Record<string, ModelRecord>; } catch { return {}; }
}

/** The picture a shape is made of: a sketch (`hero.png`), or a picture that was made (`hero`). */
function pictureFor(projectDir: string, from: string): Pic {
  if (KINDS.test(from) && fs.existsSync(path.join(projectDir, SKETCHES, from))) return decode(fs.readFileSync(sketchFile(projectDir, from)));
  const made = readManifest(projectDir)[from.replace(/\.(png|jpe?g)$/i, '').toLowerCase()];
  if (made && fs.existsSync(path.join(projectDir, made.file))) {
    const pic = decode(fs.readFileSync(path.join(projectDir, made.file)));
    return made.frames > 1 ? crop(pic, 0, 0, made.frameWidth, made.frameHeight) : pic;
  }
  return decode(fs.readFileSync(sketchFile(projectDir, from)));
}

/**
 * A 3D shape made of one picture by the ComfyUI on the user's computer, written to
 * `public/art/<name>.glb`. It can take minutes: when it is not done within `waitMs`, the
 * record says it is still being made, and the next call for the same name waits for the same
 * run instead of starting another.
 */
export async function makeModel(projectDir: string, o: { from: string; name?: string; prompt?: string; again?: boolean; waitMs?: number }, comfyUrl: string): Promise<ModelRecord> {
  const name = safeName(o.name ?? o.from);
  const models = readModels(projectDir);
  const write = (record: ModelRecord) => { models[name] = record; fs.mkdirSync(path.join(projectDir, MADE), { recursive: true }); fs.writeFileSync(modelsFile(projectDir), `${JSON.stringify(models, null, 2)}\n`); return record; };
  let record = models[name];
  if (record?.file && !o.again && fs.existsSync(path.join(projectDir, record.file))) return record;
  if (!(await comfyUp(comfyUrl))) throw new ArtError(`${unreachable(comfyUrl)} A 3D shape is made only there: without it, build the thing of the kit's own shapes.`);
  if (!record?.id || o.again || record.file) {
    const found = flowFor(projectDir, 'shape');
    if (!found) throw new ArtError(`Matryoshka's workflow for shapes (comfy/shape.json) is not there. Put one of your own in ${SKETCHES}/workflows/shape.json.`);
    const lacking = await missingNodes(comfyUrl, found.flow);
    if (lacking.length) throw new ArtError(`This ComfyUI has no node ${lacking.map((k) => `"${k}"`).join(', ')}, which the workflow for shapes uses. ${found.own ? 'Install the node pack your workflow is made of.' : 'Install the ComfyUI-TripoSG node pack and restart ComfyUI: comfy/README.md of Matryoshka says how.'} Until then, build the thing of the kit's own shapes.`);
    const flow = await withModels(comfyUrl, found.flow);
    const image = await upload(comfyUrl, pictureFor(projectDir, o.from));
    const id = await queue(comfyUrl, fillWorkflow(flow, { image, prompt: o.prompt?.trim() || name.replace(/-/g, ' '), seed: Math.floor(Math.random() * 2 ** 31) }));
    record = write({ name, file: null, from: o.from, bytes: 0, id, startedAt: new Date().toISOString() });
  }
  let file: Buffer | null;
  try {
    file = await saved(comfyUrl, record.id!, 'shape', Date.now() + (o.waitMs ?? 90_000), 1500);
  } catch (err) {
    // A run that failed is not waited for again.
    write({ ...record, id: null });
    throw err;
  }
  if (!file) return record;
  if (file.subarray(0, 4).toString('latin1') !== 'glTF') throw new ArtError('What ComfyUI saved is not a .glb file.');
  const rel = `${MADE}/${name}.glb`;
  fs.writeFileSync(path.join(projectDir, rel), file);
  return write({ ...record, file: rel, bytes: file.length, id: null });
}
