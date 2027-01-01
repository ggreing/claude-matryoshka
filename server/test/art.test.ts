import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import jpeg from 'jpeg-js';
import { afterAll, describe, expect, it } from 'vitest';
import { boxOf, comfyAddress, cutOut, decode, encode, fillWorkflow, make, makeArt, resize, type Pic } from '../src/art.js';

/** A sketch as a program draws one: paper that is lighter on one side, and filled shapes with a dark line round them. */
function paper(width: number, height: number, shapes: { x: number; y: number; r: number; fill: [number, number, number] }[]): Pic {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const light = 238 - Math.round((x / width) * 26) + ((x * 7 + y * 13) % 5);
      let c: [number, number, number] = [light, light - 2, light - 8];
      for (const s of shapes) {
        const d = Math.hypot(x - s.x, y - s.y);
        if (d < s.r - 3) c = s.fill;
        else if (d < s.r) c = [30, 30, 36];
      }
      data.set([c[0], c[1], c[2], 255], i);
    }
  }
  return { width, height, data };
}
const alphaAt = (p: Pic, x: number, y: number) => p.data[(y * p.width + x) * 4 + 3]!;
const dirs: string[] = [];
const folder = () => { const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-art-'))); dirs.push(dir); fs.mkdirSync(path.join(dir, 'sketches')); return dir; };
const closers: (() => Promise<unknown> | unknown)[] = [];
afterAll(async () => {
  for (const close of closers) await close();
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

describe('a picture made of a sketch', () => {
  it('takes the paper away, also where a photo is darker on one side, and keeps what the lines enclose', () => {
    const sketch = paper(200, 120, [{ x: 70, y: 60, r: 40, fill: [240, 238, 232] }]);
    const cut = cutOut(sketch);
    // The paper at all four corners is gone; the inside of the outlined circle, as white as the paper, stays.
    for (const [x, y] of [[2, 2], [197, 2], [2, 117], [197, 117], [150, 60]] as const) expect(alphaAt(cut, x, y), `${x},${y}`).toBe(0);
    expect(alphaAt(cut, 70, 60)).toBe(255);
    expect(alphaAt(cut, 70, 22)).toBeGreaterThan(200);
    expect(boxOf(cut)).toEqual({ x: 31, y: 21, w: 79, h: 79 });
    // A picture that is see-through already is left as its maker cut it.
    expect(cutOut(cut)).toBe(cut);
  });

  it('cuts a sprite to its edges and sizes it, through a JPEG as a phone makes one', () => {
    const raw = paper(300, 200, [{ x: 150, y: 100, r: 60, fill: [90, 200, 120] }]);
    const photo = decode(jpeg.encode({ data: Buffer.from(raw.data), width: 300, height: 200 }, 82).data);
    const made = make(photo, { kind: 'sprite', width: 64, height: 64 });
    expect([made.frames, Math.abs(made.frameWidth - 64) <= 1, Math.abs(made.frameHeight - 64) <= 1]).toEqual([1, true, true]);
    const mid = (Math.floor(made.pic.height / 2) * made.pic.width + Math.floor(made.pic.width / 2)) * 4;
    expect(made.pic.data[mid + 1]).toBeGreaterThan(170);
    expect(alphaAt(made.pic, 1, 1)).toBe(0);
    // It survives being written and read again.
    const again = decode(encode(made.pic));
    expect([again.width, again.height]).toEqual([made.pic.width, made.pic.height]);
  });

  it('makes a row of poses into frames cut by one box, so that what moves between them still moves', () => {
    // Two poses: the same ball, lower in the second.
    const row = paper(240, 120, [{ x: 60, y: 40, r: 22, fill: [220, 80, 80] }, { x: 180, y: 80, r: 22, fill: [220, 80, 80] }]);
    const made = make(row, { kind: 'sprite', frames: 2, width: 44, height: 200 });
    expect(made.frames).toBe(2);
    expect(made.pic.width).toBe(made.frameWidth * 2);
    const frame = (i: number) => boxOf({ width: made.frameWidth, height: made.frameHeight, data: new Uint8Array(Array.from({ length: made.frameHeight }, (_, y) => [...made.pic.data.subarray((y * made.pic.width + i * made.frameWidth) * 4, (y * made.pic.width + (i + 1) * made.frameWidth) * 4)]).flat()) })!;
    expect(frame(0).y).toBeLessThan(3);
    expect(frame(1).y).toBeGreaterThan(made.frameHeight / 3);
  });

  it('fills a background and sizes a tile exactly', () => {
    const sky = paper(400, 100, []);
    expect([make(sky, { kind: 'background', width: 320, height: 180 }).pic.width, make(sky, { kind: 'background', width: 320, height: 180 }).pic.height]).toEqual([320, 180]);
    expect(make(sky, { kind: 'tile', width: 48 }).pic).toMatchObject({ width: 48, height: 48 });
    expect(resize(sky, 40, 10)).toMatchObject({ width: 40, height: 10 });
  });

  it('writes the picture where the app serves it, keeps a record, and never reads outside the sketches', async () => {
    const dir = folder();
    fs.writeFileSync(path.join(dir, 'sketches/Slime One.png'), encode(paper(120, 90, [{ x: 60, y: 45, r: 30, fill: [90, 200, 120] }])));
    const made = await makeArt(dir, { sketch: 'Slime One.png' }, 'http://127.0.0.1:9');
    expect(made).toMatchObject({ name: 'slime-one', file: 'public/art/slime-one.png', frames: 1, with: 'sketch' });
    expect(decode(fs.readFileSync(path.join(dir, made.file))).width).toBe(made.width);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'public/art/art.json'), 'utf8'))['slime-one'].sketch).toBe('Slime One.png');
    fs.writeFileSync(path.join(dir, 'secret.png'), encode(paper(20, 20, [])));
    await expect(makeArt(dir, { sketch: '../secret.png' }, '')).rejects.toThrow(/no sketch/);
    await expect(makeArt(dir, { sketch: 'none.png' }, '')).rejects.toThrow(/list_sketches/);
    // Asked for ComfyUI where none runs: it says so, and how to go on without.
    await expect(makeArt(dir, { sketch: 'Slime One.png', with: 'comfy' }, 'http://127.0.0.1:9')).rejects.toThrow(/did not answer.*"sketch"/);
  });
});

