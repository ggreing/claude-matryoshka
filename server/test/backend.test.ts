import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startHttp, type HttpHandle } from '../src/http.js';
import { Preview, type ApiWord } from '../src/preview.js';
import { Project } from '../src/store.js';
// @ts-expect-error: a plain script, without types
import { nodeRunsBackend, placeIn, shown } from '../preview/runner.mjs';
import { backendTemplateDir, linkModules, runner, settled, templateDir } from './scenario.js';

/**
 * The app's own server (M4), run for real: the template's backend files, the runner that starts
 * them beside the dev server, and the preview that tells the project what they did. The
 * template is installed once with npm, which needs the network the first time; where it cannot
 * be, the checks that need it are skipped.
 */
describe('what the runner keeps of a request', () => {
  it('blanks passwords and keys, at any depth, and cuts long bodies', () => {
    expect(JSON.parse(shown('{"name":"김","password":"x1","nested":{"apiKey":"k","list":[{"token":"t"}]}}'))).toEqual({
      name: '김',
      password: '•••',
      nested: { apiKey: '•••', list: [{ token: '•••' }] },
    });
    expect(shown('plain text with password=x')).toBe('plain text with password=x');
    expect(shown('x'.repeat(2500))).toHaveLength(2001);
    expect(shown('')).toBe('');
  });

  it("finds the project's own file in a stack, not Node's or a package's", () => {
    const root = '/home/me/app';
    const stack = [
      'TypeError: x is not a function',
      '    at Array.<anonymous> (file:///home/me/app/node_modules/hono/dist/hono-base.js:154:34)',
      '    at handler (file:///home/me/app/backend/routes/bookings.ts:14:9)',
      '    at node:internal/process/task_queues:105:5',
    ].join('\n');
    expect(placeIn(stack, root)).toEqual({ file: 'backend/routes/bookings.ts', line: 14 });
    expect(placeIn('file:///home/me/app/backend/main.ts:50\nthrow new Error("x")', root)).toEqual({ file: 'backend/main.ts', line: 50 });
    expect(placeIn('    at /elsewhere/x.ts:3:1', root)).toEqual({ file: null, line: null });
  });

  it('runs the server on Node 22.13 and later, with a flag for TypeScript before 22.18', () => {
    expect(nodeRunsBackend('20.19.0')).toEqual({ ok: false });
    expect(nodeRunsBackend('22.12.0')).toEqual({ ok: false });
    expect(nodeRunsBackend('22.13.1')).toEqual({ ok: true, flags: ['--experimental-strip-types'] });
    expect(nodeRunsBackend('22.23.5')).toEqual({ ok: true, flags: [] });
    expect(nodeRunsBackend('24.1.0')).toEqual({ ok: true, flags: [] });
  });
});

