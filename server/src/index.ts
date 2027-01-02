import { setFlowsDir } from './art.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { startHttp, type HttpHandle } from './http.js';
import { openWorkspace } from './open.js';
import { Preview } from './preview.js';
import { browserCapture, captureBrowser } from './capture.js';
import { Project } from './store.js';
import { registerTools } from './tools.js';
import { fileTrace } from './trace.js';

// stdout carries the MCP protocol: all logging must go to stderr.
const projectDir = process.env.MATRYOSHKA_PROJECT_DIR ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
const here = path.dirname(fileURLToPath(import.meta.url));
setFlowsDir(path.resolve(here, '../../comfy'));
const uiDir = path.resolve(here, '../ui');
// Claude Code moves an MCP call in the main conversation to the background after two minutes.
const maxWaitSec = Math.min(110, Math.max(1, Number(process.env.MATRYOSHKA_MAX_WAIT_SEC) || 100));
const restAfterSec = Math.max(1, Number(process.env.MATRYOSHKA_REST_AFTER_SEC) || 180);

// How long an error of the app must stay before an agent is sent to it (tests shorten it).
const checkAfterMs = Math.max(100, Number(process.env.MATRYOSHKA_CHECK_AFTER_MS) || 6000);

// The plan is made step by step with the user unless they start it otherwise.
const project = new Project(projectDir, { settleMs: checkAfterMs, planning: process.env.MATRYOSHKA_PLANNING === 'quick' ? 'quick' : 'deep' });
// MATRYOSHKA_TRACE=1 notes every call, hook event, request and push in .matryoshka/trace.jsonl.
const trace = /^(1|true|on)$/i.test(process.env.MATRYOSHKA_TRACE ?? '') ? fileTrace(project.metaDir) : undefined;
let ui: Promise<HttpHandle> | null = null;
// Pictures of the sites a memo points at, taken with the Chrome or Edge on this computer.
const captureWith = captureBrowser();
const capture = captureWith ? browserCapture(captureWith) : undefined;
const startUi = (): Promise<HttpHandle> =>
  (ui ??= startHttp(project, { uiDir, port: Number(process.env.MATRYOSHKA_PORT) || undefined, ...(preview ? { preview } : {}), ...(trace ? { trace } : {}), ...(capture ? { capture } : {}) }));

// The app being built: its template, its packages and its dev server are the server's job.
// MATRYOSHKA_PREVIEW=off leaves all of that to the user: nothing is copied, installed or run.
const preview =
  process.env.MATRYOSHKA_PREVIEW === 'off'
    ? null
    : new Preview({
        projectDir,
        templateDir: path.resolve(here, '../../template'),
        backendTemplateDir: path.resolve(here, '../../template-backend'),
        sceneTemplateDir: path.resolve(here, '../../template-3d'),
        storyTemplateDir: path.resolve(here, '../../template-story'),
        gameTemplateDir: path.resolve(here, '../../template-game'),
        game3dTemplateDir: path.resolve(here, '../../template-game3d'),
        runner: path.resolve(here, '../preview/runner.mjs'),
        workspace: async () => new URL((await startUi()).url).origin,
        // A file that does not build is watched; it becomes a check task if it stays that way.
        onBuild: (word) => {
          if (!word.saved) trace?.({ via: 'app', built: word.file, ok: word.ok, ...(word.ok ? {} : { error: word.message ?? null, line: word.line ?? null }) });
          if (!project.exists) return;
          if (word.saved) project.fileSaved(word.file);
          else if (word.ok) project.clearProblems('build', word.file);
          else project.reportProblem({ source: 'build', file: word.file, message: word.message ?? 'The file does not build.', line: word.line ?? null });
        },
        // The app's own server: when it fails to start, or fails while answering, that is watched like a build error.
        onApi: (word) => {
          if (word.kind === 'request') {
            const r = word.request;
            trace?.({ via: 'app', request: `${r.method} ${r.path}`, status: r.status, ms: r.ms, ...(r.error ? { error: r.error.message, file: r.error.file } : {}), ...(r.missing ? { missing: true } : {}) });
          }
          if (word.kind === 'status') trace?.({ via: 'app', api: word.status, ...(word.error ? { error: word.error.message, file: word.error.file } : {}) });
          if (project.exists) project.apiSaid(word);
        },
        ...(Number(process.env.MATRYOSHKA_PREVIEW_PORT) ? { port: Number(process.env.MATRYOSHKA_PREVIEW_PORT) } : {}),
      });

