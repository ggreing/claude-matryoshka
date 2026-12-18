// Runs the dev server of the app being built, for the preview in the workspace.
//
//   node runner.mjs <project folder> <port> <workspace origin>
//
// It uses the Vite installed in the project and the project's own vite.config, and adds two
// things from outside: a small script in the page that tells the workspace how tall the page
// is, which screens it has and where on the page each file's elements are; and, on every
// element the app's own files draw, an attribute saying which file and lines it came from, so
// an agent's edit can be pointed at on the page. Nothing is written to the project for this,
// so the app stays a plain Vite app that runs the same with `npm run dev`.
//
// One JSON line goes to stdout when the server is up ({ ready, port }) or could not start
// ({ error }). The process ends when its stdin closes, so it never outlives the server that
// started it.

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [rootArg, portArg, workspace = ''] = process.argv.slice(2);
const root = path.resolve(rootArg ?? '.');
const port = Number(portArg);
const say = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

let server = null;
let stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  // A dev server that will not close must not keep the process alive.
  setTimeout(() => process.exit(code), 2000).unref();
  try {
    await server?.close();
  } finally {
    process.exit(code);
  }
}
const BRIDGE_PATH = '/@matryoshka/bridge.js';

/** The page's side of the conversation with the workspace. Runs in the app, only inside the workspace's frame. */
function bridgeSource(workspaceOrigin) {
  let allowed = [];
  try {
    const url = new URL(workspaceOrigin);
    // The workspace may be open under either name of this computer.
    allowed = [`http://127.0.0.1:${url.port}`, `http://localhost:${url.port}`];
  } catch {
    allowed = [];
  }
  return `const ALLOWED = ${JSON.stringify(allowed)};
if (window.parent !== window && ALLOWED.length > 0) {
  // Known once the workspace has said hello from one of the allowed addresses.
  let workspace = null;
  let screens = [];
  let current = null;
  // The app keeps a list of its screens and has told us (the template's router does).
  let registry = false;
  let echoUntil = 0;
  let lastHeight = -1;
  let queued = false;

  const path = () => window.location.hash.replace(/^#/, '') || '/';
  const post = (message) => {
    if (workspace) window.parent.postMessage({ mx: 1, ...message }, workspace);
  };
  const height = () =>
    Math.ceil(Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0));
  const settled = () =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, 160);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          clearTimeout(timer);
          resolve();
        }),
      );
    });
  const report = () => {
    if (queued) return;
    queued = true;
    void settled().then(() => {
      queued = false;
      const value = height();
      if (value === lastHeight) return;
      lastHeight = value;
      // "echo": the height changed because the frame itself was resized, not because the page did.
      post({ type: 'height', value, viewport: window.innerHeight, echo: performance.now() < echoUntil });
    });
  };
  const tell = () => post({ type: 'screens', registry, screens, current, path: path() });

  window.addEventListener('resize', () => {
    echoUntil = performance.now() + 300;
    report();
  });
  const watch = new ResizeObserver(report);
  watch.observe(document.documentElement);
  if (document.body) watch.observe(document.body);

  window.addEventListener('mx:screens', (event) => {
    const detail = event.detail ?? {};
    registry = true;
    screens = Array.isArray(detail.screens)
      ? detail.screens
          .filter((s) => s && typeof s.name === 'string' && typeof s.path === 'string')
          .slice(0, 40)
          .map((s) => ({ name: s.name.slice(0, 60), path: s.path.slice(0, 200) }))
      : [];
    current = typeof detail.current === 'string' ? detail.current : null;
    tell();
  });
  window.addEventListener('hashchange', tell);

  // An error that leaves nothing drawn: most often an agent is part-way through a file, and
  // the next save brings the app back. The workspace says so in place of a blank page.
  const ASIDE = ['SCRIPT', 'STYLE', 'LINK', 'VITE-ERROR-OVERLAY'];
  const drawn = () => Array.from(document.body.children).some((el) => !ASIDE.includes(el.tagName) && el.childElementCount > 0);
  let broken = false;
  window.addEventListener('error', (event) => {
    const message = String(event.message || '').slice(0, 160);
    setTimeout(() => {
      if (drawn()) return;
      broken = true;
      post({ type: 'broken', message });
    }, 80);
  });
  const mended = () => {
    setTimeout(() => {
      if (!broken || !drawn()) return;
      broken = false;
      post({ type: 'mended' });
    }, 160);
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || !ALLOWED.includes(event.origin)) return;
    const message = event.data;
    if (!message || message.mx !== 1) return;
    if (message.type === 'hello') {
      workspace = event.origin;
      post({ type: 'hello' });
      tell();
      lastHeight = -1;
      report();
    } else if (message.type === 'go') {
      if (typeof message.path === 'string' && message.path.startsWith('/')) window.location.hash = message.path;
    } else if (message.type === 'measure') {
      void settled().then(() => {
        lastHeight = height();
        post({ type: 'height', value: lastHeight, viewport: window.innerHeight, id: message.id });
      });
    } else if (message.type === 'look') {
      post({ type: 'look', id: message.id, ...look(Array.isArray(message.targets) ? message.targets.slice(0, 60) : []) });
    }
  });

  // Where things are on the page, for the pointers and the map in the workspace. Every element
  // drawn by one of the app's own files says which file and which lines it came from
  // (data-mx="file:first:last", added by the dev server the workspace started).
  //   files: for each file, the box around everything it draws on this screen
  //   at:    for each asked { key, file, line }, the box of the innermost element around that line
  const look = (targets) => {
    const sx = window.scrollX;
    const sy = window.scrollY;
    const files = {};
    const own = new Map();
    for (const el of document.querySelectorAll('[data-mx]')) {
      const m = /^(.*):([0-9]+):([0-9]+)$/.exec(el.getAttribute('data-mx') || '');
      if (!m || el.getClientRects().length === 0) continue;
      const r = el.getBoundingClientRect();
      const box = [r.left + sx, r.top + sy, r.right + sx, r.bottom + sy];
      const f = files[m[1]];
      if (!f) files[m[1]] = box.slice();
      else {
        f[0] = Math.min(f[0], box[0]);
        f[1] = Math.min(f[1], box[1]);
        f[2] = Math.max(f[2], box[2]);
        f[3] = Math.max(f[3], box[3]);
      }
      if (!own.has(m[1])) own.set(m[1], []);
      own.get(m[1]).push({ first: Number(m[2]), last: Number(m[3]), box });
    }
    const round = (b) => [Math.round(b[0]), Math.round(b[1]), Math.round(b[2] - b[0]), Math.round(b[3] - b[1])];
    const at = {};
    for (const t of targets) {
      if (!t || typeof t.key !== 'string' || typeof t.file !== 'string' || !Number.isInteger(t.line)) continue;
      let best = null;
      for (const e of own.get(t.file) || []) {
        if (e.first > t.line || e.last < t.line) continue;
        // The innermost: the fewest lines, and of those the one drawn last.
        if (!best || e.last - e.first <= best.last - best.first) best = e;
      }
      if (best) at[t.key] = round(best.box);
    }
    for (const name of Object.keys(files)) files[name] = round(files[name]);
    return { files, at, w: document.documentElement.scrollWidth, h: height() };
  };

  if (import.meta.hot) {
    import.meta.hot.on('vite:afterUpdate', () => {
      post({ type: 'changed' });
      mended();
    });
  }
}
`;
}

