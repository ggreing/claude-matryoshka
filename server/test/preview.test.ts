import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startHttp } from '../src/http.js';
import { appBrowserCandidates, findAppBrowser, openMode, tabCommand } from '../src/open.js';
import { nodeRunsVite, Preview, type PreviewOptions, type PreviewSnapshot } from '../src/preview.js';
import { Project } from '../src/store.js';
import { FakePreview, game3dTemplateDir, gameTemplateDir, sceneTemplateDir, storyTemplateDir, templateDir } from './scenario.js';
import { parseAst } from 'vite';
// @ts-expect-error plain JS module without types
import { bridgeSource, mark, prepared, markParts } from '../preview/runner.mjs';

/**
 * The part of the server that keeps the app on screen, with npm and the dev server played by
 * two small scripts that do what `fake.json` in the project folder tells them: so every way
 * it can go is checked in a moment and without the network. The real npm and the real dev
 * server are driven in preview-ui.test.ts and preview-e2e.test.ts.
 */
let tools: string;
let fakeRunner: string;
let fakeInstall: string;
const open: Preview[] = [];
const dirs: string[] = [];

beforeAll(() => {
  tools = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-fake-'));
  fakeRunner = path.join(tools, 'runner.mjs');
  fakeInstall = path.join(tools, 'install.mjs');
  const next = `
    import fs from 'node:fs';
    import path from 'node:path';
    const next = (dir, key) => {
      const file = path.join(dir, 'fake.json');
      const plan = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
      const step = (plan[key] ?? []).shift() ?? 'ok';
      fs.writeFileSync(file, JSON.stringify(plan));
      return step;
    };`;
  fs.writeFileSync(
    fakeRunner,
    `${next}
    const [dir, port, workspace] = process.argv.slice(2);
    const step = next(dir, 'runner');
    fs.appendFileSync(path.join(dir, 'runs.log'), port + ' ' + workspace + ' ' + step + '\\n');
    const say = (m) => console.log(JSON.stringify(m));
    if (step === 'port') { say({ error: { code: 'EADDRINUSE', message: 'Port ' + port + ' is already in use' } }); process.exit(1); }
    if (step === 'fail') { console.error('error: vite.config.ts is broken'); say({ error: { code: null, message: 'failed to load config' } }); process.exit(1); }
    if (step === 'silent') process.exit(7);
    if (step !== 'hang') { console.log('  VITE ready in 120 ms'); say({ ready: true, port: Number(port) }); }
    if (step === 'crash') setTimeout(() => { console.error('JavaScript heap out of memory'); process.exit(3); }, 100);
    process.stdin.on('end', () => process.exit(0));
    process.stdin.resume();`,
  );
  fs.writeFileSync(
    fakeInstall,
    `${next}
    const dir = process.cwd();
    const step = next(dir, 'install');
    fs.appendFileSync(path.join(dir, 'installs.log'), step + '\\n');
    if (step === 'fail') { console.error('npm error code ENOTFOUND'); console.error('npm error network request failed'); process.exit(1); }
    if (step === 'hang') setTimeout(() => {}, 60000);
    else { fs.mkdirSync(path.join(dir, 'node_modules/vite'), { recursive: true }); fs.writeFileSync(path.join(dir, 'node_modules/vite/package.json'), '{}'); }`,
  );
});

