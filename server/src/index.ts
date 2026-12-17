import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { startHttp, type HttpHandle } from './http.js';
import { Project } from './store.js';
import { registerTools } from './tools.js';

// stdout carries the MCP protocol: all logging must go to stderr.
const projectDir = process.env.MATRYOSHKA_PROJECT_DIR ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
const uiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../ui');
// Claude Code moves an MCP call in the main conversation to the background after two minutes.
const maxWaitSec = Math.min(110, Math.max(1, Number(process.env.MATRYOSHKA_MAX_WAIT_SEC) || 100));
const restAfterSec = Math.max(1, Number(process.env.MATRYOSHKA_REST_AFTER_SEC) || 900);

const project = new Project(projectDir);
let ui: Promise<HttpHandle> | null = null;

function openBrowser(url: string): void {
  if (process.env.MATRYOSHKA_NO_OPEN === '1') return;
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]];
  try {
    const child = spawn(command as string, args as string[], { stdio: 'ignore', detached: true });
    child.on('error', () => console.error(`[matryoshka] Could not open a browser. Open this address yourself: ${url}`));
    child.unref();
  } catch {
    console.error(`[matryoshka] Could not open a browser. Open this address yourself: ${url}`);
  }
}

const server = new McpServer({ name: 'matryoshka', version: '0.2.0' });
registerTools(server, {
  project,
  ensureUi: async () => {
    ui ??= startHttp(project, { uiDir, port: Number(process.env.MATRYOSHKA_PORT) || undefined });
    return (await ui).url;
  },
  openBrowser,
  uiClients: async () => (ui ? (await ui).clients() : 0),
  maxWaitSec,
  restAfterSec,
});

// A project from an earlier session: bring the local server up at once, so the hooks can reach
// it even if the Worker goes straight back to waiting without calling start_project.
if (project.exists) {
  ui = startHttp(project, { uiDir, port: Number(process.env.MATRYOSHKA_PORT) || undefined });
  ui.catch((err: unknown) => {
    console.error('[matryoshka] could not start the local server:', err);
    ui = null;
  });
}

await server.connect(new StdioServerTransport());
console.error(`[matryoshka] ready (project: ${projectDir})`);

// Do not leave a pointer to a dead server behind for the hooks to find.
process.on('exit', () => {
  if (ui) fs.rmSync(path.join(projectDir, '.matryoshka', 'server.json'), { force: true });
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void (ui ? ui.then((h) => h.close()) : Promise.resolve()).finally(() => process.exit(0));
  });
}
