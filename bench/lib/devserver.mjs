import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

/**
 * Put the project template in `dir` and install it, as Matryoshka's preview does for its own
 * runs (server/src/preview.ts): the same files and the same locked packages.
 */
export function prepareTemplate(templateDir, dir, logFile) {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(templateDir)) {
    if (name === 'node_modules') continue;
    fs.cpSync(path.join(templateDir, name), path.join(dir, name === 'gitignore' ? '.gitignore' : name), { recursive: true });
  }
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const r = spawnSync(npm, ['ci', '--no-audit', '--no-fund'], { cwd: dir, encoding: 'utf8', shell: process.platform === 'win32' });
  fs.appendFileSync(logFile, `[npm ci] exit ${r.status}\n${r.stdout ?? ''}${r.stderr ?? ''}\n`);
  if (r.status !== 0) throw new Error(`npm ci failed in ${dir} (see ${logFile})`);
}

/** The project's own Vite, plain (no Matryoshka marks), on a free port. */
export async function startVite(dir, logFile) {
  const vite = path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(vite)) throw new Error(`Vite is not installed in ${dir}`);
  const port = await freePort();
  const child = spawn(process.execPath, [vite, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = fs.createWriteStream(logFile, { flags: 'a' });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  const origin = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 120 && !up; i++) {
    try {
      up = (await fetch(origin)).ok;
    } catch {
      /* not up yet */
    }
    if (child.exitCode !== null) throw new Error(`Vite exited (see ${logFile})`);
    if (!up) await sleep(500);
  }
  if (!up) {
    child.kill('SIGKILL');
    throw new Error(`Vite did not answer within a minute (see ${logFile})`);
  }
  return {
    origin,
    stop: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.once('exit', () => resolve());
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 3000).unref();
      }),
  };
}
