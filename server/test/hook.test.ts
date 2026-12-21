import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module without types
import { editAt, handle, ownWords } from '../../hooks/mx-hook.mjs';
// @ts-expect-error plain JS module without types
import { watch, WAKE_MESSAGE } from '../../hooks/mx-wake.mjs';
import { startHttp, type HttpHandle } from '../src/http.js';
import { Project } from '../src/store.js';

/**
 * The hook script against a real server: what Claude Code sends on stdin, and what the
 * script answers on stdout.
 */
const script = path.resolve(import.meta.dirname, '../../hooks/mx-hook.mjs');
let dir: string;
let project: Project;
let server: HttpHandle;

const hook = (input: Record<string, unknown>) => handle({ cwd: dir, ...input }, {}) as Promise<Record<string, any> | null>;
const edit = (event: 'PreToolUse' | 'PostToolUse', agent: string | null, file: string) =>
  hook({ hook_event_name: event, tool_name: 'Edit', tool_input: { file_path: file }, ...(agent ? { agent_id: agent, agent_type: 'matryoshka:builder' } : {}) });
const join = (agent: string, n: number) =>
  hook({ hook_event_name: 'PreToolUse', tool_name: 'mcp__plugin_matryoshka_mx__join', tool_input: { agent: n }, agent_id: agent });

