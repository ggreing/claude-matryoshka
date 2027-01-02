import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WORKER_FILES } from '../src/types.js';
import { sceneTemplateDir } from './scenario.js';

/**
 * An app with a 3D scene, through the bundled server: the plan says so, and from then on the
 * Worker and every agent are given the 3D guide along with the design guide.
 */
// MX_BUNDLE points the same test at the bundle of an unpacked package, to try what npm would ship.
const bundle = process.env.MX_BUNDLE ?? path.resolve(import.meta.dirname, '../dist/index.mjs');
let dir: string;
let client: Client;

async function call(name: string, args: Record<string, unknown> = {}): Promise<any> {
  const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  const text = result.content[0]!.text;
  if (result.isError) throw new Error(text);
  return JSON.parse(text);
}

beforeAll(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-scene-')));
  client = new Client({ name: 'scene-test', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [bundle],
      cwd: dir,
      env: { ...(process.env as Record<string, string>), MATRYOSHKA_PROJECT_DIR: dir, MATRYOSHKA_PLANNING: 'quick', MATRYOSHKA_NO_OPEN: '1', MATRYOSHKA_PREVIEW: 'off', MATRYOSHKA_PORT: '0' },
    }),
  );
});
afterAll(async () => {
  await client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('an app with a 3D scene', () => {
  it('gives the 3D guide to the Worker with the design guide, and its building part to each agent', async () => {
    await call('start_project', { request: 'A 3D landing page for a cold storage service' });
    await call('save_plan', { summary: 'One page over a 3D scene of ice', screens: ['Home'], features: [], checks: [], scene3d: true });
    const design = await call('set_stage', { stage: 'design' });
    expect(design.design_guide).toContain('## The direction');
    expect(design.design_guide_3d).toContain("## The scene's direction");
    expect(design.design_guide_3d).toContain('## How the scene is split');
    expect(design.design_guide_3d).toContain('## Building a piece of the scene');

    const joined = await call('join', { agent: 1 });
    expect(joined.design_guide.startsWith('## Building a piece')).toBe(true);
    expect(joined.design_guide_3d.startsWith('## Building a piece of the scene')).toBe(true);
    expect(joined.design_guide_3d).toContain('## A polish pass on a piece of the scene');
    expect(joined.design_guide_3d).not.toContain('## How the scene is split');
    expect(joined.next).toContain('design_guide_3d');
    // An agent sees briefs, not the user: it is given the request, to write in its language.
    expect(joined.user_request).toBe('A 3D landing page for a cold storage service');
    expect(joined.write_for_the_user_in).toContain('user_request');
  });

  it('keeps the scene from being covered by the page, and frames a subject by its name', () => {
    const stage = fs.readFileSync(path.join(sceneTemplateDir, 'src/three/Stage.tsx'), 'utf8');
    // The canvas lies behind the page: the Stage clears the body and what it is inside.
    expect(stage).toContain("document.body.style.background = 'transparent'");
    expect(stage).toContain("el.style.background = 'transparent'");
    const guide = fs.readFileSync(path.join(sceneTemplateDir, '../skills/build/design-3d.md'), 'utf8');
    expect(guide).toContain('<CameraPath subject="Planetarium" stops={VIEWS} />');
    expect(guide).toContain('write no `background` for `html` or `body`');
  });

  it('names in the guide only what the kit has, and keeps the kit for the Worker', () => {
    const guide = fs.readFileSync(path.join(sceneTemplateDir, '../skills/build/design-3d.md'), 'utf8');
    const index = fs.readFileSync(path.join(sceneTemplateDir, 'src/three/index.ts'), 'utf8');
    const exported = new Set([...index.matchAll(/export \{([^}]+)\}/g)].flatMap(([, names]) => names!.split(',').map((n) => n.replace(/^\s*type\s+/, '').trim())));
    // Every name the guide imports from the kit is one the kit exports.
    const imports = [...guide.matchAll(/import \{([^}]+)\} from '\.\.\/three';/g)].flatMap(([, names]) => names!.split(',').map((n) => n.replace(/^\s*type\s+/, '').trim()));
    expect(imports.length).toBeGreaterThan(8);
    for (const name of imports) expect(exported, name).toContain(name);
    for (const name of ['Ice', 'Glass', 'Metal', 'Matt', 'Glow', 'shard', 'lump', 'slab', 'rand', 'scatter', 'useSpin', 'useFloat', 'useTurn', 'damp', 'ease', 'calm', 'scroll', 'within', 'intro', 'Shade', 'Chapter', 'Bar', 'Reveal']) {
      expect(guide, name).toContain(`\`${name}`);
      expect(exported, name).toContain(name);
    }
    // Every file of the kit is one only the Worker may edit.
    const kit = fs.readdirSync(path.join(sceneTemplateDir, 'src/three')).map((f) => `src/three/${f}`);
    for (const file of kit) expect(WORKER_FILES as readonly string[], file).toContain(file);
  });
});

describe('a plan without a 3D scene', () => {
  it('is given no 3D guide', async () => {
    const other = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-scene-')));
    const c = new Client({ name: 'scene-test', version: '0' });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [bundle], cwd: other, env: { ...(process.env as Record<string, string>), MATRYOSHKA_PROJECT_DIR: other, MATRYOSHKA_PLANNING: 'quick', MATRYOSHKA_NO_OPEN: '1', MATRYOSHKA_PREVIEW: 'off', MATRYOSHKA_PORT: '0' } }));
    const ask = async (name: string, args: Record<string, unknown>) => JSON.parse(((await c.callTool({ name, arguments: args })) as { content: { text: string }[] }).content[0]!.text);
    try {
      await ask('start_project', { request: 'A bakery site' });
      await ask('save_plan', { summary: 'A bakery site', screens: ['Home'], features: [], checks: [] });
      const design = await ask('set_stage', { stage: 'design' });
      expect(design.design_guide).toContain('## The direction');
      expect(design.design_guide_3d).toBeUndefined();
      expect((await ask('join', { agent: 1 })).design_guide_3d).toBeUndefined();
    } finally {
      await c.close();
      fs.rmSync(other, { recursive: true, force: true });
    }
  });
});
