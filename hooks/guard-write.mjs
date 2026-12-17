#!/usr/bin/env node
// PreToolUse hook: while a Matryoshka project is in progress in the current folder, keep
// file writes inside that folder, and keep the model from editing Matryoshka's own state
// (which would let it bypass the proxy's blind judgment).
//
// It does nothing in folders that are not Matryoshka projects, and nothing once the
// user has pressed finish. It covers the file-writing tools only, not shell commands.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Resolve symlinks on the part of the path that exists, so a link cannot point outside. */
export function realResolve(target, depth = 0) {
  let existing = path.resolve(target);
  const rest = [];
  // lstat, not exists: a dangling symlink "does not exist" but still redirects a write.
  while (!lstat(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    rest.unshift(path.basename(existing));
    existing = parent;
  }
  let real;
  try {
    real = fs.realpathSync(existing);
  } catch (err) {
    if (depth > 20 || !lstat(existing)?.isSymbolicLink()) throw err;
    real = realResolve(path.resolve(path.dirname(existing), fs.readlinkSync(existing)), depth + 1);
  }
  return path.join(real, ...rest);
}

function lstat(file) {
  try {
    return fs.lstatSync(file);
  } catch {
    return null;
  }
}

/** Is `target` the folder `root` or something inside it? */
function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

/** Returns a reason to deny the write, or null to stay out of the way. */
export function check(input, env = process.env, home = os.homedir()) {
  const cwd = input.cwd ?? process.cwd();
  const projectDir = env.CLAUDE_PROJECT_DIR || cwd;
  const stateFile = path.join(projectDir, '.matryoshka', 'state.json');
  if (!fs.existsSync(stateFile)) return null;
  try {
    // Agents keep applying memos after the last stage, so the guard holds until the user presses finish.
    if (JSON.parse(fs.readFileSync(stateFile, 'utf8')).finished === true) return null;
  } catch {
    // Unreadable state: keep guarding.
  }

  const file = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  if (typeof file !== 'string' || file === '') return null;

  const root = realResolve(projectDir);
  const target = realResolve(path.resolve(cwd, file));
  if (!isInside(root, target)) {
    // Claude Code's own data (memory, plans) is not the user's work: leave it alone.
    if (isInside(realResolve(path.join(home, '.claude')), target)) return null;
    return `Matryoshka keeps writes inside the project folder (${root}). "${file}" is outside it.`;
  }
  // Case-insensitive: on macOS and Windows ".Matryoshka" is the same folder.
  const first = path.relative(root, target).split(path.sep)[0] ?? '';
  if (first.toLowerCase() === '.matryoshka') {
    return 'Do not edit .matryoshka/ directly. Use the Matryoshka tools (save_plan, add_pieces, report, ...) instead.';
  }
  return null;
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
  process.stdin.on('end', () => {
    let reason = null;
    try {
      reason = check(JSON.parse(raw));
    } catch (err) {
      // A broken hook must not block the user's work.
      console.error(`[matryoshka] guard-write skipped: ${err.message}`);
    }
    if (reason) {
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
        }),
      );
    }
  });
}