describe('a sketch redrawn by ComfyUI', () => {
  it('asks only at an http address, this computer unless the user set another', () => {
    expect(comfyAddress({})).toBe('http://127.0.0.1:8188');
    expect(comfyAddress({ MATRYOSHKA_COMFY_URL: 'http://192.168.0.7:8188/' })).toBe('http://192.168.0.7:8188');
    expect(() => comfyAddress({ MATRYOSHKA_COMFY_URL: 'file:///etc/passwd' })).toThrow(/http/);
  });

  it("puts the sketch, the words and a seed into the user's own workflow", () => {
    const flow = { a: { class_type: 'LoadImage', inputs: { image: 'old.png' } }, b: { class_type: 'CLIPTextEncode', inputs: { text: 'best quality, {prompt}' } }, c: { class_type: 'KSamplerAdvanced', inputs: { noise_seed: 1, denoise: 0.5, steps: 8 } } };
    const filled = fillWorkflow(flow, { image: 'new.png', prompt: 'a slime', seed: 77 }) as typeof flow;
    expect(filled.a.inputs.image).toBe('new.png');
    expect(filled.b.inputs.text).toBe('best quality, a slime');
    expect(filled.c.inputs).toEqual({ noise_seed: 77, denoise: 0.5, steps: 8 });
    expect(flow.a.inputs.image).toBe('old.png');
  });

  it('uploads the sketch, queues the workflow, waits for the picture and makes candidates of it', async () => {
    // A stand-in that speaks as ComfyUI does: it "draws" the sketch back in another colour.
    const seen: string[] = [];
    let queued: { prompt: Record<string, { class_type: string; inputs: Record<string, unknown> }> } | null = null;
    let polls = 0;
    const drawn = encode(paper(256, 256, [{ x: 128, y: 128, r: 80, fill: [80, 120, 230] }]));
    const server = http.createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      seen.push(`${req.method} ${url.pathname}`);
      const json = (v: unknown) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(v)); };
      const body: Buffer[] = [];
      req.on('data', (c) => body.push(c)).on('end', () => {
        if (url.pathname === '/system_stats') return json({ system: {} });
        if (url.pathname === '/object_info/CheckpointLoaderSimple') return json({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [['toon.safetensors', 'other.safetensors']] } } } });
        if (url.pathname === '/upload/image') return json({ name: 'up.png', subfolder: '', type: 'input' });
        if (url.pathname === '/prompt') { queued = JSON.parse(Buffer.concat(body).toString()); return json({ prompt_id: `p${seen.filter((s) => s === 'POST /prompt').length}` }); }
        if (url.pathname.startsWith('/history/')) { const id = url.pathname.slice(9); return json(++polls % 2 ? {} : { [id]: { outputs: { '8': { images: [{ filename: `${id}.png`, subfolder: '', type: 'output' }] } } } }); }
        if (url.pathname === '/view') { res.setHeader('content-type', 'image/png'); return res.end(drawn); }
        res.statusCode = 404; res.end();
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    closers.push(() => new Promise((done) => server.close(done)));
    const address = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

    const dir = folder();
    fs.writeFileSync(path.join(dir, 'sketches/hero.png'), encode(paper(300, 300, [{ x: 150, y: 150, r: 90, fill: [240, 238, 232] }])));
    const made = await makeArt(dir, { sketch: 'hero.png', with: 'comfy', prompt: 'a round hero, flat colours', candidates: 2, width: 80, height: 80 }, address);
    expect(made).toMatchObject({ name: 'hero', with: 'comfy', candidates: ['public/art/candidates/hero-1.png', 'public/art/candidates/hero-2.png'] });
    expect(seen.filter((s) => s === 'POST /prompt')).toHaveLength(2);
    expect(seen).toEqual(expect.arrayContaining(['GET /system_stats', 'POST /upload/image', 'GET /view']));
    // The graph it ran: the first model there is, the uploaded sketch, the words, and image to image.
    expect(queued!.prompt['1']!.inputs.ckpt_name).toBe('toon.safetensors');
    expect(queued!.prompt['2']!.inputs.image).toBe('up.png');
    expect(queued!.prompt['4']!.inputs.text).toBe('a round hero, flat colours');
    expect(queued!.prompt['6']!.inputs.denoise).toBe(0.6);
    // What came back was cut out of its paper and sized like any sketch.
    const pic = decode(fs.readFileSync(path.join(dir, made.file)));
    expect(Math.max(pic.width, pic.height)).toBeLessThanOrEqual(81);
    expect(alphaAt(pic, 0, 0)).toBe(0);
    expect(pic.data[(40 * pic.width + 40) * 4 + 2]).toBeGreaterThan(200);
    // Another candidate takes its place without anything being drawn again.
    const before = seen.length;
    await makeArt(dir, { sketch: 'hero.png', name: 'hero', pick: 2 }, address);
    expect(seen.length).toBe(before);
    await expect(makeArt(dir, { sketch: 'hero.png', name: 'hero', pick: 4 }, address)).rejects.toThrow(/no candidate 4/);
  });
});

