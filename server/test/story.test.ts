import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WORKER_FILES } from '../src/types.js';
import { storyTemplateDir } from './scenario.js';

/**
 * An app that is a scroll story, through the bundled server: the plan says so, and from then on
 * the Worker and every agent are given the story guide along with the design guide.
 */
// MX_BUNDLE points the same test at the bundle of an unpacked package, to try what npm would ship.
const bundle = process.env.MX_BUNDLE ?? path.resolve(import.meta.dirname, '../dist/index.mjs');
const kitDir = path.join(storyTemplateDir, 'src/story');
const guide = fs.readFileSync(path.join(storyTemplateDir, '../skills/build/design-story.md'), 'utf8');

type Ask = (name: string, args?: Record<string, unknown>) => Promise<any>;
const opened: { client: Client; dir: string }[] = [];
/** A server of its own in an empty folder, as a session starts one. */
async function server(): Promise<Ask> {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-story-')));
  const client = new Client({ name: 'story-test', version: '0' });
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
let call: Ask;
beforeAll(async () => {
  call = await server();
});
afterAll(async () => {
  for (const { client, dir } of opened) {
    await client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('an app that is a scroll story', () => {
  it('gives the story guide to the Worker with the design guide, and its building part to each agent', async () => {
    await call('start_project', { request: 'A cartoon page that tells how a parcel is delivered as you scroll' });
    await call('save_plan', { summary: 'One page over a drawn way from a workshop to a door', screens: ['Home'], features: [], checks: [], story: true });
    const design = await call('set_stage', { stage: 'design' });
    expect(design.design_guide).toContain('## The direction');
    expect(design.design_guide_story).toContain("## The story's direction");
    expect(design.design_guide_story).toContain('## How the story is split');
    expect(design.design_guide_story).toContain('## Building a piece of the story');
    expect(design.design_guide_3d).toBeUndefined();

    const joined = await call('join', { agent: 1 });
    expect(joined.design_guide.startsWith('## Building a piece')).toBe(true);
    expect(joined.design_guide_story.startsWith('## Building a piece of the story')).toBe(true);
    expect(joined.design_guide_story).toContain('## A polish pass on a piece of the story');
    expect(joined.design_guide_story).toContain('## Do not');
    expect(joined.design_guide_story).not.toContain('## How the story is split');
    expect(joined.design_guide_3d).toBeUndefined();
    expect(joined.next).toContain('design_guide_story');
  });

  it('is told so by the plan alone: the planning skill says when, and the build skill and the builder say what follows', () => {
    const read = (file: string) => fs.readFileSync(path.join(storyTemplateDir, '..', file), 'utf8');
    expect(read('skills/planning/SKILL.md')).toContain('Set `story: true` in the plan only when');
    expect(read('skills/build/SKILL.md')).toContain('### An app that is a scroll story');
    expect(read('skills/build/SKILL.md')).toContain('`design_guide_story`');
    expect(read('agents/builder.md')).toContain('**A piece of a scroll story.**');
    expect(read('agents/builder.md')).toContain('`design_guide_story`');
  });

  it('names in the guide only what the kit has, and keeps the kit for the Worker', () => {
    const index = fs.readFileSync(path.join(kitDir, 'index.ts'), 'utf8');
    const exported = new Set([...index.matchAll(/export \{([^}]+)\}/g)].flatMap(([, names]) => names!.split(',').map((n) => n.replace(/^\s*type\s+/, '').trim())));
    // Every name the guide imports from the kit is one the kit exports.
    const imports = [...guide.matchAll(/import \{([^}]+)\} from '\.\.\/story';/g)].flatMap(([, names]) => names!.split(',').map((n) => n.replace(/^\s*type\s+/, '').trim()));
    expect(imports.length).toBeGreaterThan(12);
    for (const name of imports) expect(exported, name).toContain(name);
    // And every part, helper and number it names in its text.
    const named = [
      'Story', 'Spot', 'Follow', 'Dots', 'Ground', 'Soon', 'Shadow', 'Halftone', 'Bubble', 'Burst', 'Pop', 'Draw', 'Bob',
      'arrive', 'leave', 'near', 'time', 'intro', 'view', 'usePlace', 'useTick', 'move',
      'ease', 'settle', 'overshoot', 'part', 'mix', 'hop', 'squash', 'sway', 'rand', 'Chapter', 'Bar', 'Reveal', 'Way',
    ];
    for (const name of named) {
      expect(guide, name).toMatch(new RegExp(`\`${name}\\b`));
      expect(exported, name).toContain(name);
    }
    // What a view may say is what the kit's table takes.
    const view = fs.readFileSync(path.join(kitDir, 'view.ts'), 'utf8');
    for (const key of ['chapter', 'x', 'wide', 'tall', 'narrow', 'follow', 'words', 'length', 'sky', 'label']) {
      expect(view, key).toMatch(new RegExp(`^  ${key}\\??: `, 'm'));
      // And the guide says each of them.
      expect(guide, key).toMatch(new RegExp(`\`${key}\\b|\\b${key}: `));
    }
    for (const side of ['left', 'right', 'top', 'low']) {
      expect(view).toContain(`'${side}'`);
      expect(guide).toContain(`\`'${side}'\``);
    }
    // The classes the guide draws with are the kit's.
    const css = fs.readFileSync(path.join(kitDir, 'story.css'), 'utf8');
    for (const cls of ['ink', 'ink-thin', 'story-hand']) {
      expect(css).toContain(`.${cls} {`);
      expect(guide).toContain(`className="${cls}"`);
    }
    // Every source file of the kit is one only the Worker may edit, and the list names no file that is not there.
    const kit = fs.readdirSync(kitDir).filter((f) => /\.(tsx?|css)$/.test(f)).map((f) => `src/story/${f}`);
    expect(kit.length).toBe(8);
    for (const file of kit) expect(WORKER_FILES as readonly string[], file).toContain(file);
    for (const file of WORKER_FILES.filter((f) => f.startsWith('src/story/'))) expect(kit, file).toContain(file);
  });

  it('brings its two fonts with their licences, and loads nothing from another host', () => {
    const css = fs.readFileSync(path.join(kitDir, 'story.css'), 'utf8');
    for (const [family, file] of [['Bricolage Grotesque', 'BricolageGrotesque'], ['Shantell Sans', 'ShantellSans']] as const) {
      expect(css).toContain(`font-family: "${family}";`);
      expect(css).toContain(`url("./fonts/${file}.woff2")`);
      expect(fs.statSync(path.join(kitDir, 'fonts', `${file}.woff2`)).size).toBeGreaterThan(40_000);
      const licence = fs.readFileSync(path.join(kitDir, 'fonts', `${file}-OFL.txt`), 'utf8');
      expect(licence).toContain('SIL OPEN FONT LICENSE Version 1.1');
      expect(guide).toContain(`\`"${family}"\``);
    }
    for (const name of fs.readdirSync(kitDir, { recursive: true }) as string[]) {
      if (!/\.(tsx?|css)$/.test(name)) continue;
      const text = fs.readFileSync(path.join(kitDir, name), 'utf8');
      expect(text, name).not.toMatch(/https?:\/\//);
      // The kit is React and nothing else: it needs no package the template lacks.
      for (const [, from] of text.matchAll(/from '([^.'][^']*)'/g)) expect(from, name).toBe('react');
    }
  });

  it('keeps the picture behind the page and lets it be pressed through the chapters', () => {
    const css = fs.readFileSync(path.join(kitDir, 'story.css'), 'utf8');
    const rule = (selector: string) => new RegExp(`${selector.replace(/[.[\]~*]/g, '\\$&')} \\{([^}]+)\\}`).exec(css)?.[1] ?? '';
    expect(rule('.story-stage')).toContain('position: fixed');
    expect(rule('.story-stage')).toContain('z-index: 0');
    expect(rule('.story-chapter')).toContain('pointer-events: none');
    expect(rule('.story-words')).toContain('pointer-events: auto');
    // The words stay in the window by sticking, so nothing around them can carry them off.
    expect(rule('.story-pin')).toContain('position: sticky');
    // On a phone the panel is small: the size of a chapter's heading is the kit's there, whatever the app says.
    const phone = css.slice(css.indexOf('@media (max-aspect-ratio: 1/1), (max-width: 640px)'));
    for (const h of ['h1', 'h2']) expect(phone).toMatch(new RegExp(`\\.story-words ${h} \\{\\s+font-size: clamp\\([^;]+\\) !important;`));
    // Out of the picture a thing is hidden, not taken away: the workspace can still ask where it is.
    const story = fs.readFileSync(path.join(kitDir, 'Story.tsx'), 'utf8');
    expect(story).toContain("el.style.visibility = on ? '' : 'hidden'");
    expect(guide).toContain('Write no `background` for `html`, `body` or `#root`');
  });

  it('keeps what travels inside the window, whatever the view and the window', async () => {
    // The kit's own arithmetic, as the app runs it: these two files import nothing but each other.
    const { keepIn, place } = (await import(path.join(kitDir, 'view.ts'))) as typeof import('../../template-story/src/story/view.js');
    const px = (dx: number, at: { cx: number; k: number }) => at.cx + dx * at.k;
    // A wide view on a laptop: it stands where it was asked to.
    const wide = place({ chapter: 'a', x: 0, wide: 1200, tall: 600, words: 'left' }, 1440, 900);
    expect(keepIn(-260, wide, 1440)).toBe(-260);
    // A close view with the subject on the left: asked for, it would be out of the window. It is
    // brought in until all of it is inside: half its own width, and a little more, from the edge.
    const close = place({ chapter: 'b', x: 0, wide: 420, tall: 380, words: 'right' }, 1440, 900);
    expect(px(-420, close)).toBeLessThan(0);
    expect(px(keepIn(-420, close, 1440, 200), close)).toBeCloseTo(100 * close.k + 0.03 * 1440, 5);
    // Ahead of the camera, the same on the other side.
    const ahead = place({ chapter: 'c', x: 0, wide: 420, tall: 380, words: 'left' }, 1440, 900);
    expect(px(keepIn(500, ahead, 1440, 200), ahead)).toBeCloseTo(1440 - 100 * ahead.k - 0.03 * 1440, 5);
    // A phone held upright: a traveller 300 units wide is whole in the window.
    const phone = place({ chapter: 'd', x: 0, wide: 700, tall: 500 }, 390, 844);
    const there = px(keepIn(-420, phone, 390, 300), phone);
    expect(there - 150 * phone.k).toBeGreaterThan(0);
    expect(there).toBeLessThan(195);
    // What a phone shows of a view, when the view does not say: all of it but its margin.
    expect(phone.k).toBeCloseTo(Math.min(366 / (700 * 0.84), (422 - 76 - 844 * 0.02) / 500), 5);
  });

  it("leaves a thing that throws out of the picture, and tells of it", () => {
    const story = fs.readFileSync(path.join(kitDir, 'Story.tsx'), 'utf8');
    // Every Spot and every Follow holds what is inside it in the guard: two of them.
    expect(story.match(/<Keep>\{children\}<\/Keep>/g)).toHaveLength(2);
    const guard = story.slice(story.indexOf('class Keep'), story.indexOf('export interface SpotProps'));
    expect(guard).toContain('getDerivedStateFromError');
    // Told where the app's errors are read, so the check still reaches the agent of that file.
    expect(guard).toContain('reportError(error)');
    expect(guard).toContain('this.state.failed ? null : this.props.children');
  });
});

describe('a plan that is not a scroll story', () => {
  it('is given no story guide', async () => {
    const ask = await server();
    await ask('start_project', { request: 'A bakery site' });
    await ask('save_plan', { summary: 'A bakery site', screens: ['Home'], features: [], checks: [] });
    const design = await ask('set_stage', { stage: 'design' });
    expect(design.design_guide).toContain('## The direction');
    expect(design.design_guide_story).toBeUndefined();
    expect((await ask('join', { agent: 1 })).design_guide_story).toBeUndefined();
  });

  it('is a 3D scene alone when the plan asks for both', async () => {
    const ask = await server();
    await ask('start_project', { request: 'A 3D page that tells a story as you scroll' });
    await ask('save_plan', { summary: 'One page over a 3D scene', screens: ['Home'], features: [], checks: [], scene3d: true, story: true });
    const design = await ask('set_stage', { stage: 'design' });
    expect(design.design_guide_3d).toContain("## The scene's direction");
    expect(design.design_guide_story).toBeUndefined();
    const joined = await ask('join', { agent: 1 });
    expect(joined.design_guide_3d).toContain('## Building a piece of the scene');
    expect(joined.design_guide_story).toBeUndefined();
  });

  it('routes a plan to one path, and an ordinary app to none of the special ones', async () => {
    const { routeOf } = await import('../src/tools.js');
    expect(routeOf(null).kind).toBe('app');
    expect(routeOf({})).toMatchObject({ kind: 'app', server: false });
    expect(routeOf({ api: [{}] })).toMatchObject({ kind: 'app', server: true });
    expect(routeOf({ scene3d: true }).kind).toBe('scene');
    expect(routeOf({ story: true }).kind).toBe('story');
    expect(routeOf({ game: true })).toMatchObject({ kind: 'game', server: false });
    expect(routeOf({ game: true, api: [{}] }).server).toBe(true);
    expect(routeOf({ scene3d: true, api: [{}] }).says).toMatch(/server of its own/);
  });

  it('takes everything it knows of a kit from one table, the 3D game first and then the 3D scene', async () => {
    const { KITS, kitOf, kitBuildingPart } = await import('../src/tools.js');
    expect(KITS.map((kit) => kit.id)).toEqual(['game3d', 'scene', 'story', 'game']);
    expect(kitOf(null)).toBeUndefined();
    expect(kitOf({})).toBeUndefined();
    expect(kitOf({ story: true })?.id).toBe('story');
    expect(kitOf({ scene3d: true })?.id).toBe('scene');
    // Asked for both, a plan is built as a 3D scene.
    expect(kitOf({ scene3d: true, story: true })?.id).toBe('scene');
    const guides = { scene: 'skills/build/design-3d.md', story: 'skills/build/design-story.md', game: 'skills/build/design-game.md', game3d: 'skills/build/design-game3d.md' };
    expect(kitOf({ game: true })?.id).toBe('game');
    expect(kitOf({ game3d: true, game: true, scene3d: true })?.id).toBe('game3d');
    expect(kitOf({ story: true, game: true })?.id).toBe('story');
    for (const kit of KITS) {
      // The heading an agent's part begins at is in the kit's guide, and the note names the kit's folder and guide.
      const guide = fs.readFileSync(path.resolve(import.meta.dirname, '../..', guides[kit.id]), 'utf8');
      expect(guide, kit.id).toContain(kit.building);
      expect(kitBuildingPart(kit, guide).startsWith(kit.building), kit.id).toBe(true);
      expect(kit.note, kit.id).toContain(kit.dir);
      expect(kit.note, kit.id).toContain(kit.guideKey);
    }
  });
});
