#!/usr/bin/env node
// A start of the plugin on the Node that runs this file, without the test runner.
//
// The plugin says it runs on Node 20.19, and the tests cannot say whether it does: the test
// runner needs Node 22. So this goes once through what a session does, with the parts as
// they are installed: the built server (server/dist/index.mjs), the workspace, an app from
// the template, the hooks, and a memo that wakes the Worker. The check on GitHub runs it on
// Node 20.19.0. Nothing in it is about that version: `npm run smoke` runs on the Node you have.
//
// It needs `npm install` (for the MCP client) and the network (npm installs the app template).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = path.join(root, 'server/dist/index.mjs');
const hook = path.join(root, 'hooks/mx-hook.mjs');
const waker = path.join(root, 'hooks/mx-wake.mjs');

/** How long the app may take to be installed and served: npm with an empty cache, on a slow machine. */
const APP_MS = 240_000;
/** The whole run. Past this something hangs, and it is better said here, with the step, than by the limit of the check on GitHub. */
const ALL_MS = 420_000;

const started = Date.now();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let now = 'starting';
let client = null;
let dir = null;
const children = new Set();

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

/** One step: its name is what a failure is reported under. */
async function step(name, run) {
  now = name;
  const from = Date.now();
  const result = await run();
  console.log(`ok   ${name} (${Date.now() - from} ms)`);
  return result;
}

