import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Project, referenceSites, type NextWork } from '../src/store.js';
import { type ActivityLine, buildRecord } from '../src/record.js';

let dir: string;
let now: number;
let p: Project;

const open = () => new Project(dir, { now: () => now, staleMs: 60_000 });
const pieces = (n: number, prefix = 'P') =>
  Array.from({ length: n }, (_, i) => ({ name: `${prefix}${i + 1}`, file: `src/${prefix}${i + 1}.tsx`, brief: `build ${prefix}${i + 1}` }));
const abs = (file: string) => path.join(dir, file);
/** Start agent n the way Claude Code would: the hook binds its id, then it joins. */
const start = (n: number) => {
  p.bindAgent(`id-${n}`, n);
  p.join(n);
};
const pieceOf = (w: NextWork) => {
  if (w.kind !== 'piece' && w.kind !== 'polish') throw new Error(`expected a piece, got ${w.kind}`);
  return w.piece;
};
const decide = (extra: Partial<{ impact: 'low' | 'medium' | 'high'; recommendation: string }> = {}) => ({
  question: '전화번호 형식을 확인할까요?',
  options: [
    { key: 'A', label: '간단히 확인' },
    { key: 'B', label: '확인 안 함' },
  ],
  impact: 'medium' as const,
  recommendation: 'A',
  ...extra,
});

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-store-')));
  now = Date.parse('2026-12-17T00:00:00Z');
  p = open();
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** A project in the design stage with `count` pieces registered. */
function building(count: number, agents = 10) {
  p.init('동네 빵집 예약 사이트');
  if (agents !== 10) p.setSettings({ agents });
  p.setStage('design');
  return p.addPieces('design', '홈', pieces(count), { shared: 'tokens are in src/tokens.css' });
}

describe('starting', () => {
  it('needs a request, starts in planning without waiting for the preference answers', () => {
    expect(() => p.snapshot()).toThrow(/matryoshka:start/);
    expect(() => p.init('  ')).toThrow(/Describe/);
    expect(p.init('빵집 사이트')).toEqual({ resumed: false });
    const s = p.snapshot();
    expect(s).toMatchObject({ stage: 'planning', profile: null, settings: { agents: 10, stopOnLowConfidence: false } });
    expect(s.feed[0]).toMatchObject({ who: 'user', kind: 'request' });
    // Another session in the same folder resumes the project and keeps its request.
    expect(open().init('other')).toEqual({ resumed: true });
    expect(open().snapshot().request).toBe('빵집 사이트');
  });

  it('takes a second request from the same session as a correction, until there is a plan', () => {
    // A request in Japanese passed on in Korean by mistake, then again as the user wrote it.
    p.init('근처 빵집의 예약 사이트');
    expect(p.init('近所のパン屋の予約サイト')).toEqual({ resumed: false });
    const s = p.snapshot();
    expect(s.request).toBe('近所のパン屋の予約サイト');
    expect(s.feed.filter((f) => f.kind === 'request').map((f) => f.data.text)).toEqual(['近所のパン屋の予約サイト']);
    expect(open().snapshot().request).toBe('近所のパン屋の予約サイト');
    // An empty call or the same words are a plain resume.
    expect(p.init('')).toEqual({ resumed: true });
    expect(p.init('近所のパン屋の予約サイト')).toEqual({ resumed: true });
    // Once the plan is saved the request stays what it was.
    p.setPlan({ summary: 's', screens: ['A'], features: [], checks: [] });
    expect(p.init('something else')).toEqual({ resumed: true });
    expect(p.snapshot().request).toBe('近所のパン屋の予約サイト');
  });

  it('keeps the number of agents between 1 and 20', () => {
    p.init('x');
    expect(() => p.setSettings({ agents: 0 })).toThrow(/between 1 and 20/);
    expect(() => p.setSettings({ agents: 21 })).toThrow();
    expect(() => p.setSettings({ agents: 2.5 })).toThrow();
    p.setSettings({ agents: 20 });
    expect(p.snapshot().settings.agents).toBe(20);
  });

  it('shows a run of presses on the agent count as one line of conversation', () => {
    p.init('x');
    const counts = () => p.snapshot().feed.filter((f) => f.kind === 'count').map((f) => f.data.agents);
    for (const agents of [9, 8, 7]) {
      p.setSettings({ agents });
      now += 400;
    }
    expect(counts()).toEqual([7]);
    now += 6000;
    p.setSettings({ agents: 5 });
    expect(counts()).toEqual([7, 5]);
  });

  it('sets aside state written by an older version', () => {
    fs.mkdirSync(path.join(dir, '.matryoshka'));
    fs.writeFileSync(path.join(dir, '.matryoshka', 'state.json'), JSON.stringify({ version: 1, request: 'old' }));
    p = open();
    expect(p.exists).toBe(false);
    expect(fs.existsSync(path.join(dir, '.matryoshka', 'state.v1.json'))).toBe(true);
  });
});

