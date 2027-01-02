import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Project } from '../src/store.js';
import { MIN_BRIEF_STEPS } from '../src/types.js';

/** A plan made with the user: steps, answers, approval, and the storyboard the pieces are built from. */
describe('a deep plan, in the store', () => {
  let dir: string;
  let p: Project;
  const step = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: `단계 ${id}`, body: `${id}단계에서 정한 것`, questions: [{ text: '이대로 좋을까요?', options: ['예', '아니오'] }], ...extra });
  const panel = (n: string) => ({ n, where: '항구', sees: '안개 낀 부두와 마지막 배', does: '선장에게 말을 건다', words: '“오늘이 마지막 배야.”', seconds: 20 });

  beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-brief-')));
    p = new Project(dir, { planning: 'deep' });
    p.init('이야기가 있는 게임');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('is the quick plan unless the server was started for a deep one, and old projects stay quick', () => {
    const other = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-brief-q-')));
    const q = new Project(other);
    q.init('빵집');
    expect(q.deep()).toBe(false);
    q.setStage('design');
    expect(q.snapshot().stage).toBe('design');
    fs.rmSync(other, { recursive: true, force: true });
    expect(p.deep()).toBe(true);
  });

  it('builds nothing until ten steps, and every step under them, are approved by the user', () => {
    expect(() => p.setStage('design')).toThrow(/0 of at least 10 steps/);
    for (let i = 1; i <= MIN_BRIEF_STEPS; i++) p.putBriefStep(step(String(i)));
    expect(() => p.setStage('design')).toThrow(/has not answered step 1, 2/);
    for (let i = 1; i <= MIN_BRIEF_STEPS; i++) p.answerBrief(String(i), { approve: true });
    // A step under step 4 is open again: the gate closes with it.
    p.putBriefStep(step('4-1'));
    expect(() => p.setStage('design')).toThrow(/has not answered step 4-1/);
    p.answerBrief('4-1', { answers: { q1: '아니오' }, note: '더 길게' });
    expect(() => p.setStage('design')).toThrow(/step 4-1 was answered and not approved/);
    p.putBriefStep(step('4-1', { body: '더 길게 다시 쓴 것' }));
    p.answerBrief('4-1', { approve: true });
    // Steps under a step do not count towards the ten.
    expect(p.briefOpen()).toEqual({ steps: 10, need: 10, waiting: [], to_revise: [] });
    p.setStage('design');
    expect(p.snapshot().stage).toBe('design');
    expect(() => p.putBriefStep(step('11'))).toThrow(/plan is closed/);
  });

  it('keeps the steps in reading order, counts the rounds, and keeps an answer to a question that did not change', () => {
    p.putBriefStep(step('2'));
    p.putBriefStep(step('1'));
    p.putBriefStep(step('2-1'));
    expect(p.snapshot().brief!.map((x) => x.id)).toEqual(['1', '2', '2-1']);
    expect(() => p.putBriefStep(step('5-1'))).toThrow(/step 5, which is not written yet/);
    expect(() => p.putBriefStep(step('x'))).toThrow(/numbered/);
    expect(() => p.putBriefStep(step('3', { questions: [] }))).toThrow(/at least one thing/);
    p.answerBrief('1', { answers: { q1: '예' } });
    const again = p.putBriefStep(step('1', { body: '고쳐 쓴 것' }));
    expect(again).toMatchObject({ round: 2, status: 'asked', note: null });
    expect(again.questions[0]!.answer).toBe('예');
  });

  it("hands the user's word to the Worker once, and tells it in the feed", () => {
    p.putBriefStep(step('1'));
    expect(p.briefHasNews()).toBe(false);
    p.answerBrief('1', { answers: { q1: '직접 쓴 답' }, note: '주인공은 할머니였으면', approve: true });
    expect(p.briefHasNews()).toBe(true);
    const said = p.takeBriefNews();
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({ id: '1', status: 'approved', note: '주인공은 할머니였으면' });
    expect(said[0]!.questions[0]!.answer).toBe('직접 쓴 답');
    expect(p.takeBriefNews()).toEqual([]);
    const feed = p.snapshot().feed.filter((f) => f.kind === 'brief');
    expect(feed.map((f) => f.who)).toEqual(['worker', 'user']);
    expect(() => p.answerBrief('9', {})).toThrow(/no step 9/);
  });

  it('ties pieces to the panels of the storyboard', () => {
    p.putBriefStep(step('1', { panels: [panel('1'), panel('2'), panel('3')] }));
    expect(() => p.putBriefStep(step('2', { panels: [panel('3')] }))).toThrow(/Panel 3 is there twice/);
    expect(() => p.putBriefStep(step('2', { panels: [{ ...panel('4'), sees: ' ' }] }))).toThrow(/A panel needs/);
    p.answerBrief('1', { approve: true });
    for (let i = 2; i <= MIN_BRIEF_STEPS; i++) {
      p.putBriefStep(step(String(i)));
      p.answerBrief(String(i), { approve: true });
    }
    p.setStage('design');
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/Harbor.tsx'), 'export default function Harbor() { return null; }\n');
    expect(() => p.addPieces('design', '항구', [{ name: '부두', file: 'src/Harbor.tsx', brief: '부두를 그린다', panels: ['9'] }])).toThrow(/panel 9, which the storyboard does not have/);
    const [piece] = p.addPieces('design', '항구', [{ name: '부두', file: 'src/Harbor.tsx', brief: '부두를 그린다', panels: ['1', '2'] }]);
    expect(piece!.panels).toEqual(['1', '2']);
    expect(p.panels(piece!.panels).map((x) => x.words)).toEqual(['“오늘이 마지막 배야.”', '“오늘이 마지막 배야.”']);
    expect(p.panels()).toHaveLength(3);
  });

  it('lets the user choose a quick plan while it is still being planned, and not after', () => {
    p.setSettings({ planning: 'quick' });
    expect(p.deep()).toBe(false);
    p.setStage('design');
    expect(() => p.setSettings({ planning: 'deep' })).toThrow(/only while it is being made/);
  });
});

