// Runs the dev server of the app being built, for the preview in the workspace.
//
//   node runner.mjs <project folder> <port> <workspace origin>
//
// It uses the Vite installed in the project and the project's own vite.config, and adds one
// thing from outside: a small script in the page that tells the workspace how tall the page is
// and which screens it has. Nothing is written to the project for this, so the app stays a
// plain Vite app that runs the same with `npm run dev`.
//
// One JSON line goes to stdout when the server is up ({ ready, port }) or could not start
// ({ error }). The process ends when its stdin closes, so it never outlives the server that
// started it.

import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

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
process.stdin.on('end', () => void stop(0));
process.stdin.on('close', () => void stop(0));
process.stdin.on('error', () => void stop(0));
process.stdin.resume();
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void stop(0));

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
    }
  });

  if (import.meta.hot) {
    import.meta.hot.on('vite:afterUpdate', () => post({ type: 'changed' }));
  }
}
`;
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

try {
  if (!Number.isInteger(port) || port <= 0) throw new Error('No port given.');
  process.chdir(root);
  const require = createRequire(path.join(root, 'package.json'));
  const vite = await import(pathToFileURL(require.resolve('vite')).href);
  server = await vite.createServer({
    root,
    clearScreen: false,
    server: { host: '127.0.0.1', port, strictPort: true, open: false },
    plugins: [bridge(workspace), styles()],
  });
  await server.listen();
  say({ ready: true, port, vite: vite.version ?? null });
} catch (err) {
  const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : null;
  const message = err instanceof Error ? err.message : String(err);
  say({ error: { code: /EADDRINUSE|already in use/i.test(`${code} ${message}`) ? 'EADDRINUSE' : code, message } });
  await stop(1);
}