beforeEach(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-hook-')));
  project = new Project(dir);
  project.init('빵집 사이트');
  project.setSettings({ agents: 2 });
  project.setStage('design');
  project.addPieces('design', '홈', [
    { name: '머리글', file: 'src/Header.tsx', brief: '' },
    { name: '바닥글', file: 'src/Footer.tsx', brief: '' },
  ]);
  server = await startHttp(project, { uiDir: path.resolve(import.meta.dirname, '../ui') });
});
afterEach(async () => {
  await server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('mx-hook', () => {
  it('finds the server through .matryoshka/server.json, readable by the user only', () => {
    const file = path.join(dir, '.matryoshka', 'server.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ port: server.port, token: server.token, pid: process.pid });
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o077).toBe(0);
  });

  it('ties a subagent id to its agent number when it joins', async () => {
    expect(await join('abc', 1)).toBeNull();
    project.join(1);
    expect(project.snapshot().agents[0]).toMatchObject({ n: 1, agentId: 'abc', live: true });
  });

  it('tells the server when the Worker starts a builder, and never stands in its way', async () => {
    expect(project.workerWork()).toMatchObject({ status: 'spawn', agents: [1, 2] });
    const start = (input: Record<string, unknown>, agent?: string) =>
      hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: input, ...(agent ? { agent_id: agent } : {}) });
    expect(await start({ subagent_type: 'matryoshka:builder', prompt: 'You are agent 1.', run_in_background: true })).toBeNull();
    // Another kind of subagent, or a subagent's own call, is not the Worker starting a builder.
    expect(await start({ subagent_type: 'general-purpose', prompt: 'You are agent 2.' })).toBeNull();
    expect(await start({ subagent_type: 'matryoshka:builder', prompt: 'You are agent 2.' }, 'sub-1')).toBeNull();
    // Agent 1 was started and has its time; agent 2 was not, and is asked for again within seconds.
    const sooner = project.spawnWaitMs();
    expect(sooner).not.toBeNull();
    expect(sooner!).toBeLessThanOrEqual(4000);
  });

  it('reports edits and refuses an edit to another agent’s file', async () => {
    await join('a1', 1);
    await join('a2', 2);
    project.nextTask(1);
    project.nextTask(2);
    expect(await edit('PreToolUse', 'a1', 'src/Header.tsx')).toBeNull();
    expect(project.snapshot().agents[0]).toMatchObject({ file: 'src/Header.tsx', editing: true });
    const denied = await edit('PreToolUse', 'a1', path.join(dir, 'src/Footer.tsx'));
    expect(denied!.hookSpecificOutput).toMatchObject({ hookEventName: 'PreToolUse', permissionDecision: 'deny' });
    expect(denied!.hookSpecificOutput.permissionDecisionReason).toMatch(/Agent 2 is editing/);
    expect(await edit('PostToolUse', 'a1', 'src/Header.tsx')).toBeNull();
    expect(project.snapshot().pieces[0]).toMatchObject({ edits: 1 });
  });

  it('says where in the file an edit begins, so the pointer can go there', async () => {
    // How far into the text the change itself starts, and the start of the text to look for.
    expect(editAt({ old_string: 'a\nb\nc', new_string: 'a\nB\nc' }, true)).toEqual({ find: 'a\nb\nc', offset: 2 });
    expect(editAt({ old_string: 'a\nb\nc', new_string: 'a\nB\nc' }, false)).toEqual({ find: 'a\nB\nc', offset: 2 });
    expect(editAt({ edits: [{ old_string: 'x', new_string: 'xy' }, { old_string: 'q', new_string: 'r' }] }, true)).toEqual({ find: 'x', offset: 1 });
    expect(editAt({ old_string: 'x'.repeat(500), new_string: '' }, true).find).toHaveLength(200);
    // A deletion leaves nothing to find afterwards, and a file written whole has no place.
    expect(editAt({ old_string: 'x', new_string: '' }, false)).toBeUndefined();
    expect(editAt({ file_path: 'a.tsx', content: 'whole file' }, true)).toBeUndefined();

    await join('a1', 1);
    project.nextTask(1);
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/Header.tsx'), 'export function Header() {\n  return (\n    <header>\n      <b>빵집</b>\n    </header>\n  );\n}\n');
    const input = { file_path: 'src/Header.tsx', old_string: '    <header>\n      <b>빵집</b>', new_string: '    <header>\n      <b>온기 빵집</b>' };
    await hook({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: input, agent_id: 'a1' });
    expect(project.snapshot().agents[0]).toMatchObject({ file: 'src/Header.tsx', line: 4, editing: true });
    fs.writeFileSync(path.join(dir, 'src/Header.tsx'), 'export function Header() {\n  return (\n    <header>\n      <b>온기 빵집</b>\n    </header>\n  );\n}\n');
    await hook({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: input, agent_id: 'a1' });
    expect(project.snapshot().agents[0]).toMatchObject({ line: 4, editing: false });
    // The Worker's own edits are followed too, for its pointer.
    await hook({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: 'src/tokens.css', content: ':root{}' } });
    expect(project.snapshot().workerEdit).toMatchObject({ file: 'src/tokens.css', line: null, editing: true });
  });

  it('keeps writes inside the project even when the server is gone', async () => {
    await server.close();
    const denied = await edit('PreToolUse', 'a1', '/etc/hosts');
    expect(denied!.hookSpecificOutput.permissionDecisionReason).toMatch(/outside/);
    expect((await edit('PreToolUse', 'a1', '.matryoshka/state.json'))!.hookSpecificOutput.permissionDecision).toBe('deny');
    // Everything else falls back to "no opinion".
    expect(await edit('PreToolUse', 'a1', 'src/Footer.tsx')).toBeNull();
    expect(await hook({ hook_event_name: 'SubagentStop', agent_id: 'a1' })).toBeNull();
    expect(await hook({ hook_event_name: 'Stop' })).toBeNull();
    server = await startHttp(project, { uiDir: path.resolve(import.meta.dirname, '../ui') });
  });

  it('slips a memo about the file into the context of the agent editing it', async () => {
    await join('a1', 1);
    project.nextTask(1);
    project.addMemo('로고를 더 크게', { piece: 'pc_001' });
    const out = await edit('PostToolUse', 'a1', 'src/Header.tsx');
    expect(out!.hookSpecificOutput.hookEventName).toBe('PostToolUse');
    expect(out!.hookSpecificOutput.additionalContext).toMatch(/task_001: 로고를 더 크게/);
  });

  it('keeps an agent going when it tries to stop with work left, and the Worker waiting', async () => {
    await join('a1', 1);
    project.nextTask(1);
    expect(await hook({ hook_event_name: 'SubagentStop', agent_id: 'a1' })).toMatchObject({ decision: 'block', reason: expect.stringMatching(/finish_piece/) });
    expect(await hook({ hook_event_name: 'SubagentStop', agent_id: 'someone-else' })).toBeNull();
    expect(await hook({ hook_event_name: 'Stop', stop_hook_active: false })).toMatchObject({ decision: 'block', reason: expect.stringMatching(/wait_for_work/) });
    // A second stop with no waiting in between is meant: it is let through.
    expect(await hook({ hook_event_name: 'Stop', stop_hook_active: true })).toBeNull();
    project.workerWork();
    expect(await hook({ hook_event_name: 'Stop', stop_hook_active: true })).toMatchObject({ decision: 'block' });
    // A subagent's own Stop is not the Worker's.
    expect(await hook({ hook_event_name: 'Stop', agent_id: 'a1' })).toBeNull();
  });

  it('sends the Worker to the file tools instead of the shell while the build runs, but not the user', async () => {
    const bash = (agent?: string) => hook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: "cat > src/a.tsx <<'E'\nx\nE" }, ...(agent ? { agent_id: agent } : {}) });
    const prompt = (text: string) => hook({ hook_event_name: 'UserPromptSubmit', prompt: text });
    // This session started the project: the Worker is told why and what to use.
    expect(await prompt('/matryoshka:start "빵집"')).toBeNull();
    const denied = await bash();
    expect(denied!.hookSpecificOutput).toMatchObject({ permissionDecision: 'deny', permissionDecisionReason: expect.stringMatching(/Write and Edit tools.*permission/) });
    // A subagent's shell is not the Worker's (builders have no shell at all).
    expect(await bash('a1')).toBeNull();
    // A background agent's end comes in as a prompt too, and is not the user's.
    expect(await prompt('<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n</task-notification>')).toBeNull();
    expect((await bash())!.hookSpecificOutput.permissionDecision).toBe('deny');
    // Something the user asked in the terminal is theirs, until the Worker goes back to the build.
    expect(await prompt('package.json 좀 보여 줘')).toBeNull();
    expect(await bash()).toBeNull();
    project.workerWork();
    expect((await bash())!.hookSpecificOutput.permissionDecision).toBe('deny');
    // With permissions bypassed the shell asks nobody: nothing to send the Worker away from.
    expect(await hook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, permission_mode: 'bypassPermissions' })).toBeNull();
    // Finished: the shell is the user's again.
    project.finish();
    expect(await bash()).toBeNull();
  });

  it('tells the user\'s words from what Claude Code puts in by itself', () => {
    expect(ownWords('package.json 좀 보여 줘')).toBe(true);
    expect(ownWords('  <div> 태그가 깨져요')).toBe(true);
    expect(ownWords('/matryoshka:start "빵집"')).toBe(false);
    expect(ownWords('<task-notification>\n<task-id>a1</task-id>')).toBe(false);
    expect(ownWords('<local-command-stdout>ok</local-command-stdout>')).toBe(false);
    expect(ownWords(undefined)).toBe(true);
  });

  it('leaves the shell alone in a session that only opened the folder of a project', async () => {
    const fresh = new Project(dir);
    expect(fresh.hookPreBash()).toEqual({});
    fresh.init('');
    expect(fresh.hookPreBash()).toHaveProperty('deny');
  });

  it('ignores tools and events it does not handle', async () => {
    expect(await hook({ hook_event_name: 'PreToolUse', tool_name: 'Grep', tool_input: { pattern: 'x' } })).toBeNull();
    expect(await hook({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: 'x' } })).toBeNull();
    expect(await hook({ hook_event_name: 'SessionStart' })).toBeNull();
  });

  it('rejects hook reports without the token', async () => {
    const res = await fetch(`http://127.0.0.1:${server.port}/api/hook`, { method: 'POST', body: '{"event":"stop"}' });
    expect(res.status).toBe(401);
  });

  it('works as a command: JSON on stdin, JSON on stdout, silence when it has no opinion', async () => {
    // Asynchronous on purpose: the server lives in this process and must be able to answer.
    const run = (stdin: string) =>
      new Promise<{ status: number | null; stdout: string }>((resolve) => {
        const child = spawn(process.execPath, [script], { env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
        let stdout = '';
        child.stdout.on('data', (chunk) => (stdout += chunk));
        child.on('close', (status) => resolve({ status, stdout }));
        child.stdin.end(stdin);
      });
    const stop = await run(JSON.stringify({ cwd: dir, hook_event_name: 'Stop' }));
    expect(stop.status).toBe(0);
    expect(JSON.parse(stop.stdout)).toMatchObject({ decision: 'block' });
    const quiet = await run(JSON.stringify({ cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: 'src/Header.tsx' } }));
    expect(quiet).toEqual({ status: 0, stdout: '' });
    expect(await run('not json')).toEqual({ status: 0, stdout: '' });
  });
});