/**
 * Marks every element the app's own files draw with where it came from.
 *
 * `<h1 className="t">` in src/components/Hero.tsx, lines 12 to 14, is served to the workspace's
 * frame as `<h1 data-mx="src/components/Hero.tsx:12:14" className="t">`. When an agent edits
 * line 13 of that file, the workspace can ask the page where that element is and put the
 * agent's pointer on it. The files on disk are not touched, and `npm run dev` serves the app
 * without any of this.
 *
 * The app's files are read with the parser that comes with the project's own Vite. Without
 * it nothing is marked, and the pointers stay with the list of pieces.
 */
function sources(root, parser) {
  const OUTSIDE = /[\\/](?:node_modules|\.git|\.matryoshka|dist)[\\/]/;
  let parse = null;
  return {
    name: 'matryoshka-sources',
    apply: 'serve',
    enforce: 'pre',
    async buildStart() {
      try {
        parse = await parser();
      } catch {
        parse = null;
      }
    },
    transform(code, id) {
      const file = id.split('?')[0];
      if (!parse || !/\.[jt]sx$/.test(file) || OUTSIDE.test(file)) return null;
      const rel = path.relative(root, file).split(path.sep).join('/');
      if (rel.startsWith('..') || path.isAbsolute(rel) || /["\\<>{}:]/.test(rel)) return null;
      return mark(parse, code, rel);
    },
  };
}

/**
 * The code with `data-mx` on every plain element (`div`, `h1`, not `Hero`), or null when there
 * is none or the file cannot be read (half-written files are common here: they are served as
 * they are, and the app's own tools report what is wrong with them).
 *
 * `parse(code)` returns the file as an ESTree with JSX, each node with `start` and `end`.
 */
export function mark(parse, code, rel) {
  let tree;
  try {
    tree = parse(code);
  } catch {
    return null;
  }
  const breaks = [];
  for (let i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) breaks.push(i);
  const line = (pos) => {
    let lo = 0;
    let hi = breaks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (breaks[mid] < pos) lo = mid + 1;
      else hi = mid;
    }
    return lo + 1;
  };
  const inserts = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    if (node.type === 'JSXElement') {
      const opening = node.openingElement;
      const name = opening?.name;
      if (name?.type === 'JSXIdentifier' && /^[a-z]/.test(name.name) && Number.isInteger(name.end)) {
        const has = (opening.attributes ?? []).some((a) => a.type === 'JSXAttribute' && a.name?.name === 'data-mx');
        if (!has) inserts.push([name.end, ` data-mx="${rel}:${line(node.start)}:${line(Math.max(node.start, node.end - 1))}"`]);
      }
    }
    for (const key of Object.keys(node)) if (key !== 'type' && key !== 'start' && key !== 'end') visit(node[key]);
  };
  visit(tree);
  if (inserts.length === 0) return null;
  inserts.sort((a, b) => b[0] - a[0]);
  let out = code;
  for (const [pos, text] of inserts) out = out.slice(0, pos) + text + out.slice(pos);
  // Nothing moves to another line, so the lines of the map that follows still hold.
  return { code: out, map: null };
}