describe('splitting work into pieces', () => {
  it('gives one file to one piece', () => {
    building(2);
    expect(() => p.addPieces('design', '홈', [{ name: 'again', file: './src/P1.tsx', brief: '' }])).toThrow(/One file, one piece/);
    expect(() => p.addPieces('design', '홈', [{ name: 'out', file: '../x.tsx', brief: '' }])).toThrow(/outside/);
    expect(() => p.addPieces('design', '홈', [{ name: 'meta', file: '.matryoshka/x', brief: '' }])).toThrow();
    // The same file can be a piece again in the next stage.
    expect(p.addPieces('develop', '홈', [{ name: 'P1 동작', file: 'src/P1.tsx', brief: '' }])).toHaveLength(1);
  });

  it('tells the Worker to start as many agents as there is work, up to the setting', () => {
    building(12);
    expect(p.workerWork()).toEqual({ status: 'spawn', agents: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
    // Asked once: the agents are on their way.
    expect(p.workerWork()).toBeNull();
    expect(p.workerHasWork()).toBe(false);
  });

  it('asks again within seconds for an agent the Worker never even started', () => {
    building(3);
    expect(p.workerWork()).toEqual({ status: 'spawn', agents: [1, 2, 3] });
    // The hook shows the Worker starting agents 1 and 2 (and one whose prompt it could not read).
    now += 500;
    p.hookStarting(1);
    p.hookStarting(2);
    expect(p.workerWork()).toBeNull();
    // Agent 3 was let go by: asked again after a few seconds, not after 45.
    expect(p.spawnWaitMs()).toBe(3500);
    now += 3500;
    expect(p.workerHasWork()).toBe(true);
    expect(p.workerWork()).toEqual({ status: 'spawn', agents: [3], again: [3] });
    // Started this time: it gets the full time to arrive, and so do 1 and 2.
    now += 300;
    p.hookStarting(null);
    expect(p.workerWork()).toBeNull();
    now += 30_000;
    expect(p.workerWork()).toBeNull();
  });

  it("waits the full time when the Worker's Agent calls are not seen at all", () => {
    building(2);
    expect(p.workerWork()).toEqual({ status: 'spawn', agents: [1, 2] });
    now += 10_000;
    expect(p.workerWork()).toBeNull();
    expect(p.spawnWaitMs()).toBe(35_000);
  });

  it('starts fewer agents when there is less work, and asks again for agents that never came', () => {
    building(3);
    expect(p.workerWork()).toEqual({ status: 'spawn', agents: [1, 2, 3] });
    start(1);
    p.nextTask(1);
    expect(p.spawnWaitMs()).toBe(45_000);
    now += 44_000;
    p.report(1, '만드는 중');
    // Still on their way, as far as anyone knows.
    expect(p.workerWork()).toBeNull();
    expect(p.workerHasWork()).toBe(false);
    expect(p.spawnWaitMs()).toBe(1000);
    now += 1000;
    // Their time is up: the Worker let the request go by. It is told so, and its wait ends for it.
    expect(p.workerHasWork()).toBe(true);
    expect(p.workerWork()).toEqual({ status: 'spawn', agents: [2, 3], again: [2, 3] });
    start(2);
    p.nextTask(2);
    expect(p.spawnWaitMs()).toBe(45_000);
    start(3);
    p.nextTask(3);
    expect(p.spawnWaitMs()).toBeNull();
    expect(p.workerWork()).toBeNull();
  });

  it('starts nobody during planning or while paused', () => {
    p.init('x');
    expect(p.workerWork()).toBeNull();
    p.setStage('design');
    p.addPieces('design', '홈', pieces(2));
    p.setPaused(true);
    expect(p.workerWork()).toBeNull();
    p.setPaused(false);
    expect(p.workerWork()).toEqual({ status: 'spawn', agents: [1, 2] });
  });
});

describe('ten agents at once', () => {
  it('hands every agent its own piece, and the next piece to whoever finishes first', () => {
    building(12);
    p.workerWork();
    const taken = new Map<number, string>();
    for (let n = 1; n <= 10; n++) {
      start(n);
      const w = p.nextTask(n);
      expect(w).toMatchObject({ kind: 'piece', brief: 'tokens are in src/tokens.css', again: false });
      taken.set(n, pieceOf(w).id);
    }
    expect(new Set(taken.values()).size).toBe(10);
    expect(p.snapshot().agents.filter((a) => a.live)).toHaveLength(10);

    p.finishPiece(7, taken.get(7)!, '끝');
    expect(pieceOf(p.nextTask(7)).name).toBe('P11');
    p.finishPiece(3, taken.get(3)!, '끝');
    expect(pieceOf(p.nextTask(3)).name).toBe('P12');
    const s = p.snapshot();
    expect(s.pieces.filter((x) => x.status === 'building')).toHaveLength(10);
    expect(s.pieces.filter((x) => x.status === 'done')).toHaveLength(2);
  });

  it('gives unfinished work back to an agent that asks for more', () => {
    building(2);
    start(1);
    const first = pieceOf(p.nextTask(1));
    expect(p.nextTask(1)).toMatchObject({ kind: 'piece', piece: { id: first.id }, again: true });
    expect(() => p.finishPiece(2, first.id, '')).toThrow(/not yours/);
  });

  it('polishes finished pieces according to the pace preference, then reports the stage once', () => {
    building(2, 2);
    p.setProfile({ pace: 'balanced', mood: 'auto', scope: 'auto' });
    start(1);
    start(2);
    const a = pieceOf(p.nextTask(1));
    const b = pieceOf(p.nextTask(2));
    p.finishPiece(1, a.id, '');
    // No piece is waiting, so the finished one gets its polish pass.
    const polish = p.nextTask(1);
    expect(polish).toMatchObject({ kind: 'polish', piece: { id: a.id } });
    p.finishPiece(1, a.id, '');
    expect(p.nextTask(1)).toEqual({ kind: 'none', reason: 'no_work' });
    expect(p.workerHasWork()).toBe(false);
    p.finishPiece(2, b.id, '');
    expect(p.nextTask(2)).toMatchObject({ kind: 'polish', piece: { id: b.id } });
    p.finishPiece(2, b.id, '');
    expect(p.nextTask(2)).toEqual({ kind: 'none', reason: 'no_work' });
    expect(p.snapshot().pieces.map((x) => x.polish)).toEqual([1, 1]);
    expect(p.workerWork()).toEqual({ status: 'stage_done', stage: 'design' });
    expect(p.workerWork()).toBeNull();
  });

  it('skips polishing when the user wants it fast', () => {
    building(1, 1);
    p.setProfile({ pace: 'fast', mood: 'auto', scope: 'auto' });
    start(1);
    p.finishPiece(1, pieceOf(p.nextTask(1)).id, '');
    expect(p.nextTask(1)).toEqual({ kind: 'none', reason: 'no_work' });
    expect(p.workerWork()).toEqual({ status: 'stage_done', stage: 'design' });
  });

  it('follows a change of the number of agents while work is going on', () => {
    building(6, 2);
    expect(p.workerWork()).toEqual({ status: 'spawn', agents: [1, 2] });
    start(1);
    start(2);
    const one = pieceOf(p.nextTask(1));
    const two = pieceOf(p.nextTask(2));
    p.setSettings({ agents: 4 });
    expect(p.workerWork()).toEqual({ status: 'spawn', agents: [3, 4] });
    now += 10_000;
    p.setSettings({ agents: 1 });
    // Agent 2 finishes what it has, then rests. Agent 1 carries on.
    p.finishPiece(2, two.id, '');
    expect(p.nextTask(2)).toEqual({ kind: 'none', reason: 'reduced' });
    p.finishPiece(1, one.id, '');
    expect(p.nextTask(1).kind).toBe('piece');
    expect(p.snapshot().feed.filter((f) => f.kind === 'count').map((f) => f.data.agents)).toEqual([2, 4, 1]);
  });

  it('hands out no new work while paused', () => {
    building(3);
    start(1);
    const one = pieceOf(p.nextTask(1));
    p.setPaused(true);
    p.finishPiece(1, one.id, '');
    expect(p.nextTask(1)).toEqual({ kind: 'none', reason: 'paused' });
    expect(p.snapshot().agents[0]!.live).toBe(false);
  });
});

describe('memo = task', () => {
  it('goes to the first agent that finishes, ahead of the remaining pieces', () => {
    const [first] = building(4, 2);
    start(1);
    start(2);
    const one = pieceOf(p.nextTask(1));
    pieceOf(p.nextTask(2));
    p.finishPiece(1, one.id, '');
    pieceOf(p.nextTask(1)); // agent 1 moves on to P3
    const memo = p.addMemo('버튼을 더 크게 해 주세요', { piece: first!.id });
    expect(memo).toMatchObject({ kind: 'memo', status: 'waiting', for: 'agent', file: 'src/P1.tsx', piece: first!.id, anchor: { label: 'P1' } });

    // Agent 2 finishes first, so it takes the memo even though agent 1 built that piece.
    p.finishPiece(2, 'pc_002', '');
    const w = p.nextTask(2);
    expect(w).toMatchObject({ kind: 'task', task: { id: memo.id, status: 'working', agent: 2 }, again: false });

    p.hookPreEdit('id-2', abs('src/P1.tsx'));
    expect(p.snapshot().tasks[0]!.stepsDone).toBe(1);
    p.hookPostEdit('id-2', abs('src/P1.tsx'));
    expect(p.snapshot().tasks[0]!.stepsDone).toBe(2);
    p.resolveTask(2, memo.id, '버튼을 44px로 키움');
    expect(p.snapshot().tasks[0]).toMatchObject({ status: 'done', stepsDone: 3, summary: '버튼을 44px로 키움' });
    expect(p.snapshot().feed.map((f) => f.kind).slice(-3)).toEqual(['memo', 'task_taken', 'task_done']);
    expect(p.nextTask(2).kind).toBe('piece');
  });

  it('goes to the agent still editing that file, through its next report', () => {
    building(3, 3);
    for (const n of [1, 2, 3]) start(n);
    const one = pieceOf(p.nextTask(1));
    const two = pieceOf(p.nextTask(2));
    const memo = p.addMemo('제목을 굵게', { piece: one.id });

    // Agent 2 is free first but must not touch agent 1's file.
    p.finishPiece(2, two.id, '');
    expect(p.nextTask(2)).toMatchObject({ kind: 'piece', piece: { name: 'P3' } });
    expect(p.snapshot().tasks[0]!.status).toBe('waiting');

    expect(p.report(1, '머리글을 만드는 중')).toMatchObject([{ id: memo.id, status: 'working', agent: 1 }]);
    expect(p.report(1, '계속')).toEqual([]);
    expect(() => p.finishPiece(1, one.id, '')).toThrow(/Handle task_001 first/);
    p.resolveTask(1, memo.id, '굵게 함');
    p.finishPiece(1, one.id, '');
  });

  it('is handed to the agent editing the file it turns out to be about, instead of being closed unchanged', () => {
    building(2, 3);
    p.setProfile({ pace: 'fast', mood: 'auto', scope: 'auto' });
    for (const n of [1, 2, 3]) start(n);
    const one = pieceOf(p.nextTask(1));
    const two = pieceOf(p.nextTask(2));
    // A memo about a screen names no file: agent 3, with nothing else to do, takes it.
    const memo = p.addMemo('예약 버튼이 더 눈에 띄면 좋겠어요', { label: '홈 화면', screen: '홈' });
    // It comes with the parts of that screen and their files, so the agent does not have to search.
    expect(p.nextTask(3)).toMatchObject({
      kind: 'task',
      task: { id: memo.id, file: null },
      places: [
        { screen: '홈', name: 'P1', file: 'src/P1.tsx' },
        { screen: '홈', name: 'P2', file: 'src/P2.tsx' },
      ],
    });
    // The button is in agent 2's file. The edit is refused, and the refusal says what to do instead.
    expect(p.hookPreEdit('id-3', abs(two.file)).deny).toMatch(/pass_task with id "task_001" and file "src\/P2.tsx"/);
    expect(() => p.passTask(3, memo.id, 'src/helpers.ts')).toThrow(/Nobody else is editing/);
    expect(() => p.passTask(1, memo.id, two.file)).toThrow(/not yours/);
    expect(() => p.passTask(3, memo.id, '../outside.ts')).toThrow(/not a file of this project/);
    expect(p.passTask(3, memo.id, two.file, '확정 버튼을 더 크고 진하게')).toEqual({ to: 2 });
    expect(p.snapshot().tasks[0]).toMatchObject({ status: 'waiting', agent: null, file: two.file, piece: two.id, note: '확정 버튼을 더 크고 진하게' });
    expect(p.snapshot().feed.at(-1)).toMatchObject({ kind: 'task_passed', agent: 3, data: { task: memo.id, to: 2, file: two.file } });
    // Nobody else may take it, and nobody is started for it.
    expect(p.nextTask(3)).toEqual({ kind: 'none', reason: 'no_work' });
    p.finishPiece(1, one.id, '');
    expect(p.nextTask(1)).toEqual({ kind: 'none', reason: 'no_work' });
    // Agent 2 gets it when it is about to finish, with the note, and cannot finish before handling it.
    expect(() => p.finishPiece(2, two.id, '')).toThrow(/Handle task_001 first[^]*task_001: 예약 버튼이 더 눈에 띄면 좋겠어요 \(from the agent that looked into it: 확정 버튼을 더 크고 진하게\)/);
    expect(p.snapshot().tasks[0]).toMatchObject({ status: 'working', agent: 2 });
    p.resolveTask(2, memo.id, '확정 버튼을 키웠습니다');
    p.finishPiece(2, two.id, '');
  });

  it('slips into the context of the agent editing that file, after its next edit', () => {
    building(1, 1);
    start(1);
    const one = pieceOf(p.nextTask(1));
    expect(p.hookPostEdit('id-1', abs(one.file))).toEqual({});
    p.addMemo('색을 더 진하게', { piece: one.id });
    const { context } = p.hookPostEdit('id-1', abs(one.file));
    expect(context).toMatch(/task_001: 색을 더 진하게/);
    expect(p.hookPostEdit('id-1', abs(one.file))).toEqual({});
    expect(p.snapshot().pieces[0]).toMatchObject({ edits: 3 });
    expect(p.snapshot().agents[0]).toMatchObject({ edits: 3, file: 'src/P1.tsx', editing: false });
  });

  it('left on one element says which element, to the agent that gets it', () => {
    building(1, 1);
    start(1);
    const one = pieceOf(p.nextTask(1));
    p.hookPostEdit('id-1', abs(one.file));
    // The place alone names the file and its piece: the page knows nothing of pieces.
    const memo = p.addMemo('더 크게', { source: `${one.file}:11:13`, tag: 'a', text: '빵 예약하기', nth: 0, label: '링크 · 빵 예약하기' });
    expect(memo).toMatchObject({ file: one.file, piece: one.id, anchor: { tag: 'a', text: '빵 예약하기', nth: 0 } });
    expect(p.hookPostEdit('id-1', abs(one.file)).context).toMatch(
      /task_001: 더 크게 \[left on the <a> that reads "빵 예약하기", at lines 11 to 13 of src\/P1\.tsx when the memo was left: the memo is about that element\]/,
    );
    // With nothing known but the lines, it still says there was one element, and one line reads as one.
    // One of several drawn by the same lines is told as such.
    p.addMemo('빼기', { source: `${one.file}:4:4`, nth: 1, of: 4 });
    expect(() => p.finishPiece(1, one.id, '')).toThrow(
      /task_002: 빼기 \[left on one element, at line 4 of src\/P1\.tsx when the memo was left, number 2 of the 4 those lines drew \(a memo about how it looks is about all of them\): the memo/,
    );
    // A memo on a piece as a whole says nothing of the kind.
    p.addMemo('색을 더 진하게', { piece: one.id });
    expect(p.hookPostEdit('id-1', abs(one.file)).context).toMatch(/task_003: 색을 더 진하게$/);
  });

  it('without a place can be taken by anyone, and wakes an agent when all are resting', () => {
    building(1, 3);
    start(1);
    p.finishPiece(1, pieceOf(p.nextTask(1)).id, '');
    p.setProfile({ pace: 'fast', mood: 'auto', scope: 'auto' });
    expect(p.nextTask(1)).toEqual({ kind: 'none', reason: 'no_work' });
    p.workerWork(); // stage_done
    p.setStage('done');
    expect(p.workerHasWork()).toBe(false);

    p.addMemo('전체적으로 글자를 키워 주세요');
    expect(p.workerWork()).toEqual({ status: 'spawn', agents: [1] });
    // One memo calls for one agent: nobody else is started while agent 1 is on its way to it.
    expect(p.workerWork()).toBeNull();
    start(1);
    expect(p.workerWork()).toBeNull();
    // Unless it never asks for the work: then someone else is started.
    now += 30_000;
    expect(p.workerWork()).toEqual({ status: 'spawn', agents: [2] });
    expect(p.nextTask(1)).toMatchObject({ kind: 'task', task: { file: null } });
    expect(p.workerWork()).toBeNull();
  });

  it('during planning goes to the Worker', () => {
    p.init('x');
    const memo = p.addMemo('결제는 빼 주세요');
    expect(memo.for).toBe('worker');
    expect(p.workerWork()).toMatchObject({ status: 'tasks', tasks: [{ id: memo.id, status: 'working', agent: 0 }] });
    expect(p.workerWork()).toBeNull();
    p.resolveTask(0, memo.id, '결제를 뺌');
    expect(p.snapshot().tasks[0]!.status).toBe('done');
  });

  it('finds the web addresses a memo gives as references', () => {
    expect(referenceSites('https://nodejs.org/en 사이트처럼, 그리고 http://a.kr/x?y=1.')).toEqual(['https://nodejs.org/en', 'http://a.kr/x?y=1']);
    expect(referenceSites('(참고: https://b.com/c) https://b.com/c')).toEqual(['https://b.com/c']);
    expect(referenceSites('주소 없음')).toEqual([]);
  });

  it('rejects empty and oversized memos and unknown places', () => {
    building(1);
    expect(() => p.addMemo('  ')).toThrow(/empty/);
    expect(() => p.addMemo('x'.repeat(2001))).toThrow(/too long/);
    expect(() => p.addMemo('x', { piece: 'pc_999' })).toThrow(/Unknown piece/);
    expect(p.addMemo('x', { source: 'src/P1.tsx:42:8' })).toMatchObject({ file: 'src/P1.tsx', piece: 'pc_001' });
  });
});

describe('where an agent is working', () => {
  const text = ['export function P1() {', '  return (', '    <section>', '      <h1>빵집</h1>', '      <p>소개</p>', '    </section>', '  );', '}', ''].join('\n');
  const write = (file: string, body: string) => {
    fs.mkdirSync(path.dirname(abs(file)), { recursive: true });
    fs.writeFileSync(abs(file), body);
  };

  it('turns the text an edit looks for into the line where the change begins', () => {
    building(2, 2);
    start(1);
    const one = pieceOf(p.nextTask(1));
    write(one.file, text);
    // The edit replaces "소개" inside a longer piece of context: the change begins on line 5, not where the context does.
    p.hookPreEdit('id-1', abs(one.file), { find: '      <h1>빵집</h1>\n      <p>소개</p>', offset: 25 });
    expect(p.snapshot().agents[0]).toMatchObject({ file: one.file, line: 5, editing: true });
    // After the edit the new text is in the file: the line is found again from that.
    write(one.file, text.replace('소개', '매일 아침 굽습니다'));
    p.hookPostEdit('id-1', abs(one.file), { find: '      <h1>빵집</h1>\n      <p>매일 아침', offset: 25 });
    expect(p.snapshot().agents[0]).toMatchObject({ line: 5, editing: false, edits: 1 });
    // Files saved with Windows line ends are searched all the same.
    write(one.file, text.replace(/\n/g, '\r\n'));
    p.hookPreEdit('id-1', abs(one.file), { find: '      <h1>빵집</h1>\n      <p>소개</p>', offset: 0 });
    expect(p.snapshot().agents[0]!.line).toBe(4);
    // Text that is not there (the file changed in between), and a file written whole: no line.
    p.hookPreEdit('id-1', abs(one.file), { find: 'nowhere', offset: 0 });
    expect(p.snapshot().agents[0]!.line).toBeNull();
    // If the new text cannot be found afterwards, the place the edit began stands.
    p.hookPreEdit('id-1', abs(one.file), { find: '<h1>', offset: 0 });
    p.hookPostEdit('id-1', abs(one.file), { find: 'gone again', offset: 0 });
    expect(p.snapshot().agents[0]!.line).toBe(4);
    p.hookPreEdit('id-1', abs(one.file));
    expect(p.snapshot().agents[0]).toMatchObject({ file: one.file, line: null });
    // Nothing of the text itself is kept.
    expect(JSON.stringify(p.snapshot())).not.toContain('nowhere');
    expect(fs.readFileSync(path.join(dir, '.matryoshka/activity.jsonl'), 'utf8')).not.toContain('<h1>');
  });

  it('forgets where an agent was when it takes its next work', () => {
    building(2, 1);
    start(1);
    const one = pieceOf(p.nextTask(1));
    write(one.file, text);
    p.hookPreEdit('id-1', abs(one.file), { find: '<h1>', offset: 0 });
    p.hookPostEdit('id-1', abs(one.file), { find: '<h1>', offset: 0 });
    p.finishPiece(1, one.id, 'done');
    const two = pieceOf(p.nextTask(1));
    expect(two.id).not.toBe(one.id);
    expect(p.snapshot().agents[0]).toMatchObject({ file: null, line: null });
  });

  it('keeps where the Worker last edited while agents build, and nothing else of it', () => {
    building(1, 1);
    write('src/screens/Home.tsx', text);
    p.hookPreEdit(null, abs('src/screens/Home.tsx'), { find: '<p>', offset: 0 });
    expect(p.snapshot().workerEdit).toMatchObject({ file: 'src/screens/Home.tsx', line: 5, editing: true, edits: 0 });
    p.hookPostEdit(null, abs('src/screens/Home.tsx'));
    expect(p.snapshot().workerEdit).toMatchObject({ line: 5, editing: false, edits: 1 });
    // Outside the project, or once everything is finished: not followed.
    p.hookPreEdit(null, '/etc/hosts');
    expect(p.snapshot().workerEdit!.file).toBe('src/screens/Home.tsx');
    p.finish();
    p.hookPreEdit(null, abs('src/tokens.css'));
    expect(p.snapshot().workerEdit!.file).toBe('src/screens/Home.tsx');
  });
});

describe('keeping agents out of each other’s files', () => {
  it('refuses an edit to a file another agent is editing', () => {
    building(2, 2);
    start(1);
    start(2);
    const one = pieceOf(p.nextTask(1));
    const two = pieceOf(p.nextTask(2));
    expect(p.hookPreEdit('id-1', abs(one.file))).toEqual({});
    expect(p.snapshot().agents[0]).toMatchObject({ file: one.file, editing: true });
    expect(p.hookPreEdit('id-1', abs(two.file)).deny).toMatch(/Agent 2 is editing src\/P2.tsx/);
    // Shared files and new helper files belong to nobody.
    expect(p.hookPreEdit('id-1', abs('src/helpers.ts'))).toEqual({});
    // The Worker and subagents that never joined are let through.
    expect(p.hookPreEdit(null, abs(two.file))).toEqual({});
    expect(p.hookPreEdit('stranger', abs(two.file))).toEqual({});
    expect(p.hookPreEdit('id-1', '/etc/hosts')).toEqual({});
  });

  it('lets an agent edit a finished piece only while it holds a task on it', () => {
    building(2, 2);
    start(1);
    start(2);
    const one = pieceOf(p.nextTask(1));
    p.finishPiece(1, one.id, '');
    p.addMemo('고쳐 주세요', { piece: one.id });
    expect(p.nextTask(1)).toMatchObject({ kind: 'task' });
    expect(p.hookPreEdit('id-2', abs(one.file)).deny).toMatch(/Agent 1/);
    expect(p.hookPreEdit('id-1', abs(one.file))).toEqual({});
  });
});

describe('agents ending', () => {
  it('are kept going while they hold a piece or more work waits, up to a limit', () => {
    building(2, 1);
    start(1);
    const one = pieceOf(p.nextTask(1));
    expect(p.hookSubagentStop('id-1').block).toMatch(/not finished piece pc_001/);
    p.finishPiece(1, one.id, '');
    expect(p.hookSubagentStop('id-1').block).toMatch(/More work is waiting/);
    expect(p.hookSubagentStop('id-1').block).toBeDefined();
    // Three times in a row without asking for work: let it go.
    expect(p.hookSubagentStop('id-1')).toEqual({});
    expect(p.snapshot().agents[0]!.live).toBe(false);
    expect(p.hookSubagentStop('unknown')).toEqual({});
    expect(p.hookSubagentStop(null)).toEqual({});
  });

  it('hand their unfinished work back', () => {
    building(1, 1);
    p.setProfile({ pace: 'fast', mood: 'auto', scope: 'auto' });
    start(1);
    const one = pieceOf(p.nextTask(1));
    for (let i = 0; i < 4; i++) p.hookSubagentStop('id-1');
    expect(p.snapshot().pieces[0]).toMatchObject({ status: 'waiting', agent: null });
    expect(p.workerWork()).toEqual({ status: 'spawn', agents: [1] });
    start(1);
    expect(p.nextTask(1)).toMatchObject({ kind: 'piece', piece: { id: one.id }, again: false });
  });

  it('are let go after a long silence', () => {
    building(1, 1);
    start(1);
    p.nextTask(1);
    now += 61_000;
    p.workerWork();
    const s = p.snapshot();
    expect(s.agents[0]!.live).toBe(false);
    expect(s.pieces[0]!.status).toBe('waiting');
  });

  it('are not running after the session is reopened', () => {
    building(2, 2);
    start(1);
    p.nextTask(1);
    p = open();
    const s = p.snapshot();
    expect(s.agents.every((a) => !a.live)).toBe(true);
    expect(s.pieces.every((x) => x.status === 'waiting')).toBe(true);
    expect(p.init('ignored')).toEqual({ resumed: true });
    expect(p.workerWork()).toEqual({ status: 'spawn', agents: [1, 2] });
  });
});

describe('decisions that do not stop the work', () => {
  const ask = (n = 1, piece: string | null = 'pc_001') => p.openDecisions({ agent: n, piece }, [decide()])[0]!;

  it('applies an unsure answer and shows it, without waiting', () => {
    building(1, 1);
    start(1);
    p.nextTask(1);
    const d = ask();
    expect(d).toMatchObject({ stage: 'design', piece: 'pc_001', askedBy: 1, status: 'open' });
    expect(JSON.stringify(p.proxyContext([d.id]))).not.toContain('recommendation');
    expect(p.submitChoices([{ id: d.id, choice: 'A', confidence: 0.62, reason: '간단하게와 조금 어긋남' }])).toEqual({ recorded: [d.id], errors: [] });
    expect(p.decisionsById([d.id])[0]).toMatchObject({ status: 'decided', chosen: 'A', decidedBy: 'proxy', flags: ['unsure'], unsure: 'low_confidence' });
    expect(p.snapshot().tasks).toHaveLength(0);
  });

  it('turns a changed decision into a redo task for that piece only', () => {
    building(2, 2);
    start(1);
    start(2);
    const one = pieceOf(p.nextTask(1));
    const d = ask(1, one.id);
    p.submitChoices([{ id: d.id, choice: 'A', confidence: 0.62, reason: 'r' }]);
    p.finishPiece(1, one.id, '');

    p.userChoose(d.id, 'B');
    const s = p.snapshot();
    expect(s.decisions[0]).toMatchObject({ chosen: 'B', decidedBy: 'user', flags: ['user_changed'] });
    expect(s.tasks[0]).toMatchObject({ kind: 'redo', status: 'waiting', piece: one.id, file: one.file, decision: d.id, for: 'agent' });
    expect(s.tasks[0]!.text).toBe('전화번호 형식을 확인할까요? → 확인 안 함');
    expect(s.overrides).toMatchObject([{ proxyChoiceLabel: '간단히 확인', userChoiceLabel: '확인 안 함' }]);
    expect(s.feed.at(-1)).toMatchObject({ kind: 'changed', data: { from: '간단히 확인', to: '확인 안 함' } });
    expect(p.proxyContext([d.id]).times_the_user_overruled_you).toHaveLength(1);

    // Changing again before anyone took it updates the same task.
    p.userChoose(d.id, 'A');
    expect(p.snapshot().tasks).toHaveLength(1);
    expect(p.snapshot().tasks[0]!.text).toMatch(/간단히 확인$/);
    expect(p.nextTask(1)).toMatchObject({ kind: 'task', task: { kind: 'redo' }, decision: { chosen: 'A' } });
  });

  it('lets the user confirm an unsure choice by picking it', () => {
    building(1, 1);
    const d = ask(1, null);
    p.submitChoices([{ id: d.id, choice: 'A', confidence: 0.5, reason: 'r' }]);
    p.userChoose(d.id, 'A');
    expect(p.snapshot().decisions[0]).toMatchObject({ chosen: 'A', decidedBy: 'user', flags: [] });
    expect(p.snapshot().tasks).toHaveLength(0);
    expect(p.snapshot().feed.at(-1)!.kind).toBe('confirmed');
  });

  it('sends a changed planning decision to the Worker', () => {
    p.init('x');
    const d = p.openDecisions({ agent: 0 }, [decide()])[0]!;
    expect(d).toMatchObject({ stage: 'planning', piece: null, askedBy: 0 });
    p.submitChoices([{ id: d.id, choice: 'A', confidence: 0.9, reason: 'r' }]);
    p.userChoose(d.id, 'B');
    expect(p.workerWork()).toMatchObject({ status: 'tasks', tasks: [{ kind: 'redo', for: 'worker', decision: d.id }] });
  });

  it('waits for the user only when they turned that on', () => {
    building(1, 1);
    p.setSettings({ stopOnLowConfidence: true });
    start(1);
    p.nextTask(1);
    const d = ask();
    expect(() => p.userChoose(d.id, 'A')).toThrow(/still deciding/);
    p.submitChoices([{ id: d.id, choice: 'A', confidence: 0.5, reason: 'r' }]);
    expect(p.decisionsById([d.id])[0]).toMatchObject({ status: 'needs_user', chosen: null });
    p.userChoose(d.id, 'B');
    expect(p.decisionsById([d.id])[0]).toMatchObject({ status: 'decided', chosen: 'B', decidedBy: 'user', flags: [] });
    // The agent was waiting for this answer, so nothing has to be redone.
    expect(p.snapshot().tasks).toHaveLength(0);
  });

  it('asks the proxy about four decisions per call at most', () => {
    building(1, 1);
    const created = p.openDecisions({ agent: 1, piece: 'pc_001' }, Array.from({ length: 5 }, () => decide({ recommendation: 'B' })));
    expect(created.map((d) => d.status)).toEqual(['open', 'open', 'open', 'open', 'decided']);
    expect(created[4]).toMatchObject({ chosen: 'B', decidedBy: 'asker', flags: ['over_cap'] });
  });

  it('rejects malformed decisions and answers', () => {
    building(1, 1);
    expect(() => p.openDecisions({ agent: 1 }, [])).toThrow(/at least one/);
    expect(() => p.openDecisions({ agent: 1 }, [decide({ recommendation: 'Z' })])).toThrow(/recommendation/);
    expect(() => p.openDecisions({ agent: 1, piece: 'pc_404' }, [decide()])).toThrow(/Unknown piece/);
    const d = ask();
    const result = p.submitChoices([
      { id: 'dp_999', choice: 'A', confidence: 0.9, reason: 'r' },
      { id: d.id, choice: 'Z', confidence: 0.9, reason: 'r' },
      { id: d.id, choice: 'A', confidence: 1.5, reason: 'r' },
    ]);
    expect(result.recorded).toEqual([]);
    expect(result.errors).toHaveLength(3);
    expect(() => p.userChoose(d.id, 'Z')).toThrow(/Unknown option/);
  });
});

describe('the Worker waiting', () => {
  it('is sent back to waiting when it tries to stop, each time it has waited again', () => {
    expect(p.hookStop()).toEqual({});
    building(1, 1);
    expect(p.hookStop().block).toMatch(/still running.*wait_for_work/);
    // It went back to waiting, so the next stop is asked about again.
    p.workerWork();
    expect(p.hookStop().block).toMatch(/wait_for_work/);
    p.workerWork();
    p.finish();
    expect(p.hookStop()).toEqual({});
    expect(p.workerWork()).toEqual({ status: 'finished' });
  });

  it('is let go when it stops a second time without having waited, and the workspace rests', () => {
    building(1, 1);
    expect(p.hookStop().block).toMatch(/wait_for_work/);
    expect(p.hookStop()).toEqual({});
    expect(p.snapshot().resting).toBe(true);
    // Resting: nobody is asked anything, until the Worker waits again.
    expect(p.hookStop()).toEqual({});
    p.workerWork();
    expect(p.snapshot().resting).toBe(false);
    expect(p.hookStop().block).toMatch(/wait_for_work/);
  });

  it('keeps waiting after everything is built: a memo may still come', () => {
    building(1, 1);
    p.setProfile({ pace: 'fast', mood: 'auto', scope: 'auto' });
    start(1);
    p.finishPiece(1, pieceOf(p.nextTask(1)).id, '');
    p.nextTask(1);
    p.workerWork();
    p.setStage('done');
    expect(p.busy()).toBe(false);
    expect(p.hookStop().block).toMatch(/still open.*wait_for_work.*"finished" or "rest"/);
    p.workerWork();
    p.rest();
    expect(p.hookStop()).toEqual({});

    // A later session that only opens the folder is not running the project: it may end its turns.
    p = open();
    expect(p.snapshot()).toMatchObject({ stage: 'done', resting: false });
    expect(p.hookStop()).toEqual({});
    p.workerWork();
    expect(p.hookStop().block).toMatch(/still open/);
  });

  it('wakes a waiter when work arrives', async () => {
    p.init('x');
    const waiting = p.waitFor(() => p.workerHasWork(), 5_000);
    p.addMemo('결제는 빼 주세요');
    expect(await waiting).toBe(true);
    expect(await p.waitFor(() => false, 20)).toBe(false);
    const aborted = new AbortController();
    const cancelled = p.waitFor(() => false, 5_000, aborted.signal);
    aborted.abort();
    expect(await cancelled).toBe(false);
  });
});

describe('records', () => {
  it('writes state, the activity log and the decision log into .matryoshka/', () => {
    building(1, 1);
    const d = p.openDecisions({ agent: 1, piece: 'pc_001' }, [decide()])[0]!;
    p.submitChoices([{ id: d.id, choice: 'A', confidence: 0.9, reason: 'r' }]);
    const meta = path.join(dir, '.matryoshka');
    expect(JSON.parse(fs.readFileSync(path.join(meta, 'state.json'), 'utf8')).version).toBe(2);
    const lines = (name: string) =>
      fs
        .readFileSync(path.join(meta, name), 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l).type);
    expect(lines('activity.jsonl')).toEqual(expect.arrayContaining(['project_started', 'pieces_added', 'decisions_opened', 'proxy_answered']));
    expect(lines('decisions.jsonl')).toEqual(['decisions_opened', 'proxy_answered']);
  });
});

describe('agents that end, restarts and shared files', () => {
  it('does not call back an agent it already let go, and refuses edits from the one it replaced', () => {
    building(1, 2);
    start(1);
    start(2);
    const piece = pieceOf(p.nextTask(2));
    expect(p.nextTask(1)).toMatchObject({ kind: 'none' });
    p.finishPiece(2, piece.id, 'done');
    // The finished piece can be polished, so there is work again, but agent 1 was told to end.
    expect(p.hookSubagentStop('id-1')).toEqual({});
    // Until it asks for work again, it holds nothing and may not edit.
    expect(p.hookPreEdit('id-1', abs('src/P1.tsx')).deny).toMatch(/next_task/);
    // A new subagent takes number 1: the old one is retired for good.
    p.bindAgent('id-1b', 1);
    p.join(1);
    expect(pieceOf(p.nextTask(1)).id).toBe(piece.id);
    expect(p.hookPreEdit('id-1', abs('src/P1.tsx')).deny).toMatch(/taken over/);
    expect(p.hookSubagentStop('id-1')).toEqual({});
    expect(p.hookPreEdit('id-1b', abs('src/P1.tsx'))).toEqual({});
  });

  it('keeps an agent that is waiting for the user alive', () => {
    building(1);
    p.setSettings({ stopOnLowConfidence: true });
    start(1);
    const piece = pieceOf(p.nextTask(1));
    const [d] = p.openDecisions({ agent: 1, piece: piece.id }, [decide()]);
    p.submitChoices([{ id: d!.id, choice: 'A', confidence: 0.2, reason: 'not sure' }]);
    expect(p.decisionsById([d!.id])[0]!.status).toBe('needs_user');
    for (let i = 0; i < 5; i++) {
      now += 50_000;
      p.stillAsking([d!.id]);
      p.workerWork();
    }
    expect(p.snapshot().pieces[0]).toMatchObject({ status: 'building', agent: 1 });
  });

  it('gives a memo on a piece nobody has started to whoever builds that piece', () => {
    const [p1, p2] = building(2);
    start(1);
    start(2);
    expect(pieceOf(p.nextTask(1)).id).toBe(p1!.id);
    const memo = p.addMemo('더 크게', { piece: p2!.id });
    // Agent 2 gets the piece, not the memo on its own: otherwise two agents would share the file.
    expect(pieceOf(p.nextTask(2)).id).toBe(p2!.id);
    expect(p.report(2, 'starting').map((t) => t.id)).toEqual([memo.id]);
    expect(() => p.finishPiece(2, p2!.id, 'done')).toThrow(/first/);
    p.resolveTask(2, memo.id, 'bigger');
    p.finishPiece(2, p2!.id, 'done');
  });

  it('does not hand out a piece while another agent is fixing a task in its file', () => {
    const [p1] = building(1, 3);
    start(1);
    p.finishPiece(1, pieceOf(p.nextTask(1)).id, 'done');
    const memo = p.addMemo('색을 바꿔 주세요', { piece: p1!.id });
    const w = p.nextTask(1);
    expect(w).toMatchObject({ kind: 'task', task: { id: memo.id } });
    // The next stage reuses the same file.
    p.setStage('develop');
    p.addPieces('develop', '홈', pieces(1));
    start(2);
    expect(p.nextTask(2)).toMatchObject({ kind: 'none' });
    p.resolveTask(1, memo.id, 'changed');
    expect(pieceOf(p.nextTask(1)).stage).toBe('develop');
  });

  it('adds all pieces of a call or none', () => {
    building(1);
    expect(() =>
      p.addPieces('design', '메뉴', [
        { name: 'A', file: 'src/A.tsx', brief: '' },
        { name: 'B', file: '../outside.tsx', brief: '' },
      ]),
    ).toThrow(/outside/);
    expect(p.snapshot().pieces).toHaveLength(1);
    expect(p.addPieces('design', '메뉴', [{ name: 'A', file: 'src/A.tsx', brief: '' }])).toHaveLength(1);
  });

  it('hands the Worker its work again after a restart', () => {
    p.init('빵집 사이트');
    const memo = p.addMemo('결제는 빼 주세요');
    expect(p.workerWork()).toMatchObject({ status: 'tasks' });
    p.setStage('design');
    p.addPieces('design', '홈', pieces(1));
    p = open();
    const again = p.workerWork();
    expect(again).toMatchObject({ status: 'tasks' });
    expect(again && again.status === 'tasks' && again.tasks[0]!.id).toBe(memo.id);
  });

  it('turns an answer into a task when the agent that asked is gone', () => {
    building(1);
    p.setSettings({ stopOnLowConfidence: true });
    start(1);
    const piece = pieceOf(p.nextTask(1));
    const [d] = p.openDecisions({ agent: 1, piece: piece.id }, [decide()]);
    p.submitChoices([{ id: d!.id, choice: 'A', confidence: 0.2, reason: 'not sure' }]);
    // While the asker is there it reads the answer itself: no task.
    p.userChoose(d!.id, 'B');
    expect(p.snapshot().tasks).toHaveLength(0);

    const [d2] = p.openDecisions({ agent: 1, piece: piece.id }, [decide({ recommendation: 'B' })]);
    p.submitChoices([{ id: d2!.id, choice: 'A', confidence: 0.2, reason: 'not sure' }]);
    p.hookSubagentStop('id-1'); // blocked: it holds the piece
    now += 61_000;
    p.workerWork(); // silent too long: reaped
    p.userChoose(d2!.id, 'B');
    expect(p.snapshot().tasks).toMatchObject([{ kind: 'redo', decision: d2!.id, status: 'waiting' }]);
  });

  it('settles a question the asker never got an answer to when the asker ends', () => {
    building(1);
    start(1);
    const piece = pieceOf(p.nextTask(1));
    const [d] = p.openDecisions({ agent: 1, piece: piece.id }, [decide({ recommendation: 'B' })]);
    now += 61_000;
    p.workerWork();
    expect(p.decisionsById([d!.id])[0]).toMatchObject({ status: 'decided', chosen: 'B', decidedBy: 'asker' });
  });
});

describe('the timeline', () => {
  const spans = () => p.snapshot().spans.map((x) => `${x.agent}:${x.kind}:${x.target ?? '-'}:${x.to === null ? 'open' : 'closed'}:${x.edits.length}`);

  it('keeps one open span for the Worker while it plans, and marks each save of the plan', () => {
    p.init('빵집 사이트');
    expect(spans()).toEqual(['0:plan:-:open:0']);
    now += 30_000;
    p.setPlan({ summary: 's', screens: ['홈'], features: [], checks: [] });
    const memo = p.addMemo('품절 표시');
    now += 5_000;
    p.workerWork(); // takes the memo
    expect(spans()).toEqual(['0:plan:-:closed:1', `0:memo:${memo.id}:open:0`]);
    now += 20_000;
    p.resolveTask(0, memo.id, 'done');
    expect(spans().at(-1)).toBe('0:plan:-:open:0');
    p.setStage('design');
    expect(spans().every((x) => x.endsWith(':0') || x.includes('closed'))).toBe(true);
    expect(p.snapshot().spans.filter((x) => x.to === null)).toEqual([]);
  });

  it('opens a span when work is handed out, ticks on each edit, and closes it when the work ends', () => {
    const [piece] = building(1);
    start(1);
    p.nextTask(1);
    now += 10_000;
    p.hookPreEdit('id-1', abs(piece!.file));
    p.hookPostEdit('id-1', abs(piece!.file));
    now += 10_000;
    p.hookPostEdit('id-1', abs(piece!.file));
    expect(spans()).toEqual([`1:write:${piece!.id}:open:2`]);
    const from = p.snapshot().spans[0]!.from;
    now += 5_000;
    p.finishPiece(1, piece!.id, 'ok');
    const done = p.snapshot().spans[0]!;
    expect(done.agent).toBe(1);
    expect(Date.parse(done.to!) - Date.parse(from)).toBe(25_000);
    // Nothing else to build: the same piece comes back for a polish pass, as a span of its own.
    expect(p.nextTask(1).kind).toBe('polish');
    expect(spans()).toEqual([`1:write:${piece!.id}:closed:2`, `1:polish:${piece!.id}:open:0`]);
  });

  it('shows a memo that arrives in the middle of a piece as its own span, then goes back to the piece', () => {
    const [piece] = building(1);
    start(1);
    p.nextTask(1);
    const memo = p.addMemo('더 크게', { piece: piece!.id });
    now += 1_000;
    p.hookPostEdit('id-1', abs(piece!.file)); // the memo is delivered to the owner here
    expect(spans()).toEqual([`1:write:${piece!.id}:closed:1`, `1:memo:${memo.id}:open:0`]);
    now += 1_000;
    p.resolveTask(1, memo.id, 'bigger');
    expect(spans().at(-1)).toBe(`1:write:${piece!.id}:open:0`);
  });

  it('closes the span of an agent that went silent, and everything that was open when the server restarts', () => {
    building(2, 2);
    start(1);
    start(2);
    p.nextTask(1);
    p.nextTask(2);
    now += 61_000;
    p.report(2, 'still here');
    p.workerWork(); // agent 1 is reaped
    expect(p.snapshot().spans.filter((x) => x.to === null).map((x) => x.agent)).toEqual([2]);
    const before = p.snapshot().updatedAt;
    now += 3_600_000;
    p = open();
    const after = p.snapshot().spans;
    expect(after.every((x) => x.to !== null)).toBe(true);
    expect(after.find((x) => x.agent === 2)!.to).toBe(before);
  });
});

describe('checks: errors the app being built reports', () => {
  const broke = (file = 'src/P1.tsx', message = 'Unexpected token. Did you mean `{">"}`?', line: number | null = 12) =>
    p.reportProblem({ source: 'build', file: abs(file), message, line });
  const checks = () => p.snapshot().tasks.filter((t) => t.kind === 'check');
  /** One piece, built by agent 1, who is waiting for more. */
  const built = () => {
    const [p1] = building(1, 3);
    start(1);
    p.finishPiece(1, pieceOf(p.nextTask(1)).id, 'done');
    return p1!;
  };

  it('only watches an error at first, and makes it a task once it has stayed', () => {
    const p1 = built();
    broke();
    p.checkProblems();
    expect(checks()).toEqual([]);
    // Said again by the dev server: the same error, not a second one.
    now += 3000;
    broke();
    expect(p.snapshot().problems).toHaveLength(1);
    now += 5000;
    p.checkProblems();
    expect(checks()).toEqual([]);
    now += 1000;
    p.checkProblems();
    expect(checks()).toHaveLength(1);
    expect(checks()[0]).toMatchObject({
      status: 'waiting',
      file: 'src/P1.tsx',
      piece: p1.id,
      check: { source: 'build', line: 12 },
      anchor: { label: 'P1' },
    });
    expect(p.snapshot().feed.at(-1)).toMatchObject({ who: 'worker', kind: 'check' });
    // Still broken a minute later: one task, not one more every two seconds.
    now += 60_000;
    broke();
    p.checkProblems();
    expect(checks()).toHaveLength(1);

    const w = p.nextTask(1);
    expect(w).toMatchObject({ kind: 'task', task: { kind: 'check', id: checks()[0]!.id } });
    p.resolveTask(1, checks()[0]!.id, '닫는 괄호를 넣었습니다');
    expect(p.snapshot().problems).toEqual([]);
    expect(checks()[0]).toMatchObject({ status: 'done', agent: 1 });
  });

  it('leaves a file alone while an agent is still building it', () => {
    building(1, 3);
    start(1);
    const piece = pieceOf(p.nextTask(1));
    p.hookPreEdit('id-1', abs(piece.file));
    broke();
    now += 30_000;
    p.report(1, 'still writing');
    p.checkProblems();
    expect(checks()).toEqual([]);
    // The agent calls the piece done with the file still broken: now it is worth a task.
    p.hookPostEdit('id-1', abs(piece.file));
    broke();
    p.finishPiece(1, piece.id, 'done');
    now += 6000;
    p.checkProblems();
    expect(checks()).toHaveLength(1);
  });

  it('forgets an error that the next save of the file took away', () => {
    built();
    broke();
    now += 2000;
    // The Worker saves the file. The error is not said again.
    p.hookPreEdit(null, abs('src/P1.tsx'));
    p.hookPostEdit(null, abs('src/P1.tsx'));
    now += 5000;
    p.checkProblems();
    expect(p.snapshot().problems).toHaveLength(1);
    now += 1000;
    p.checkProblems();
    expect(p.snapshot().problems).toEqual([]);
    expect(checks()).toEqual([]);
  });

  it('keeps an error that is said again after the save', () => {
    built();
    broke();
    now += 2000;
    p.hookPostEdit(null, abs('src/P1.tsx'));
    now += 500;
    broke();
    now += 6000;
    p.checkProblems();
    expect(checks()).toHaveLength(1);
  });

  it('closes a check nobody took when the dev server builds the file again', () => {
    built();
    p.setPaused(true);
    broke();
    now += 6000;
    p.checkProblems();
    // Paused: nothing new is handed out, and nothing new is made either.
    expect(checks()).toEqual([]);
    p.setPaused(false);
    p.checkProblems();
    expect(checks()).toHaveLength(1);
    p.clearProblems('build', abs('src/P1.tsx'));
    expect(p.snapshot().problems).toEqual([]);
    expect(checks()[0]).toMatchObject({ status: 'done', agent: null });
    expect(p.nextTask(1).kind).not.toBe('task');
  });

  it('tries one error three times at most', () => {
    built();
    for (let round = 0; round < 5; round++) {
      broke();
      now += 6000;
      p.checkProblems();
      const open = checks().find((t) => t.status !== 'done');
      if (!open) break;
      expect(p.nextTask(1)).toMatchObject({ kind: 'task', task: { id: open.id } });
      p.resolveTask(1, open.id, 'tried');
      now += 1000;
    }
    expect(checks()).toHaveLength(3);
    // It is still watched, so the workspace can say the app is broken.
    broke();
    expect(p.snapshot().problems).toHaveLength(1);
  });

  it('gives up on a file whose error reads differently every time', () => {
    built();
    for (let round = 0; round < 10; round++) {
      broke('src/P1.tsx', `Unexpected token at offset ${round * 17}`);
      now += 6000;
      p.checkProblems();
      const open = checks().find((t) => t.status !== 'done');
      if (!open) break;
      expect(p.nextTask(1)).toMatchObject({ kind: 'task', task: { id: open.id } });
      p.resolveTask(1, open.id, 'tried');
      now += 1000;
    }
    expect(checks()).toHaveLength(6);
  });

  it('keeps five checks open at most, and makes the rest when there is room', () => {
    building(8, 3);
    start(1);
    for (let i = 1; i <= 8; i++) p.finishPiece(1, pieceOf(p.nextTask(1)).id, 'done');
    for (let i = 1; i <= 8; i++) broke(`src/P${i}.tsx`, `P${i} is not defined`);
    now += 6000;
    p.checkProblems();
    expect(checks()).toHaveLength(5);
    const first = p.nextTask(1);
    if (first.kind !== 'task') throw new Error('expected a task');
    p.resolveTask(1, first.task.id, 'fixed');
    p.checkProblems();
    expect(checks()).toHaveLength(6);
  });

  it('takes an error the page threw, with or without a file, and none before there is an app', () => {
    p.init('빵집');
    p.reportProblem({ source: 'runtime', message: 'x is not defined' });
    expect(p.snapshot().problems ?? []).toEqual([]);
    p.setStage('design');
    p.addPieces('design', '홈', pieces(1));
    start(1);
    p.finishPiece(1, pieceOf(p.nextTask(1)).id, 'done');
    p.reportProblem({ source: 'runtime', message: '  Cannot read properties of undefined (reading "map")\n at http://127.0.0.1:5173/src/P1.tsx?t=1766000000  ', file: 'src/P1.tsx', screen: '/booking' });
    p.reportProblem({ source: 'runtime', message: 'x is not defined', file: '../outside.ts' });
    p.reportProblem({ source: 'runtime', message: '   ' });
    const seen = p.snapshot().problems!;
    expect(seen.map((x) => [x.source, x.file])).toEqual([
      ['runtime', 'src/P1.tsx'],
      ['runtime', null],
    ]);
    expect(seen[0]!.message).toBe('Cannot read properties of undefined (reading "map") at /src/P1.tsx');
    now += 6000;
    p.checkProblems();
    expect(checks().map((t) => [t.file, t.check?.source, t.anchor?.screen ?? null])).toEqual([
      ['src/P1.tsx', 'runtime', '/booking'],
      [null, 'runtime', null],
    ]);
    // After finish nothing is watched any more.
    p.finish();
    p.reportProblem({ source: 'runtime', message: 'late' });
    expect(p.snapshot().problems).toHaveLength(2);
  });

  it('remembers what it watched across a restart', () => {
    built();
    broke();
    p = open();
    expect(p.snapshot().problems).toHaveLength(1);
    start(1);
    now += 6000;
    p.checkProblems();
    expect(checks()).toHaveLength(1);
  });
});

describe('the record of a project', () => {
  it('says who built what, how long it took, and what came of each memo, decision and check', () => {
    const [p1, p2] = building(2, 3);
    start(1);
    start(2);
    const a = pieceOf(p.nextTask(1));
    const b = pieceOf(p.nextTask(2));
    expect([a.id, b.id]).toEqual([p1!.id, p2!.id]);
    p.hookPreEdit('id-1', abs(a.file));
    now += 4000;
    p.hookPostEdit('id-1', abs(a.file));
    p.hookPreEdit('id-2', abs(b.file));
    p.hookPostEdit('id-2', abs(b.file));
    now += 1000;
    p.finishPiece(1, a.id, '상단바를 만들었습니다');
    now += 2000;
    p.finishPiece(2, b.id, '목록을 만들었습니다');
    // A memo on the first piece, done by whoever is free.
    const memo = p.addMemo('글자를 더 크게', { piece: p1!.id, label: 'h1 제목' });
    const w = p.nextTask(2);
    expect(w).toMatchObject({ kind: 'task', task: { id: memo.id } });
    p.hookPreEdit('id-2', abs(a.file));
    p.hookPostEdit('id-2', abs(a.file));
    now += 3000;
    p.resolveTask(2, memo.id, '제목을 키웠습니다');
    // An error that stayed, fixed by agent 1.
    p.reportProblem({ source: 'build', file: abs(b.file), message: 'Unexpected token', line: 3 });
    now += 6000;
    p.checkProblems();
    const check = p.snapshot().tasks.find((t) => t.kind === 'check')!;
    expect(p.nextTask(1)).toMatchObject({ kind: 'task', task: { id: check.id } });
    p.hookPostEdit('id-1', abs(b.file));
    now += 2000;
    p.resolveTask(1, check.id, '괄호를 닫았습니다');
    // Three minutes in which nothing happened do not count as work.
    now += 180_000;
    p.finish();

    const r = p.record();
    expect(r.request).toBe('동네 빵집 예약 사이트');
    expect(r.finishedAt).not.toBeNull();
    expect(r.idleMs).toBe(180_000);
    expect(r.workMs).toBe(18_000);
    expect(r.totals).toMatchObject({ agents: 2, pieces: 2, edits: 4, memos: 1, checks: 1 });
    expect(r.screens).toHaveLength(1);
    expect(r.screens[0]!.pieces.map((x) => [x.name, x.builtBy, x.ms, x.edits, x.summary])).toEqual([
      ['P1', 1, 5000, 1, '상단바를 만들었습니다'],
      ['P2', 2, 7000, 1, '목록을 만들었습니다'],
    ]);
    expect(r.memos).toEqual([
      expect.objectContaining({ n: 1, text: '글자를 더 크게', where: 'h1 제목', agent: 2, status: 'done', tookMs: 3000, edits: 1, summary: '제목을 키웠습니다' }),
    ]);
    expect(r.checks).toEqual([expect.objectContaining({ source: 'build', file: 'src/P2.tsx', agent: 1, status: 'done', edits: 1 })]);
    expect(r.agents).toEqual([
      { n: 1, built: 1, polished: 0, tasks: 1, edits: 2, ms: 7000 },
      { n: 2, built: 1, polished: 0, tasks: 1, edits: 2, ms: 10_000 },
    ]);
  });

  it('is put together from the files alone, for a project nobody has open', () => {
    building(1, 3);
    start(1);
    const a = pieceOf(p.nextTask(1));
    now += 2000;
    p.finishPiece(1, a.id, 'done');
    const state = JSON.parse(fs.readFileSync(abs('.matryoshka/state.json'), 'utf8'));
    const lines = fs
      .readFileSync(abs('.matryoshka/activity.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    // A line cut off in the middle of a write, and one that is not an event, are passed over.
    const r = buildRecord(state, [...lines, { type: 'piece_done' }, null, { at: 'yesterday', type: 'x' }] as ActivityLine[]);
    expect(r.screens[0]!.pieces[0]).toMatchObject({ builtBy: 1, ms: 2000, done: true });
    expect(r.finishedAt).toBeNull();
    // With the log gone, what the state itself knows is still told.
    const bare = buildRecord(state, []);
    expect(bare).toMatchObject({ workMs: 2000, totals: { agents: 0, pieces: 1, edits: 0 } });
    expect(bare.screens[0]!.pieces[0]).toMatchObject({ builtBy: 1, ms: 0 });
  });
});

describe('an app with a server (M4)', () => {
  const api = [
    { method: 'GET' as const, path: '/api/bookings', what: '예약 목록', screens: ['예약 내역'] },
    { method: 'POST' as const, path: '/api/bookings', what: '예약하기', screens: ['예약'] },
  ];
  /** The design is built; the develop stage has one screen piece and one route piece. */
  const withServer = () => {
    p.init('동네 빵집 예약 사이트');
    p.setSettings({ agents: 3 });
    p.setPlan({ summary: '빵 예약', screens: ['예약', '예약 내역'], features: [], checks: [], data: ['예약: 이름, 날짜, 빵'], api });
    p.setStage('develop');
    const [screen] = p.addPieces('develop', '예약', [{ name: '예약 폼', file: 'src/screens/Booking.tsx', brief: 'form' }]);
    const [route] = p.addPieces('develop', 'API', [{ name: '예약 API', file: 'backend/routes/bookings.ts', brief: 'GET and POST' }]);
    return { screen: screen!, route: route! };
  };

  it('keeps what the app stores and its API in the plan', () => {
    withServer();
    expect(p.snapshot().plan).toMatchObject({ data: ['예약: 이름, 날짜, 빵'], api });
  });

  it('keeps the shared files to the Worker, and hands a memo about one to the Worker', () => {
    const { route } = withServer();
    start(1);
    start(2);
    const mine = pieceOf(p.nextTask(1));
    expect(p.hookPreEdit('id-1', abs('src/api/contract.ts')).deny).toMatch(/only the Worker edits it.*finish_piece summary/);
    expect(p.hookPreEdit('id-1', abs('backend/schema.sql')).deny).toMatch(/only the Worker/);
    // The agent's own route file is its own; the Worker may edit the shared ones.
    expect(p.hookPreEdit('id-1', abs(mine.file)).deny).toBeUndefined();
    expect(p.hookPreEdit(null, abs('src/api/contract.ts')).deny).toBeUndefined();

    const memo = p.addMemo('예약 목록에 전화번호도 보여 주세요', { label: '예약 내역' });
    const w = p.nextTask(2);
    expect(w).toMatchObject({ kind: 'task', task: { id: memo.id } });
    expect(p.hookPreEdit('id-2', abs('src/api/contract.ts')).deny).toMatch(new RegExp(`pass_task with id "${memo.id}" and file "src/api/contract.ts"`));
    expect(p.passTask(2, memo.id, 'src/api/contract.ts', '계약에 phone 필드가 없습니다')).toEqual({ to: 0 });
    expect(p.snapshot().tasks.find((t) => t.id === memo.id)).toMatchObject({ for: 'worker', status: 'waiting', file: 'src/api/contract.ts', note: '계약에 phone 필드가 없습니다' });
    const work = p.workerWork();
    expect(work).toMatchObject({ status: 'tasks', tasks: [{ id: memo.id }] });
    p.resolveTask(0, memo.id, '계약에 전화번호를 넣었습니다');
    expect(route.file).toBe('backend/routes/bookings.ts');
  });

  it('ties a memo on a request to the route file that answers it', () => {
    const { route } = withServer();
    const memo = p.addMemo('같은 날 두 번 예약되면 안 돼요', {
      label: 'POST /api/bookings',
      request: { method: 'POST', path: '/api/bookings', status: 201, sent: '{"name":"김"}', got: '{"id":3}' },
    });
    expect(memo).toMatchObject({ file: 'backend/routes/bookings.ts', piece: route.id, for: 'agent' });
    // No route file answers this address yet: the Worker decides where it goes.
    const other = p.addMemo('리뷰도 남길 수 있게', { request: { method: 'GET', path: '/api/reviews?day=1', status: 404 } });
    expect(other).toMatchObject({ file: null, for: 'worker' });
  });

  it('turns a lasting error of the app server into a check, for the Worker when it is in a shared file', () => {
    const { route } = withServer();
    p.reportProblem({ source: 'backend', file: abs(route.file), message: "Cannot read properties of undefined (reading 'name') (POST /api/bookings)", line: 14 });
    p.reportProblem({ source: 'backend', file: abs('backend/db.ts'), message: 'near "TABL": syntax error', line: 22 });
    p.reportProblem({ source: 'backend', file: null, message: "The app's server did not start in time.", line: null });
    now += 7000;
    p.checkProblems();
    const checks = p.snapshot().tasks.filter((t) => t.kind === 'check');
    expect(checks).toHaveLength(3);
    expect(checks.find((t) => t.file === null)).toMatchObject({ for: 'worker', check: { source: 'backend', line: null } });
    expect(checks.find((t) => t.file === route.file)).toMatchObject({ for: 'agent', piece: route.id, check: { source: 'backend', line: 14 } });
    expect(checks.find((t) => t.file === 'backend/db.ts')).toMatchObject({ for: 'worker', check: { source: 'backend', line: 22 } });
    // The server starts again (a file changed): what it said before is forgotten, and checks nobody took go with it.
    p.reportProblem({ source: 'backend', file: abs(route.file), message: 'other', line: 1 });
    p.clearBackendProblems();
    expect(p.snapshot().problems).toEqual([]);
    expect(p.snapshot().tasks.filter((t) => t.kind === 'check' && t.status === 'waiting' && t.for === 'agent')).toEqual([]);
  });

  it('brings the pieces that use a changed part of the contract in line with it, and no others', () => {
    const { screen, route } = withServer();
    const [later] = p.addPieces('develop', '예약 내역', [{ name: '예약 목록', file: 'src/screens/List.tsx', brief: 'list' }]);
    const write = (rel: string, text: string) => {
      fs.mkdirSync(path.dirname(abs(rel)), { recursive: true });
      fs.writeFileSync(abs(rel), text);
    };
    const contract = [
      'export interface Booking {', '  id: number;', '  name: string;', '}', '',
      '/** One bread. */', 'export interface Bread {', '  id: number;', '  name: string;', '}', '',
    ].join('\n');
    // Written for the first time: nothing was built on it yet.
    p.hookPreEdit(null, abs('src/api/contract.ts'));
    write('src/api/contract.ts', contract);
    p.hookPostEdit(null, abs('src/api/contract.ts'));
    expect(p.snapshot().tasks).toEqual([]);

    start(1);
    start(2);
    const a = pieceOf(p.nextTask(1));
    const b = pieceOf(p.nextTask(2));
    expect([a.id, b.id].sort()).toEqual([screen.id, route.id].sort());
    write(screen.file, "import type { Booking } from '../api/contract';\nexport function Booking() { return null; }\n");
    write(route.file, "import type { Booking, Bread } from '../../src/api/contract.ts';\n");
    write(later!.file, "import type { Booking } from '../api/contract';\n");
    p.finishPiece(p.snapshot().pieces.find((x) => x.id === screen.id)!.agent!, screen.id, 'form');

    // A comment and the spacing change nothing; a field does. A new name is nobody's yet.
    p.hookPreEdit(null, abs('src/api/contract.ts'));
    write('src/api/contract.ts', contract.replace('/** One bread. */', '/** A bread. */').replace('  name: string;\n}\n\n/**', '  name: string;\n  phone: string;\n}\n\n/**') + 'export interface Review {\n  id: number;\n}\n');
    p.hookPostEdit(null, abs('src/api/contract.ts'));
    const syncs = () => p.snapshot().tasks.filter((t) => t.kind === 'sync');
    expect(syncs().map((t) => t.file).sort()).toEqual([route.file, screen.file].sort());
    expect(syncs()[0]).toMatchObject({ status: 'waiting', for: 'agent', sync: { files: ['src/api/contract.ts'], names: ['Booking'] } });
    expect(syncs()[0]!.text).toMatch(/src\/api\/contract\.ts.*Booking/);
    // The piece nobody has started reads the new contract when it starts.
    expect(syncs().some((t) => t.file === later!.file)).toBe(false);

    // Another change before anyone took it: the same task, with both.
    p.hookPreEdit(null, abs('src/api/contract.ts'));
    write('src/api/contract.ts', fs.readFileSync(abs('src/api/contract.ts'), 'utf8').replace('export interface Bread {\n  id: number;', 'export interface Bread {\n  id: string;'));
    p.hookPostEdit(null, abs('src/api/contract.ts'));
    expect(syncs()).toHaveLength(2);
    expect(syncs().find((t) => t.file === route.file)).toMatchObject({ sync: { names: ['Booking', 'Bread'] } });
    expect(syncs().find((t) => t.file === screen.file)).toMatchObject({ sync: { names: ['Booking'] } });

    // The agent still building its piece gets it with its next edit, the way a memo arrives.
    const routeAgent = p.snapshot().pieces.find((x) => x.id === route.id)!.agent!;
    const ctx = p.hookPostEdit(`id-${routeAgent}`, abs(route.file));
    expect(ctx.context).toMatch(/shared file of the server the Worker changed/);
    expect(syncs().find((t) => t.file === route.file)).toMatchObject({ status: 'working', agent: routeAgent });
  });

  it('reaches a screen that uses a changed type only through a client function', () => {
    const { screen } = withServer();
    const write = (rel: string, text: string) => {
      fs.mkdirSync(path.dirname(abs(rel)), { recursive: true });
      fs.writeFileSync(abs(rel), text);
    };
    const contract = 'export type NewBooking = {\n  name: string;\n};\n';
    write('src/api/contract.ts', contract);
    write('src/api/client.ts', "import type { NewBooking } from './contract';\nexport const createBooking = (b: NewBooking) => api('POST', '/api/bookings', b);\nexport const health = () => api('GET', '/api/health');\n");
    start(1);
    start(2);
    p.nextTask(1);
    p.nextTask(2);
    write(screen.file, "import { createBooking } from '../api/client';\n");
    p.hookPreEdit(null, abs('src/api/contract.ts'));
    write('src/api/contract.ts', contract.replace('  name: string;', '  name: string;\n  note?: string;'));
    p.hookPostEdit(null, abs('src/api/contract.ts'));
    const syncs = p.snapshot().tasks.filter((t) => t.kind === 'sync');
    expect(syncs.map((t) => [t.file, t.sync?.names])).toEqual([[screen.file, ['createBooking']]]);
  });

  it('lets the Worker hand the screens their part of a memo it took for the shared files', () => {
    const { screen, route } = withServer();
    start(1);
    start(2);
    const a = pieceOf(p.nextTask(1));
    const b = pieceOf(p.nextTask(2));
    p.finishPiece(1, a.id, 'done');
    p.finishPiece(2, b.id, 'done');
    const memo = p.addMemo('예약할 때 요청 사항도 적게 하고, 목록에도 보여 주세요', { label: '예약' });
    expect(p.nextTask(1)).toMatchObject({ kind: 'task', task: { id: memo.id } });
    p.passTask(1, memo.id, 'src/api/contract.ts', '계약에 note가 없습니다');
    expect(p.workerWork()).toMatchObject({ status: 'tasks', tasks: [{ id: memo.id }] });

    // Not to its own files, and not for a memo it does not hold.
    expect(() => p.passTask(0, memo.id, 'backend/schema.sql')).toThrow(/change it yourself/);
    expect(() => p.passTask(0, memo.id, 'src/nowhere.tsx')).toThrow(/No piece owns/);
    const part = p.passTask(0, memo.id, screen.file, '요청 사항 입력칸을 더해 주세요');
    // The same file again while nobody took it: the same part, with the newer note.
    expect(p.passTask(0, memo.id, screen.file, '이름 아래에 요청 사항 입력칸')).toEqual(part);
    p.resolveTask(0, memo.id, '계약과 표에 요청 사항을 넣었어요');
    const parts = p.snapshot().tasks.filter((t) => t.from === memo.id);
    expect(parts).toEqual([expect.objectContaining({ kind: 'memo', for: 'agent', status: 'waiting', file: screen.file, piece: screen.id, text: memo.text, note: '이름 아래에 요청 사항 입력칸' })]);

    // An agent takes it like any memo, with the note.
    const w = p.nextTask(2);
    expect(w).toMatchObject({ kind: 'task', task: { id: part.task } });
    p.resolveTask(2, part.task!, '입력칸을 더했어요');
    // The record counts one memo of the user's, done when its part was, saying what both did.
    const record = p.record();
    expect(record.totals.memos).toBe(1);
    expect(record.memos).toEqual([expect.objectContaining({ id: memo.id, n: 1, status: 'done', summary: '계약과 표에 요청 사항을 넣었어요 입력칸을 더했어요' })]);
    expect(route.file).toBe('backend/routes/bookings.ts');
  });

  it('sends a change of a table to the server only, and reads no name in an import path', () => {
    const { screen, route } = withServer();
    const write = (rel: string, text: string) => {
      fs.mkdirSync(path.dirname(abs(rel)), { recursive: true });
      fs.writeFileSync(abs(rel), text);
    };
    const schema = 'CREATE TABLE bookings (\n  id INTEGER PRIMARY KEY,\n  name TEXT\n);\n';
    const contract = 'export interface Booking {\n  id: number;\n}\n';
    write('backend/schema.sql', schema);
    write('src/api/contract.ts', contract);
    start(1);
    start(2);
    p.nextTask(1);
    p.nextTask(2);
    // The screen has a list called bookings, and imports from a file named Booking: it uses neither.
    write(screen.file, "import { Row } from '../components/Booking';\nexport function List({ bookings }: { bookings: unknown[] }) { return bookings.length; }\n");
    write(route.file, "app.get('/api/bookings', (c) => c.json(db.prepare('SELECT * FROM bookings').all()));\n");
    p.hookPreEdit(null, abs('backend/schema.sql'));
    write('backend/schema.sql', schema.replace('  name TEXT', '  name TEXT,\n  note TEXT'));
    p.hookPostEdit(null, abs('backend/schema.sql'));
    p.hookPreEdit(null, abs('src/api/contract.ts'));
    write('src/api/contract.ts', contract.replace('  id: number;', '  id: number;\n  note: string;'));
    p.hookPostEdit(null, abs('src/api/contract.ts'));
    const syncs = p.snapshot().tasks.filter((t) => t.kind === 'sync');
    expect(syncs.map((t) => [t.file, t.sync?.names])).toEqual([[route.file, ['bookings']]]);
    // In English, as the agent is given it. The workspace shows it in its user's language.
    expect(syncs[0]!.text).toBe('Match what the Worker changed in backend/schema.sql: bookings');
  });

  it('tells an address the server does not answer from one the plan never had', () => {
    const { route } = withServer();
    const ask = (method: string, path: string) =>
      p.apiSaid({ kind: 'request', request: { id: 'q1', at: new Date(now).toISOString(), method, path, status: 404, ms: 3, sent: '', got: '', missing: true } });
    ask('GET', '/api/bookings?day=2');
    ask('GET', '/api/reviews/3');
    // A route file's own 404 (no such booking) is the app doing its job.
    p.apiSaid({ kind: 'request', request: { id: 'q2', at: new Date(now).toISOString(), method: 'GET', path: '/api/bookings/9', status: 404, ms: 2, sent: '', got: '' } });
    // The workspace writing its own notes, or the app its data, is no edit that might have fixed it.
    now += 1000;
    p.fileSaved(abs('.matryoshka/trace.jsonl'));
    p.fileSaved(abs('.data/app.db'));
    now += 7000;
    p.checkProblems();
    const checks = p.snapshot().tasks.filter((t) => t.kind === 'check');
    expect(checks).toHaveLength(2);
    expect(checks.find((t) => t.file === route.file)).toMatchObject({ for: 'agent', piece: route.id, text: "GET /api/bookings: the plan has this API, but the app's server does not answer it (404)" });
    expect(checks.find((t) => t.file === null)).toMatchObject({ for: 'worker', text: 'GET /api/reviews/:id: a screen called an API that is not in the plan (404)' });
  });

  it('does not polish a route', () => {
    const { route } = withServer();
    start(1);
    const first = pieceOf(p.nextTask(1));
    p.finishPiece(1, first.id, 'done');
    const second = pieceOf(p.nextTask(1));
    p.finishPiece(1, second.id, 'done');
    const kinds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const w = p.nextTask(1);
      if (w.kind === 'polish') {
        kinds.push(w.piece.file);
        p.finishPiece(1, w.piece.id, 'polished');
      } else break;
    }
    expect(kinds).toEqual(['src/screens/Booking.tsx']);
    expect(kinds).not.toContain(route.file);
  });
});

describe('a film is made in order', () => {
  const long = (word: string) => `${word} `.repeat(60);
  const film = () => {
    p.init('좀비 단편');
    p.setPlan({ summary: 's', screens: ['Film'], features: [], checks: [], scene3d: true, film: true });
    p.setStage('design');
  };
  const record = () => {
    for (const step of ['story', 'storyboard', 'look', 'layout'] as const) p.filmStep(step, long(step));
  };

  it('refuses pieces before the story, storyboard, look and layout are recorded, and steps out of order', () => {
    film();
    expect(() => p.addPieces('design', 'Film', pieces(1), { step: 'set' })).toThrow(/story is not recorded/);
    expect(() => p.filmStep('look', long('look'))).toThrow(/story comes before the look/);
    expect(() => p.filmStep('story', 'short')).toThrow(/at least 120/);
    expect(() => p.filmStep('set', long('set'))).toThrow(/add_pieces/);
    record();
    expect(() => p.addPieces('design', 'Film', pieces(1))).toThrow(/which step/);
    expect(() => p.addPieces('design', 'Film', pieces(1), { step: 'lighting' })).toThrow(/develop stage/);
    expect(p.addPieces('design', 'Film', pieces(1), { step: 'set' })[0]?.step).toBe('set');
    expect(p.snapshot().feed.filter((f) => f.kind === 'film').map((f) => f.data.step)).toEqual(['story', 'storyboard', 'look', 'layout']);
  });

  it('gives out the people only when the set is built, and hands the story to every agent', () => {
    film();
    record();
    p.addPieces('design', 'Film', pieces(1, 'S'), { step: 'set', shared: 'tokens here' });
    p.addPieces('design', 'Film', pieces(1, 'H'), { step: 'people' });
    expect(p.filmNext()).toBe('set');
    start(1);
    start(2);
    const first = p.nextTask(1);
    const firstId = pieceOf(first).id;
    expect(pieceOf(first).name).toBe('S1');
    if (first.kind !== 'piece') throw new Error('piece');
    expect(first.brief).toMatch(/THE FILM'S STORY\nstory story/);
    expect(first.brief).toMatch(/tokens here$/);
    expect(p.nextTask(2).kind).toBe('none');
    p.finishPiece(1, firstId, 'built');
    expect(p.filmNext()).toBe('people');
    start(2);
    expect(pieceOf(p.nextTask(2)).name).toBe('H1');
  });

  it('is not done before the grade, and the grade waits for every piece', () => {
    film();
    record();
    p.addPieces('design', 'Film', pieces(1, 'S'), { step: 'set' });
    start(1);
    const id = pieceOf(p.nextTask(1)).id;
    p.setStage('develop');
    expect(() => p.filmStep('grade', long('grade'))).toThrow(/last step/);
    p.finishPiece(1, id, 'built');
    expect(() => p.setStage('done')).toThrow(/ends with its grade/);
    expect(p.filmStep('grade', long('grade'))).toEqual({ next: null });
    p.setStage('done');
    expect(p.snapshot().stage).toBe('done');
  });

  it('leaves an app that is not a film as it was', () => {
    p.init('3D 제품 페이지');
    p.setPlan({ summary: 's', screens: ['Home'], features: [], checks: [], scene3d: true });
    p.setStage('design');
    expect(p.addPieces('design', 'Home', pieces(1))[0]?.step).toBeUndefined();
    expect(() => p.filmStep('story', long('story'))).toThrow(/not a film/);
    expect(p.filmNext()).toBeNull();
  });
});
