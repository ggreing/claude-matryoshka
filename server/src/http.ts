import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { PreviewSnapshot, RequestEntry } from './preview.js';
import { gist, type Trace } from './trace.js';
import { PICTURE, Project, ProjectError, referenceSites } from './store.js';
import type { Capture } from './capture.js';
import type { Anchor, EditAt, Profile } from './types.js';

export interface HttpHandle {
  /** The address to open in a browser, including the access token. */
  url: string;
  port: number;
  token: string;
  /** Browser tabs currently connected. */
  clients(): number;
  close(): Promise<void>;
}

const STATIC_FILES: Record<string, string> = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/app.js': 'app.js',
  '/i18n.js': 'i18n.js',
  '/said.js': 'said.js',
  '/strings.js': 'strings.js',
  '/style.css': 'style.css',
  '/fonts/PretendardVariable.woff2': 'fonts/PretendardVariable.woff2',
};
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
};
const MAX_BODY_BYTES = 64 * 1024;
/** How long one call of the waker is held before it is told to ask again. */
const WAKE_HOLD_MS = 25_000;

/** What the workspace needs from whatever keeps the app being built on screen (see preview.ts). */
export interface PreviewLike {
  snapshot(): PreviewSnapshot;
  reserve(): Promise<number>;
  retry(): void;
  /** One request to the app's server, with what was sent and answered. */
  request?(id: string): RequestEntry | null;
  /** Empty the app's data. False when the app is not running. */
  resetData?(): boolean;
  on(event: 'change', listener: () => void): unknown;
  off(event: 'change', listener: () => void): unknown;
}

const PROFILE_VALUES = {
  pace: ['fast', 'balanced', 'quality', 'auto'],
  mood: ['warm', 'minimal', 'bold', 'auto'],
  scope: ['minimal', 'moderate', 'rich', 'auto'],
} as const;

/**
 * The workspace UI, its API, and the endpoint the Claude Code hooks report to, on the
 * loopback interface only.
 *
 * Any web page the user visits can send requests to localhost, so every API call must
 * carry the random token from the URL the browser was opened with, and the Host header
 * must be a loopback name (protects against DNS rebinding). The hooks read the same token
 * from `.matryoshka/server.json`, which is written when the server starts.
 */