// Errors of the app that have stayed become check tasks (M2-5).
setInterval(() => {
  try {
    if (project.exists) project.checkProblems();
  } catch (err) {
    console.error('[matryoshka] check failed:', err);
  }
}, Math.min(2000, checkAfterMs)).unref();

const server = new McpServer({ name: 'matryoshka', version: '0.5.0' });
registerTools(server, {
  project,
  ensureUi: async () => (await startUi()).url,
  openBrowser: (url) => openWorkspace(url),
  ...(preview
    ? {
        beginPreview: (options: { backend: boolean; scene: boolean; story: boolean; game: boolean; game3d: boolean }) => preview.begin(options),
        addBackend: () => preview.addBackend(),
        addScene: () => preview.addScene(),
        addStory: () => preview.addStory(),
        addGame: () => preview.addGame(),
        addGame3d: () => preview.addGame3d(),
      }
    : {}),
  ...(trace ? { trace } : {}),
  // Read when asked, from the plugin's own folder: the agents never have to open a file outside the project.
  designGuide: () => {
    try {
      return fs.readFileSync(path.resolve(here, '../../skills/build/design.md'), 'utf8');
    } catch {
      return '';
    }
  },
  sceneGuide: () => {
    try {
      return fs.readFileSync(path.resolve(here, '../../skills/build/design-3d.md'), 'utf8');
    } catch {
      return '';
    }
  },
  game3dGuide: () => {
    try {
      return fs.readFileSync(path.resolve(here, '../../skills/build/design-game3d.md'), 'utf8');
    } catch {
      return '';
    }
  },
  gameGuide: () => {
    try {
      return fs.readFileSync(path.resolve(here, '../../skills/build/design-game.md'), 'utf8');
    } catch {
      return '';
    }
  },
  storyGuide: () => {
    try {
      return fs.readFileSync(path.resolve(here, '../../skills/build/design-story.md'), 'utf8');
    } catch {
      return '';
    }
  },
  uiClients: async () => (ui ? (await ui).clients() : 0),
  maxWaitSec,
  restAfterSec,
});

// A project from an earlier session: bring the local server up at once, so the hooks can reach
// it even if the Worker goes straight back to waiting without calling start_project.
if (project.exists) {
  startUi().then(
    () => {
      // Building had begun: bring the app back on screen without waiting to be asked.
      const stage = project.snapshotOrNull()?.stage;
      if (stage === 'design' || stage === 'develop' || stage === 'done') preview?.start();
    },
    (err: unknown) => {
      console.error('[matryoshka] could not start the local server:', err);
      ui = null;
    },
  );
}

await server.connect(new StdioServerTransport());
console.error(`[matryoshka] ready (project: ${projectDir})`);

// Do not leave a pointer to a dead server behind for the hooks to find.
process.on('exit', () => {
  preview?.killNow();
  if (ui) fs.rmSync(path.join(projectDir, '.matryoshka', 'server.json'), { force: true });
});
let leaving = false;
const leave = (): void => {
  if (leaving) return;
  leaving = true;
  void Promise.allSettled([preview?.stop(), ui ? ui.then((h) => h.close()) : null]).finally(() => process.exit(0));
};
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, leave);
// Claude Code went away without a signal (it crashed, or its terminal was closed): its end of
// the pipe closes. Without it there is no Worker, so do not stay behind with the app's dev server.
process.stdin.once('end', leave);
process.stdin.once('close', leave);
