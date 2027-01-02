import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

export type PreviewStatus = 'off' | 'copying' | 'installing' | 'starting' | 'ready' | 'failed';
/**
 * Why the app is not showing:
 * node      this Node is too old for the dev server
 * not_vite  the folder already holds a project that is not a Vite app
 * deps      packages are missing and are not the template's, so they are the user's to install
 * install   installing the packages failed
 * port      the address is taken by another program
 * start     the dev server did not come up
 * crash     the dev server was up and then ended
 */
export type PreviewErrorKind = 'node' | 'not_vite' | 'deps' | 'install' | 'port' | 'start' | 'crash';

export interface PreviewSnapshot {
  status: PreviewStatus;
  /** Where the app is served, or will be. Chosen before anything starts: the workspace page is only allowed to frame this one address. */
  origin: string | null;
  /** When this status began. */
  since: string;
  error: { kind: PreviewErrorKind; detail: string; log: string[] } | null;
  /** The app's own server, when it has one (backend/main.ts). Null until the dev server says. */
  api: ApiSnapshot | null;
  /** The latest requests to it, newest last, without what was sent and answered (see request()). */
  requests: RequestSummary[];
}

export type ApiStatus = 'off' | 'starting' | 'up' | 'down';
export interface ApiError {
  message: string;
  file: string | null;
  line: number | null;
}
export interface ApiSnapshot {
  status: ApiStatus;
  since: string;
  error: (ApiError & { log?: string[] }) | null;
}
export interface RequestSummary {
  id: string;
  at: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  /** What the app's server reported going wrong while answering it. */
  error?: ApiError;
  /** Answered 404 by the server itself: no route answers this address. */
  missing?: boolean;
}
export interface RequestEntry extends RequestSummary {
  /** The start of what was sent and answered, with passwords and keys blanked. */
  sent: string;
  got: string;
}
/** What the app's server did, as the dev server tells it. */
export type ApiWord =
  | { kind: 'status'; status: ApiStatus; error: ApiError | null }
  | { kind: 'error'; error: ApiError & { method: string | null; path: string | null } }
  | { kind: 'request'; request: RequestEntry };

export interface PreviewOptions {
  projectDir: string;
  /** The app every project starts from. */
  templateDir: string;
  /** The script that runs the project's dev server (server/preview/runner.mjs). */
  runner: string;
  /** The address of the workspace page, which the app's page may talk to. */
  workspace: () => Promise<string>;
  /** A fixed port, when the user asked for one. Otherwise a free one is picked. */
  port?: number;
  /** Replaces `npm ci` (tests). */
  install?: { command: string; args: string[] };
  installTimeoutMs?: number;
  startTimeoutMs?: number;
  now?: () => number;
  nodeVersion?: string;
  /** The dev server could not build a file of the project, builds it again, or (saved) saw it written. */
  onBuild?: (word: BuildWord) => void;
  /** The files an app with a server starts from (backend/, src/api/http.ts). */
  backendTemplateDir?: string;
  /** The starting files of an app with a 3D scene, with a package.json and lockfile that add its packages to the template's. */
  sceneTemplateDir?: string;
  /** The starting files of an app that is a scroll story: the story kit, which needs no packages of its own. */
  storyTemplateDir?: string;
  /** The starting files of an app that is a game: the app template's packages with the game engine added, and the game kit. */
  gameTemplateDir?: string;
  /** The starting files of an app that is a 3D game: the app template's packages with three added, and the 3D game kit. */
  game3dTemplateDir?: string;
  onApi?: (word: ApiWord) => void;
}

export interface BuildWord {
  file: string;
  ok: boolean;
  /** Not a build at all: the file was saved just now. */
  saved?: boolean;
  message?: string;
  line?: number | null;
}

const LOG_LINES = 30;
const META = '.matryoshka';
/** Requests kept for the workspace, and how many of them go out with every state. */
const REQUESTS_KEPT = 200;
const REQUESTS_SHOWN = 60;

