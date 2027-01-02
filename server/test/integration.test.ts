import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module without types
import { handle } from '../../hooks/mx-hook.mjs';

/**
 * Drives the bundled server the way Claude Code does: MCP over stdio for the Worker, ten
 * agents and the proxy, the hook script for what Claude Code would report, and the HTTP
 * API for the user in the browser. One project from the request to "finish".
 */
// MX_BUNDLE points the same test at the bundle of an unpacked package, to try what npm would ship.
const bundle = process.env.MX_BUNDLE ?? path.resolve(import.meta.dirname, '../dist/index.mjs');
let dir: string;
let client: Client;
let base: string;
let token: string;

async function call(name: string, args: Record<string, unknown> = {}): Promise<any> {
  const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  const text = result.content[0]!.text;
  if (result.isError) throw new Error(text);
  return JSON.parse(text);
}
const api = (route: string, body?: unknown, headers: Record<string, string> = { 'x-mx-token': token }) =>
  fetch(`${base}${route}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const state = async () => (await (await api('/api/state')).json()).state;
/** What Claude Code's hooks would send for agent n. */
const hook = (input: Record<string, unknown>) => handle({ cwd: dir, ...input }, {}) as Promise<Record<string, any> | null>;
const id = (n: number) => `subagent-${n}`;
const edit = async (n: number, file: string) => {
  const pre = await hook({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: file }, agent_id: id(n) });
  if (pre) return pre;
  return hook({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: file }, agent_id: id(n) });
};
/** Start agent n as the builder subagent would: join (seen by the hook), then ask for work. */
const startAgent = async (n: number) => {
  await hook({ hook_event_name: 'PreToolUse', tool_name: 'mcp__plugin_matryoshka_mx__join', tool_input: { agent: n }, agent_id: id(n) });
  // Each agent gets the part of the guide it builds by: building and polishing, not the Worker's direction.
  const joined = await call('join', { agent: n });
  expect(joined.design_guide.startsWith('## Building a piece')).toBe(true);
  expect(joined.design_guide).toContain('## A polish pass');
  expect(joined.design_guide).not.toContain('## The direction');
  return call('next_task', { agent: n });
};
const decision = (question: string, impact = 'medium') => ({
  question,
  options: [
    { key: 'A', label: '예' },
    { key: 'B', label: '아니오' },
  ],
  impact,
  recommendation: 'A',
});

beforeAll(async () => {
  expect(fs.existsSync(bundle), 'run "npm run build" first').toBe(true);
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-e2e-')));
  client = new Client({ name: 'test', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [bundle],
      env: {
        ...(process.env as Record<string, string>),
        MATRYOSHKA_PROJECT_DIR: dir, MATRYOSHKA_PLANNING: 'quick',
        MATRYOSHKA_NO_OPEN: '1',
        // The app's packages and dev server have a file of their own (preview-e2e.test.ts).
        MATRYOSHKA_PREVIEW: 'off',
        // Pictures of reference sites are checked on their own (capture.test.ts), without the network.
        MATRYOSHKA_CAPTURE: 'off',
        MATRYOSHKA_MAX_WAIT_SEC: '1',
        MATRYOSHKA_REST_AFTER_SEC: '1',
        MATRYOSHKA_CHECK_AFTER_MS: '300',
        MATRYOSHKA_TRACE: '1',
      },
    }),
  );
});
afterAll(async () => {
  await client?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('one project, end to end', () => {
  const pieces = Array.from({ length: 12 }, (_, i) => ({ name: `조각 ${i + 1}`, file: `src/components/Piece${i + 1}.tsx`, brief: `조각 ${i + 1}을 만든다` }));
  const mine = new Map<number, { id: string; file: string }>();

  it('lists its tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        'add_pieces', 'draw_sketch', 'finish_piece', 'get_decisions', 'get_state', 'join', 'list_sketches', 'make_art', 'make_model', 'next_task', 'open_decisions', 'pass_task', 'read_decisions',
        'plan_step', 'report', 'resolve_task', 'save_plan', 'set_stage', 'start_project', 'submit_choices', 'wait_for_answers', 'wait_for_work',
      ].sort(),
    );
  });

  it('reports a clear error before a project exists', async () => {
    await expect(call('wait_for_work')).rejects.toThrow(/matryoshka:start/);
    await expect(call('next_task', { agent: 1 })).rejects.toThrow(/matryoshka:start/);
  });

  it('starts in planning without waiting for anything, and serves the workspace', async () => {
    const started = await call('start_project', { request: '동네 빵집 예약 사이트. 간단하게.' });
    expect(started).toMatchObject({ resumed: false, stage: 'planning', agents: 10, profile: null });
    const url = new URL(started.workspace);
    base = url.origin;
    token = url.searchParams.get('t')!;
    expect(url.hostname).toBe('127.0.0.1');

    const page = await fetch(base);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-security-policy')).toContain("default-src 'self'");
    const html = await page.text();
    expect(html).toContain('<div id="app"');
    // The strict policy forbids inline styles and scripts: the page must not rely on any.
    expect(html).not.toMatch(/ style=|<style|<script(?![^>]*src=)/);
    expect((await fetch(`${base}/app.js`)).headers.get('content-type')).toContain('javascript');
    const css = await (await fetch(`${base}/style.css`)).text();
    for (const [, file] of css.matchAll(/url\("(\/[^"]+)"\)/g)) {
      const res = await fetch(`${base}${file}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('font/woff2');
    }
    expect((await fetch(`${base}/fonts/OFL.txt`)).status).toBe(404);
    expect((await fetch(`${base}/../package.json`)).status).toBe(404);
  });

  it('protects the API with the token and the Host header', async () => {
    expect((await api('/api/state', undefined, {})).status).toBe(401);
    expect((await api('/api/memos', { text: 'x' }, { 'x-mx-token': 'wrong' })).status).toBe(401);
    // fetch() does not allow overriding Host, so send this one by hand (a DNS-rebinding request).
    const rebound = await new Promise<number>((resolve, reject) => {
      http
        .get(`${base}/api/state`, { headers: { host: 'evil.example', 'x-mx-token': token } }, (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        })
        .on('error', reject);
    });
    expect(rebound).toBe(403);
    expect((await api('/api/state')).status).toBe(200);
  });

  it('plans while the user answers the questions, and hands a planning memo to the Worker', async () => {
    expect((await api('/api/profile', { pace: 'fast', mood: 'nope', scope: 'minimal' })).status).toBe(400);
    expect((await api('/api/profile', { pace: 'fast', mood: 'warm', scope: 'minimal' })).status).toBe(200);
    expect((await api('/api/settings', { agents: 99 })).status).toBe(409);

    const opened = await call('open_decisions', { agent: 0, decisions: [decision('예약할 때 로그인이 필요할까요?', 'high')] });
    expect(opened.for_proxy).toEqual(['dp_001']);
    const context = await call('get_decisions', { ids: opened.for_proxy });
    expect(context.user_preferences).toMatchObject({ what_matters_more: 'finish quickly', mood: 'warm and friendly' });
    expect(JSON.stringify(context)).not.toContain('recommendation');
    await expect(call('read_decisions', { ids: ['dp_001'] })).rejects.toThrow(/proxy has not answered.*call read_decisions again/);
    // A proxy running in the background answers while the Worker is already reading: the read waits for it.
    const reading = call('read_decisions', { ids: ['dp_001'] });
    await new Promise((r) => setTimeout(r, 150));
    await call('submit_choices', { choices: [{ id: 'dp_001', choice: 'B', confidence: 0.92, reason: '간단하게라고 했다' }] });
    // The proxy disagreed on a high impact decision: applied anyway, shown as unsure.
    expect(await reading).toMatchObject({ status: 'settled', decisions: [{ chosen: 'B', decided_by: 'proxy' }] });
    expect(await call('read_decisions', { ids: ['dp_001'] })).toMatchObject({ status: 'settled', decisions: [{ chosen: 'B', decided_by: 'proxy' }] });

    // The Worker hears the user's answers where it decides: a plan larger than "only what is essential" is told so.
    const large = await call('save_plan', { summary: '빵을 미리 예약하는 사이트', screens: ['홈', '메뉴', '예약', '예약 확인'], features: [{ label: '예약', status: 'must' }], checks: [] });
    expect(large.user_answers).toEqual({ what_matters_more: 'finish quickly', mood: 'warm and friendly', feature_scope: 'only what is essential' });
    expect(large.user_answers_note).toMatch(/only what is essential, and the plan has 4 screens/);
    const saved = await call('save_plan', { summary: '빵을 미리 예약하는 사이트', screens: ['홈'], features: [{ label: '예약', status: 'must' }], checks: [] });
    expect(saved.user_answers.feature_scope).toBe('only what is essential');
    expect(saved.user_answers_note).not.toMatch(/the plan has/);
    expect((await api('/api/memos', { text: '결제는 빼 주세요' })).status).toBe(200);
    const work = await call('wait_for_work');
    expect(work).toMatchObject({ status: 'tasks_for_you', tasks: [{ id: 'task_001', kind: 'memo', text: '결제는 빼 주세요' }] });
    await call('resolve_task', { agent: 0, id: 'task_001', summary: '결제를 뺐습니다' });
    expect(await call('wait_for_work')).toMatchObject({ status: 'waiting' });
  });

  it('splits a screen into pieces and asks for ten agents at once, as soon as the screen is written down', async () => {
    // The Worker gets the whole design guide when the look is decided, without opening a file outside the project.
    const design = await call('set_stage', { stage: 'design', note: '따뜻한 색으로 갑니다' });
    expect(design.ok).toBe(true);
    expect(design.design_guide).toContain('## The direction');
    // The feel the user chose arrives with the guide whose table it picks a row of.
    expect(design.user_answers).toMatchObject({ mood: 'warm and friendly' });
    expect(design.user_answers_note).toMatch(/`mood` picks the row/);
    expect(design.design_guide).toContain('`user_answers.mood`');
    expect(design.design_guide).toContain('the answer wins');
    expect(design.design_guide).toContain('unslop');
    expect(design.design_guide).toContain('## Building a piece');
    const added = await call('add_pieces', { stage: 'design', screen: '홈', pieces, shared_instructions: '토큰은 src/tokens.css' });
    expect(added.pieces).toHaveLength(12);
    // Not after the last screen: the agents for this one go now, while the Worker writes the next.
    expect(added).toMatchObject({ status: 'start_agents', agents: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
    expect(added.next).toMatch(/single message/);
    expect(added.next).toMatch(/next screen/);
  });

  it('runs ten agents at the same time, each in its own file', async () => {
    const works = await Promise.all(Array.from({ length: 10 }, (_, i) => startAgent(i + 1)));
    works.forEach((w, i) => {
      expect(w).toMatchObject({ kind: 'piece', shared_instructions: '토큰은 src/tokens.css' });
      mine.set(i + 1, { id: w.piece.id, file: w.piece.file });
    });
    expect(new Set([...mine.values()].map((p) => p.file)).size).toBe(10);
    // Every agent edits its own file at once.
    expect((await Promise.all([...mine].map(([n, p]) => edit(n, p.file)))).every((r) => r === null)).toBe(true);
    // Agent 1 reaching into agent 2's file is refused.
    const denied = await edit(1, mine.get(2)!.file);
    expect(denied!.hookSpecificOutput.permissionDecisionReason).toMatch(/Agent 2 is editing/);

    const s = await state();
    expect(s.agents.filter((a: any) => a.live)).toHaveLength(10);
    expect(s.agents.map((a: any) => a.agentId)).toEqual(Array.from({ length: 10 }, (_, i) => id(i + 1)));
    expect(s.pieces.filter((p: any) => p.status === 'building')).toHaveLength(10);
    expect(s.pieces.filter((p: any) => p.edits === 1)).toHaveLength(10);
  });

  it('lets an agent ask the proxy and carry on with an unsure answer', async () => {
    const opened = await call('open_decisions', { agent: 7, piece: mine.get(7)!.id, decisions: [decision('전화번호 형식을 확인할까요?')] });
    await call('submit_choices', { choices: [{ id: opened.for_proxy[0], choice: 'A', confidence: 0.62, reason: '조금 어긋남' }] });
    expect(await call('read_decisions', { ids: opened.for_proxy })).toMatchObject({ status: 'settled', decisions: [{ chosen: 'A', chosen_label: '예' }] });
    const s = await state();
    expect(s.decisions[1]).toMatchObject({ askedBy: 7, piece: mine.get(7)!.id, flags: ['unsure'] });
  });

  it('turns a memo into a task without stopping anyone, and gives it to the right agent', async () => {
    // About a piece still being built: it goes to the agent building it, at its next report or edit.
    expect((await api('/api/memos', { text: '제목을 굵게', anchor: { piece: mine.get(3)!.id } })).status).toBe(200);
    expect(await call('report', { agent: 4, text: '카드를 만드는 중' })).toEqual({ ok: true });
    const delivered = await call('report', { agent: 3, text: '사진 자리를 잡는 중' });
    expect(delivered.memos_for_you).toMatchObject([{ id: 'task_002', text: '제목을 굵게' }]);
    await expect(call('finish_piece', { agent: 3, id: mine.get(3)!.id, summary: '' })).rejects.toThrow(/task_002/);

    // Through the hook instead, for agent 5.
    await api('/api/memos', { text: '여백을 https://example.com/a 처럼 넓게', anchor: { piece: mine.get(5)!.id } });
    const after = await edit(5, mine.get(5)!.file);
    expect(after!.hookSpecificOutput.additionalContext).toMatch(/task_003: 여백을 https:\/\/example\.com\/a 처럼 넓게 \[reference sites: https:\/\/example\.com\/a\. No picture of the site could be taken\. Open each address with WebFetch.*select:WebFetch/);

    // About nothing in particular: the first agent to finish takes it, ahead of the waiting pieces.
    await api('/api/memos', { text: '전체적으로 글자를 키워 주세요. 참고: https://nodejs.org/en.' });
    // An agent that guesses the name of the id argument is understood, and one that leaves it out is told.
    await expect(call('finish_piece', { agent: 9, summary: '오시는 길' })).rejects.toThrow(/as "id"/);
    await call('finish_piece', { agent: 9, piece_id: mine.get(9)!.id, summary: '오시는 길' });
    const memo = await call('next_task', { agent: 9 });
    expect(memo).toMatchObject({ kind: 'memo', task: { id: 'task_004', reference_sites: { addresses: ['https://nodejs.org/en'], do_this_first: expect.stringMatching(/WebFetch.*ToolSearch/) } } });
    expect(memo.instructions).toMatch(/resolve_task with your number as agent, id "task_004"/);
    await call('resolve_task', { agent: 9, task_id: 'task_004', summary: '글자를 한 단계 키움' });
    expect(await call('next_task', { agent: 9 })).toMatchObject({ kind: 'piece', piece: { name: '조각 11' } });
    mine.set(9, { id: 'pc_011', file: 'src/components/Piece11.tsx' });

    await call('resolve_task', { agent: 3, id: 'task_002', summary: '굵게 함' });
    await call('resolve_task', { agent: 5, id: 'task_003', summary: '넓힘' });
    const s = await state();
    expect(s.tasks.map((t: any) => [t.status, t.agent])).toEqual([['done', 0], ['done', 3], ['done', 5], ['done', 9]]);
    expect(s.agents.filter((a: any) => a.live)).toHaveLength(10);
  });

  it('redoes only the affected piece when the user changes a decision', async () => {
    await call('finish_piece', { agent: 7, id: mine.get(7)!.id, summary: '이름과 전화' });
    expect(await call('next_task', { agent: 7 })).toMatchObject({ kind: 'piece', piece: { name: '조각 12' } });
    const builtBy7 = mine.get(7)!;
    mine.set(7, { id: 'pc_012', file: 'src/components/Piece12.tsx' });

    expect((await api('/api/decisions/dp_002/choose', { choice: 'B' })).status).toBe(200);
    expect((await api('/api/decisions/dp_002/choose', { choice: 'Z' })).status).toBe(409);
    await call('finish_piece', { agent: 2, id: mine.get(2)!.id, summary: '' });
    const redo = await call('next_task', { agent: 2 });
    expect(redo).toMatchObject({ kind: 'redo', task: { file: builtBy7.file }, piece: { id: builtBy7.id }, decision: { chosen: 'B' } });
    expect(await edit(2, builtBy7.file)).toBeNull();
    await call('resolve_task', { agent: 2, id: redo.task.id, summary: '확인을 뺌' });
    mine.delete(2);
  });

  it('keeps an agent going at its stop, follows the agent count, and finishes the stage', async () => {
    // Agent 1 tries to stop with its piece unfinished.
    const blocked = await hook({ hook_event_name: 'SubagentStop', agent_id: id(1) });
    expect(blocked).toMatchObject({ decision: 'block', reason: expect.stringMatching(/finish_piece/) });
    // The Worker tries to end its turn while agents are working.
    expect(await hook({ hook_event_name: 'Stop' })).toMatchObject({ decision: 'block' });

    expect((await api('/api/settings', { agents: 3 })).status).toBe(200);
    for (const [n, p] of mine) await call('finish_piece', { agent: n, id: p.id, summary: `조각 끝 ${n}` });
    // pace "fast": no polishing. Agents above the new count rest, the others find nothing left.
    expect(await call('next_task', { agent: 8 })).toMatchObject({ kind: 'none', reason: 'reduced' });
    expect(await call('next_task', { agent: 1 })).toMatchObject({ kind: 'none', reason: 'no_work' });
    for (const n of [2, 3, 4, 5, 6, 7, 9, 10]) await call('next_task', { agent: n });
    expect(await hook({ hook_event_name: 'SubagentStop', agent_id: id(1) })).toBeNull();

    expect(await call('wait_for_work')).toMatchObject({ status: 'stage_done', stage: 'design' });
    const s = await state();
    expect(s.pieces.every((p: any) => p.status === 'done')).toBe(true);
    expect(s.agents.every((a: any) => !a.live)).toBe(true);
  });

  it('wakes an agent for a memo after everything is built, then rests, then finishes', async () => {
    await call('set_stage', { stage: 'done' });
    expect(await call('wait_for_work')).toMatchObject({ status: 'waiting' });
    // Nothing happening for longer than the rest time (1 s in this test).
    await new Promise((r) => setTimeout(r, 1100));
    expect(await call('wait_for_work')).toMatchObject({ status: 'rest' });
    expect((await state()).resting).toBe(true);
    expect(await hook({ hook_event_name: 'Stop' })).toBeNull();

    await api('/api/memos', { text: '바닥글에 전화번호를 넣어 주세요', anchor: { piece: 'pc_010' } });
    expect(await call('wait_for_work')).toMatchObject({ status: 'start_agents', agents: [1] });
    expect(await startAgent(1)).toMatchObject({ kind: 'memo', task: { file: 'src/components/Piece10.tsx' } });
    await call('resolve_task', { agent: 1, id: 'task_006', summary: '넣음' });

    // Left by pressing one element of the page: what the page says of it is kept, cut to size, and told to the agent.
    const where = {
      source: 'src/components/Piece10.tsx:4:6',
      tag: 'button',
      text: `  ${'가'.repeat(80)}`,
      nth: 2,
      of: 6,
      label: '버튼 · 예약하기',
      relative: { x: 1.4, y: -0.2 },
      viewport: { w: 1280.6, h: 80.2 },
      screen: '홈',
      extra: 'dropped',
    };
    expect((await api('/api/memos', { text: '더 크게', anchor: where })).status).toBe(200);
    // What does not read as a place in a file is left out, and so is all that came with it.
    expect((await api('/api/memos', { text: '둥글게', anchor: { source: 'src/components/Piece10.tsx', tag: 'button', text: '예약', nth: 1 } })).status).toBe(200);
    expect((await api('/api/memos', { text: '빼기', anchor: { source: 'src/components/Piece10.tsx:9:9', tag: 'A B', nth: -1, of: 1 } })).status).toBe(200);
    const kept = (await state()).tasks.slice(-3);
    expect(kept[0]).toMatchObject({ file: 'src/components/Piece10.tsx', piece: 'pc_010' });
    expect(kept[0].anchor).toEqual({
      source: 'src/components/Piece10.tsx:4:6',
      tag: 'button',
      text: '가'.repeat(60),
      nth: 2,
      of: 6,
      label: '버튼 · 예약하기',
      relative: { x: 1, y: 0 },
      viewport: { w: 1281, h: 80 },
      screen: '홈',
    });
    expect(kept[1]).toMatchObject({ file: null });
    expect(kept[1].anchor).toBeNull();
    expect(kept[2].anchor).toMatchObject({ source: 'src/components/Piece10.tsx:9:9' });
    expect(kept[2].anchor).not.toHaveProperty('tag');
    expect(kept[2].anchor).not.toHaveProperty('nth');
    expect(kept[2].anchor).not.toHaveProperty('of');

    const pressed = await call('next_task', { agent: 1 });
    expect(pressed).toMatchObject({
      kind: 'memo',
      task: {
        id: 'task_007',
        file: 'src/components/Piece10.tsx',
        where: '버튼 · 예약하기',
        element_the_user_pressed: { tag: 'button', begins_with_the_words: '가'.repeat(60), lines_when_the_memo_was_left: [4, 6], those_lines_drew: 6, it_was_number: 3 },
      },
    });
    expect(pressed.instructions).toMatch(/pressed one element on the screen to leave it: the <button> that was at lines 4 to 6 when the memo was left/);
    // One of several drawn by the same lines: how it looks is about all of them.
    expect(pressed.instructions).toMatch(/Those lines drew 6 of them \(a list\) and the user pressed number 3\..*change the shared markup/);
    await call('resolve_task', { agent: 1, id: 'task_007', summary: '키움' });
    const plain = await call('next_task', { agent: 1 });
    expect(plain).toMatchObject({ kind: 'memo', task: { id: 'task_008', file: null } });
    expect(plain.task).not.toHaveProperty('element_the_user_pressed');
    expect(plain.instructions).not.toMatch(/pressed one element/);
    await call('resolve_task', { agent: 1, id: 'task_008', summary: '둥글게 함' });
    const line = await call('next_task', { agent: 1 });
    expect(line.task.element_the_user_pressed).toEqual({ tag: null, begins_with_the_words: null, lines_when_the_memo_was_left: [9, 9] });
    expect(line.instructions).toMatch(/the element that was at line 9 when the memo was left/);
    expect(line.instructions).not.toMatch(/Those lines drew/);
    await call('resolve_task', { agent: 1, id: 'task_009', summary: '뺌' });
    expect(await call('next_task', { agent: 1 })).toMatchObject({ kind: 'none' });

    // The page of the app throws while I look at it. Nobody is on that file: after a moment an agent is sent to it.
    expect((await api('/api/problems', { message: 'TypeError: Cannot read properties of undefined (reading "map")', file: 'src/components/Piece10.tsx', screen: '/' })).status).toBe(200);
    expect((await api('/api/problems', { message: '' })).status).toBe(200);
    expect((await state()).problems).toHaveLength(1);
    expect((await state()).tasks.filter((t: any) => t.kind === 'check')).toEqual([]);
    expect(await call('wait_for_work')).toMatchObject({ status: 'start_agents', agents: [1] });
    const check = await startAgent(1);
    expect(check).toMatchObject({
      kind: 'check',
      task: { file: 'src/components/Piece10.tsx', piece: 'pc_010', error_seen: { where: 'the page, while running', line: null } },
    });
    expect(check.task.text).toMatch(/^TypeError: Cannot read properties/);
    expect(check.instructions).toMatch(/reported this error and it did not go away.*the page threw it while running.*change nothing else.*reported for src\/components\/Piece10\.tsx: read that file first.*resolve_task/);
    expect(await edit(1, 'src/components/Piece10.tsx')).toBeNull();
    await call('resolve_task', { agent: 1, id: check.task.id, summary: '목록이 없을 때를 처리함' });
    expect((await state()).problems).toEqual([]);
    expect(await call('next_task', { agent: 1 })).toMatchObject({ kind: 'none' });

    // The record of all this, while it is still going on.
    expect((await api('/api/record', undefined, {})).status).toBe(401);
    const { record } = await (await api('/api/record')).json();
    expect(record.request).toBe('동네 빵집 예약 사이트. 간단하게.');
    expect(record.finishedAt).toBeNull();
    expect(record.totals).toMatchObject({ agents: 10, checks: 1 });
    expect(record.totals.pieces).toBeGreaterThanOrEqual(10);
    expect(record.checks[0]).toMatchObject({ source: 'runtime', agent: 1, status: 'done', edits: 1, summary: '목록이 없을 때를 처리함' });
    expect(record.memos.map((m: any) => m.n)).toEqual(record.memos.map((_: unknown, i: number) => i + 1));
    expect(record.screens.flatMap((s: any) => s.pieces).every((p: any) => p.builtBy >= 1 && p.builtBy <= 10)).toBe(true);
    expect(record.decisions.some((d: any) => d.changedFrom !== null)).toBe(true);

    expect((await api('/api/pause', { on: true })).status).toBe(200);
    expect((await api('/api/pause', { on: false })).status).toBe(200);
    expect((await api('/api/finish', {})).status).toBe(200);
    expect(await call('wait_for_work')).toMatchObject({ status: 'finished' });
    expect((await api('/api/nope', {})).status).toBe(404);
  });

  it('streams state to the browser and keeps records on disk', async () => {
    const res = await fetch(`${base}/api/events?t=${token}`);
    expect(res.headers.get('content-type')).toBe('text/event-stream');
    const reader = res.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();
    expect(first).toMatch(/^event: state\ndata: \{"state":\{"version":2/);

    const meta = path.join(dir, '.matryoshka');
    const types = fs
      .readFileSync(path.join(meta, 'activity.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line).type);
    expect(types).toEqual(expect.arrayContaining(['project_started', 'pieces_added', 'spawn', 'agent_joined', 'edit_start', 'edit_done', 'task_done', 'problem_seen', 'check_added', 'stage_done', 'finished']));
    expect(fs.readFileSync(path.join(meta, 'decisions.jsonl'), 'utf8').trim().split('\n').length).toBeGreaterThanOrEqual(5);
    expect(JSON.parse(fs.readFileSync(path.join(meta, 'server.json'), 'utf8'))).toMatchObject({ token });
  });

  it('notes what it was asked, when told to: tool calls, hook events, requests and pushes', async () => {
    const raw = fs.readFileSync(path.join(dir, '.matryoshka', 'trace.jsonl'), 'utf8');
    const lines = raw.trim().split('\n').map((line) => JSON.parse(line));
    const of = (via: string) => lines.filter((l) => l.via === via);
    expect(lines.every((l) => typeof l.at === 'string' && !Number.isNaN(Date.parse(l.at)))).toBe(true);

    // Tool calls, with who called, how long it took and the gist of the answer.
    // The first calls came before there was a project, and were refused.
    expect(of('mcp')[0]).toMatchObject({ ok: false, agent: null });
    expect(of('mcp')[0].says).toMatch(/matryoshka:start/);
    expect(of('mcp').find((l) => l.tool === 'start_project')).toMatchObject({ ok: true, agent: null, given: { request: '동네 빵집 예약 사이트. 간단하게.' }, says: { resumed: false, stage: 'planning' } });
    // Ten agents asked at once, so which of them was first is not fixed: check it against what each got.
    const taken = of('mcp').find((l) => l.tool === 'next_task' && l.says?.kind === 'piece');
    expect(taken).toMatchObject({ ok: true, says: { kind: 'piece', piece: { id: mine.get(taken.agent)!.id } } });
    expect(typeof taken.ms).toBe('number');
    // What the model is told every time is not copied.
    expect(taken.says).not.toHaveProperty('instructions');
    expect(of('mcp').some((l) => l.tool === 'wait_for_work' && l.says?.status === 'finished')).toBe(true);
    expect(of('mcp').find((l) => l.tool === 'add_pieces')?.given.pieces).toMatch(/^\d+ items$/);

    // Hook events, with the agent's number worked out from its id.
    expect(of('hook').find((l) => l.event === 'join')).toMatchObject({ number: 1 });
    expect(of('hook').find((l) => l.event === 'pre_edit' && l.agent === 3)).toMatchObject({ file: mine.get(3)!.file });
    expect(of('hook').some((l) => l.event === 'pre_edit' && typeof l.answer?.deny === 'string')).toBe(true);
    expect(of('hook').some((l) => l.event === 'stop' && l.agent === 0)).toBe(true);

    // Requests from the page, the refused ones too, and the stream it listens on.
    expect(of('http').find((l) => l.path === '/api/memos' && l.status === 200)).toMatchObject({ method: 'POST' });
    // A refused request is noted without what it carried.
    expect(of('http').find((l) => l.path === '/api/memos' && l.status === 401)).not.toHaveProperty('given');
    expect(of('http').some((l) => l.path === '/api/memos' && l.given?.text === '더 크게')).toBe(true);
    expect(of('http').some((l) => l.status === 401)).toBe(true);
    expect(of('http').some((l) => l.status === 403)).toBe(true);
    expect(of('http').some((l) => l.path === '/api/events' && l.stream === true)).toBe(true);
    expect(of('http').some((l) => l.path === '/api/hook')).toBe(false);
    expect(of('http').some((l) => l.path === '/')).toBe(false);
    // The token is in none of it.
    expect(raw.split('\n').filter((line) => line.includes(token))).toEqual([]);
  });

  it('answers a malformed address with 400, not a crash', async () => {
    const status = await new Promise<number>((resolve, reject) => {
      const { port } = new URL(base);
      http.get({ host: '127.0.0.1', port, path: '//' }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      }).on('error', reject);
    });
    expect(status).toBe(400);
  });

  it('is reachable by the hooks right after a restart, before any tool is called', async () => {
    await client.close();
    const file = path.join(dir, '.matryoshka', 'server.json');
    for (let i = 0; i < 50 && fs.existsSync(file); i++) await new Promise((r) => setTimeout(r, 100));
    expect(fs.existsSync(file)).toBe(false);
    client = new Client({ name: 'test', version: '0' });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [bundle],
        env: { ...(process.env as Record<string, string>), MATRYOSHKA_PROJECT_DIR: dir, MATRYOSHKA_PLANNING: 'quick', MATRYOSHKA_NO_OPEN: '1', MATRYOSHKA_CAPTURE: 'off' },
      }),
    );
    for (let i = 0; i < 50 && !fs.existsSync(file); i++) await new Promise((r) => setTimeout(r, 100));
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ pid: expect.any(Number) });
    expect(await hook({ hook_event_name: 'Stop' })).toBeNull();
  });
});