export async function startHttp(project: Project, opts: { uiDir: string; port?: number; preview?: PreviewLike; trace?: Trace; capture?: Capture }): Promise<HttpHandle> {
  const trace = opts.trace ?? null;
  const token = randomBytes(16).toString('hex');
  const sseClients = new Set<http.ServerResponse>();
  const preview = opts.preview ?? null;
  // The app's address is fixed before the page is first served: the page may frame that address and no other.
  // Without a port there is no preview, but the workspace itself must still come up.
  await preview?.reserve().catch(() => undefined);

  const payload = () => ({ state: project.snapshotOrNull(), preview: preview?.snapshot() ?? null, now: new Date().toISOString() });
  const frame = () => `event: state\ndata: ${JSON.stringify(payload())}\n\n`;
  // Ten agents can produce a burst of hook events: send at most one snapshot per 100 ms.
  let pending: NodeJS.Timeout | null = null;
  const broadcast = () => {
    pending ??= setTimeout(() => {
      pending = null;
      const data = frame();
      for (const res of sseClients) res.write(data);
      if (sseClients.size > 0) trace?.({ via: 'push', to: sseClients.size, bytes: Buffer.byteLength(data) });
    }, 100);
  };
  project.on('change', broadcast);
  preview?.on('change', broadcast);

  const server = http.createServer((req, res) => {
    // What this request turned out to be, for the trace.
    const note: Note = {};
    if (trace) {
      const began = Date.now();
      const pathname = (req.url ?? '/').split('?')[0]!;
      const told = (): void => {
        if (!pathname.startsWith('/api/')) return;
        if (note.hook) trace({ via: 'hook', ...note.hook, ms: Date.now() - began });
        else trace({ via: 'http', method: req.method, path: pathname, status: res.statusCode, ms: Date.now() - began, ...(note.body ? { given: gist(note.body) } : {}), ...(note.stream ? { stream: true } : {}) });
      };
      // A stream never finishes: it is noted when it opens.
      res.once('finish', told);
      res.once('mx-stream', told);
    }
    handle(req, res, note).catch((err: unknown) => {
      if (err instanceof ProjectError) return json(res, 409, { error: err.message });
      if (err instanceof HttpError) return json(res, err.status, { error: err.message });
      console.error('[matryoshka] request failed:', err);
      return json(res, 500, { error: 'Internal error.' });
    });
  });

  async function handle(req: http.IncomingMessage, res: http.ServerResponse, note: Note): Promise<void> {
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    if (host !== '127.0.0.1' && host !== 'localhost') throw new HttpError(403, 'Forbidden host.');
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://127.0.0.1');
    } catch {
      throw new HttpError(400, 'Bad request.');
    }
    const method = req.method ?? 'GET';

    if (!url.pathname.startsWith('/api/')) {
      const name = method === 'GET' ? STATIC_FILES[url.pathname] : undefined;
      if (!name) throw new HttpError(404, 'Not found.');
      const framed = preview?.snapshot().origin ?? null;
      res.writeHead(200, {
        'content-type': CONTENT_TYPES[path.extname(name)] ?? 'application/octet-stream',
        // Fonts never change between versions of a file name; everything else must always be fresh.
        'cache-control': name.endsWith('.woff2') ? 'public, max-age=604800' : 'no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': `default-src 'self'; frame-src ${framed ?? "'none'"}; frame-ancestors 'none'`,
      });
      const file = fs.readFileSync(path.join(opts.uiDir, name));
      // The page is told which address it was allowed to frame, so it can reload itself if that changes.
      res.end(name === 'index.html' ? file.toString('utf8').replace('__MX_PREVIEW__', framed ?? '') : file);
      return;
    }

    const given = String(req.headers['x-mx-token'] ?? url.searchParams.get('t') ?? '');
    if (!sameToken(given, token)) throw new HttpError(401, 'Missing or wrong token. Reopen the page from Claude Code.');

    const route = `${method} ${url.pathname}`;
    if (route === 'GET /api/state') return json(res, 200, payload());
    if (route === 'GET /api/picture') {
      // A picture of the project, for the plan: only from the two folders pictures are kept in.
      const file = path.posix.normalize(url.searchParams.get('file') ?? '');
      const full = path.join(project.dir, file);
      if (!PICTURE.test(file) || !fs.existsSync(full) || fs.statSync(full).size > 24 * 1024 * 1024) throw new HttpError(404, 'Not found.');
      res.writeHead(200, { 'content-type': /\.png$/i.test(file) ? 'image/png' : 'image/jpeg', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(fs.readFileSync(full));
      return;
    }
    if (route === 'GET /api/record') return json(res, 200, project.exists ? { record: project.record() } : { record: null });
    const asked = /^\/api\/backend\/requests\/(q\d{1,9})$/.exec(url.pathname);
    if (method === 'GET' && asked?.[1]) {
      const entry = preview?.request?.(asked[1]) ?? null;
      if (!entry) throw new HttpError(404, 'That request is no longer kept.');
      return json(res, 200, { request: entry });
    }

    if (route === 'GET /api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(frame());
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      note.stream = true;
      res.emit('mx-stream');
      return;
    }

    if (method !== 'POST') throw new HttpError(404, 'Not found.');
    const body = await readJson(req);

    if (route === 'POST /api/wake') {
      // The waker of the Stop hook, holding on until the Worker's ended turn has work again.
      const id = typeof body.id === 'string' && /^[\w-]{8,64}$/.test(body.id) ? body.id : null;
      if (!id || !project.exists) return json(res, 200, { do: 'stop' });
      if (body.first === true) project.wakerStarted(id);
      const gone = new AbortController();
      res.once('close', () => gone.abort());
      let answer: 'wake' | 'stop' | null = null;
      await project.waitFor(() => (answer = project.wakeAnswer(id)) !== null, WAKE_HOLD_MS, gone.signal);
      return json(res, 200, { do: answer ?? 'wait' });
    }

    if (route === 'POST /api/hook') {
      const answer = project.exists ? hook(project, body) : {};
      if (trace) {
        const agentId = typeof body.agent_id === 'string' ? body.agent_id : null;
        const file = typeof body.file === 'string' ? project.rel(body.file) : null;
        note.hook = {
          event: String(body.event ?? '').slice(0, 40),
          // No agent id: the main conversation, which is the Worker.
          agent: agentId ? (project.snapshotOrNull()?.agents.find((a) => a.agentId === agentId)?.n ?? null) : 0,
          ...(file ? { file } : {}),
          ...(typeof body.agent === 'number' ? { number: body.agent } : {}),
          answer: gist(answer),
        };
      }
      return json(res, 200, answer);
    }
    note.body = body;

    if (route === 'POST /api/profile') {
      project.setProfile(parseProfile(body));
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/settings') {
      project.setSettings({
        ...(typeof body.agents === 'number' ? { agents: body.agents } : {}),
        ...(typeof body.stopOnLowConfidence === 'boolean' ? { stopOnLowConfidence: body.stopOnLowConfidence } : {}),
        ...(body.planning === 'deep' || body.planning === 'quick' ? { planning: body.planning } : {}),
      });
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/brief') {
      const answers: Record<string, string> = {};
      if (body.answers && typeof body.answers === 'object') for (const [k, v] of Object.entries(body.answers as Record<string, unknown>)) if (typeof v === 'string') answers[k] = v;
      const step = project.answerBrief(String(body.step ?? ''), { answers, note: typeof body.note === 'string' ? body.note : undefined, approve: body.approve === true });
      return json(res, 200, { ok: true, status: step.status });
    }
    if (route === 'POST /api/memos') {
      const text = String(body.text ?? '');
      const sites = opts.capture ? referenceSites(text) : [];
      const task = project.addMemo(text, parseAnchor(body.anchor), { capturing: sites.length > 0 });
      // Pictures of the sites the memo points at, for the agent that takes it.
      if (opts.capture && sites.length > 0) {
        const take = opts.capture;
        void Promise.all(
          sites.map(async (url, i) => {
            const file = path.join(project.metaDir, 'refs', `${task.id}-${i + 1}.png`);
            const ok = await take(url, file).catch(() => false);
            return { url, shot: ok ? file : null };
          }),
        ).then((refs) => project.attachRefs(task.id, refs));
      }
      return json(res, 200, { ok: true, id: task.id });
    }
    if (route === 'POST /api/problems') {
      // An error the page of the app threw, passed on by the workspace that shows it.
      project.reportProblem({
        source: 'runtime',
        message: String(body.message ?? '').slice(0, 2000),
        file: typeof body.file === 'string' && body.file.length < 400 ? body.file : null,
        screen: typeof body.screen === 'string' ? body.screen : null,
      });
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/pause') {
      project.setPaused(body.on === true);
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/backend/replay') {
      // Sent again through the app's own dev server, so it is kept and shown like any other.
      const entry = preview?.request?.(String(body.id ?? '')) ?? null;
      if (!entry) throw new HttpError(404, 'That request is no longer kept.');
      const origin = preview?.snapshot().status === 'ready' ? preview.snapshot().origin : null;
      if (!origin) throw new HttpError(409, 'The app is not running.');
      const bodyless = entry.method === 'GET' || entry.method === 'HEAD';
      if (!bodyless && (entry.sent.endsWith('…') || entry.sent.includes('•••'))) {
        throw new HttpError(400, 'What was sent is not kept in full, so it cannot be sent again.');
      }
      const answer = await fetch(`${origin}${entry.path}`, {
        method: entry.method,
        ...(bodyless || !entry.sent ? {} : { headers: { 'content-type': 'application/json' }, body: entry.sent }),
        signal: AbortSignal.timeout(15_000),
      });
      await answer.arrayBuffer();
      return json(res, 200, { ok: true, status: answer.status });
    }
    if (route === 'POST /api/backend/reset') {
      if (!preview?.resetData?.()) throw new HttpError(409, 'The app is not running.');
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/preview/retry') {
      preview?.retry();
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/finish') {
      project.finish();
      return json(res, 200, { ok: true });
    }
    const choose = /^\/api\/decisions\/([\w-]+)\/choose$/.exec(url.pathname);
    if (choose?.[1]) {
      project.userChoose(choose[1], String(body.choice ?? ''));
      return json(res, 200, { ok: true });
    }
    throw new HttpError(404, 'Not found.');
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Could not determine the port.');

  // Where the hooks find this server. The token lets a local process act as the user's
  // browser, so the file is readable by the user only.
  const pointer = path.join(project.metaDir, 'server.json');
  fs.mkdirSync(project.metaDir, { recursive: true });
  fs.writeFileSync(pointer, JSON.stringify({ port: address.port, token, pid: process.pid }), { mode: 0o600 });

  return {
    url: `http://127.0.0.1:${address.port}/?t=${token}`,
    port: address.port,
    token,
    clients: () => sseClients.size,
    close: () =>
      new Promise((resolve) => {
        project.off('change', broadcast);
        preview?.off('change', broadcast);
        if (pending) clearTimeout(pending);
        fs.rmSync(pointer, { force: true });
        for (const res of sseClients) res.end();
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

/** What a request turned out to be: filled in while it is handled, read when it is answered. */
interface Note {
  body?: Record<string, unknown>;
  hook?: Record<string, unknown>;
  stream?: boolean;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function sameToken(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

async function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Request body too large.');
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'The request body must be a JSON object.');
  }
}

/** One Claude Code hook event, forwarded by hooks/mx-hook.mjs. The reply tells the hook what to answer. */
function hook(project: Project, body: Record<string, unknown>): Record<string, unknown> {
  const agentId = typeof body.agent_id === 'string' && body.agent_id ? body.agent_id : null;
  const file = typeof body.file === 'string' ? body.file : '';
  // Anything the main conversation does, other than ending its turn, means it is at work.
  if (!agentId && body.event !== 'stop') project.workerActive();
  switch (body.event) {
    case 'join':
      if (agentId && typeof body.agent === 'number') project.bindAgent(agentId, body.agent);
      return {};
    case 'starting':
      if (!agentId) project.hookStarting(typeof body.agent === 'number' && Number.isInteger(body.agent) ? body.agent : null);
      return {};
    case 'pre_edit':
      return file ? project.hookPreEdit(agentId, file, parseEditAt(body.at)) : {};
    case 'post_edit':
      return file ? project.hookPostEdit(agentId, file, parseEditAt(body.at)) : {};
    case 'subagent_stop':
      return project.hookSubagentStop(agentId);
    case 'stop':
      return project.hookStop();
    case 'prompt':
      if (!agentId) project.userPrompt(body.own === true);
      return {};
    case 'pre_bash':
      return agentId ? {} : project.hookPreBash();
    default:
      return {};
  }
}

/** Where in the file the edit begins, as the hook saw it. Used once to find the line, never stored. */
function parseEditAt(value: unknown): EditAt | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v.find !== 'string' || !v.find || v.find.length > 400) return undefined;
  const offset = typeof v.offset === 'number' && Number.isInteger(v.offset) && v.offset >= 0 ? v.offset : 0;
  return { find: v.find, offset };
}

function parseAnchor(value: unknown): Anchor | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const anchor: Anchor = {};
  if (typeof v.piece === 'string' && v.piece) anchor.piece = v.piece.slice(0, 40);
  if (typeof v.source === 'string' && /^[^\0]{1,380}:\d{1,7}:\d{1,7}$/.test(v.source)) {
    anchor.source = v.source;
    if (typeof v.tag === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(v.tag)) anchor.tag = v.tag;
    if (typeof v.text === 'string' && v.text.trim()) anchor.text = v.text.trim().slice(0, 60);
    if (Number.isInteger(v.nth) && (v.nth as number) >= 0 && (v.nth as number) < 10_000) anchor.nth = v.nth as number;
    if (Number.isInteger(v.of) && (v.of as number) > Math.max(1, anchor.nth ?? 0) && (v.of as number) <= 10_000) anchor.of = v.of as number;
  }
  if (typeof v.label === 'string' && v.label) anchor.label = v.label.slice(0, 120);
  if (typeof v.screen === 'string' && v.screen) anchor.screen = v.screen.slice(0, 80);
  const pair = (p: unknown, a: string, b: string): [number, number] | null => {
    if (p === null || typeof p !== 'object') return null;
    const o = p as Record<string, unknown>;
    const x = o[a];
    const y = o[b];
    return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
  };
  const within = (n: number, max: number): number => Math.min(max, Math.max(0, n));
  const relative = pair(v.relative, 'x', 'y');
  if (relative) anchor.relative = { x: within(relative[0], 1), y: within(relative[1], 1) };
  const viewport = pair(v.viewport, 'w', 'h');
  if (viewport) anchor.viewport = { w: Math.round(within(viewport[0], 20_000)), h: Math.round(within(viewport[1], 200_000)) };
  const r = v.request !== null && typeof v.request === 'object' && !Array.isArray(v.request) ? (v.request as Record<string, unknown>) : null;
  if (r && typeof r.method === 'string' && /^[A-Z]{3,7}$/.test(r.method) && typeof r.path === 'string' && /^\/api(\/|\?|$)/.test(r.path) && r.path.length <= 300) {
    const text = (x: unknown, most: number) => (typeof x === 'string' && x ? x.slice(0, most) : undefined);
    const error = text(r.error, 300);
    const sent = text(r.sent, 2100);
    const got = text(r.got, 2100);
    anchor.request = {
      method: r.method,
      path: r.path,
      status: Number.isInteger(r.status) && (r.status as number) >= 0 && (r.status as number) < 600 ? (r.status as number) : 0,
      ...(error ? { error } : {}),
      ...(sent ? { sent } : {}),
      ...(got ? { got } : {}),
    };
  }
  return Object.keys(anchor).length > 0 ? anchor : null;
}

function parseProfile(body: Record<string, unknown>): Profile {
  const pick = <K extends keyof typeof PROFILE_VALUES>(key: K): (typeof PROFILE_VALUES)[K][number] => {
    const value = body[key];
    if (typeof value === 'string' && (PROFILE_VALUES[key] as readonly string[]).includes(value)) {
      return value as (typeof PROFILE_VALUES)[K][number];
    }
    throw new HttpError(400, `Invalid value for ${key}.`);
  };
  return { pace: pick('pace'), mood: pick('mood'), scope: pick('scope') };
}