/**
 * Keeps the app being built on screen: puts the template in an empty folder, installs its
 * packages, and runs its dev server. The server does this, not the agents, so ten agents never
 * run installs or dev servers of their own.
 *
 * Nothing here is saved between sessions except a note of which lockfile was last installed.
 * The status is rebuilt each time the server starts.
 */
export class Preview extends EventEmitter {
  private status: PreviewStatus = 'off';
  private since: number;
  private error: PreviewSnapshot['error'] = null;
  private port: number | null;
  private readonly fixedPort: boolean;
  private reserving: Promise<number> | null = null;
  private child: ChildProcess | null = null;
  /** Each run of the steps has a number; a step that finds a newer run has started gives up. */
  private run = 0;
  private log: string[] = [];
  private readonly now: () => number;
  private api: ApiSnapshot | null = null;
  private requests: RequestEntry[] = [];
  private requestSeq = 0;
  private changeTimer: NodeJS.Timeout | null = null;

  constructor(private readonly opts: PreviewOptions) {
    super();
    this.now = opts.now ?? Date.now;
    this.since = this.now();
    this.port = opts.port ?? null;
    this.fixedPort = opts.port !== undefined;
  }

  snapshot(): PreviewSnapshot {
    return {
      status: this.status,
      origin: this.port ? `http://127.0.0.1:${this.port}` : null,
      since: new Date(this.since).toISOString(),
      error: this.error ? { ...this.error, log: [...this.error.log] } : null,
      api: this.api ? { ...this.api, error: this.api.error ? { ...this.api.error } : null } : null,
      requests: this.requests.slice(-REQUESTS_SHOWN).map(({ sent: _s, got: _g, ...summary }) => summary),
    };
  }

  /** One request with what was sent and answered. */
  request(id: string): RequestEntry | null {
    const found = this.requests.find((r) => r.id === id);
    return found ? { ...found } : null;
  }

  /** Empty the app's data: its database goes and the sample rows come back. False when the dev server is not running. */
  resetData(): boolean {
    const child = this.child;
    if (this.status !== 'ready' || !child?.stdin || child.stdin.destroyed) return false;
    child.stdin.write(`${JSON.stringify({ reset: true })}\n`);
    return true;
  }

  /** Pick the port the app will use. Done once, before the workspace page is first served. */
  reserve(): Promise<number> {
    this.reserving ??= this.port
      ? Promise.resolve(this.port)
      : freePort().then(
          (port) => (this.port = port),
          (err: unknown) => {
            // Asked again next time rather than failing for good.
            this.reserving = null;
            throw err;
          },
        );
    return this.reserving;
  }

  /**
   * Called when building begins. Puts the template in place at once (so the Worker can build on
   * its files right away) and starts the rest in the background. Returns the files it added.
   */
  begin(options: { backend?: boolean; scene?: boolean; story?: boolean; game?: boolean; game3d?: boolean } = {}): string[] {
    let copied: string[] = [];
    try {
      copied = this.copyTemplate();
      if (options.scene) copied = [...new Set([...copied, ...this.addScene()])];
      if (options.story) copied = [...copied, ...this.addStory()];
      if (options.game) copied = [...new Set([...copied, ...this.addGame()])];
      if (options.game3d) copied = [...new Set([...copied, ...this.addGame3d()])];
      if (options.backend) copied = [...copied, ...this.addBackend()];
    } catch (err) {
      this.fail('start', `Could not copy the app template: ${message(err)}`);
      return [];
    }
    this.start();
    return copied.sort();
  }