/** `promise`, or an error after `ms`. */
function within(ms, promise, message) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = result.content?.[0]?.text ?? '';
  expect(!result.isError, `${name} answered an error: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

/** Run a hook the way Claude Code does: the event as JSON on stdin, the answer on stdout. */
function runHook(file, input, { ms = 15_000 } = {}) {
  const child = spawn(process.execPath, [file], { env: { ...process.env, CLAUDE_PROJECT_DIR: dir }, stdio: ['pipe', 'pipe', 'pipe'] });
  children.add(child);
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => (stdout += chunk));
  child.stderr.on('data', (chunk) => (stderr += chunk));
  const done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => {
      children.delete(child);
      resolve({ code, stdout, stderr });
    });
  });
  child.stdin.end(JSON.stringify({ cwd: dir, ...input }));
  return { child, done: within(ms, done, `${path.basename(file)} did not end within ${ms / 1000} s`) };
}

/** What a hook wrote to stdout, as JSON. Nothing written is "no opinion". */
function answerOf({ code, stdout, stderr }, name) {
  expect(code === 0, `${name} ended with code ${code}: ${stderr.trim().slice(0, 300)}`);
  // A hook that fails says so on stderr and stays out of the way. Here that is a failure.
  expect(!stderr.includes('[matryoshka]'), `${name} gave up: ${stderr.trim().slice(0, 300)}`);
  return stdout.trim() ? JSON.parse(stdout) : null;
}

const reachable = (port) =>
  new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });

async function main() {
  expect(fs.existsSync(bundle), 'server/dist/index.mjs is not there: run "npm run build"');
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-smoke-')));
  console.log(`Node ${process.version} on ${process.platform}, project in ${dir}`);

  await step('the built server starts and answers', async () => {
    client = new Client({ name: 'smoke', version: '0' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [bundle],
      // What it writes to stderr is the reason, when it cannot start.
      stderr: 'inherit',
      env: { ...process.env, MATRYOSHKA_PROJECT_DIR: dir, MATRYOSHKA_PLANNING: 'quick', MATRYOSHKA_NO_OPEN: '1' },
    });
    await within(30_000, client.connect(transport), 'the server did not answer within 30 s');
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    for (const name of ['start_project', 'save_plan', 'set_stage', 'wait_for_work', 'join', 'resolve_task']) {
      expect(names.includes(name), `the server does not offer the tool ${name}`);
    }
  });

  const workspace = await step('the workspace is served', async () => {
    const begun = await call('start_project', { request: 'a small page' });
    const url = new URL(begun.workspace);
    const page = await fetch(url);
    expect(page.status === 200, `the workspace answered ${page.status}`);
    expect((page.headers.get('content-security-policy') ?? '').includes("default-src 'self'"), 'the workspace came without its Content-Security-Policy');
    const html = await page.text();
    expect(html.includes('<title>Matryoshka</title>'), 'the page is not the workspace');
    // Its own files: the script and the stylesheet the page names.
    const own = [...html.matchAll(/(?:src|href)="(\/?[\w./-]+\.(?:js|css))"/g)].map((m) => m[1]);
    expect(own.length >= 2, 'the page names no script or stylesheet');
    for (const file of own) {
      const res = await fetch(new URL(file, url));
      expect(res.status === 200 && (await res.text()).length > 0, `${file} of the workspace answered ${res.status}`);
    }
    return url;
  });
  const token = workspace.searchParams.get('t');
  const get = async (route) => {
    const res = await fetch(new URL(route, workspace.origin), { headers: { 'x-mx-token': token } });
    expect(res.ok, `GET ${route} answered ${res.status}`);
    return res.json();
  };
  const preview = async () => (await get('/api/state')).preview;

  const app = await step('an app is copied from the template, installed and served', async () => {
    expect((await preview()).status === 'off', 'the app was started before the design stage');
    const staged = await call('set_stage', { stage: 'design' });
    expect(staged.ok === true && staged.app?.added?.includes('package.json'), 'the template was not copied into the project');
    const until = Date.now() + APP_MS;
    let up = await preview();
    while (!/^(ready|failed)$/.test(up.status) && Date.now() < until) {
      await sleep(250);
      up = await preview();
    }
    if (up.status === 'failed') {
      const log = (up.error?.log ?? []).slice(-25).join('\n  ');
      throw new Error(`the app did not start (${up.error?.kind}): ${up.error?.detail ?? ''}\n  ${log}`);
    }
    expect(up.status === 'ready', `after ${APP_MS / 1000} s the app is still "${up.status}"`);
    const html = await (await fetch(`${up.origin}/`)).text();
    expect(html.includes('/src/main.tsx'), "the app's page is not the template's");
    // The dev server builds what the page asks for: a module and the stylesheet.
    for (const file of ['/src/main.tsx', '/src/index.css']) {
      const res = await fetch(`${up.origin}${file}`);
      expect(res.status === 200 && (await res.text()).length > 0, `${file} of the app answered ${res.status}`);
    }
    return up;
  });

  await step('the hook keeps a write inside the project', async () => {
    const outside = path.join(os.tmpdir(), 'mx-smoke-outside.txt');
    const result = await runHook(hook, { hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: outside, content: 'x' } }).done;
    const answer = answerOf(result, 'mx-hook.mjs');
    expect(answer?.hookSpecificOutput?.permissionDecision === 'deny', `a write to ${outside} was not refused: ${JSON.stringify(answer)}`);
  });

  await step('the hook tells the server of an edit', async () => {
    const file = path.join(dir, 'src/screens.tsx');
    const edits = async () => (await get('/api/record')).record.totals.edits;
    const before = await edits();
    // The hook gives the server one second and then stays out of the way: on a busy machine, once more.
    for (let attempt = 1; attempt <= 3 && (await edits()) === before; attempt++) {
      for (const event of ['PreToolUse', 'PostToolUse']) {
        const result = await runHook(hook, { hook_event_name: event, tool_name: 'Edit', tool_input: { file_path: file, old_string: 'a', new_string: 'b' } }).done;
        const answer = answerOf(result, 'mx-hook.mjs');
        expect(answer?.hookSpecificOutput?.permissionDecision !== 'deny', `the Worker's own edit was refused: ${JSON.stringify(answer)}`);
      }
    }
    expect((await edits()) > before, 'the server did not hear of the edit');
  });

  await step('a memo left in the workspace wakes the Worker', async () => {
    // The Worker waits for work, as it does all through a session, and there is none yet.
    const waited = await call('wait_for_work', { timeout_sec: 1 });
    expect(waited.status === 'waiting', `with nothing to do, wait_for_work answered "${waited.status}"`);
    // Its turn ends. The server asks it once to keep waiting, and a Worker that ends again rests.
    // The hook gives the server one second and then stays out of the way: on a busy machine, once more.
    const resting = async () => (await get('/api/state')).state.resting === true;
    for (let i = 0; i < 5 && !(await resting()); i++) {
      answerOf(await runHook(hook, { hook_event_name: 'Stop', stop_hook_active: i > 0 }).done, 'mx-hook.mjs');
    }
    expect(await resting(), 'the server did not hear from the hook that the turn ended');
    // The waker holds on to the server until there is work again, and ends with code 2 to wake the conversation.
    const waking = runHook(waker, { hook_event_name: 'Stop' }, { ms: 60_000 });
    await sleep(500);
    if (waking.child.exitCode !== null) {
      const early = await waking.done;
      throw new Error(`the waker ended with code ${early.code} before there was anything to wake for: ${early.stderr.trim().slice(0, 300)}`);
    }
    const res = await fetch(new URL('/api/memos', workspace.origin), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-mx-token': token },
      body: JSON.stringify({ text: 'Make the heading a little smaller.' }),
    });
    expect(res.ok && (await res.json()).ok === true, `the memo was not taken (${res.status})`);
    const { code, stderr } = await waking.done;
    expect(code === 2 && stderr.includes('wait_for_work'), `the waker ended with code ${code}: ${stderr.trim().slice(0, 300)}`);
    const state = (await get('/api/state')).state;
    expect(state.tasks.some((task) => task.kind === 'memo' && task.status !== 'done'), 'the memo is not waiting as a task');
  });

  await step('the app goes down with the server', async () => {
    const port = Number(new URL(app.origin).port);
    expect(await reachable(port), 'the app was not up any more');
    await client.close();
    client = null;
    const until = Date.now() + 15_000;
    while ((await reachable(port)) && Date.now() < until) await sleep(200);
    expect(!(await reachable(port)), `the app still answers on port ${port} after the server ended`);
  });
}

/** Stop what was started and remove the project. A folder that cannot be removed is said, and is no failure of the plugin. */
async function tidy() {
  for (const child of children) child.kill();
  await client?.close().catch(() => {});
  if (!dir) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch (error) {
    console.error(`(the project folder ${dir} could not be removed: ${error?.message ?? error})`);
  }
}

const watchdog = setTimeout(async () => {
  console.error(`\nsmoke: FAILED at "${now}" on Node ${process.version}: the run took more than ${ALL_MS / 1000} s`);
  await tidy();
  process.exit(1);
}, ALL_MS);

try {
  await main();
  clearTimeout(watchdog);
  await tidy();
  console.log(`\nsmoke: passed on Node ${process.version} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  process.exit(0);
} catch (error) {
  clearTimeout(watchdog);
  console.error(`\nsmoke: FAILED at "${now}" on Node ${process.version}: ${error?.message ?? error}`);
  await tidy();
  process.exit(1);
}