afterEach(async () => {
  for (const p of open.splice(0)) await p.stop();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function folder(plan: { install?: string[]; runner?: string[] } = {}): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-prev-')));
  dirs.push(dir);
  fs.writeFileSync(path.join(dir, 'fake.json'), JSON.stringify(plan));
  return dir;
}
function make(dir: string, more: Partial<PreviewOptions> = {}): { preview: Preview; seen: PreviewSnapshot['status'][] } {
  const preview = new Preview({
    projectDir: dir,
    templateDir,
    runner: fakeRunner,
    workspace: async () => 'http://127.0.0.1:4000',
    install: { command: process.execPath, args: [fakeInstall] },
    ...more,
  });
  open.push(preview);
  const seen: PreviewSnapshot['status'][] = [];
  preview.on('change', () => {
    const now = preview.snapshot().status;
    if (seen.at(-1) !== now) seen.push(now);
  });
  return { preview, seen };
}
const until = async (preview: Preview, status: PreviewSnapshot['status']): Promise<PreviewSnapshot> => {
  await expect.poll(() => preview.snapshot().status, { timeout: 10_000 }).toBe(status);
  return preview.snapshot();
};
const lines = (dir: string, file: string): string[] => (fs.existsSync(path.join(dir, file)) ? fs.readFileSync(path.join(dir, file), 'utf8').trim().split('\n') : []);

describe('marking what each file draws', () => {
  const parse = (code: string) => parseAst(code, { lang: 'tsx' });

  it('tells each part of a game where it was written', () => {
    const code = ["import type { Part } from '../play';", '', 'export const Slimes: Part = {', "  name: 'Slimes',", '  create: ({ world }) => { if (world.grid) { world.group(\'foes\'); } },', '};', '', 'export const Bats: Part = { name: \'Bats\' };', 'const other = { name: 1 };', ''].join('\n');
    const out = markParts(code, 'src/game/Foes.ts')!.code;
    expect(out).toContain('export const Slimes: Part = { __mx: "src/game/Foes.ts:3:6",');
    expect(out).toContain('export const Bats: Part = { __mx: "src/game/Foes.ts:8:8", name:');
    // Nothing moves to another line, and nothing else is touched.
    expect(out.split('\n')).toHaveLength(code.split('\n').length);
    expect(out).toContain('const other = { name: 1 };');
    expect(markParts('export const x = 1;\n', 'src/a.ts')).toBeNull();
    // While the workspace is in memo mode the page says so, for the game kit's marks to take the press.
    expect(bridgeSource('http://127.0.0.1:4780')).toContain("document.documentElement.toggleAttribute('data-mx-picking', on)");
  });

  it('gives the page a script that is whole', () => {
    // It is written inside a string, where a stray backslash or backtick would silently change it.
    const script: string = bridgeSource('http://127.0.0.1:4780');
    expect(() => parseAst(script)).not.toThrow();
    expect(script).toContain('"http://127.0.0.1:4780"');
    expect(script).not.toContain('[object Object]');
    // Outside the workspace's frame, and with no workspace to talk to, it does nothing at all.
    expect(bridgeSource('not an address')).toContain('const ALLOWED = [];');
  });

  it('writes the file and the lines on every plain element, and where it is used on every component', () => {
    const code = [
      "import { Hero } from './Hero';",
      'export function Home({ items }: { items: string[] }) {',
      '  const rows = items.map((n) => <li key={n}>{n} 개</li>);',
      '  return (',
      '    <main className="p-4">',
      '      <Hero title="빵 🍞" />',
      '      <ul>{rows}</ul>',
      '      <br/>',
      '      <>',
      '        <span>끝</span>',
      '      </>',
      '      <Suspense><Theme.Provider value="warm"><Link to="/book">예약</Link></Theme.Provider></Suspense>',
      '    </main>',
      '  );',
      '}',
      '',
    ].join('\n');
    const out = mark(parse, code, 'src/screens/Home.tsx')!.code as string;
    expect(out.split('\n')).toEqual([
      "import { Hero } from './Hero';",
      'export function Home({ items }: { items: string[] }) {',
      '  const rows = items.map((n) => <li data-mx="src/screens/Home.tsx:3:3" key={n}>{n} 개</li>);',
      '  return (',
      '    <main data-mx="src/screens/Home.tsx:5:13" className="p-4">',
      '      <Hero data-mx-at="src/screens/Home.tsx:6:6" title="빵 🍞" />',
      '      <ul data-mx="src/screens/Home.tsx:7:7">{rows}</ul>',
      '      <br data-mx="src/screens/Home.tsx:8:8"/>',
      '      <>',
      '        <span data-mx="src/screens/Home.tsx:10:10">끝</span>',
      '      </>',
      // The parts of React that take no props of their own, and names with a dot, are left as they are.
      '      <Suspense><Theme.Provider value="warm"><Link data-mx-at="src/screens/Home.tsx:12:12" to="/book">예약</Link></Theme.Provider></Suspense>',
      '    </main>',
      '  );',
      '}',
      '',
    ]);
    // Marked once: what already says where it came from is left alone.
    expect(mark(parse, out, 'src/screens/Home.tsx')).toBeNull();
  });

  it('marks the things of a 3D scene on the things themselves, after whatever else they are given', () => {
    const code = [
      'export function Crystal({ at }: { at: [number, number, number] }) {',
      '  return (',
      '    <group position={at} userData={{ kind: "ice" }}>',
      '      <mesh>',
      '        <octahedronGeometry args={[1, 0]} />',
      '        <meshPhysicalMaterial transmission={1} />',
      '      </mesh>',
      '      <Html><p>얼음</p></Html>',
      '    </group>',
      '  );',
      '}',
      '',
    ].join('\n');
    const out = mark(parse, code, 'src/scene/Crystal.tsx')!.code as string;
    expect(out.split('\n')).toEqual([
      'export function Crystal({ at }: { at: [number, number, number] }) {',
      '  return (',
      // Not an element of the page: no attribute, but userData.mx, which the scene's renderer sets.
      '    <group position={at} userData={{ kind: "ice" }} userData-mx="src/scene/Crystal.tsx:3:9" >',
      '      <mesh userData-mx="src/scene/Crystal.tsx:4:7">',
      '        <octahedronGeometry args={[1, 0]}  userData-mx="src/scene/Crystal.tsx:5:5" />',
      '        <meshPhysicalMaterial transmission={1}  userData-mx="src/scene/Crystal.tsx:6:6" />',
      '      </mesh>',
      '      <Html data-mx-at="src/scene/Crystal.tsx:8:8"><p data-mx="src/scene/Crystal.tsx:8:8">얼음</p></Html>',
      '    </group>',
      '  );',
      '}',
      '',
    ]);
    expect(mark(parse, out, 'src/scene/Crystal.tsx')).toBeNull();
  });

  it('leaves alone a file with nothing to mark, and one that cannot be read yet', () => {
    expect(mark(parse, 'export const price = 3200;\n', 'src/data.tsx')).toBeNull();
    expect(mark(parse, 'export function A() {\n  return <div className="half', 'src/A.tsx')).toBeNull();
    expect(mark(() => { throw new Error('no parser'); }, '<div />', 'src/A.tsx')).toBeNull();
  });
});

describe('the app preview', () => {
  it('starts from an empty folder: puts the template down, installs, and brings the app up', async () => {
    const dir = folder();
    const { preview, seen } = make(dir);
    expect(preview.snapshot().status).toBe('off');
    const added = preview.begin();
    // The files are there the moment begin() returns, for the Worker to build on.
    expect(added).toEqual(['.gitignore', 'index.html', 'package-lock.json', 'package.json', 'src/fonts/Pretendard-OFL.txt', 'src/fonts/PretendardVariable.woff2', 'src/index.css', 'src/main.tsx', 'src/router.tsx', 'src/screens.tsx', 'tsconfig.json', 'vite.config.ts']);
    for (const file of added) expect(fs.existsSync(path.join(dir, file)), file).toBe(true);
    expect(fs.existsSync(path.join(dir, 'gitignore'))).toBe(false);

    const up = await until(preview, 'ready');
    expect(seen).toEqual(['copying', 'installing', 'starting', 'ready']);
    expect(up.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(up.error).toBeNull();
    // The dev server was told where the app goes, and which page may talk to it.
    expect(lines(dir, 'runs.log')).toEqual([`${new URL(up.origin!).port} http://127.0.0.1:4000 ok`]);
    expect(JSON.parse(fs.readFileSync(path.join(dir, '.matryoshka/preview.json'), 'utf8')).lock).toMatch(/^[0-9a-f]{64}$/);

    // Asking again changes nothing, and nothing is installed or started twice.
    expect(preview.begin()).toEqual([]);
    preview.start();
    expect(preview.snapshot().status).toBe('ready');
    expect(lines(dir, 'installs.log')).toEqual(['ok']);
  });

  it('pins every package of the template, with a lockfile that matches', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(templateDir, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(templateDir, 'package-lock.json'), 'utf8'));
    const all = { ...pkg.dependencies, ...pkg.devDependencies } as Record<string, string>;
    // React, Tailwind and the server's Hono, plus the icons and fonts the design guide names.
    expect(Object.keys(all).sort()).toEqual([
      '@fontsource-variable/geist', '@fontsource-variable/geist-mono', '@fontsource-variable/instrument-sans', '@fontsource-variable/newsreader',
      '@fontsource-variable/noto-sans-jp', '@fontsource-variable/noto-sans-sc', '@fontsource-variable/space-grotesk', '@fontsource/instrument-serif',
      '@hono/node-server', '@tailwindcss/vite', '@types/react', '@types/react-dom', '@vitejs/plugin-react', 'hono', 'lucide-react', 'react', 'react-dom', 'tailwindcss', 'typescript', 'vite',
    ]);
    // Every font the guide tells the Worker to import is one the template has.
    const guide = fs.readFileSync(path.join(templateDir, '../skills/build/design.md'), 'utf8');
    for (const [, name] of guide.matchAll(/@import "([^"]+)";/g)) expect(Object.keys(all), name).toContain(name);
    expect(guide).toContain('./fonts/PretendardVariable.woff2');
    expect(fs.existsSync(path.join(templateDir, 'src/fonts/PretendardVariable.woff2'))).toBe(true);
    for (const [name, version] of Object.entries(all)) {
      expect(version, name).toMatch(/^\d+\.\d+\.\d+$/);
      expect(lock.packages[`node_modules/${name}`].version, name).toBe(version);
    }
  });

  it('prepares at the start every package a piece can be the first to import, and asks for none the project lacks', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-prepared-'));
    const install = (name: string) => {
      fs.mkdirSync(path.join(dir, 'node_modules', name), { recursive: true });
      fs.writeFileSync(path.join(dir, 'node_modules', name, 'package.json'), '{}');
    };
    const packagesOf = (template: string) => Object.keys(JSON.parse(fs.readFileSync(path.join(template, 'package.json'), 'utf8')).dependencies);
    // Fonts are stylesheets, Hono is the app's own server, and React is prepared by its plugin.
    const forPieces = (name: string) => !/^@fontsource/.test(name) && !['hono', '@hono/node-server', 'react', 'react-dom'].includes(name);
    /** Every package path the files under a folder import. */
    const imported = (folder: string) => {
      const found = new Set<string>();
      for (const name of fs.readdirSync(folder, { recursive: true }) as string[]) {
        if (!/\.tsx?$/.test(name)) continue;
        for (const [, from] of fs.readFileSync(path.join(folder, name), 'utf8').matchAll(/(?:from|import) '([^.'][^']*)'/g)) if (from) found.add(from);
      }
      return [...found];
    };
    try {
      // A name the dev server cannot find is an error to it, so only what is installed is named.
      expect(prepared(dir)).toEqual([]);

      packagesOf(templateDir).forEach(install);
      expect(packagesOf(templateDir).filter(forPieces)).toEqual(['lucide-react']);
      expect(prepared(dir)).toEqual(['lucide-react']);

      packagesOf(sceneTemplateDir).forEach(install);
      const all = prepared(dir);
      for (const name of packagesOf(sceneTemplateDir).filter(forPieces)) expect(all, name).toContain(name);
      // And every path the templates' own files import, the single files of three among them.
      const paths = [...imported(path.join(templateDir, 'src')), ...imported(path.join(sceneTemplateDir, 'src'))].filter((name) => !/^react(-dom)?(\/|$)/.test(name));
      expect(paths.length).toBeGreaterThan(5);
      for (const name of paths) expect(all, name).toContain(name);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('adds the packages and the kit of a 3D scene, and only to a project that is still on the template\'s own packages', async () => {
    const scene = JSON.parse(fs.readFileSync(path.join(sceneTemplateDir, 'package.json'), 'utf8'));
    const plain = JSON.parse(fs.readFileSync(path.join(templateDir, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(sceneTemplateDir, 'package-lock.json'), 'utf8'));
    // The scene template is the template with exactly these on top, pinned the same way.
    const all = { ...scene.dependencies, ...scene.devDependencies } as Record<string, string>;
    const more = Object.keys(all).filter((name) => !({ ...plain.dependencies, ...plain.devDependencies } as Record<string, string>)[name]);
    expect(more.sort()).toEqual(['@react-three/fiber', '@react-three/postprocessing', '@react-three/rapier', '@types/three', 'postprocessing', 'three']);
    for (const [name, version] of Object.entries({ ...plain.dependencies, ...plain.devDependencies })) expect(all[name], name).toBe(version);
    for (const [name, version] of Object.entries(all)) {
      expect(version, name).toMatch(/^\d+\.\d+\.\d+$/);
      expect(lock.packages[`node_modules/${name}`].version, name).toBe(version);
    }

    // From the start: the files are there when begin() returns, and one install brings both.
    const dir = folder();
    const { preview } = make(dir, { sceneTemplateDir });
    const added = preview.begin({ scene: true });
    expect(added).toEqual(expect.arrayContaining(['package.json', 'src/three/Stage.tsx', 'src/three/index.ts', 'src/three/scroll.tsx', 'src/three/materials.tsx']));
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    expect(pkg.dependencies.three).toBe(scene.dependencies.three);
    expect(pkg.name).toBe(plain.name);
    expect(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8')).toBe(fs.readFileSync(path.join(sceneTemplateDir, 'package-lock.json'), 'utf8'));
    await until(preview, 'ready');
    expect(lines(dir, 'installs.log')).toEqual(['ok']);
    // Asking again adds nothing.
    expect(preview.addScene()).toEqual([]);

    // Later, in an app that is already up: the packages change, so it is installed and brought up again.
    const late = folder();
    const second = make(late, { sceneTemplateDir });
    second.preview.begin();
    await until(second.preview, 'ready');
    expect(second.preview.addScene()).toEqual(expect.arrayContaining(['package-lock.json', 'package.json', 'src/three/Stage.tsx']));
    await expect.poll(() => lines(late, 'installs.log'), { timeout: 10_000 }).toEqual(['ok', 'ok']);
    await until(second.preview, 'ready');

    // A project with packages of its own choosing is left as it is.
    const own = folder();
    fs.writeFileSync(path.join(own, 'package.json'), JSON.stringify({ name: 'mine', dependencies: { vite: '6.0.0', react: '18.0.0' } }));
    const third = make(own, { sceneTemplateDir });
    expect(third.preview.addScene()).toEqual([]);
    expect(JSON.parse(fs.readFileSync(path.join(own, 'package.json'), 'utf8')).dependencies.three).toBeUndefined();
    expect(fs.existsSync(path.join(own, 'src/three'))).toBe(false);
  });

  it('adds the engine and the kit of a 3D game the same way, and leaves the 2D kit out of it', async () => {
    const game = JSON.parse(fs.readFileSync(path.join(game3dTemplateDir, 'package.json'), 'utf8'));
    const kit = fs.readdirSync(path.join(game3dTemplateDir, 'src/play3d')).sort().map((f) => `src/play3d/${f}`);
    const dir = folder();
    const { preview } = make(dir, { game3dTemplateDir, gameTemplateDir });
    const added = preview.begin({ game3d: true });
    for (const file of [...kit, 'package.json', 'src/main.tsx']) expect(added, file).toContain(file);
    expect(added.some((f) => f.startsWith('src/play/'))).toBe(false);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    expect(pkg.dependencies.three).toBe(game.dependencies.three);
    expect(pkg.dependencies.phaser).toBeUndefined();
    expect(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8')).toBe(fs.readFileSync(path.join(game3dTemplateDir, 'package-lock.json'), 'utf8'));
    await until(preview, 'ready');
    expect(lines(dir, 'installs.log')).toEqual(['ok']);
    expect(preview.addGame3d()).toEqual([]);

    // Later, in an app that is already up: the packages change, so it is installed and brought up again.
    const late = folder();
    const second = make(late, { game3dTemplateDir });
    expect(second.preview.begin().some((f) => f.startsWith('src/play3d/'))).toBe(false);
    await until(second.preview, 'ready');
    expect(second.preview.addGame3d()).toEqual(['package-lock.json', 'package.json', ...kit].sort());
    await expect.poll(() => lines(late, 'installs.log'), { timeout: 10_000 }).toEqual(['ok', 'ok']);
    await until(second.preview, 'ready');
  });

  it('adds the engine and the kit of a game, and only to a project that is still on the template\'s own packages', async () => {
    const game = JSON.parse(fs.readFileSync(path.join(gameTemplateDir, 'package.json'), 'utf8'));
    const plain = JSON.parse(fs.readFileSync(path.join(templateDir, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(gameTemplateDir, 'package-lock.json'), 'utf8'));
    // The game template is the template with the engine alone on top, pinned.
    const all = { ...game.dependencies, ...game.devDependencies } as Record<string, string>;
    const before = { ...plain.dependencies, ...plain.devDependencies } as Record<string, string>;
    expect(Object.keys(all).filter((name) => !before[name])).toEqual(['phaser']);
    for (const [name, version] of Object.entries(before)) expect(all[name], name).toBe(version);
    expect(all.phaser).toMatch(/^\d+\.\d+\.\d+$/);
    expect(lock.packages['node_modules/phaser'].version).toBe(all.phaser);
    const kit = ['Game.tsx', 'art.ts', 'feel.ts', 'index.ts', 'keys.ts', 'level.ts', 'own.ts', 'part.ts', 'sound.ts', 'world.ts'].map((f) => `src/play/${f}`);
    expect(fs.readdirSync(path.join(gameTemplateDir, 'src/play')).sort()).toEqual(kit.map((f) => path.basename(f)));

    // From the start: the files are there when begin() returns, and one install brings the engine.
    const dir = folder();
    const { preview } = make(dir, { gameTemplateDir });
    const added = preview.begin({ game: true });
    for (const file of [...kit, 'package.json', 'src/main.tsx']) expect(added, file).toContain(file);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    expect(pkg.dependencies.phaser).toBe(game.dependencies.phaser);
    expect(pkg.name).toBe(plain.name);
    expect(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8')).toBe(fs.readFileSync(path.join(gameTemplateDir, 'package-lock.json'), 'utf8'));
    await until(preview, 'ready');
    expect(lines(dir, 'installs.log')).toEqual(['ok']);
    expect(preview.addGame()).toEqual([]);

    // Later, in an app that is already up: the packages change, so it is installed and brought up again.
    const late = folder();
    const second = make(late, { gameTemplateDir });
    expect(second.preview.begin().some((f) => f.startsWith('src/play/'))).toBe(false);
    await until(second.preview, 'ready');
    expect(second.preview.addGame()).toEqual(['package-lock.json', 'package.json', ...kit].sort());
    await expect.poll(() => lines(late, 'installs.log'), { timeout: 10_000 }).toEqual(['ok', 'ok']);
    await until(second.preview, 'ready');

    // A project with packages of its own choosing is left as it is, and so is one where the kit was not given.
    const own = folder();
    fs.writeFileSync(path.join(own, 'package.json'), JSON.stringify({ name: 'mine', dependencies: { vite: '6.0.0', react: '18.0.0' } }));
    expect(make(own, { gameTemplateDir }).preview.addGame()).toEqual([]);
    expect(fs.existsSync(path.join(own, 'src/play'))).toBe(false);
    expect(make(folder()).preview.begin({ game: true }).some((f) => f.startsWith('src/play/'))).toBe(false);
  });

  it('adds the kit of a scroll story without installing anything again, and only to a React project', async () => {
    // The kit needs no package of its own: the story template is files only.
    expect(fs.readdirSync(storyTemplateDir)).toEqual(['src']);
    const kit = ['Story.tsx', 'clock.ts', 'index.ts', 'ink.tsx', 'motion.ts', 'page.tsx', 'story.css', 'view.ts'].map((f) => `src/story/${f}`);
    const fonts = ['BricolageGrotesque-OFL.txt', 'BricolageGrotesque.woff2', 'ShantellSans-OFL.txt', 'ShantellSans.woff2'].map((f) => `src/story/fonts/${f}`);

    // From the start: the files are there when begin() returns, beside the template's.
    const dir = folder();
    const { preview } = make(dir, { storyTemplateDir });
    const added = preview.begin({ story: true });
    for (const file of [...kit, ...fonts, 'package.json', 'src/main.tsx']) expect(added, file).toContain(file);
    expect(fs.readFileSync(path.join(dir, 'src/story/fonts/ShantellSans.woff2')).equals(fs.readFileSync(path.join(storyTemplateDir, 'src/story/fonts/ShantellSans.woff2')))).toBe(true);
    expect(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).toBe(fs.readFileSync(path.join(templateDir, 'package.json'), 'utf8'));
    await until(preview, 'ready');
    expect(lines(dir, 'installs.log')).toEqual(['ok']);
    // Asking again adds nothing.
    expect(preview.addStory()).toEqual([]);

    // Later, in an app that is already up: only the files come, and the app stays up.
    const late = folder();
    const second = make(late, { storyTemplateDir });
    expect(second.preview.begin().some((f) => f.startsWith('src/story/'))).toBe(false);
    await until(second.preview, 'ready');
    expect(second.preview.addStory()).toEqual([...kit, ...fonts].sort());
    expect(second.preview.snapshot().status).toBe('ready');
    expect(lines(late, 'installs.log')).toEqual(['ok']);
    expect(second.seen.filter((status) => status === 'installing')).toHaveLength(1);

    // A file of the kit that is there already (the Worker changed it) is kept.
    fs.writeFileSync(path.join(late, 'src/story/view.ts'), '// mine\n');
    fs.rmSync(path.join(late, 'src/story/ink.tsx'));
    expect(second.preview.addStory()).toEqual(['src/story/ink.tsx']);
    expect(fs.readFileSync(path.join(late, 'src/story/view.ts'), 'utf8')).toBe('// mine\n');

    // A project that is not a React app is left as it is, and so is one where the kit was not given.
    const own = folder();
    fs.writeFileSync(path.join(own, 'package.json'), JSON.stringify({ name: 'mine', dependencies: { vite: '6.0.0', vue: '3.0.0' } }));
    expect(make(own, { storyTemplateDir }).preview.addStory()).toEqual([]);
    expect(fs.existsSync(path.join(own, 'src/story'))).toBe(false);
    expect(make(folder()).preview.begin({ story: true }).some((f) => f.startsWith('src/story/'))).toBe(false);
  });

  it('never writes over what is already in the folder', async () => {
    const dir = folder();
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src/index.css'), '/* mine */');
    const { preview } = make(dir);
    expect(preview.begin()).not.toContain('src/index.css');
    expect(fs.readFileSync(path.join(dir, 'src/index.css'), 'utf8')).toBe('/* mine */');
    await until(preview, 'ready');
  });

  it('leaves a project that is not a Vite app alone, and says so', async () => {
    const dir = folder();
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'api', dependencies: { express: '5.0.0' } }));
    const { preview } = make(dir);
    expect(preview.begin()).toEqual([]);
    const end = await until(preview, 'failed');
    expect(end.error?.kind).toBe('not_vite');
    expect(fs.readdirSync(dir).sort()).toEqual(['fake.json', 'package.json']);
    expect(lines(dir, 'installs.log')).toEqual([]);
  });

  it('does not install packages it did not choose, but runs a project whose packages are there', async () => {
    const dir = folder();
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'mine', devDependencies: { vite: '8.4.4', 'left-pad': '1.3.0' } }));
    const { preview } = make(dir);
    preview.begin();
    const end = await until(preview, 'failed');
    expect(end.error?.kind).toBe('deps');
    expect(end.error?.detail).toContain('npm install');
    expect(lines(dir, 'installs.log')).toEqual([]);

    // The user installs them; trying again runs the app.
    fs.mkdirSync(path.join(dir, 'node_modules/vite'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'node_modules/vite/package.json'), '{}');
    preview.retry();
    await until(preview, 'ready');
    expect(lines(dir, 'installs.log')).toEqual([]);
  });

  it('shows why an install failed, with what npm last printed, and installs again when asked', async () => {
    const dir = folder({ install: ['fail'] });
    const { preview, seen } = make(dir);
    preview.begin();
    const end = await until(preview, 'failed');
    expect(end.error).toEqual({ kind: 'install', detail: 'npm ended with code 1.', log: ['npm error code ENOTFOUND', 'npm error network request failed'] });
    expect(lines(dir, 'runs.log')).toEqual([]);
    preview.retry();
    await until(preview, 'ready');
    expect(seen).toEqual(['copying', 'installing', 'failed', 'installing', 'starting', 'ready']);
    expect(lines(dir, 'installs.log')).toEqual(['fail', 'ok']);
  });

  it('installs again when an earlier install was cut short', async () => {
    const dir = folder();
    const first = make(dir);
    first.preview.begin();
    await until(first.preview, 'ready');
    await first.preview.stop();
    // As if the process had died halfway through installing: packages on disk, no note that it finished.
    fs.rmSync(path.join(dir, '.matryoshka/preview.json'));
    const second = make(dir);
    second.preview.start();
    await until(second.preview, 'ready');
    expect(lines(dir, 'installs.log')).toEqual(['ok', 'ok']);
    // And a finished install is not repeated.
    await second.preview.stop();
    const third = make(dir);
    third.preview.start();
    await until(third.preview, 'ready');
    expect(third.seen).toEqual(['starting', 'ready']);
    expect(lines(dir, 'installs.log')).toEqual(['ok', 'ok']);
  });

  it('gives up on an install that never ends', async () => {
    const dir = folder({ install: ['hang'] });
    const { preview } = make(dir, { installTimeoutMs: 300 });
    preview.begin();
    const end = await until(preview, 'failed');
    expect(end.error?.kind).toBe('install');
    expect(end.error?.detail).toContain('too long');
  });

  it('says so when npm is not there at all', async () => {
    const dir = folder();
    const { preview } = make(dir, { install: { command: path.join(tools, 'no-such-npm'), args: [] } });
    preview.begin();
    const end = await until(preview, 'failed');
    expect(end.error?.kind).toBe('install');
    expect(end.error?.detail).toContain('npm was not found');
  });

  it('moves to another port by itself when the one it picked was taken meanwhile', async () => {
    const dir = folder({ runner: ['port'] });
    const { preview } = make(dir);
    const first = await preview.reserve();
    preview.begin();
    const up = await until(preview, 'ready');
    const runs = lines(dir, 'runs.log');
    expect(runs).toHaveLength(2);
    expect(runs[0]).toBe(`${first} http://127.0.0.1:4000 port`);
    expect(Number(new URL(up.origin!).port)).not.toBe(first);
    expect(runs[1]).toBe(`${new URL(up.origin!).port} http://127.0.0.1:4000 ok`);
  });

  it('shows a port conflict when the port was asked for by name, and finds a free one on retry', async () => {
    const dir = folder({ runner: ['port'] });
    const { preview } = make(dir, { port: 5999 });
    expect(preview.snapshot().origin).toBe('http://127.0.0.1:5999');
    preview.begin();
    const end = await until(preview, 'failed');
    expect(end.error).toEqual({ kind: 'port', detail: 'Port 5999 is used by another program.', log: [] });
    expect(end.origin).toBe('http://127.0.0.1:5999');
    preview.retry();
    const up = await until(preview, 'ready');
    expect(up.origin).not.toBe('http://127.0.0.1:5999');
  });

  it('shows what the dev server said when it does not come up', async () => {
    const dir = folder({ runner: ['fail', 'silent', 'hang'] });
    const { preview } = make(dir, { startTimeoutMs: 300 });
    preview.begin();
    let end = await until(preview, 'failed');
    expect(end.error).toEqual({ kind: 'start', detail: 'failed to load config', log: ['error: vite.config.ts is broken'] });
    preview.retry();
    await expect.poll(() => preview.snapshot().error?.detail, { timeout: 10_000 }).toBe('The dev server ended with code 7 before it came up.');
    preview.retry();
    await expect.poll(() => preview.snapshot().error?.detail, { timeout: 10_000 }).toBe('The dev server did not come up in time.');
    end = preview.snapshot();
    expect(end.error?.kind).toBe('start');
  });

  it('notices when the dev server ends after it was up, and brings it back when asked', async () => {
    const dir = folder({ runner: ['crash'] });
    const { preview, seen } = make(dir);
    preview.begin();
    const end = await until(preview, 'failed');
    expect(end.error?.kind).toBe('crash');
    expect(end.error?.detail).toBe('The dev server ended (code 3).');
    expect(end.error?.log).toEqual(['  VITE ready in 120 ms', 'JavaScript heap out of memory']);
    preview.retry();
    await until(preview, 'ready');
    expect(seen).toEqual(['copying', 'installing', 'starting', 'ready', 'failed', 'starting', 'ready']);
  });

  it('stops the dev server when asked, and stopping is not a crash', async () => {
    const dir = folder();
    const { preview } = make(dir);
    preview.begin();
    await until(preview, 'ready');
    const child = (preview as unknown as { child: { pid: number; exitCode: number | null } }).child;
    await preview.stop();
    expect(preview.snapshot().status).toBe('off');
    expect(child.exitCode).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(preview.snapshot().status).toBe('off');
    // Stopped in the middle of installing, too.
    const slow = folder({ install: ['hang'] });
    const second = make(slow);
    second.preview.begin();
    await until(second.preview, 'installing');
    await second.preview.stop();
    expect(second.preview.snapshot().status).toBe('off');
  });

  it('refuses a Node that the dev server cannot run on', async () => {
    expect(['18.20.0', '20.18.1', '21.7.0', '22.11.0'].map(nodeRunsVite)).toEqual([false, false, false, false]);
    expect(['20.19.0', '22.12.0', '22.23.5', '24.1.0'].map(nodeRunsVite)).toEqual([true, true, true, true]);
    const dir = folder();
    const { preview } = make(dir, { nodeVersion: '18.20.0' });
    preview.begin();
    const end = await until(preview, 'failed');
    expect(end.error?.kind).toBe('node');
    expect(end.error?.detail).toContain('18.20.0');
    expect(lines(dir, 'installs.log')).toEqual([]);
  });

  it('picks a port that is really free', async () => {
    const { preview } = make(folder());
    const port = await preview.reserve();
    expect(await preview.reserve()).toBe(port);
    await new Promise<void>((resolve, reject) => {
      const probe = net.createServer().once('error', reject);
      probe.listen(port, '127.0.0.1', () => probe.close(() => resolve()));
    });
  });
});

describe('the workspace page and the preview', () => {
  it('may frame the one address of the app and nothing else, and passes the status on', async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-prev-')));
    dirs.push(dir);
    const project = new Project(dir);
    project.init('a small app');
    const fake = new FakePreview();
    const http = await startHttp(project, { uiDir: path.resolve(import.meta.dirname, '../ui'), preview: fake });
    try {
      const page = await fetch(http.url);
      expect(page.headers.get('content-security-policy')).toBe("default-src 'self'; frame-src http://127.0.0.1:9; frame-ancestors 'none'");
      expect(await page.text()).toContain('<meta name="mx-preview" content="http://127.0.0.1:9">');

      const get = async () => (await (await fetch(`${http.url.replace('/?t=', '/api/state?t=')}`)).json()) as { preview: PreviewSnapshot };
      expect((await get()).preview.status).toBe('off');
      fake.set({ status: 'failed', error: { kind: 'port', detail: 'Port 9 is used by another program.', log: [] } });
      expect((await get()).preview.error?.kind).toBe('port');

      // Trying again needs the token, like everything else.
      const retry = (token: string) => fetch(`http://127.0.0.1:${http.port}/api/preview/retry`, { method: 'POST', headers: { 'x-mx-token': token } });
      expect((await retry('wrong')).status).toBe(401);
      expect(fake.retried).toBe(0);
      expect((await retry(http.token)).status).toBe(200);
      expect(fake.retried).toBe(1);

      // The app moved: a page served from now on may frame the new address, and only that.
      fake.set({ status: 'ready', origin: 'http://127.0.0.1:10' });
      expect((await fetch(http.url)).headers.get('content-security-policy')).toContain('frame-src http://127.0.0.1:10;');
    } finally {
      await http.close();
    }
  });

  it('frames nothing when there is no preview', async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-prev-')));
    dirs.push(dir);
    const project = new Project(dir);
    const http = await startHttp(project, { uiDir: path.resolve(import.meta.dirname, '../ui') });
    try {
      const page = await fetch(http.url);
      expect(page.headers.get('content-security-policy')).toBe("default-src 'self'; frame-src 'none'; frame-ancestors 'none'");
      expect(await page.text()).toContain('<meta name="mx-preview" content="">');
      expect(((await (await fetch(http.url.replace('/?t=', '/api/state?t='))).json()) as { preview: unknown }).preview).toBeNull();
    } finally {
      await http.close();
    }
  });
});

