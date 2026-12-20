import { spawn } from 'node:child_process';
import fs from 'node:fs';

/**
 * Run Claude Code without a screen (`claude -p … --output-format stream-json --verbose`) and
 * keep every line it prints in `logFile`. Resolves when it exits, with what its last
 * `result` line reported: the session id (for --resume), the cost Claude Code computed, and
 * whether it ended in an error.
 */
export function runClaude({ bin = 'claude', args, cwd, env = {}, logFile, timeoutMs = 60 * 60_000, onLine, onSpawn }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const log = fs.createWriteStream(logFile, { flags: 'a' });
    const child = spawn(bin, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    onSpawn?.(child);
    let sessionId = null;
    let result = null;
    let buffer = '';
    const take = (line) => {
      if (!line.trim()) return;
      log.write(`${line}\n`);
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        return;
      }
      if (event.session_id) sessionId = event.session_id;
      if (event.type === 'result') result = event;
      onLine?.(event);
    };
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) {
        take(buffer.slice(0, i));
        buffer = buffer.slice(i + 1);
      }
    });
    child.stderr.on('data', (chunk) => log.write(`[stderr] ${chunk}`));
    const timer = setTimeout(() => {
      log.write('[bench] timed out, stopping\n');
      child.kill('SIGTERM');
    }, timeoutMs);
    const finish = (code) => {
      clearTimeout(timer);
      take(buffer);
      log.end();
      resolve({
        code,
        sessionId: result?.session_id ?? sessionId,
        costUsd: typeof result?.total_cost_usd === 'number' ? result.total_cost_usd : null,
        turns: result?.num_turns ?? null,
        isError: result ? Boolean(result.is_error) : true,
        ms: Date.now() - started,
      });
    };
    child.on('error', (err) => {
      log.write(`[bench] could not start ${bin}: ${err.message}\n`);
      finish(-1);
    });
    child.on('exit', (code) => finish(code));
  });
}

/** Start it without waiting, for a run that has to watch it while it goes (and stop it if it does not end). */
export function startClaude(opts) {
  let exited = false;
  let child = null;
  const done = runClaude({ ...opts, onSpawn: (c) => (child = c) }).then((r) => {
    exited = true;
    return r;
  });
  return {
    done,
    exited: () => exited,
    stop: () => {
      if (!exited) child?.kill('SIGTERM');
      return done;
    },
  };
}