describe("the app's server", () => {
  let warm = '';
  let dir = '';
  let preview: Preview | null = null;
  let http: HttpHandle | null = null;
  let words: ApiWord[] = [];

  beforeAll(async () => {
    const at = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-warm-api-')));
    const first = new Preview({ projectDir: at, templateDir, runner, workspace: async () => 'http://127.0.0.1:9' });
    first.begin();
    const end = await settled(first);
    await first.stop();
    if (end.status === 'ready') warm = at;
    else console.warn(`[backend] the template could not be installed here, so these checks are skipped: ${end.error?.detail ?? end.status}`);
  }, 240_000);
  afterAll(() => {
    if (warm) fs.rmSync(warm, { recursive: true, force: true });
  });
  afterEach(async () => {
    await preview?.stop();
    await http?.close();
    preview = null;
    http = null;
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    dir = '';
  });

  /** A project from the template with the server's files and the bakery's routes, up and running. */
  async function up(ctx: { skip: (note?: string) => void }, project?: Project) {
    if (!warm) ctx.skip('the template is not installed');
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-api-')));
    words = [];
    preview = new Preview({
      projectDir: dir,
      templateDir,
      backendTemplateDir,
      runner,
      workspace: async () => 'http://127.0.0.1:9',
      install: linkModules(warm),
      onApi: (word) => {
        words.push(word);
        project?.apiSaid(word);
      },
    });
    const added = preview.begin({ backend: true });
    expect(added).toEqual(expect.arrayContaining(['backend/main.ts', 'backend/db.ts', 'backend/schema.sql', 'backend/seed.ts', 'backend/routes/health.ts', 'src/api/http.ts', 'package.json']));
    fs.cpSync(path.join(import.meta.dirname, 'fixtures/bakery-server/backend'), path.join(dir, 'backend'), { recursive: true });
    fs.cpSync(path.join(import.meta.dirname, 'fixtures/bakery-server/src/api'), path.join(dir, 'src/api'), { recursive: true });
    expect((await settled(preview)).status).toBe('ready');
    await expect.poll(() => preview!.snapshot().api?.status, { timeout: 20_000 }).toBe('up');
    return { origin: preview.snapshot().origin!, preview };
  }
  const call = (origin: string, method: string, p: string, body?: unknown) =>
    fetch(`${origin}${p}`, { method, ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
  /** Wait until the server has started again after a change, and is up. */
  const restarted = async (since: number) => {
    await expect.poll(() => words.slice(since).some((w) => w.kind === 'status' && w.status === 'starting'), { timeout: 10_000 }).toBe(true);
    await expect.poll(() => preview!.snapshot().api?.status, { timeout: 20_000 }).toBe('up');
  };

  it('answers /api from the routes, with the sample rows, and keeps every request with what was sent and answered', async (ctx) => {
    const { origin } = await up(ctx);
    expect(await (await call(origin, 'GET', '/api/health')).json()).toEqual({ ok: true });
    const breads = (await (await call(origin, 'GET', '/api/breads')).json()) as { name: string }[];
    expect(breads.map((b) => b.name)).toEqual(['소금빵', '단팥빵', '통밀 식빵', '버터 크루아상', '무화과 캄파뉴']);
    const made = await call(origin, 'POST', '/api/bookings', { name: '박하늘', phone: '010-2222-3333', day: '금 20', items: { 소금빵: 2 }, password: 'secret' });
    expect(made.status).toBe(201);
    const wrong = await call(origin, 'POST', '/api/bookings', { name: '', phone: '1' });
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual({ error: '이름과 전화번호를 확인해 주세요.' });
    // An address no route answers is marked as such; a route's own 404 (no such booking) is not.
    expect((await call(origin, 'GET', '/api/reviews')).status).toBe(404);
    expect((await call(origin, 'DELETE', '/api/bookings/99')).status).toBe(404);
    // The app itself is served as before.
    expect((await fetch(`${origin}/`)).status).toBe(200);

    await expect.poll(() => preview!.snapshot().requests.length).toBe(6);
    const list = preview!.snapshot().requests;
    expect(list.map((r) => `${r.method} ${r.path} ${r.status}`)).toEqual(['GET /api/health 200', 'GET /api/breads 200', 'POST /api/bookings 201', 'POST /api/bookings 400', 'GET /api/reviews 404', 'DELETE /api/bookings/99 404']);
    expect(list.map((r) => r.missing === true)).toEqual([false, false, false, false, true, false]);
    // What goes out with every state is short: what was sent and answered is asked for one at a time.
    expect(list[2]).not.toHaveProperty('sent');
    const one = preview!.request(list[2]!.id)!;
    expect(JSON.parse(one.sent)).toMatchObject({ name: '박하늘', password: '•••' });
    expect(JSON.parse(one.got)).toMatchObject({ id: 2, name: '박하늘', items: { 소금빵: 2 } });
    expect(one.ms).toBeGreaterThanOrEqual(0);
    expect(preview!.request('q999')).toBeNull();
  });

  it('says which file and line a failing request came from, and the project watches it like a build error', async (ctx) => {
    const project = new Project(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-api-p-'))), { settleMs: 200 });
    try {
      project.init('빵집');
      project.setStage('develop');
      const { origin } = await up(ctx, project);
      const file = path.join(dir, 'backend/routes/breads.ts');
      const since = words.length;
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('FROM breads', 'FROM bread'));
      await restarted(since);
      const res = await call(origin, 'GET', '/api/breads');
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'Server error.' });
      await expect.poll(() => preview!.snapshot().requests.at(-1)?.error).toEqual({ message: 'no such table: bread', file: 'backend/routes/breads.ts', line: 7 });
      // The project was told, as the server tells it.
      expect(project.snapshot().problems).toEqual([expect.objectContaining({ source: 'backend', file: 'backend/routes/breads.ts', line: 7, message: 'no such table: bread (GET /api/breads)' })]);
      // Fixed: the server starts again, and what it said before is forgotten.
      const before = words.length;
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('FROM bread ', 'FROM breads '));
      await restarted(before);
      expect(project.snapshot().problems).toEqual([]);
      expect((await call(origin, 'GET', '/api/breads')).status).toBe(200);
    } finally {
      fs.rmSync(project.dir, { recursive: true, force: true });
    }
  });

  it('keeps the other routes up when one file cannot be read, and says where', async (ctx) => {
    const { origin } = await up(ctx);
    const since = words.length;
    fs.writeFileSync(path.join(dir, 'backend/routes/reviews.ts'), "import { Hono } from 'hono';\nenum Stars { One }\nexport default new Hono();\n");
    await restarted(since);
    expect(words.slice(since)).toContainEqual({
      kind: 'error',
      error: { message: 'TypeScript enum is not supported in strip-only mode', file: 'backend/routes/reviews.ts', line: 2, method: null, path: null },
    });
    expect((await call(origin, 'GET', '/api/breads')).status).toBe(200);
    expect((await call(origin, 'GET', '/api/reviews')).status).toBe(500);
    await expect.poll(() => preview!.snapshot().requests.at(-1)?.error?.file).toBe('backend/routes/reviews.ts');
  });

  it('says the server is down, and why, when it cannot start; requests are answered 503 meanwhile', async (ctx) => {
    const { origin } = await up(ctx);
    const main = path.join(dir, 'backend/main.ts');
    const good = fs.readFileSync(main, 'utf8');
    fs.writeFileSync(main, `${good}\nthrow new Error('main broke');\n`);
    await expect.poll(() => preview!.snapshot().api?.status, { timeout: 20_000 }).toBe('down');
    const api = preview!.snapshot().api!;
    expect(api.error).toMatchObject({ message: 'Error: main broke', file: 'backend/main.ts' });
    expect(api.error!.line).toBe(good.split('\n').length + 1);
    expect(api.error!.log!.length).toBeGreaterThan(0);
    const res = await call(origin, 'GET', '/api/breads');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'The app server is not running.' });
    fs.writeFileSync(main, good);
    await expect.poll(() => preview!.snapshot().api?.status, { timeout: 20_000 }).toBe('up');

    // A table that cannot be made: the error names schema.sql, where the mistake is.
    const schema = path.join(dir, 'backend/schema.sql');
    const tables = fs.readFileSync(schema, 'utf8');
    fs.writeFileSync(schema, tables.replace('CREATE TABLE IF NOT EXISTS bookings', 'CREATE TABLE IF NOT EXIST bookings'));
    await expect.poll(() => preview!.snapshot().api?.status, { timeout: 20_000 }).toBe('down');
    expect(preview!.snapshot().api!.error!.message).toMatch(/backend\/schema\.sql: .*syntax error/);
    fs.writeFileSync(schema, tables);
    await expect.poll(() => preview!.snapshot().api?.status, { timeout: 20_000 }).toBe('up');

    // A request that comes while the server is being replaced waits for the new one.
    const route = path.join(dir, 'backend/routes/breads.ts');
    fs.appendFileSync(route, '\n// touched\n');
    await expect.poll(() => preview!.snapshot().api?.status, { timeout: 5_000, interval: 10 }).toBe('starting');
    expect((await call(origin, 'GET', '/api/breads')).status).toBe(200);
  });

  it('empties the data when asked, through the workspace: the sample rows come back', async (ctx) => {
    const project = new Project(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-api-p-'))));
    try {
      project.init('빵집');
      const { origin } = await up(ctx);
      http = await startHttp(project, { uiDir: path.resolve(import.meta.dirname, '../ui'), preview: preview! });
      const token = new URL(http.url).searchParams.get('t')!;
      const ws = (p: string, body?: unknown) =>
        fetch(`${new URL(http!.url).origin}${p}`, {
          method: body === undefined ? 'GET' : 'POST',
          headers: { 'x-mx-token': token, 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });

      await call(origin, 'POST', '/api/bookings', { name: '박하늘', phone: '010-2222-3333', day: '금 20', items: { 소금빵: 1 } });
      expect(((await (await call(origin, 'GET', '/api/bookings')).json()) as unknown[]).length).toBe(2);
      // One request, whole, for the API tab; and sent again through the app, so it is kept like the others.
      const state = (await (await ws('/api/state')).json()) as { preview: { requests: { id: string; method: string }[] } };
      const post = state.preview.requests.find((r) => r.method === 'POST')!;
      expect(((await (await ws(`/api/backend/requests/${post.id}`)).json()) as { request: { sent: string } }).request.sent).toContain('박하늘');
      expect((await ws('/api/backend/requests/q999')).status).toBe(404);
      expect(await (await ws('/api/backend/replay', { id: post.id })).json()).toEqual({ ok: true, status: 201 });
      expect(((await (await call(origin, 'GET', '/api/bookings')).json()) as unknown[]).length).toBe(3);
      // Not without the token.
      expect((await fetch(`${new URL(http.url).origin}/api/backend/reset`, { method: 'POST' })).status).toBe(401);

      const since = words.length;
      expect(await (await ws('/api/backend/reset', {})).json()).toEqual({ ok: true });
      await restarted(since);
      const rows = (await (await call(origin, 'GET', '/api/bookings')).json()) as { name: string }[];
      expect(rows.map((r) => r.name)).toEqual(['김하늘']);
    } finally {
      fs.rmSync(project.dir, { recursive: true, force: true });
    }
  });

  it('puts the server in place only in a project whose packages include it, and never over what is there', async (ctx) => {
    if (!warm) ctx.skip('the template is not installed');
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-api-')));
    const other = new Preview({ projectDir: dir, templateDir, backendTemplateDir, runner, workspace: async () => 'http://127.0.0.1:9' });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { vite: '8.0.0' } }));
    expect(other.addBackend()).toEqual([]);
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { vite: '8.0.0', hono: '5.0.3', '@hono/node-server': '2.1.13' } }));
    fs.mkdirSync(path.join(dir, 'src/api'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/api/http.ts'), 'mine');
    const added = other.addBackend();
    expect(added).toContain('backend/main.ts');
    expect(added).not.toContain('src/api/http.ts');
    expect(fs.readFileSync(path.join(dir, 'src/api/http.ts'), 'utf8')).toBe('mine');
    // Once it is there, nothing is added again.
    expect(other.addBackend()).toEqual([]);
    // Nor on a Node that cannot run it.
    const old = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-api-')));
    try {
      fs.writeFileSync(path.join(old, 'package.json'), JSON.stringify({ dependencies: { hono: '5.0.3', '@hono/node-server': '2.1.13' } }));
      const on = (nodeVersion: string) => new Preview({ projectDir: old, templateDir, backendTemplateDir, runner, nodeVersion, workspace: async () => 'http://127.0.0.1:9' });
      expect(on('22.12.0').addBackend()).toEqual([]);
      expect(on('20.19.0').addBackend()).toEqual([]);
      expect(on('22.13.0').addBackend()).toContain('backend/main.ts');
    } finally {
      fs.rmSync(old, { recursive: true, force: true });
    }
  });
});
