#!/usr/bin/env node
// The waker. Claude Code runs it in the background each time the main conversation's turn
// ends (a Stop hook with `asyncRewake`). It holds on to the Matryoshka server of this session
// until there is work for the Worker again (the user left a memo, agents are to be started,
// a stage is done) and then exits with code 2: Claude Code wakes the idle conversation and
// shows it what this script wrote to stderr. So a memo left long after everything was built
// is still acted on at once, and the Worker need not keep asking for work to hear it.
//
// It stops quietly (exit 0) when there is nothing more to watch for: the user pressed finish,
// there is no project or no server, or a newer waker took over.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const WAKE_MESSAGE =
  'Matryoshka: the user just left a memo in the workspace, or work is waiting for you. ' +
  'Call the wait_for_work tool now, act on its result, and keep calling it until it returns "finished" or "rest". ' +
  'Do not write a summary first.';

/** How long one call may take before it is given up: the server holds it 25 seconds. */
const CALL_MS = 40_000;
/** How long the server may be away (restarting, or this session ending) before the waker gives up. */
const AWAY_MS = 60_000;

function pointerOf(projectDir) {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(projectDir, '.matryoshka', 'server.json'), 'utf8'));
    return Number.isInteger(p.port) && typeof p.token === 'string' ? p : null;
  } catch {
    return null;
  }
}

/**
 * Watch until the Worker is to be woken ("wake") or there is nothing to watch for ("stop").
 * The address is read again before each call: a restarted server has a new one.
 */
export async function watch(projectDir, { fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, id = randomBytes(12).toString('hex') } = {}) {
  let first = true;
  let awaySince = null;
  for (;;) {
    const pointer = pointerOf(projectDir);
    let answer = null;
    if (pointer) {
      try {
        const res = await fetchImpl(`http://127.0.0.1:${pointer.port}/api/wake`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-mx-token': pointer.token },
          body: JSON.stringify({ id, first }),
          signal: AbortSignal.timeout(CALL_MS),
        });
        if (res.ok) answer = (await res.json())?.do ?? null;
      } catch {
        answer = null;
      }
    }
    if (answer === 'wake' || answer === 'stop') return answer;
    if (answer === 'wait') {
      first = false;
      awaySince = null;
      continue;
    }
    // No server, or it did not answer: wait a moment and try again, for a while.
    awaySince ??= now();
    if (now() - awaySince >= AWAY_MS) return 'stop';
    await sleep(2_000);
  }
}

function isMain() {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => (raw += chunk));
  process.stdin.on('end', async () => {
    let input = {};
    try {
      input = JSON.parse(raw);
    } catch {
      process.exit(0);
    }
    // A Stop inside a subagent is not the Worker's.
    if (typeof input.agent_id === 'string' && input.agent_id) process.exit(0);
    const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
    const projectDir = process.env.CLAUDE_PROJECT_DIR || cwd;
    // Nothing to watch in a folder that has never had a Matryoshka server.
    if (!fs.existsSync(path.join(projectDir, '.matryoshka'))) process.exit(0);
    const answer = await watch(projectDir);
    if (answer === 'wake') {
      process.stderr.write(WAKE_MESSAGE);
      process.exit(2);
    }
    process.exit(0);
  });
}
