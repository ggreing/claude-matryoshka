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

export type ArtKind = 'sprite' | 'background' | 'tile';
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
 */
export function make(source: Pic, o: { kind: ArtKind; width?: number; height?: number; frames?: number; tolerance?: number }): Made {
  if (o.kind === 'background') {
    const width = o.width ?? 960;
    const height = o.height ?? 540;
    const k = Math.max(width / source.width, height / source.height);
    const sized = resize(source, Math.ceil(source.width * k), Math.ceil(source.height * k));
    return { pic: crop(sized, Math.floor((sized.width - width) / 2), Math.floor((sized.height - height) / 2), width, height), frameWidth: width, frameHeight: height, frames: 1 };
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
  sketch: string;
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
  const name = safeName(o.name ?? o.sketch);
  const kind = o.kind ?? 'sprite';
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

  const source = decode(fs.readFileSync(sketchFile(projectDir, o.sketch)));
  let made: Made;
  let candidates: string[] | undefined;
  if ((o.with ?? 'sketch') === 'comfy') {
    const count = Math.max(1, Math.min(4, Math.floor(o.candidates ?? 3)));
    const pictures = await comfy({ url: comfyUrl, sketch: source, prompt: o.prompt ?? name.replace(/-/g, ' '), freedom: o.freedom ?? 0.6, count, workflow: readWorkflow(projectDir) });
    const all = pictures.map((p) => make(p, shape));
    fs.mkdirSync(others, { recursive: true });
    candidates = all.map((m, i) => { const file = `${MADE}/candidates/${name}-${i + 1}.png`; fs.writeFileSync(path.join(projectDir, file), encode(m.pic)); return file; });
    made = all[0]!;
  } else {
    made = make(source, shape);
  }
  fs.writeFileSync(path.join(projectDir, rel), encode(made.pic));
  const record: MadeRecord = { name, file: rel, sketch: o.sketch, kind, width: made.pic.width, height: made.pic.height, frameWidth: made.frameWidth, frameHeight: made.frameHeight, frames: made.frames, with: o.with ?? 'sketch', ...(o.prompt ? { prompt: o.prompt } : {}), ...(candidates ? { candidates } : {}) };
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

/** The user's own workflow, exported from ComfyUI in API format as `sketches/workflow.json`, when there is one. */
function readWorkflow(projectDir: string): Record<string, { class_type?: string; inputs?: Record<string, unknown> }> | null {
  const file = path.join(projectDir, SKETCHES, 'workflow.json');
  if (!fs.existsSync(file)) return null;
  try {
    const flow = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, { class_type?: string; inputs?: Record<string, unknown> }>;
    if (Object.values(flow).some((node) => typeof node?.class_type === 'string')) return flow;
  } catch { /* below */ }
  throw new ArtError(`${SKETCHES}/workflow.json is not a ComfyUI workflow in API format. In ComfyUI, export it with "Save (API Format)".`);
}

const NEGATIVE = 'photo, photograph, 3d render, text, watermark, signature, frame, border, blurry, cropped, extra limbs, busy background';

/**
 * The graph ComfyUI runs when the user brought none: the sketch is the start of the picture
 * (image to image), so its shapes and its place on the paper are kept, on a plain background
 * that can be taken away afterwards.
 */
function defaultWorkflow(model: string) {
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

/** The workflow with this run's sketch, words and seed put in. In the user's own workflow: every LoadImage, every `{prompt}` and `{negative}`, every seed. */
export function fillWorkflow(flow: Record<string, { class_type?: string; inputs?: Record<string, unknown> }>, o: { image: string; prompt: string; seed: number; freedom?: number }): Record<string, unknown> {
  const out = JSON.parse(JSON.stringify(flow)) as typeof flow;
  for (const node of Object.values(out)) {
    if (!node || typeof node !== 'object' || !node.inputs) continue;
    if (node.class_type === 'LoadImage') node.inputs.image = o.image;
    for (const [key, value] of Object.entries(node.inputs)) {
      if (typeof value === 'string' && (value.includes('{prompt}') || value.includes('{negative}'))) node.inputs[key] = value.replaceAll('{prompt}', o.prompt).replaceAll('{negative}', NEGATIVE);
      else if ((key === 'seed' || key === 'noise_seed') && typeof value === 'number') node.inputs[key] = o.seed;
      else if (key === 'denoise' && typeof value === 'number' && o.freedom !== undefined) node.inputs[key] = o.freedom;
    }
  }
  return out;
}

/** Illustrations made of a sketch by the ComfyUI on the user's computer: as many as `count`, each from another seed. */
export async function comfy(o: { url: string; sketch: Pic; prompt: string; freedom: number; count: number; workflow: Record<string, { class_type?: string; inputs?: Record<string, unknown> }> | null; waitMs?: number }): Promise<Pic[]> {
  const unreachable = `ComfyUI did not answer at ${o.url}. Start it on this computer (or set MATRYOSHKA_COMFY_URL), or make the picture from the sketch itself with "sketch".`;
  if (!(await comfyUp(o.url))) throw new ArtError(unreachable);
  let flow = o.workflow;
  const own = flow !== null;
  if (!flow) {
    const info = (await (await ask(`${o.url}/object_info/CheckpointLoaderSimple`)).json()) as { CheckpointLoaderSimple?: { input?: { required?: { ckpt_name?: [string[]] } } } };
    const models = info.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] ?? [];
    const wanted = process.env.MATRYOSHKA_COMFY_MODEL?.trim();
    const model = wanted && models.includes(wanted) ? wanted : models[0];
    if (!model) throw new ArtError(`ComfyUI has no checkpoint model to draw with. Put one in its models/checkpoints folder, or export a workflow of your own to ${SKETCHES}/workflow.json ("Save (API Format)").`);
    flow = defaultWorkflow(model);
  }
  // The model is given the sketch on white, no larger than 1024 on its long side, in sizes it can work with.
  const k = Math.min(1, 1024 / Math.max(o.sketch.width, o.sketch.height));
  const round8 = (v: number) => Math.max(64, Math.round((v * k) / 8) * 8);
  const given = encode(onWhite(resize(o.sketch, round8(o.sketch.width), round8(o.sketch.height))));
  const form = new FormData();
  form.append('image', new Blob([new Uint8Array(given)], { type: 'image/png' }), `matryoshka-${Date.now()}.png`);
  form.append('overwrite', 'true');
  const up = await ask(`${o.url}/upload/image`, { method: 'POST', body: form }, 30_000);
  if (!up.ok) throw new ArtError(`ComfyUI did not take the sketch (${up.status}).`);
  const uploaded = (await up.json()) as { name: string; subfolder?: string };
  const image = uploaded.subfolder ? `${uploaded.subfolder}/${uploaded.name}` : uploaded.name;

  const out: Pic[] = [];
  // One call may not take longer than the tool is allowed to: what is drawn by then is what is given.
  const until = Date.now() + (o.waitMs ?? 100_000);
  for (let n = 0; n < o.count; n++) {
    const prompt = fillWorkflow(flow, { image, prompt: o.prompt, seed: Math.floor(Math.random() * 2 ** 31), ...(own ? {} : { freedom: o.freedom }) });
    const queued = await ask(`${o.url}/prompt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt, client_id: 'matryoshka' }) }, 30_000);
    if (!queued.ok) throw new ArtError(`ComfyUI refused the workflow (${queued.status}): ${(await queued.text()).slice(0, 400)}`);
    const { prompt_id: id } = (await queued.json()) as { prompt_id: string };
    let found: { filename: string; subfolder?: string; type?: string } | null = null;
    while (!found) {
      if (Date.now() > until) {
        if (out.length > 0) return out;
        throw new ArtError('ComfyUI took too long to draw the picture. It may still be loading the model: try again in a moment, or ask for one candidate.');
      }
      await new Promise((done) => setTimeout(done, out.length === 0 && n === 0 ? 700 : 400));
      const history = (await (await ask(`${o.url}/history/${id}`)).json()) as Record<string, { outputs?: Record<string, { images?: { filename: string; subfolder?: string; type?: string }[] }>; status?: { status_str?: string } }>;
      const entry = history[id];
      if (!entry) continue;
      if (entry.status?.status_str === 'error') throw new ArtError('ComfyUI could not run the workflow. Its own window says why.');
      for (const node of Object.values(entry.outputs ?? {})) if (node.images?.[0]) found = node.images[0];
      if (!found && entry.outputs) throw new ArtError('The workflow ran and saved no picture. It needs a SaveImage node.');
    }
    const view = await ask(`${o.url}/view?${new URLSearchParams({ filename: found.filename, subfolder: found.subfolder ?? '', type: found.type ?? 'output' })}`, undefined, 30_000);
    if (!view.ok) throw new ArtError(`ComfyUI did not hand over the picture (${view.status}).`);
    out.push(decode(Buffer.from(await view.arrayBuffer())));
  }
  return out;
}
