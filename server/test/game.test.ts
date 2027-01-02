import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, describe, expect, it } from 'vitest';
import { WORKER_FILES } from '../src/types.js';
import { gameTemplateDir } from './scenario.js';

/**
 * An app that is a game, through the bundled server: the plan says so, and from then on the
 * Worker and every agent are given the game guide along with the design guide.
 */
const bundle = process.env.MX_BUNDLE ?? path.resolve(import.meta.dirname, '../dist/index.mjs');
const kitDir = path.join(gameTemplateDir, 'src/play');
const guide = fs.readFileSync(path.join(gameTemplateDir, '../skills/build/design-game.md'), 'utf8');
const kit = (file: string) => fs.readFileSync(path.join(kitDir, file), 'utf8');

type Ask = (name: string, args?: Record<string, unknown>) => Promise<any>;
const opened: { client: Client; dir: string }[] = [];
async function server(): Promise<Ask> {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-game-')));
  const client = new Client({ name: 'game-test', version: '0' });
  opened.push({ client, dir });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [bundle],
      cwd: dir,
      env: { ...(process.env as Record<string, string>), MATRYOSHKA_PROJECT_DIR: dir, MATRYOSHKA_PLANNING: 'quick', MATRYOSHKA_NO_OPEN: '1', MATRYOSHKA_PREVIEW: 'off', MATRYOSHKA_PORT: '0' },
    }),
  );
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

