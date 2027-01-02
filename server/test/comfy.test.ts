import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PURPOSES, decode, defaultWorkflow, drawSize, drawSketch, encode, flowFor, make, makeArt, makeModel, readModels, seamless, setFlowsDir, type Pic } from '../src/art.js';
import { fakeComfy, tinyGlb } from './fake-comfy.js';

const root = path.resolve(import.meta.dirname, '../..');
const flowsDir = path.join(root, 'comfy');
const run = promisify(execFile);
const dirs: string[] = [];
const folder = () => { const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-comfy-'))); dirs.push(dir); fs.mkdirSync(path.join(dir, 'sketches')); return dir; };
const closers: (() => Promise<unknown> | unknown)[] = [];
/** A picture that is different everywhere: lighter to the right and down, with a dark disc. */
function uneven(size: number): Pic {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = Math.hypot(x - size * 0.25, y - size * 0.7) < size * 0.13 ? 40 : 60 + Math.round((x / size) * 120 + (y / size) * 60);
    data.set([v, Math.min(255, v + 10), Math.max(0, v - 20), 255], (y * size + x) * 4);
  }
  return { width: size, height: size, data };
}
const drawn = encode(uneven(256));
beforeAll(() => setFlowsDir(flowsDir));
afterAll(async () => {
  setFlowsDir(null);
  for (const close of closers) await close();
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});
const stand = async (o: Partial<Parameters<typeof fakeComfy>[0]> = {}) => { const fake = await fakeComfy({ picture: drawn, flowsDir, ...o }); closers.push(fake.close); return fake; };

describe("the workflows that come with Matryoshka", () => {
  it('has one for each purpose, in the form ComfyUI runs, of nodes wired to nodes that are there', () => {
    for (const purpose of PURPOSES) {
      const flow = JSON.parse(fs.readFileSync(path.join(flowsDir, `${purpose}.json`), 'utf8')) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
      for (const [id, node] of Object.entries(flow)) {
        expect(typeof node.class_type, `${purpose} ${id}`).toBe('string');
        for (const value of Object.values(node.inputs)) if (Array.isArray(value)) expect(flow[String(value[0])], `${purpose} ${id} is wired to node ${value[0]}`).toBeDefined();
      }
      const kinds = Object.values(flow).map((n) => n.class_type);
      expect(kinds).toContain(purpose === 'shape' ? 'SaveGLB' : 'SaveImage');
      // A picture goes in where one is needed, and words where they are.
      expect(kinds.includes('LoadImage')).toBe(purpose === 'illustrate' || purpose === 'lines' || purpose === 'shape');
      expect(JSON.stringify(flow)).toContain('{prompt}');
      // The pictures are drawn with whatever checkpoint ComfyUI has; the shape with the one model its node pack loads.
      expect(JSON.stringify(flow).includes('{model')).toBe(purpose !== 'shape');
    }
    // The illustration's file is the graph the code falls back on.
    expect(JSON.parse(fs.readFileSync(path.join(flowsDir, 'illustrate.json'), 'utf8'))).toEqual(defaultWorkflow('{model}'));
  });

  it('draws along the lines of a sketch when ComfyUI has a model for lines, and over the sketch when it has none', async () => {
    const dir = folder();
    fs.writeFileSync(path.join(dir, 'sketches', 'hero.png'), encode(uneven(96)));
    const bare = await stand();
    await makeArt(dir, { sketch: 'hero.png', with: 'comfy', prompt: 'a round hero', candidates: 1 }, bare.address);
    expect(Object.values(bare.queued[0]!).map((n) => n.class_type)).not.toContain('ControlNetApplyAdvanced');
    expect(Object.values(bare.queued[0]!).find((n) => n.class_type === 'KSampler')!.inputs.denoise).toBe(0.6);

    const able = await stand({ models: { ControlNetLoader: ['depth-sdxl.safetensors', 'controlnet-scribble-sdxl.safetensors'] } });
    await makeArt(dir, { sketch: 'hero.png', with: 'comfy', prompt: 'a round hero', candidates: 1, freedom: 0.4 }, able.address);
    const sent = able.queued[0]!;
    expect(sent['5']!.inputs.control_net_name).toBe('controlnet-scribble-sdxl.safetensors');
    expect(sent['8']!.inputs.strength).toBeCloseTo(1);
    expect(sent['10']!.inputs.denoise).toBe(1);
    const [w, h] = drawSize(uneven(96));
    expect([sent['3']!.inputs.width, sent['3']!.inputs.height]).toEqual([w, h]);
    expect(w % 64).toBe(0);
    expect(drawSize({ width: 2000, height: 1000 })).toEqual([1472, 704]);

    // The user's own workflow for illustrations is still the one that is used.
    fs.mkdirSync(path.join(dir, 'sketches', 'workflows'), { recursive: true });
    fs.copyFileSync(path.join(flowsDir, 'illustrate.json'), path.join(dir, 'sketches', 'workflows', 'illustrate.json'));
    await makeArt(dir, { sketch: 'hero.png', with: 'comfy', prompt: 'a round hero', candidates: 1 }, able.address);
    expect(Object.values(able.queued[1]!).map((n) => n.class_type)).not.toContain('ControlNetApplyAdvanced');
  });

  it("gives way to the user's own workflow for a purpose", () => {
    const dir = folder();
    expect(flowFor(dir, 'sketch')).toMatchObject({ own: false });
    fs.mkdirSync(path.join(dir, 'sketches/workflows'));
    fs.writeFileSync(path.join(dir, 'sketches/workflows/sketch.json'), JSON.stringify({ a: { class_type: 'MyNode', inputs: {} } }));
    expect(flowFor(dir, 'sketch')).toMatchObject({ own: true, flow: { a: { class_type: 'MyNode' } } });
    fs.writeFileSync(path.join(dir, 'sketches/workflows/shape.json'), 'not json');
    expect(() => flowFor(dir, 'shape')).toThrow(/API format/);
  });
});