function bridge(workspaceOrigin) {
  return {
    name: 'matryoshka-bridge',
    apply: 'serve',
    resolveId(id) {
      return id === BRIDGE_PATH ? id : null;
    },
    load(id) {
      return id === BRIDGE_PATH ? bridgeSource(workspaceOrigin) : null;
    },
    transformIndexHtml() {
      return [{ tag: 'script', attrs: { type: 'module', src: BRIDGE_PATH }, injectTo: 'head-prepend' }];
    },
  };
}

/**
 * Keeps the app's stylesheets in step with files that appear while the server runs.
 *
 * The CSS is generated from the class names found in the app's files. Several agents write
 * those files at the same time, and for a moment one of them can import a file that is not
 * there yet. After such a moment the dev server no longer regenerates the CSS for the files
 * involved: they stay unstyled, also after a reload, until the stylesheet itself is touched.
 * So after every source file that is added, changed or removed, the app's own stylesheets are
 * rebuilt and sent to the page. Nothing is written to the project for this.
 */
function styles() {
  const SOURCE = /\.(?:[cm]?[jt]sx?|html|mdx?|vue|svelte|astro)$/;
  const OUTSIDE = /[\\/](?:node_modules|\.git|\.matryoshka|dist)[\\/]/;
  return {
    name: 'matryoshka-styles',
    apply: 'serve',
    configureServer(dev) {
      let timer = null;
      const refresh = () => {
        timer = null;
        const client = dev.environments?.client;
        const graph = client?.moduleGraph ?? dev.moduleGraph;
        for (const mod of [...graph.idToModuleMap.values()]) {
          if (!mod.file || !/\.css$/.test(mod.file) || OUTSIDE.test(mod.file)) continue;
          const reloading = client?.reloadModule ? client.reloadModule(mod) : dev.reloadModule(mod);
          void Promise.resolve(reloading).catch(() => {});
        }
      };
      const changed = (file) => {
        if (!SOURCE.test(file) || OUTSIDE.test(file)) return;
        clearTimeout(timer);
        timer = setTimeout(refresh, 80);
      };
      for (const event of ['add', 'change', 'unlink']) dev.watcher.on(event, changed);
    },
  };
}

if (isMain()) await run();

function isMain() {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

async function run() {
process.stdin.on('end', () => void stop(0));
process.stdin.on('close', () => void stop(0));
process.stdin.on('error', () => void stop(0));
process.stdin.resume();
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void stop(0));
try {
  if (!Number.isInteger(port) || port <= 0) throw new Error('No port given.');
  process.chdir(root);
  const require = createRequire(path.join(root, 'package.json'));
  const vite = await import(pathToFileURL(require.resolve('vite')).href);
  // Vite's own parser (it comes with Vite, wherever npm put it).
  const parser = async () => {
    const { parseAst } = await import(pathToFileURL(createRequire(require.resolve('vite')).resolve('rolldown/parseAst')).href);
    return (code) => parseAst(code, { lang: 'tsx' });
  };
  server = await vite.createServer({
    root,
    clearScreen: false,
    server: { host: '127.0.0.1', port, strictPort: true, open: false },
    plugins: [bridge(workspace), styles(), sources(root, parser)],
  });
  await server.listen();
  say({ ready: true, port, vite: vite.version ?? null });
} catch (err) {
  const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : null;
  const message = err instanceof Error ? err.message : String(err);
  say({ error: { code: /EADDRINUSE|already in use/i.test(`${code} ${message}`) ? 'EADDRINUSE' : code, message } });
  await stop(1);
}
}