describe('an app that is a game', () => {
  it('is routed to the game path, and given the game guide: whole to the Worker, its building part to each agent', async () => {
    const ask = await server();
    await ask('start_project', { request: 'A platformer where a fox collects coins and jumps over slimes' });
    const saved = await ask('save_plan', { summary: 'One screen with a side-view platformer', screens: ['Play'], features: [], checks: [], game: true });
    expect(saved.route).toMatchObject({ kind: 'game', server: false });
    expect(saved.route.says).toContain('design_guide_game');
    const design = await ask('set_stage', { stage: 'design' });
    expect(design.design_guide).toContain('## The direction');
    expect(design.design_guide_game).toContain("## The game's direction");
    expect(design.design_guide_game).toContain('## Nothing in a game happens silently');
    expect(design.design_guide_game).toContain('## How the game is split');
    expect(design.design_guide_3d).toBeUndefined();
    expect(design.design_guide_story).toBeUndefined();
    const joined = await ask('join', { agent: 1 });
    expect(joined.design_guide_game.startsWith('## Building a part of the game')).toBe(true);
    expect(joined.design_guide_game).toContain('## A polish pass on a part of the game');
    expect(joined.design_guide_game).not.toContain('## How the game is split');
  });

  it('is a scroll story first when the plan asks for both', async () => {
    const ask = await server();
    await ask('start_project', { request: 'A story and a game' });
    const saved = await ask('save_plan', { summary: 'A drawn story', screens: ['Home'], features: [], checks: [], story: true, game: true });
    expect(saved.route.kind).toBe('story');
    const design = await ask('set_stage', { stage: 'design' });
    expect(design.design_guide_story).toBeDefined();
    expect(design.design_guide_game).toBeUndefined();
  });

  it('gives no game guide to a plan that is not a game', async () => {
    const ask = await server();
    await ask('start_project', { request: 'A site about a board game club' });
    const saved = await ask('save_plan', { summary: 'A club site', screens: ['Home'], features: [], checks: [] });
    expect(saved.route.kind).toBe('app');
    const design = await ask('set_stage', { stage: 'design' });
    expect(design.design_guide_game).toBeUndefined();
    expect((await ask('join', { agent: 1 })).design_guide_game).toBeUndefined();
  });

  it('keeps the kit for the Worker alone', () => {
    for (const file of fs.readdirSync(kitDir)) expect(WORKER_FILES, file).toContain(`src/play/${file}`);
  });

  it('has in the kit everything the guide tells a part to use', () => {
    const index = kit('index.ts');
    for (const name of ['Game', 'Part', 'Ctx', 'World', 'Store', 'Keys', 'Grid', 'Rows', 'sheet', 'anim', 'sfx', 'tone', 'Feel', 'Runner', 'Walker']) expect(index, name).toMatch(new RegExp(`\\b${name}\\b`));
    const feel = kit('feel.ts');
    // Every effect the guide's table names is a method of Feel.
    const table = guide.slice(guide.indexOf('| When |'), guide.indexOf('`Runner` does the first two rows'));
    const named = [...new Set([...table.matchAll(/`([a-z]+)[(`]/g)].map((m) => m[1]!))];
    expect(named).toEqual(expect.arrayContaining(['squash', 'slash', 'hit', 'ring', 'stop', 'shake', 'pop', 'beat', 'blink', 'flash', 'burst', 'punch']));
    for (const name of [...named, 'follow', 'place', 'struck', 'reeling', 'dust', 'ghost']) expect(feel, name).toMatch(new RegExp(`\\n  ${name}[<(]`));
    // Every sound the table names is one the kit makes.
    const sound = kit('sound.ts');
    const sounds = [...table.matchAll(/`sfx\.([a-z]+)`/g)].map((m) => m[1]!);
    expect(sounds.length).toBeGreaterThan(6);
    for (const name of sounds) expect(sound, name).toMatch(new RegExp(`\\b${name}:`));
    // The names of the keys the guide gives are the kit's.
    for (const name of ['left', 'right', 'up', 'down', 'jump', 'attack', 'dash', 'start']) expect(kit('keys.ts'), name).toMatch(new RegExp(`\\b${name}\\b`));
  });

  it('lays a mark over each thing of the game that says which part made it, and has a test bar in the workspace', () => {
    const game = kit('Game.tsx');
    // Whatever is added to the scene while a part runs is that part's, also when it runs later.
    expect(game).toContain("on('addedtoscene', this.claim, this)");
    expect(game).toContain('own.run(part, () =>');
    expect(kit('world.ts')).toContain('own.later(fn)');
    // The mark carries the part's file and lines, as the dev server gave them, and takes presses only in memo mode.
    expect(game).toContain("el.setAttribute('data-mx', at)");
    expect(game).toContain("root.hasAttribute('data-mx-picking') ? 'auto' : 'none'");
    // The test bar is shown only where the parts are marked: in the workspace's preview.
    expect(game).toContain('{inWorkspace && (');
    for (const word of ['Pause', 'Slow', 'No harm', 'Go to ']) expect(game, word).toContain(word);
    expect(kit('world.ts')).toMatch(/\n  safe = false;/);
    expect(guide).toContain('`world.safe`');
    // A part written again starts the game again on the stage it was on.
    expect(game).toContain('version.current++');
  });

  it('switches off a part that throws, tells of it by name, and says how the game stands', () => {
    const game = kit('Game.tsx');
    expect(game).toContain('__mxGame');
    expect(game).toContain('reportError(error)');
    expect(game).toContain('errors.push(line)');
    // Made again on every save, it must not take the keyboard from a memo being written.
    expect(game).toContain('autoFocus: false');
    expect(game).toContain('window.focus(); const canvas');
    // A tap shorter than a frame still counts as a press.
    expect(kit('keys.ts')).toContain("k.on('down', went)");
    // What a part left to be called later fails under the part's name too, without stopping the game,
    // and nobody listens on from an earlier run of a stage.
    expect(game).toContain("own.failed = (part, err) => tell(part.name, 'a later call', err)");
    expect(kit('own.ts')).toContain('own.failed(by, err)');
    expect(kit('world.ts')).toContain("this.scene.events.once('shutdown', () => this.scene.events.off(`say:${word}`, heard))");
    // A squashed thing's body is held as it was, and a thing is put somewhere by its body.
    const feel = kit('feel.ts');
    expect(feel).toContain("thing.setData('kit-body', keep)");
    expect(feel).toContain('.body.reset(');
  });
});