describe('opening the workspace', () => {
  const has = (...files: string[]) => (file: string) => files.includes(file);

  it('finds Chrome or Edge where each system keeps them', () => {
    expect(findAppBrowser('darwin', { HOME: '/Users/me' }, has('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'))).toBe('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    expect(findAppBrowser('darwin', { HOME: '/Users/me' }, has('/Users/me/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'))).toBe('/Users/me/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    const win = { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' };
    expect(findAppBrowser('win32', win, has('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'))).toBe('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');
    expect(findAppBrowser('win32', win, has('C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'))).toBe('C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe');
    expect(findAppBrowser('linux', { PATH: '/usr/local/bin:/usr/bin' }, has('/usr/bin/chromium'))).toBe('/usr/bin/chromium');
    // Chrome before Edge when both are there.
    expect(appBrowserCandidates('linux', { PATH: '/usr/bin' })[0]).toBe('/usr/bin/google-chrome');
    // Neither: a tab in whatever browser the system opens.
    expect(findAppBrowser('darwin', { HOME: '/Users/me' }, () => false)).toBeNull();
    expect(findAppBrowser('linux', {}, () => true)).toBeNull();
  });

  it('opens a tab the way each system does, and can be told not to open anything', () => {
    expect(tabCommand('darwin', 'http://x/')).toEqual(['open', ['http://x/']]);
    expect(tabCommand('win32', 'http://x/')).toEqual(['cmd', ['/c', 'start', '', 'http://x/']]);
    expect(tabCommand('linux', 'http://x/')).toEqual(['xdg-open', ['http://x/']]);
    expect(openMode({})).toBe('app');
    expect(openMode({ MATRYOSHKA_OPEN: 'tab' })).toBe('tab');
    expect(openMode({ MATRYOSHKA_OPEN: 'none' })).toBe('none');
    expect(openMode({ MATRYOSHKA_NO_OPEN: '1', MATRYOSHKA_OPEN: 'app' })).toBe('none');
  });
});
