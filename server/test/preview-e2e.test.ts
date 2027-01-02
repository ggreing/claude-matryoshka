import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * The bundled server, as Claude Code starts it, taking an empty folder to a running app with
 * the real npm and the real dev server. Installing needs the network the first time: where npm
 * cannot install, the failure must be reported as such, and the rest is skipped.
 */
// MX_BUNDLE points the same test at the bundle of an unpacked package, to try what npm would ship.
const bundle = process.env.MX_BUNDLE ?? path.resolve(import.meta.dirname, '../dist/index.mjs');
let dir = '';
let client: Client | null = null;

afterAll(async () => {
  await client?.close();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

const reachable = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });

describe('from an empty folder to a running app', () => {
  it('copies the template when design begins, installs, serves the app, and takes it down with the server', async (ctx) => {
    expect(fs.existsSync(bundle), 'run "npm run build" first').toBe(true);
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-app-')));
    client = new Client({ name: 'test', version: '0' });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [bundle],
        env: { ...(process.env as Record<string, string>), MATRYOSHKA_PROJECT_DIR: dir, MATRYOSHKA_PLANNING: 'quick', MATRYOSHKA_NO_OPEN: '1', MATRYOSHKA_TRACE: '1' },
      }),
    );
    const call = async (name: string, args: Record<string, unknown> = {}): Promise<any> => {
      const result = (await client!.callTool({ name, arguments: args })) as { content: { text: string }[] };
      return JSON.parse(result.content[0]!.text);
    };
    const started = await call('start_project', { request: 'a small page' });
    const workspace = new URL(started.workspace);
    const whole = async () => (await fetch(`${workspace.origin}/api/state?t=${workspace.searchParams.get('t')}`)).json();
    const status = async () => (await whole()).preview;

    // Nothing is touched while planning.
    expect((await status()).status).toBe('off');
    expect(fs.readdirSync(dir)).toEqual(['.matryoshka']);

    const staged = await call('set_stage', { stage: 'design' });
    expect(staged.ok).toBe(true);
    expect(staged.app.added).toContain('package.json');
    expect(staged.app.added).toContain('src/screens.tsx');
    expect(staged.app.note).toContain('do not run npm');
    expect(fs.existsSync(path.join(dir, 'src/main.tsx'))).toBe(true);

    await expect.poll(async () => (await status()).status, { timeout: 180_000, interval: 250 }).toMatch(/^(ready|failed)$/);
    const up = await status();
    if (up.status === 'failed') {
      // Without the network this is the one failure there may be, and it must say so.
      expect(up.error.kind).toBe('install');
      expect(up.error.log.length).toBeGreaterThan(0);
      ctx.skip('npm could not install here');
    }

    // The page may frame exactly this address.
    expect((await fetch(workspace.href)).headers.get('content-security-policy')).toContain(`frame-src ${up.origin};`);
    // It is the project's own app, with the small script that talks to the workspace added from outside.
    const html = await (await fetch(`${up.origin}/`)).text();
    expect(html).toContain('/src/main.tsx');
    expect(html).toContain('/@matryoshka/bridge.js');
    const bridge = await (await fetch(`${up.origin}/@matryoshka/bridge.js`)).text();
    expect(bridge).toContain(workspace.origin);
    // Nothing of ours was written into the project for that.
    expect(fs.readFileSync(path.join(dir, 'vite.config.ts'), 'utf8')).not.toContain('matryoshka');
    expect(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')).not.toContain('matryoshka');
    // Tailwind works: a class used in the app is in the stylesheet it serves.
    expect(await (await fetch(`${up.origin}/src/index.css`)).text()).toContain('min-h-80');

    // Moving on to develop neither copies nor installs again.
    const next = await call('set_stage', { stage: 'develop' });
    expect(next.app.added).toEqual([]);
    expect((await status()).status).toBe('ready');

    // The plan gets an API: the server's files are put in place, and the dev server runs it and passes /api on.
    const planned = await call('save_plan', {
      summary: 'a small page',
      screens: ['Home'],
      features: [],
      checks: [],
      data: ['notes: text'],
      api: [{ method: 'GET', path: '/api/health', what: 'is it up' }],
    });
    expect(planned.app.added).toEqual(expect.arrayContaining(['backend/main.ts', 'backend/db.ts', 'backend/routes/health.ts', 'src/api/http.ts']));
    expect(planned.app.note).toContain('Only you may edit');
    await expect.poll(async () => (await status()).api?.status, { timeout: 30_000 }).toBe('up');
    expect(await (await fetch(`${up.origin}/api/health`)).json()).toEqual({ ok: true });
    await expect.poll(async () => (await status()).requests.map((r: { method: string; path: string; status: number }) => `${r.method} ${r.path} ${r.status}`)).toEqual(['GET /api/health 200']);
    expect((await call('save_plan', { summary: 'a small page', screens: ['Home'], features: [], checks: [], api: [{ method: 'GET', path: '/api/health', what: 'is it up' }] })).app).toBeUndefined();
    // An address the plan never had: the server says so, and the Worker is told (through the same path the app's requests take).
    expect((await fetch(`${up.origin}/api/reviews`)).status).toBe(404);
    await expect
      .poll(async () => ((await whole()).state?.problems ?? []).map((p: { file: string | null; message: string }) => `${p.file} ${p.message}`), { timeout: 10_000 })
      .toEqual(['null GET /api/reviews: a screen called an API that is not in the plan (404)']);
    // Nobody edits anything, so it stays and becomes the Worker's check. The workspace writing its
    // own files (.matryoshka/) meanwhile is no edit of the project: it must not keep the check away.
    await expect
      .poll(async () => ((await whole()).state?.tasks ?? []).filter((t: { kind: string }) => t.kind === 'check').map((t: { for: string; text: string }) => `${t.for} ${t.text}`), { timeout: 20_000, interval: 500 })
      .toEqual(['worker GET /api/reviews: a screen called an API that is not in the plan (404)']);
    const serving = () => {
      try {
        return execFileSync('pgrep', ['-f', path.join(dir, 'backend/main.ts')], { encoding: 'utf8' }).trim() !== '';
      } catch {
        return false;
      }
    };
    expect(serving()).toBe(true);

    // When Claude Code closes the server, the dev server goes with it.
    const port = Number(new URL(up.origin).port);
    expect(await reachable(port)).toBe(true);
    await client.close();
    client = null;
    await expect.poll(() => reachable(port), { timeout: 10_000 }).toBe(false);
    // And the app's server with it.
    await expect.poll(serving, { timeout: 10_000 }).toBe(false);
  }, 240_000);
});
