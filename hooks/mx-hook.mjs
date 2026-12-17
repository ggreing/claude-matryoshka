#!/usr/bin/env node
// The one hook script of the Matryoshka plugin. Claude Code runs it for:
//
//   PreToolUse   on file-writing tools: keep writes inside the project (guard-write.mjs),
//                refuse an edit to a file another agent is editing, and tell the server
//                who is about to edit what.
//   PreToolUse   on the `join` tool: tie the subagent's id to its agent number.
//   PostToolUse  on file-writing tools: tell the server the edit is done, and slip a memo
//                the user left about that file into the agent's context.
//   SubagentStop keep an agent going while it holds unfinished work or more is waiting.
//   Stop         ask the Worker once to keep waiting while the project is running.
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
      if (!WRITE_TOOLS.has(tool)) return null;
      // The folder guard needs no server: it holds even when the server is down.
      const outside = check(input, env);
      if (outside) return deny(outside);
      if (!file) return null;
      const reply = await send({ event: 'pre_edit', file });
      return typeof reply.deny === 'string' ? deny(reply.deny) : null;
    }
    case 'PostToolUse': {
      if (!WRITE_TOOLS.has(tool) || !file) return null;
      const reply = await send({ event: 'post_edit', file });
      return typeof reply.context === 'string'
        ? { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: reply.context.slice(0, 9000) } }
        : null;
    }
    case 'SubagentStop': {
      if (!agentId) return null;
      const reply = await send({ event: 'subagent_stop' });
      return typeof reply.block === 'string' ? { decision: 'block', reason: reply.block } : null;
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
