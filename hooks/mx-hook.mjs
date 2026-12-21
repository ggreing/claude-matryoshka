#!/usr/bin/env node
// The one hook script of the Matryoshka plugin. Claude Code runs it for:
//
//   PreToolUse   on file-writing tools: keep writes inside the project (guard-write.mjs),
//                refuse an edit to a file another agent is editing, and tell the server
//                who is about to edit what.
//   PreToolUse   on the `join` tool: tie the subagent's id to its agent number.
//   PreToolUse   on Bash: send the Worker to the file tools while it runs the build (a shell
//                command waits for the user's permission in a terminal nobody watches).
//   PostToolUse  on file-writing tools: tell the server the edit is done, and slip a memo
//                the user left about that file into the agent's context.
//   SubagentStop keep an agent going while it holds unfinished work or more is waiting.
//   Stop         ask the Worker once to keep waiting while the project is running.
//   UserPromptSubmit  tell the server the main conversation is at work again, and whether
//                it is answering the user's own words.
//
// The Stop hook also runs mx-wake.mjs in the background: it wakes the Worker when a memo
// arrives after its turn has ended.
//
// It talks to the Matryoshka server of this session over 127.0.0.1, using the address in
// `<project>/.matryoshka/server.json`. If there is no server, or it does not answer within
// a second, the hook stays out of the way: a broken hook must not block the user's work.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from './guard-write.mjs';

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const TIMEOUT_MS = 1000;
/** How much of the text being replaced is sent along, so the server can find the line. */
const FIND_CHARS = 200;

/**
 * Where in the file this edit begins: the start of the text it looks for (`before` the edit)
 * or of the text it put there (after), and how far into that text the change itself starts.
 * A file written whole has no such place. This goes to the server on this computer only, to
 * be turned into a line number for the pointer in the workspace.
 */
export function editAt(toolInput, before) {
  const first = Array.isArray(toolInput?.edits) ? toolInput.edits[0] : toolInput;
  const from = first?.old_string;
  const to = first?.new_string;
  if (typeof from !== 'string' || typeof to !== 'string') return undefined;
  let same = 0;
  const most = Math.min(from.length, to.length);
  while (same < most && from.charCodeAt(same) === to.charCodeAt(same)) same++;
  const find = (before ? from : to).slice(0, FIND_CHARS);
  return find ? { find, offset: same } : undefined;
}

/**
 * Whether a prompt is words the user typed. Not the command that starts Matryoshka, and not
 * what Claude Code puts in by itself: a background agent's end comes in as a prompt that
 * begins with <task-notification>.
 */
export function ownWords(prompt) {
  const text = String(prompt ?? '');
  return !/^\s*\/matryoshka:/.test(text) && !/^\s*<(task-notification|system-reminder|local-command-[a-z]+|command-[a-z]+)>/.test(text);
}

/** Ask the server. Returns {} when it cannot be reached. */
export async function ask(projectDir, body, fetchImpl = fetch) {
  let pointer;
  try {
    pointer = JSON.parse(fs.readFileSync(path.join(projectDir, '.matryoshka', 'server.json'), 'utf8'));
  } catch {
    return {};
  }
  if (!Number.isInteger(pointer.port) || typeof pointer.token !== 'string') return {};
  try {
    const res = await fetchImpl(`http://127.0.0.1:${pointer.port}/api/hook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-mx-token': pointer.token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return {};
    const reply = await res.json();
    return reply && typeof reply === 'object' ? reply : {};
  } catch {
    return {};
  }
}

/** Turn one hook input into the JSON Claude Code expects on stdout, or null for "no opinion". */
export async function handle(input, env = process.env, fetchImpl = fetch) {
  const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
  const projectDir = env.CLAUDE_PROJECT_DIR || cwd;
  const agentId = typeof input.agent_id === 'string' ? input.agent_id : null;
  const tool = typeof input.tool_name === 'string' ? input.tool_name : '';
  const rawFile = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  const file = typeof rawFile === 'string' && rawFile ? path.resolve(cwd, rawFile) : null;
  const send = (body) => ask(projectDir, { agent_id: agentId, ...body }, fetchImpl);
  const deny = (reason) => ({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
  });

  switch (input.hook_event_name) {
    case 'PreToolUse': {
      if (tool.endsWith('__join')) {
        const n = Number(input.tool_input?.agent);
        if (agentId && Number.isInteger(n)) await send({ event: 'join', agent: n });
        return null;
      }
      if (tool === 'Bash') {
        // A builder has no shell; with permissions bypassed the shell asks nobody, so it waits for nobody.
        if (agentId || input.permission_mode === 'bypassPermissions') return null;
        const reply = await send({ event: 'pre_bash' });
        return typeof reply.deny === 'string' ? deny(reply.deny) : null;
      }
      if (tool === 'Agent' || tool === 'Task') {
        // The Worker starting a builder: the server learns the request to start it was not let go by.
        const kind = String(input.tool_input?.subagent_type ?? '');
        if (agentId || !/builder/.test(kind)) return null;
        const m = /agent\s+(\d+)/i.exec(String(input.tool_input?.prompt ?? ''));
        await send({ event: 'starting', agent: m ? Number(m[1]) : null });
        return null;
      }
      if (!WRITE_TOOLS.has(tool)) return null;
      // The folder guard needs no server: it holds even when the server is down.
      const outside = check(input, env);
      if (outside) return deny(outside);
      if (!file) return null;
      const reply = await send({ event: 'pre_edit', file, at: editAt(input.tool_input, true) });
      return typeof reply.deny === 'string' ? deny(reply.deny) : null;
    }
    case 'PostToolUse': {
      if (!WRITE_TOOLS.has(tool) || !file) return null;
      const reply = await send({ event: 'post_edit', file, at: editAt(input.tool_input, false) });
      return typeof reply.context === 'string'
        ? { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: reply.context.slice(0, 9000) } }
        : null;
    }
    case 'SubagentStop': {
      if (!agentId) return null;
      const reply = await send({ event: 'subagent_stop' });
      return typeof reply.block === 'string' ? { decision: 'block', reason: reply.block } : null;
    }
    case 'UserPromptSubmit': {
      if (!agentId) await send({ event: 'prompt', own: ownWords(input.prompt) });
      return null;
    }
    case 'Stop': {
      // A Stop inside a subagent is not the Worker's.
      if (agentId) return null;
      const reply = await send({ event: 'stop', stop_hook_active: input.stop_hook_active === true });
      return typeof reply.block === 'string' ? { decision: 'block', reason: reply.block } : null;
    }
    default:
      return null;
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
    try {
      const output = await handle(JSON.parse(raw));
      if (output) process.stdout.write(JSON.stringify(output));
    } catch (err) {
      console.error(`[matryoshka] hook skipped: ${err.message}`);
    }
  });
}