  /**
   * The app needs a server: put the backend's starting files in place (once; files that are
   * there already are kept). Only in a project made from the template, whose packages include
   * the server's, and on a Node that can run it (22.13 or later). Returns the files it added.
   * The dev server notices them and starts the server.
   */
  addBackend(): string[] {
    const { projectDir, backendTemplateDir } = this.opts;
    if (!backendTemplateDir || fs.existsSync(path.join(projectDir, 'backend', 'main.ts'))) return [];
    // An older Node could only say the server is down, and no agent could do anything about it.
    const [major = 0, minor = 0] = (this.opts.nodeVersion ?? process.versions.node).split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 13)) return [];
    const pkg = readJson(path.join(projectDir, 'package.json'));
    if (!pkg || !dependsOn(pkg, 'hono') || !dependsOn(pkg, '@hono/node-server')) return [];
    return copyTree(backendTemplateDir, projectDir);
  }

  /**
   * The app draws a 3D scene: put its packages (three.js, react-three-fiber) and its starting
   * files in place. Only in a project still on the template's own packages: the dependencies
   * in its package.json and its lockfile become the scene template's, which are the template's
   * with those packages added. Anything else was chosen by the user and is left alone.
   * Returns the files added or changed. An app that is already up is brought up again, so the
   * new packages are installed.
   */
  addScene(): string[] {
    const { projectDir, templateDir, sceneTemplateDir } = this.opts;
    if (!sceneTemplateDir) return [];
    const pkgFile = path.join(projectDir, 'package.json');
    const lockFile = path.join(projectDir, 'package-lock.json');
    const pkg = readJson(pkgFile);
    if (!pkg) return [];
    const changed: string[] = [];
    if (!dependsOn(pkg, 'three')) {
      const withScene = readJson(path.join(sceneTemplateDir, 'package.json'));
      const plain = hashOf(lockFile) === hashOf(path.join(templateDir, 'package-lock.json')) && sameDependencies(pkg, readJson(path.join(templateDir, 'package.json')));
      if (!plain || !withScene) return [];
      fs.writeFileSync(pkgFile, `${JSON.stringify({ ...pkg, dependencies: withScene.dependencies, devDependencies: withScene.devDependencies }, null, 2)}\n`);
      fs.copyFileSync(path.join(sceneTemplateDir, 'package-lock.json'), lockFile);
      changed.push('package-lock.json', 'package.json');
    }
    const copied = copyTree(sceneTemplateDir, projectDir);
    if (changed.length > 0 && (this.status === 'installing' || this.status === 'starting' || this.status === 'ready')) {
      void this.stop().then(() => this.start());
    }
    return [...changed, ...copied].sort();
  }

  /**
   * The app is a story told by the scroll: put the story kit in place (once; files that are
   * there already are kept). The kit is plain React and CSS with two font files, so nothing
   * is installed and the app keeps running. Returns the files it added.
   */
  addStory(): string[] {
    const { projectDir, storyTemplateDir } = this.opts;
    if (!storyTemplateDir) return [];
    const pkg = readJson(path.join(projectDir, 'package.json'));
    if (!pkg || !dependsOn(pkg, 'react')) return [];
    return copyTree(storyTemplateDir, projectDir);
  }

  /**
   * The app is a game: put the game engine's package and the game kit in place. As with a 3D
   * scene, only in a project still on the template's own packages: its package.json and
   * lockfile become the game template's. Returns the files added or changed. An app that is
   * already up is brought up again, so the engine is installed.
   */
  addGame(): string[] { return this.addEngineKit(this.opts.gameTemplateDir, 'phaser'); }

  /** The app is a 3D game: the same, with three and the 3D game kit. */
  addGame3d(): string[] { return this.addEngineKit(this.opts.game3dTemplateDir, 'three'); }

  private addEngineKit(gameTemplateDir: string | undefined, engine: string): string[] {
    const { projectDir, templateDir } = this.opts;
    if (!gameTemplateDir) return [];
    const pkgFile = path.join(projectDir, 'package.json');
    const lockFile = path.join(projectDir, 'package-lock.json');
    const pkg = readJson(pkgFile);
    if (!pkg) return [];
    const changed: string[] = [];
    if (!dependsOn(pkg, engine)) {
      const withGame = readJson(path.join(gameTemplateDir, 'package.json'));
      const plain = hashOf(lockFile) === hashOf(path.join(templateDir, 'package-lock.json')) && sameDependencies(pkg, readJson(path.join(templateDir, 'package.json')));
      if (!plain || !withGame) return [];
      fs.writeFileSync(pkgFile, `${JSON.stringify({ ...pkg, dependencies: withGame.dependencies, devDependencies: withGame.devDependencies }, null, 2)}\n`);
      fs.copyFileSync(path.join(gameTemplateDir, 'package-lock.json'), lockFile);
      changed.push('package-lock.json', 'package.json');
    }
    const copied = copyTree(gameTemplateDir, projectDir);
    if (changed.length > 0 && (this.status === 'installing' || this.status === 'starting' || this.status === 'ready')) {
      void this.stop().then(() => this.start());
    }
    return [...changed, ...copied].sort();
  }

  /** Install if needed and bring the dev server up. Does nothing while that is already under way or done. */
  start(): void {
    if (this.status === 'installing' || this.status === 'starting' || this.status === 'ready') return;
    const run = ++this.run;
    void this.steps(run).catch((err: unknown) => {
      if (run === this.run) this.fail('start', message(err));
    });
  }

  /** After a failure: try again from the top. A taken port is swapped for a free one. */
  retry(): void {
    if (this.status !== 'failed') return;
    if (this.error?.kind === 'port') {
      this.port = null;
      this.reserving = null;
    }
    this.start();
  }

  async stop(): Promise<void> {
    this.run++;
    const child = this.child;
    this.child = null;
    if (child && child.exitCode === null && child.signalCode === null) {
      await new Promise<void>((resolve) => {
        const hard = setTimeout(() => child.kill('SIGKILL'), 4000);
        let soft: NodeJS.Timeout | null = null;
        child.once('exit', () => {
          clearTimeout(hard);
          if (soft) clearTimeout(soft);
          resolve();
        });
        // The dev server closes by itself when its stdin does, and is given a moment to. npm is simply told to end.
        if (child.stdin) {
          child.stdin.end();
          soft = setTimeout(() => child.kill(), 1500);
        } else child.kill();
      });
    }
    this.api = null;
    if (this.changeTimer) clearTimeout(this.changeTimer);
    this.changeTimer = null;
    if (this.status !== 'off') this.set('off', null);
  }

  /** Last resort when the process is going down without time to wait. */
  killNow(): void {
    this.run++;
    this.child?.kill();
    this.child = null;
  }

  // ------------------------------------------------------------ steps

  private copyTemplate(): string[] {
    const { projectDir, templateDir } = this.opts;
    // A folder that already has a project keeps it as it is.
    if (fs.existsSync(path.join(projectDir, 'package.json'))) return [];
    this.set('copying', null);
    return copyTree(templateDir, projectDir);
  }

  private async steps(run: number): Promise<void> {
    const { projectDir, templateDir, sceneTemplateDir, gameTemplateDir, game3dTemplateDir } = this.opts;
    const stale = () => run !== this.run;
    this.log = [];

    const node = this.opts.nodeVersion ?? process.versions.node;
    if (!nodeRunsVite(node)) return this.fail('node', `Node ${node}. The dev server needs Node 20.19 or later, or 22.12 or later.`);

    const pkg = readJson(path.join(projectDir, 'package.json'));
    if (!pkg) return this.fail('not_vite', 'There is no package.json in the project folder.');
    if (!dependsOn(pkg, 'vite')) return this.fail('not_vite', 'The package.json in the project folder does not use Vite.');

    const lock = hashOf(path.join(projectDir, 'package-lock.json'));
    // The template's packages, or the template's with a 3D scene's or a game's.
    const ours =
      lock !== null &&
      [templateDir, ...(sceneTemplateDir ? [sceneTemplateDir] : []), ...(gameTemplateDir ? [gameTemplateDir] : []), ...(game3dTemplateDir ? [game3dTemplateDir] : [])].some(
        (dir) => lock === hashOf(path.join(dir, 'package-lock.json')) && sameDependencies(pkg, readJson(path.join(dir, 'package.json'))),
      );
    const marker = path.join(projectDir, META, 'preview.json');
    const installed = fs.existsSync(path.join(projectDir, 'node_modules', 'vite', 'package.json'));
    // The template's packages are known and pinned, so the server installs them itself, and again
    // if an install was cut short. Anything else was chosen by the user and is theirs to install.
    if (ours ? !installed || readJson(marker)?.lock !== lock : !installed) {
      if (!ours) {
        return this.fail('deps', 'The packages are not installed, and they differ from the template, so they were not installed automatically. Run "npm install" in the project folder.');
      }
      this.set('installing', null);
      const result = await this.install();
      if (stale()) return;
      if (!result.ok) return this.fail('install', result.detail);
      fs.mkdirSync(path.dirname(marker), { recursive: true });
      fs.writeFileSync(marker, JSON.stringify({ lock }));
    }

    // One more try on another port if the one picked was taken in the meantime.
    for (let attempt = 0; attempt < 2; attempt++) {
      this.set('starting', null);
      const port = await this.reserve();
      const workspace = await this.opts.workspace();
      if (stale()) return;
      const result = await this.launch(run, port, workspace);
      if (stale() || result.ok) return;
      if (result.kind === 'port' && !this.fixedPort && attempt === 0) {
        this.port = null;
        this.reserving = null;
        continue;
      }
      return this.fail(result.kind, result.detail);
    }
  }

  private install(): Promise<{ ok: true } | { ok: false; detail: string }> {
    const windows = process.platform === 'win32';
    const { command, args } = this.opts.install ?? {
      command: windows ? 'npm.cmd' : 'npm',
      // The pinned packages need no install scripts, so none are run.
      args: ['ci', '--ignore-scripts', '--no-audit', '--no-fund'],
    };
    return new Promise((resolve) => {
      let child: ChildProcess;
      try {
        child = spawn(command, args, {
          cwd: this.opts.projectDir,
          // A .cmd file only runs through the shell on Windows.
          shell: windows && !this.opts.install,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, npm_config_update_notifier: 'false', npm_config_progress: 'false' },
        });
      } catch (err) {
        resolve({ ok: false, detail: `Could not run npm: ${message(err)}` });
        return;
      }
      this.child = child;
      this.collect(child);
      let done = false;
      const end = (result: { ok: true } | { ok: false; detail: string }): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (this.child === child) this.child = null;
        resolve(result);
      };
      const timer = setTimeout(() => {
        child.kill();
        end({ ok: false, detail: 'Installing the packages took too long and was stopped.' });
      }, this.opts.installTimeoutMs ?? 10 * 60_000);
      child.once('error', (err) =>
        end({ ok: false, detail: (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'npm was not found. It comes with Node.js.' : `Could not run npm: ${err.message}` }),
      );
      child.once('exit', (code) => end(code === 0 ? { ok: true } : { ok: false, detail: `npm ended with code ${code ?? 'none'}.` }));
    });
  }

  private launch(run: number, port: number, workspace: string): Promise<{ ok: true } | { ok: false; kind: PreviewErrorKind; detail: string }> {
    return new Promise((resolve) => {
      this.api = null;
      const child = spawn(process.execPath, [this.opts.runner, this.opts.projectDir, String(port), workspace], {
        cwd: this.opts.projectDir,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
      });
      this.child = child;
      child.stdin?.on('error', () => {});
      let up = false;
      let told: { code: string | null; message: string } | null = null;
      let settled = false;
      const settle = (result: { ok: true } | { ok: false; kind: PreviewErrorKind; detail: string }): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };
      const timer = setTimeout(() => {
        child.kill();
        settle({ ok: false, kind: 'start', detail: 'The dev server did not come up in time.' });
      }, this.opts.startTimeoutMs ?? 60_000);

      this.collect(child, (line) => {
        // The runner's own word is one JSON line; everything else is the dev server talking.
        if (!line.startsWith('{')) return false;
        try {
          const word = JSON.parse(line) as {
            ready?: boolean;
            error?: { code: string | null; message: string };
            build?: BuildWord;
            api?: { status?: ApiStatus; reset?: boolean; error?: ApiError & { log?: string[] } };
            apiError?: ApiError & { method: string | null; path: string | null };
            request?: RequestEntry;
          };
          if (word.build && typeof word.build.file === 'string') {
            if (run === this.run) this.opts.onBuild?.(word.build);
            return true;
          }
          if (word.api || word.apiError || word.request) {
            if (run === this.run) this.heardApi(word);
            return true;
          }
          if (word.ready) {
            up = true;
            if (run === this.run) this.set('ready', null);
            settle({ ok: true });
            return true;
          }
          if (word.error) {
            told = word.error;
            return true;
          }
        } catch {
          /* not ours */
        }
        return false;
      });
      child.once('error', (err) => settle({ ok: false, kind: 'start', detail: `Could not run the dev server: ${err.message}` }));
      child.once('exit', (code) => {
        if (this.child === child) this.child = null;
        if (!up) {
          const said = told as { code: string | null; message: string } | null;
          settle(
            said?.code === 'EADDRINUSE'
              ? { ok: false, kind: 'port', detail: `Port ${port} is used by another program.` }
              : { ok: false, kind: 'start', detail: said?.message ?? `The dev server ended with code ${code ?? 'none'} before it came up.` },
          );
          return;
        }
        // It was up. Ending now is a crash unless we stopped it ourselves.
        if (run === this.run && this.status === 'ready') this.fail('crash', `The dev server ended (code ${code ?? 'none'}).`);
      });
    });
  }

  private heardApi(word: { api?: { status?: ApiStatus; error?: ApiError & { log?: string[] } }; apiError?: ApiError & { method: string | null; path: string | null }; request?: RequestEntry }): void {
    const status = word.api?.status;
    if (status === 'off' || status === 'starting' || status === 'up' || status === 'down') {
      const error = status === 'down' && word.api?.error ? cleanError(word.api.error, true) : null;
      if (status !== this.api?.status || error) this.api = { status, since: new Date(this.now()).toISOString(), error };
      this.opts.onApi?.({ kind: 'status', status, error: error ? { message: error.message, file: error.file, line: error.line } : null });
      this.emit('change');
    }
    if (word.apiError && typeof word.apiError.message === 'string') {
      const e = cleanError(word.apiError, false);
      this.opts.onApi?.({ kind: 'error', error: { ...e, method: str(word.apiError.method), path: str(word.apiError.path) } });
    }
    const r = word.request;
    if (r && typeof r.path === 'string' && typeof r.method === 'string') {
      const entry: RequestEntry = {
        id: `q${++this.requestSeq}`,
        at: typeof r.at === 'string' ? r.at : new Date(this.now()).toISOString(),
        method: r.method.toUpperCase().slice(0, 10),
        path: r.path.slice(0, 300),
        status: Number.isInteger(r.status) ? r.status : 0,
        ms: Number.isFinite(r.ms) ? Math.max(0, Math.round(r.ms)) : 0,
        sent: typeof r.sent === 'string' ? r.sent.slice(0, 2100) : '',
        got: typeof r.got === 'string' ? r.got.slice(0, 2100) : '',
        ...(r.error && typeof r.error.message === 'string' ? { error: cleanError(r.error, false) } : {}),
        ...(r.missing === true ? { missing: true } : {}),
      };
      this.requests.push(entry);
      if (this.requests.length > REQUESTS_KEPT) this.requests.splice(0, this.requests.length - REQUESTS_KEPT);
      this.opts.onApi?.({ kind: 'request', request: { ...entry } });
      // An app that asks every second must not send the whole state to the workspace every second.
      this.changeTimer ??= setTimeout(() => {
        this.changeTimer = null;
        this.emit('change');
      }, 250);
    }
  }

  /** Keep the last lines a child printed, for showing next to a failure. */
  private collect(child: ChildProcess, own?: (line: string) => boolean): void {
    for (const stream of [child.stdout, child.stderr]) {
      if (!stream) continue;
      let rest = '';
      stream.setEncoding('utf8');
      stream.on('data', (chunk: string) => {
        const lines = (rest + chunk).split(/\r?\n/);
        rest = lines.pop() ?? '';
        for (const raw of lines) {
          // eslint-disable-next-line no-control-regex
          const line = raw.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').trimEnd();
          if (!line.trim() || own?.(line)) continue;
          this.log.push(line.slice(0, 300));
          if (this.log.length > LOG_LINES) this.log.shift();
        }
      });
    }
  }

  private set(status: PreviewStatus, error: PreviewSnapshot['error']): void {
    if (status !== this.status) this.since = this.now();
    this.status = status;
    this.error = error;
    this.emit('change');
  }

  private fail(kind: PreviewErrorKind, detail: string): void {
    this.set('failed', { kind, detail, log: [...this.log] });
  }
}

