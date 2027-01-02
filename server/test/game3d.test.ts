import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, describe, expect, it } from 'vitest';
import { WORKER_FILES } from '../src/types.js';

/**
 * An app that is a 3D game, through the bundled server: the plan says so, and from then on the
 * Worker and every agent are given the 3D game guide. The other paths stay as they were.
 */
const root = path.resolve(import.meta.dirname, '../..');
const bundle = process.env.MX_BUNDLE ?? path.resolve(import.meta.dirname, '../dist/index.mjs');
const kitDir = path.join(root, 'template-game3d/src/play3d');
const guide = fs.readFileSync(path.join(root, 'skills/build/design-game3d.md'), 'utf8');
const kit = (file: string) => fs.readFileSync(path.join(kitDir, file), 'utf8');

type Ask = (name: string, args?: Record<string, unknown>) => Promise<any>;
const opened: { client: Client; dir: string }[] = [];
async function server(planning: 'quick' | 'deep' = 'quick'): Promise<Ask> {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-game3d-')));
  const client = new Client({ name: 'game3d-test', version: '0' });
  opened.push({ client, dir });
  const env: Record<string, string> = { ...(process.env as Record<string, string>), MATRYOSHKA_PROJECT_DIR: dir, MATRYOSHKA_NO_OPEN: '1', MATRYOSHKA_PREVIEW: 'off', MATRYOSHKA_PORT: '0' };
  if (planning === 'quick') env.MATRYOSHKA_PLANNING = 'quick'; else delete env.MATRYOSHKA_PLANNING;
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bundle], cwd: dir, env }));
  return async (name, args = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    const text = result.content[0]!.text;
    if (result.isError) throw new Error(text);
    return JSON.parse(text);
  };
}
afterAll(async () => {
  for (const { client, dir } of opened) {
    await client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const plan = { summary: 'One screen with a third-person 3D platformer', screens: ['Play'], features: [], checks: [] };

describe('an app that is a 3D game', () => {
  it('is routed to the 3D game path, and given its guide: whole to the Worker, its building part to each agent', async () => {
    const ask = await server();
    await ask('start_project', { request: 'A 3D platformer where a clay golem gathers seeds on floating islands' });
    const saved = await ask('save_plan', { ...plan, game3d: true });
    expect(saved.route).toMatchObject({ kind: 'game3d', server: false });
    expect(saved.route.says).toContain('greybox first');
    const design = await ask('set_stage', { stage: 'design' });
    expect(design.design_guide).toContain('## The direction');
    expect(design.design_guide_game3d).toContain('## It is made the way 3D games are made');
    expect(design.design_guide_game3d).toContain('## Nothing in a game happens silently');
    expect(design.design_guide_game3d).toContain('## How the game is split');
    expect(design.design_guide_game).toBeUndefined();
    expect(design.design_guide_3d).toBeUndefined();
    const joined = await ask('join', { agent: 1 });
    expect(joined.design_guide_game3d.startsWith('## Building a part of the game')).toBe(true);
    expect(joined.design_guide_game3d).not.toContain('## How the game is split');
  });

  it('is a 3D game whatever else the plan says, and leaves the other paths as they were', async () => {
    const ask = await server();
    await ask('start_project', { request: 'A 3D game' });
    expect((await ask('save_plan', { ...plan, game3d: true, game: true, scene3d: true })).route.kind).toBe('game3d');
    const flat = await server();
    await flat('start_project', { request: 'A platformer' });
    expect((await flat('save_plan', { ...plan, game: true })).route.kind).toBe('game');
    const page = await server();
    await page('start_project', { request: 'A 3D page' });
    expect((await page('save_plan', { ...plan, scene3d: true })).route.kind).toBe('scene');
    const app = await server();
    await app('start_project', { request: 'A club site' });
    const saved = await app('save_plan', plan);
    expect(saved.route.kind).toBe('app');
    expect((await app('set_stage', { stage: 'design' })).design_guide_game3d).toBeUndefined();
  });

  it('is planned in depth like everything else: nothing is built before ten approved steps', async () => {
    const ask = await server('deep');
    const started = await ask('start_project', { request: 'A 3D maze game' });
    expect(started.planning).toBe('deep');
    await ask('save_plan', { ...plan, game3d: true });
    await expect(ask('set_stage', { stage: 'design' })).rejects.toThrow(/step/i);
  });

  it('keeps the kit for the Worker alone', () => {
    for (const file of fs.readdirSync(kitDir)) expect(WORKER_FILES, file).toContain(`src/play3d/${file}`);
  });

  it('has in the kit everything the guide tells a part to use', () => {
    const index = kit('index.ts');
    for (const name of ['Game3D', 'Part', 'Ctx', 'World', 'Store', 'Keys', 'Cam', 'Hud', 'Plan', 'Mover', 'steer', 'Feel', 'box', 'ball', 'tube', 'pill', 'hoop', 'slab', 'join', 'put', 'look', 'paint', 'card', 'sky', 'lamp', 'hills', 'ground', 'water', 'lumpy', 'grain', 'skin', 'model', 'sfx', 'tone']) expect(index, name).toMatch(new RegExp(`\\b${name}\\b`));
    // Every effect the guide's table names is a method of Feel, and every sound is one the kit makes.
    const table = guide.slice(guide.indexOf('| When |'), guide.indexOf('`Mover` does the first two rows'));
    const named = [...new Set([...table.matchAll(/`([a-z]+)[(`]/g)].map((m) => m[1]!))].filter((n) => n !== 'hud');
    expect(named).toEqual(expect.arrayContaining(['squash', 'dust', 'slash', 'hit', 'stop', 'shake', 'pop', 'beat', 'blink', 'flash', 'burst', 'ring', 'punch']));
    const feel = kit('feel.ts');
    for (const name of [...named.filter((n) => n !== 'bump'), 'float', 'tween', 'after', 'reeling', 'tint']) expect(feel, name).toMatch(new RegExp(`\\n  ${name}[<(]`));
    const sounds = [...table.matchAll(/`sfx\.([a-z]+)`/g)].map((m) => m[1]!);
    expect(sounds.length).toBeGreaterThan(6);
    for (const name of sounds) expect(kit('sound.ts'), name).toMatch(new RegExp(`\\b${name}:`));
    for (const name of ['left', 'right', 'up', 'down', 'jump', 'attack', 'dash', 'use', 'start']) expect(kit('keys.ts'), name).toMatch(new RegExp(`\\b${name}:`));
    // What the guide says of the world, the camera and the HUD is there under those names.
    const world = kit('world.ts');
    for (const name of ['solid', 'wall', 'ground', 'body', 'bodyOf', 'place', 'group', 'touch', 'remove', 'ray', 'sees', 'say', 'hear']) expect(world, name).toMatch(new RegExp(`\\n  ${name}[<(]`));
    for (const name of ['chase', 'above', 'at', 'steer']) expect(kit('camera.ts'), name).toMatch(new RegExp(`\\n  ${name}\\(`));
    for (const name of ['words', 'bar', 'bump', 'banner']) expect(kit('hud.ts'), name).toMatch(new RegExp(`\\n  ${name}\\(`));
  });

  it('marks each thing of the game with the part that made it, says how it stands, and pins the engine', () => {
    const game = kit('Game.tsx');
    expect(game).toContain("setAttribute('data-mx'");
    expect(game).toContain('data-game-test');
    expect(game).toContain('__mxGame');
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'template-game3d/package.json'), 'utf8'));
    expect(pkg.dependencies.three).toBe('0.187.0');
    expect(guide).toContain('three.js (version 0.187');
    // The app template's packages, with the engine and its types added and nothing else changed.
    const plain = JSON.parse(fs.readFileSync(path.join(root, 'template/package.json'), 'utf8'));
    expect({ ...pkg.dependencies, three: undefined }).toEqual({ ...plain.dependencies, three: undefined });
    const lock = JSON.parse(fs.readFileSync(path.join(root, 'template-game3d/package-lock.json'), 'utf8'));
    expect(lock.packages['node_modules/three'].version).toBe('0.187.0');
    expect(lock.packages['']?.dependencies).toEqual(pkg.dependencies);
  });
});