describe('the art tools, through the bundled server', () => {
  it('lists the sketches and makes a picture of one', async () => {
    const dir = folder();
    fs.writeFileSync(path.join(dir, 'sketches/slime.png'), encode(paper(160, 120, [{ x: 80, y: 60, r: 40, fill: [90, 200, 120] }])));
    fs.writeFileSync(path.join(dir, 'sketches/notes.txt'), 'not a sketch');
    const client = new Client({ name: 'art-test', version: '0' });
    closers.push(() => client.close());
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [process.env.MX_BUNDLE ?? path.resolve(import.meta.dirname, '../dist/index.mjs')], cwd: dir, env: { ...(process.env as Record<string, string>), MATRYOSHKA_PROJECT_DIR: dir, MATRYOSHKA_NO_OPEN: '1', MATRYOSHKA_PREVIEW: 'off', MATRYOSHKA_PORT: '0', MATRYOSHKA_COMFY_URL: 'http://127.0.0.1:9' } }));
    const ask = async (name: string, args = {}) => { const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean }; return { said: r.content[0]!.text, failed: r.isError === true }; };
    const list = JSON.parse((await ask('list_sketches')).said);
    expect(list.sketches).toEqual([{ file: 'slime.png', width: 160, height: 120, made: [] }]);
    expect(list.comfyui).toMatch(/^not running/);
    const made = JSON.parse((await ask('make_art', { sketch: 'slime.png', width: 48, height: 48 })).said);
    expect(made.picture).toMatchObject({ name: 'slime', file: 'public/art/slime.png', frames: 1 });
    expect(made.use.in_a_game).toContain("file(scene, 'slime', '/art/slime.png', { width: ");
    expect(made.note).toContain('feel.waddle');
    expect(JSON.parse((await ask('list_sketches')).said).sketches[0].made).toEqual(['public/art/slime.png']);
    const missing = await ask('make_art', { sketch: 'dragon.png' });
    expect(missing.failed).toBe(true);
    expect(missing.said).toContain('list_sketches');
  });
});