describe('mx-wake', () => {
  /** A memo the Worker handles itself: one on a request to the app's server. */
  const workerMemo = () => project.addMemo('이 요청이 실패합니다', { request: { method: 'GET', path: '/api/menu', status: 500 } });
  /** What a watch has answered by now, or "watching". */
  const by = async (p: Promise<string>, ms = 300) => Promise.race([p, new Promise<string>((r) => setTimeout(() => r('watching'), ms))]);
  /** The Worker's turn ends: the first Stop is turned back, the second let through. */
  const endTurn = async () => {
    await hook({ hook_event_name: 'Stop' });
    expect(await hook({ hook_event_name: 'Stop', stop_hook_active: true })).toBeNull();
  };

  it('wakes the Worker once its turn has ended and a memo comes, and not before', async () => {
    project.workerWork();
    const waker = watch(dir, { id: 'waker-one-1' });
    // Turned back once: the Worker is still at work, so a memo is its own to pick up.
    await hook({ hook_event_name: 'Stop' });
    workerMemo();
    expect(await by(waker)).toBe('watching');
    project.workerWork();
    await endTurn();
    expect(await by(waker)).toBe('watching');
    workerMemo();
    expect(await by(waker, 3000)).toBe('wake');
    expect(project.workerWork()).toMatchObject({ status: 'tasks' });
  });

  it('does not wake a conversation the user is writing to', async () => {
    project.workerWork();
    await endTurn();
    const waker = watch(dir, { id: 'waker-two-2' });
    expect(await hook({ hook_event_name: 'UserPromptSubmit', prompt: '색을 바꿔 줘' })).toBeNull();
    workerMemo();
    expect(await by(waker)).toBe('watching');
    // The user's turn ends; the memo is still there.
    expect(await hook({ hook_event_name: 'Stop' })).toBeNull();
    expect(await by(waker, 3000)).toBe('wake');
  });

  it('does not wake a session that only opened the folder, until the user leaves a memo', async () => {
    // Work is waiting (pieces to build), but this session never ran the project.
    await endTurn();
    const waker = watch(dir, { id: 'waker-open-5' });
    expect(await by(waker)).toBe('watching');
    workerMemo();
    expect(await by(waker, 3000)).toBe('wake');
  });

  it('leaves the watching to the newest waker, and stops when the user presses finish', async () => {
    project.workerWork();
    const older = watch(dir, { id: 'waker-old-01' });
    await new Promise((r) => setTimeout(r, 100));
    const newer = watch(dir, { id: 'waker-new-02' });
    expect(await by(older, 3000)).toBe('stop');
    expect(await by(newer)).toBe('watching');
    project.finish();
    expect(await by(newer, 3000)).toBe('stop');
  });

  it('gives up when there is no server, and refuses a call without the token', async () => {
    let t = 0;
    const away = await watch(path.join(dir, 'nowhere'), { now: () => t, sleep: async (ms: number) => void (t += ms), id: 'waker-away-3' });
    expect(away).toBe('stop');
    const res = await fetch(`http://127.0.0.1:${server.port}/api/wake`, { method: 'POST', body: '{"id":"waker-four-4"}' });
    expect(res.status).toBe(401);
  });

  it('works as a command: exit 2 with the message on stderr to wake, exit 0 for a subagent', async () => {
    const wakeScript = path.resolve(import.meta.dirname, '../../hooks/mx-wake.mjs');
    const run = (stdin: string) =>
      new Promise<{ status: number | null; stderr: string }>((resolve) => {
        const child = spawn(process.execPath, [wakeScript], { env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
        let stderr = '';
        child.stderr.on('data', (chunk) => (stderr += chunk));
        child.on('close', (status) => resolve({ status, stderr }));
        child.stdin.end(stdin);
      });
    expect(await run(JSON.stringify({ cwd: dir, hook_event_name: 'Stop', agent_id: 'a1' }))).toEqual({ status: 0, stderr: '' });
    project.workerWork();
    await endTurn();
    const woke = run(JSON.stringify({ cwd: dir, hook_event_name: 'Stop' }));
    await new Promise((r) => setTimeout(r, 300));
    workerMemo();
    expect(await woke).toEqual({ status: 2, stderr: WAKE_MESSAGE });
  });
});
