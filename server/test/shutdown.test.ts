import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// MX_BUNDLE points the same test at the bundle of an unpacked package, to try what npm would ship.
const bundle = process.env.MX_BUNDLE ?? path.resolve(import.meta.dirname, '../dist/index.mjs');

describe('when Claude Code goes away', () => {
  it('ends with it, also without a signal: the pipe closing is enough', async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-end-')));
    const child = spawn(process.execPath, [bundle], {
      cwd: dir,
      env: { ...process.env, MATRYOSHKA_PROJECT_DIR: dir, MATRYOSHKA_PLANNING: 'quick', MATRYOSHKA_NO_OPEN: '1', MATRYOSHKA_PREVIEW: 'off', MATRYOSHKA_PORT: '0' },
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    try {
      let said = '';
      child.stderr.on('data', (chunk: Buffer) => (said += chunk.toString()));
      await expect.poll(() => said, { timeout: 10_000 }).toContain('ready');
      const ended = new Promise<number | null>((resolve) => child.once('exit', (code) => resolve(code)));
      // What a crash of the client looks like from here: no message, no signal, its end of the pipe closed.
      child.stdin.end();
      expect(await Promise.race([ended, new Promise((resolve) => setTimeout(() => resolve('still running'), 8000))])).toBe(0);
    } finally {
      child.kill('SIGKILL');
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