describe('a deep plan, through the built server', () => {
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
  const post = (route: string, body: unknown) => fetch(`${base}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mx-token': token }, body: JSON.stringify(body) });

  beforeAll(async () => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-brief-e2e-')));
    client = new Client({ name: 'test', version: '0' });
    const env: Record<string, string> = { ...(process.env as Record<string, string>), MATRYOSHKA_PROJECT_DIR: dir, MATRYOSHKA_NO_OPEN: '1', MATRYOSHKA_PREVIEW: 'off', MATRYOSHKA_CAPTURE: 'off', MATRYOSHKA_PORT: '0', MATRYOSHKA_MAX_WAIT_SEC: '1' };
    delete env.MATRYOSHKA_PLANNING;
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [bundle], env }));
  });
  afterAll(async () => {
    await client?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('plans deep by default: each step waits for the user, and design opens only when all are approved', async () => {
    const started = await call('start_project', { request: '항구 마을 이야기 게임' });
    expect(started.planning).toBe('deep');
    expect(started.planning_says).toContain('at least 10 steps');
    const url = new URL(started.workspace);
    base = url.origin;
    token = url.searchParams.get('t') ?? url.searchParams.get('token') ?? '';
    if (!token) token = JSON.parse(fs.readFileSync(path.join(dir, '.matryoshka', 'server.json'), 'utf8')).token;

    await expect(call('set_stage', { stage: 'design' })).rejects.toThrow(/plan is not finished/);
    const put = await call('plan_step', { id: '1', title: '목적', body: '왜 만드는가', questions: [{ text: '누구를 위한 게임인가요?', options: ['나', '친구'] }] });
    expect(put.plan_so_far).toMatchObject({ steps: 1, need: 10, waiting: ['1'] });
    expect((await call('wait_for_answers')).status).toBe('waiting');

    const refused = await post('/api/brief', { step: '77', approve: true });
    expect(refused.status).toBe(409);
    expect((await post('/api/brief', { step: '1', answers: { q1: '친구' }, note: '열두 분쯤 했으면', approve: false })).status).toBe(200);
    // A Worker that comes back through wait_for_work (woken from a rest) is sent to the plan.
    expect((await call('wait_for_work', { timeout_sec: 1 })).status).toBe('plan_answers');
    const said = await call('wait_for_answers');
    expect(said.status).toBe('answered');
    expect(said.steps[0]).toMatchObject({ id: '1', approved: false, the_user_wrote: '열두 분쯤 했으면' });
    expect(said.steps[0].answers[0]).toEqual({ question: '누구를 위한 게임인가요?', answer: '친구' });

    await call('plan_step', { id: '1', title: '목적', body: '친구와 열두 분', questions: [{ text: '누구를 위한 게임인가요?', options: ['나', '친구'] }] });
    await post('/api/brief', { step: '1', approve: true });
    for (let i = 2; i <= 10; i++) {
      await call('plan_step', {
        id: String(i),
        title: `단계 ${i}`,
        body: '내용',
        questions: [{ text: '좋을까요?' }],
        ...(i === 8 ? { panels: [1, 2, 3].map((n) => ({ n: String(n), where: '항구', sees: '부두', does: '말을 건다', seconds: 20 })) } : {}),
      });
      await post('/api/brief', { step: String(i), approve: true });
    }
    // A memo about the plan, left while the Worker waits on a step, reaches it too.
    await call('plan_step', { id: '11', title: '단계 11', body: '내용', questions: [{ text: '좋을까요?' }] });
    await call('wait_for_answers');
    expect((await post('/api/memos', { text: '주인공 이름을 바꿔 주세요', anchor: { label: '기획서' } })).status).toBe(200);
    const memo = await call('wait_for_answers');
    expect(memo.status).toBe('memo_for_you');
    const mine = await call('wait_for_work', { timeout_sec: 1 });
    expect(mine.status).toBe('tasks_for_you');
    await call('resolve_task', { agent: 0, id: mine.tasks[0].id, note: '바꿨습니다' });
    await post('/api/brief', { step: '11', approve: true });
    const all = await call('wait_for_answers');
    expect(all.plan_so_far).toEqual({ steps: 11, need: 10, waiting: [], to_revise: [] });
    const got = await call('get_state');
    expect(got.planning).toBe('deep');
    expect(got.plan_steps).toHaveLength(11);

    await call('save_plan', { summary: '항구 마을 이야기 게임', screens: ['게임'], features: [{ label: '이야기', status: 'must' }], checks: [] });
    await call('set_stage', { stage: 'design' });
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/Harbor.tsx'), 'export default function Harbor() { return null; }\n');
    const added = await call('add_pieces', { stage: 'design', screen: '게임', pieces: [{ name: '부두', file: 'src/Harbor.tsx', brief: '부두', panels: ['1', '2'] }] });
    expect(added.panels_no_piece_builds_yet).toEqual(['3']);
    await call('join', { agent: 1 });
    const work = await call('next_task', { agent: 1 });
    expect(work.storyboard.map((x: { n: string }) => x.n)).toEqual(['1', '2']);
    expect(work.storyboard_says).toContain('the panels win');
  });
});