describe('a surface that repeats', () => {
  it('goes on from its right edge at its left, and from its bottom at its top', () => {
    const size = 128;
    const before = uneven(size);
    const after = seamless(before);
    const jump = (p: Pic) => { let sum = 0; for (let y = 0; y < size; y++) sum += Math.abs(p.data[(y * size) * 4]! - p.data[(y * size + size - 1) * 4]!); for (let x = 0; x < size; x++) sum += Math.abs(p.data[x * 4]! - p.data[((size - 1) * size + x) * 4]!); return sum / (2 * size); };
    // Across the edge it changes no more than between two neighbours inside it.
    expect(jump(before)).toBeGreaterThan(40);
    expect(jump(after)).toBeLessThan(6);
    // The middle is the picture as it was.
    const mid = (size / 2 * size + size / 2) * 4;
    expect(after.data[mid]).toBe(before.data[mid]);
    expect(make(before, { kind: 'texture', width: 64 }).pic).toMatchObject({ width: 64, height: 64 });
  });
});

describe('from words to a sketch, a surface and a shape', () => {
  it('draws sketches from words, keeps the candidates, and never draws over a sketch of the user', async () => {
    const fake = await stand();
    const dir = folder();
    const made = await drawSketch(dir, { name: 'Golem', prompt: 'a stone golem, seen from the front', candidates: 3 }, fake.address);
    expect(made).toMatchObject({ name: 'golem', file: 'sketches/golem.png', candidates: ['sketches/drawn/golem-1.png', 'sketches/drawn/golem-2.png', 'sketches/drawn/golem-3.png'] });
    expect(fake.queued).toHaveLength(3);
    // Words only: no picture went in, the first checkpoint there is, a line drawing on white.
    expect(fake.seen).not.toContain('POST /upload/image');
    expect(fake.queued[0]!['1']!.inputs.ckpt_name).toBe('toon.safetensors');
    expect(fake.queued[0]!['4']!.inputs.text).toMatch(/^simple black line art of a stone golem, seen from the front/);
    expect(fake.queued[0]!['6']!.inputs.denoise).toBe(1);
    expect(fake.queued[0]!['6']!.inputs.seed).not.toBe(fake.queued[1]!['6']!.inputs.seed);
    expect(decode(fs.readFileSync(path.join(dir, made.file))).width).toBe(256);
    // Another candidate takes its place without anything being drawn.
    await drawSketch(dir, { name: 'golem', pick: 2 }, fake.address);
    expect(fake.queued).toHaveLength(3);
    // Drawn again from the sketch, changed by words: now the sketch goes in.
    await drawSketch(dir, { name: 'golem', from: 'golem.png', prompt: 'the same golem with longer arms', candidates: 1 }, fake.address);
    expect(fake.seen).toContain('POST /upload/image');
    expect(fake.queued[3]!['2']!.inputs.image).toBe('up.png');
    expect(fake.queued[3]!['4']!.inputs.text).toMatch(/line drawing.*longer arms/);
    expect(fake.queued[3]!['6']!.inputs.denoise).toBe(0.55);
    // The user's own drawing is theirs.
    fs.writeFileSync(path.join(dir, 'sketches/hero.jpg'), 'theirs');
    await expect(drawSketch(dir, { name: 'hero', prompt: 'a hero' }, fake.address)).rejects.toThrow(/user's own sketch/);
    expect(fs.readFileSync(path.join(dir, 'sketches/hero.jpg'), 'utf8')).toBe('theirs');
    await expect(drawSketch(dir, { name: 'door' }, fake.address)).rejects.toThrow(/needs words/);
  });

  it('makes a surface from words alone, and of a picture the user brought', async () => {
    const fake = await stand();
    const dir = folder();
    const made = await makeArt(dir, { name: 'cliff', kind: 'texture', with: 'comfy', prompt: 'mossy grey stone', candidates: 2, width: 128 }, fake.address);
    expect(made).toMatchObject({ name: 'cliff', kind: 'texture', file: 'public/art/cliff.png', width: 128, height: 128, sketch: '' });
    expect(fake.queued[0]!['4']!.inputs.text).toMatch(/^flat texture of mossy grey stone/);
    const pic = decode(fs.readFileSync(path.join(dir, made.file)));
    let jump = 0;
    for (let y = 0; y < 128; y++) jump += Math.abs(pic.data[(y * 128) * 4]! - pic.data[(y * 128 + 127) * 4]!);
    expect(jump / 128).toBeLessThan(6);
    // Without ComfyUI: a photo of a wall becomes a surface all the same.
    fs.writeFileSync(path.join(dir, 'sketches/wall.png'), drawn);
    expect(await makeArt(dir, { sketch: 'wall.png', kind: 'texture' }, 'http://127.0.0.1:9')).toMatchObject({ name: 'wall', width: 512, height: 512, with: 'sketch' });
    await expect(makeArt(dir, { name: 'rock', kind: 'sprite', with: 'comfy' }, fake.address)).rejects.toThrow(/Only a texture/);
  });

  it('makes a shape of a sketch and words, waits for the same run when it takes long, and says which node pack is missing', async () => {
    const fake = await stand({ pollsBeforeDone: 2 });
    const dir = folder();
    fs.writeFileSync(path.join(dir, 'sketches/golem.png'), drawn);
    // Not done in the time given: it says so, and the run is remembered.
    const first = await makeModel(dir, { from: 'golem.png', prompt: 'a stone golem', waitMs: 0 }, fake.address);
    expect(first).toMatchObject({ name: 'golem', file: null, from: 'golem.png' });
    expect(first.id).toBe('p1');
    expect(fake.queued).toHaveLength(1);
    expect(fake.queued[0]!['1']!.inputs.model).toBe('VAST-AI/TripoSG-scribble');
    expect(fake.queued[0]!['2']!.inputs.image).toBe('up.png');
    expect(fake.queued[0]!['3']!.inputs.prompt).toBe('a stone golem');
    // Asked again: the same run, no second one.
    const done = await makeModel(dir, { from: 'golem.png' }, fake.address);
    expect(fake.queued).toHaveLength(1);
    expect(done).toMatchObject({ file: 'public/art/golem.glb', id: null, bytes: tinyGlb().length });
    expect(fs.readFileSync(path.join(dir, 'public/art/golem.glb')).subarray(0, 4).toString()).toBe('glTF');
    expect(readModels(dir).golem!.file).toBe('public/art/golem.glb');
    // There already: nothing is asked of ComfyUI. Anew only when asked.
    const before = fake.seen.length;
    await makeModel(dir, { from: 'golem.png' }, 'http://127.0.0.1:9');
    expect(fake.seen.length).toBe(before);
    await makeModel(dir, { from: 'golem.png', again: true }, fake.address);
    expect(fake.queued).toHaveLength(2);
    // A ComfyUI without the node pack: nothing is sent to it.
    const bare = await stand({ without: ['TripoSGInference', 'TripoSGConditioning'] });
    await expect(makeModel(dir, { from: 'golem.png', name: 'other' }, bare.address)).rejects.toThrow(/no node "TripoSGConditioning", "TripoSGInference".*ComfyUI-TripoSG/);
    expect(bare.queued).toHaveLength(0);
    await expect(makeModel(dir, { from: 'golem.png', name: 'third' }, 'http://127.0.0.1:9')).rejects.toThrow(/did not answer/);
  });
});

describe('the check the user runs on their computer', () => {
  const check = (address: string, args: string[], cwd: string) => run(process.execPath, [path.join(root, 'scripts/comfy-check.mjs'), ...args], { cwd, env: { ...process.env, MATRYOSHKA_COMFY_URL: address } }).then((r) => ({ code: 0, out: r.stdout }), (e: { code: number; stdout: string }) => ({ code: e.code, out: e.stdout }));

  it('says each workflow is ready, and runs each when asked', async () => {
    // Without a model for lines the check still passes: that workflow is the better way, not a needed one.
    const plain = await stand();
    const first = await check(plain.address, [], folder());
    expect(first.code).toBe(0);
    expect(first.out).toContain('[lines] NOT THERE (optional');
    const fake = await stand({ models: { ControlNetLoader: ['controlnet-scribble-sdxl.safetensors'] } });
    const dir = folder();
    const looked = await check(fake.address, [], dir);
    expect(looked.code).toBe(0);
    for (const purpose of PURPOSES) expect(looked.out).toContain(`[${purpose}] ready`);
    expect(looked.out).toContain('stand-in card');
    expect(fake.queued).toHaveLength(0);
    const ran = await check(fake.address, ['--run'], dir);
    expect(ran.code).toBe(0);
    for (const purpose of PURPOSES) expect(ran.out).toContain(`[${purpose}] RAN`);
    expect(fake.queued).toHaveLength(5);
    expect(fs.existsSync(path.join(dir, 'comfy-check-out/shape.glb'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'comfy-check-out/sketch.png'))).toBe(true);
    expect(fs.readFileSync(path.join(dir, 'comfy-check-out/report.txt'), 'utf8')).toContain('[texture] RAN');
  }, 30_000);

  it('names the node or the model a ComfyUI lacks, and says so when none is running', async () => {
    const old = await stand({ without: ['TripoSGInference'], models: { CheckpointLoaderSimple: [] } });
    const dir = folder();
    const looked = await check(old.address, [], dir);
    expect(looked.code).toBe(1);
    expect(looked.out).toContain('[shape] NOT READY');
    expect(looked.out).toContain('no node "TripoSGInference"');
    expect(looked.out).toContain('[sketch] NOT READY');
    expect(looked.out).toMatch(/no model file at all for "ckpt_name"/);
    const none = await check('http://127.0.0.1:9', [], dir);
    expect(none.code).toBe(1);
    expect(none.out).toContain('did not answer');
  }, 30_000);
});

describe('the tools, through the bundled server', () => {
  it('draws a sketch, shows it in a plan step, and makes a shape of it', async () => {
    const fake = await stand();
    const dir = folder();
    const client = new Client({ name: 'comfy-test', version: '0' });
    closers.push(() => client.close());
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [process.env.MX_BUNDLE ?? path.join(root, 'server/dist/index.mjs')], cwd: dir, env: { ...(process.env as Record<string, string>), MATRYOSHKA_PROJECT_DIR: dir, MATRYOSHKA_NO_OPEN: '1', MATRYOSHKA_PREVIEW: 'off', MATRYOSHKA_PORT: '0', MATRYOSHKA_COMFY_URL: fake.address, MATRYOSHKA_PLANNING: 'deep' } }));
    const ask = async (name: string, args = {}) => { const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean }; return { said: r.content[0]!.text, failed: r.isError === true }; };
    await ask('start_project', { request: 'A 3D game with a stone golem' });
    const list = JSON.parse((await ask('list_sketches')).said);
    expect(list.comfyui).toMatch(/^running at .*draw_sketch/);
    expect(list.next).toContain('draw_sketch');
    const sketch = JSON.parse((await ask('draw_sketch', { name: 'golem', prompt: 'a stone golem, seen from the front', candidates: 2 })).said);
    expect(sketch.sketch.candidates).toEqual(['sketches/drawn/golem-1.png', 'sketches/drawn/golem-2.png']);
    expect(sketch.next).toContain('pictures');
    // The candidates are put to the user with a step of the plan.
    const step = JSON.parse((await ask('plan_step', { id: '1', title: 'The golem', body: 'Two sketches of the golem.', questions: [{ text: 'Which golem?', options: ['1', '2'] }], pictures: sketch.sketch.candidates.map((file: string, i: number) => ({ file, caption: `Golem, sketch ${i + 1}` })) })).said);
    expect(step.step.pictures).toBe(2);
    const outside = await ask('plan_step', { id: '2', title: 'x', body: 'y', questions: [{ text: 'z?' }], pictures: [{ file: '../secret.png' }] });
    expect(outside.failed).toBe(true);
    expect(outside.said).toContain('not a picture of the project');
    const shape = JSON.parse((await ask('make_model', { from: 'golem.png' })).said);
    expect(shape.model).toMatchObject({ name: 'golem', file: 'public/art/golem.glb' });
    expect(shape.use.in_a_3d_game).toContain("model('/art/golem.glb'");
    const surface = JSON.parse((await ask('make_art', { name: 'cliff', kind: 'texture', with: 'comfy', prompt: 'grey stone' })).said);
    expect(surface.use.in_a_3d_game).toContain("skin('/art/cliff.png'");
    expect(JSON.parse((await ask('list_sketches')).said).models).toEqual([{ name: 'golem', file: 'public/art/golem.glb', from: 'golem.png', still_being_made: false }]);
  }, 30_000);
});