/** Copy every file of a folder that is not there yet. Returns the files added, relative to the project. */
function copyTree(from: string, projectDir: string): string[] {
  const copied: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(path.join(from, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(rel);
        continue;
      }
      // Kept under a plain name in the plugin so it does not act on the plugin's own files.
      const target = path.join(projectDir, rel === 'gitignore' ? '.gitignore' : rel);
      if (fs.existsSync(target)) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(from, rel), target);
      copied.push(path.relative(projectDir, target).split(path.sep).join('/'));
    }
  };
  walk('');
  return copied.sort();
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v.slice(0, 300) : null);
function cleanError(e: ApiError & { log?: unknown }, withLog: true): ApiError & { log?: string[] };
function cleanError(e: ApiError, withLog: false): ApiError;
function cleanError(e: ApiError & { log?: unknown }, withLog: boolean): ApiError & { log?: string[] } {
  const out: ApiError & { log?: string[] } = {
    message: String(e.message ?? '').slice(0, 300),
    file: str(e.file),
    line: Number.isInteger(e.line) && (e.line as number) > 0 ? (e.line as number) : null,
  };
  if (withLog && Array.isArray(e.log)) out.log = e.log.filter((l): l is string => typeof l === 'string').slice(-12).map((l) => l.slice(0, 300));
  return out;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      probe.close(() => (port ? resolve(port) : reject(new Error('Could not find a free port.'))));
    });
  });
}

/** Vite 8 runs on Node 20.19+ and 22.12+. */
export function nodeRunsVite(version: string): boolean {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  if (major === 20) return minor >= 19;
  if (major === 22) return minor >= 12;
  return major > 22;
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function hashOf(file: string): string | null {
  try {
    return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return null;
  }
}

const deps = (pkg: Record<string, unknown> | null, key: string): Record<string, string> =>
  pkg && pkg[key] !== null && typeof pkg[key] === 'object' ? (pkg[key] as Record<string, string>) : {};
const dependsOn = (pkg: Record<string, unknown>, name: string): boolean => name in deps(pkg, 'dependencies') || name in deps(pkg, 'devDependencies');
function sameDependencies(a: Record<string, unknown> | null, b: Record<string, unknown> | null): boolean {
  const flat = (pkg: Record<string, unknown> | null): string =>
    JSON.stringify(['dependencies', 'devDependencies'].map((key) => Object.entries(deps(pkg, key)).sort(([x], [y]) => x.localeCompare(y))));
  return a !== null && b !== null && flat(a) === flat(b);
}

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));
