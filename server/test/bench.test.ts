/**
 * The benchmark's simulated user against the real server: the same engine and the same HTTP
 * API a live session has, with a short script in place of the Worker and the agents. The
 * harness's own tests (bench/test) use a stand-in server, so this is where a route, a field or
 * a state name that the two sides understand differently would show.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { startHttp, type HttpHandle } from '../src/http.js';
import { Project } from '../src/store.js';
import { FakePreview } from './scenario.js';

const bench = (file: string) => path.resolve(import.meta.dirname, '../../bench', file);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let http: HttpHandle | null = null;
let dir = '';
afterEach(async () => {
  await http?.close();
  http = null;
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

test('the simulated user of the benchmark gets through a whole run on the real server', async () => {
  // Plain JavaScript outside this project's types: loaded by path.
  const simuser = (await import(bench('lib/simuser.mjs'))) as any;
  const tasks = (await import(bench('tasks/index.mjs'))) as any;
  const task = tasks.getTask('bakery');

  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-bench-')));
  const project = new Project(dir);
  const preview = new FakePreview();
  http = await startHttp(project, { uiDir: path.resolve(import.meta.dirname, '../ui'), preview });
  project.init(task.request);

  // What holds in the app. A memo makes its item hold, as an agent that does what it is asked would.
  const holds = new Set<string>(task.items.filter((i: any) => !['warm-mood', 'hours', 'phone'].includes(i.id)).map((i: any) => i.id));
  const judged: string[][] = [];
  const judgeAt = async (_origin: string, ids: string[]) => {
    judged.push(ids);
    return Object.fromEntries(ids.map((id) => [id, { pass: holds.has(id), note: '' }]));
  };

  // The session: a Worker that moves the stages on and two agents that take whatever comes.
  let over = false;
  const session = (async () => {
    while (!project.snapshot().profile) await sleep(10);
    preview.set({ status: 'ready' });
    project.setStage('design');
    project.addPieces('design', '홈', [{ name: '대표 배너', file: 'src/home/Hero.tsx', brief: '' }]);
    project.addPieces('design', '예약', [{ name: '예약 양식', file: 'src/book/Form.tsx', brief: '' }]);
    for (const n of [1, 2]) project.join(n);
    let stage: 'design' | 'develop' | 'done' = 'design';
    while (!project.snapshot().finished) {
      for (const n of [1, 2]) {
        const work = project.nextTask(n);
        if (work.kind === 'piece' || work.kind === 'polish') {
          project.hookPostEdit(null, path.join(dir, work.piece.file));
          project.finishPiece(n, work.piece.id, '만들었습니다.');
        } else if (work.kind === 'task') {
          const item = task.items.find((i: any) => i.ask === work.task.text);
          if (item) holds.add(item.id);
          project.resolveTask(n, work.task.id, '고쳤습니다.');
        }
      }
      const s = project.snapshot();
      const built = (st: string) => s.pieces.filter((p) => p.stage === st).every((p) => p.status === 'done');
      if (stage === 'design' && built('design')) {
        stage = 'develop';
        project.setStage('develop');
        project.addPieces('develop', '홈', [{ name: '대표 배너', file: 'src/home/Hero.tsx', brief: '' }]);
        project.addPieces('develop', '예약', [{ name: '예약 양식', file: 'src/book/Form.tsx', brief: '' }]);
        // Long enough for the user to look at the design before the build is over.
        await sleep(150);
      } else if (stage === 'develop' && built('develop')) {
        stage = 'done';
        project.setStage('done');
      }
      await sleep(15);
    }
    over = true;
  })();

  const record = simuser.newRecord(task, 'matryoshka');
  await simuser.matryoshkaUser({
    task,
    client: simuser.matryoshkaClient(dir),
    judgeAt,
    exited: () => over,
    agents: 3,
    limits: { perItem: 2, rounds: 3, settleMs: 30, pollMs: 20, roundTimeoutMs: 8000, startTimeoutMs: 5000 },
    record,
  });
  await session;

  const s = project.snapshot();
  expect(record.notes).toEqual([]);
  expect(s.profile).toEqual(task.profile);
  expect(s.settings.agents).toBe(3);
  // The look was judged once the design was built, and only the items about the look.
  expect(judged[0]).toEqual(task.items.filter((i: any) => i.when === 'design').map((i: any) => i.id));
  const asked = (phase: string) => record.requests.filter((r: any) => r.phase === phase).map((r: any) => r.item);
  expect(asked('during')).toEqual(['warm-mood', 'hours']);
  expect(asked('after')).toEqual(['phone']);
  // Each request is a memo on the server, in the words of its item, and each was done.
  const memos = s.tasks.filter((t) => t.kind === 'memo');
  expect(memos.map((t) => t.text)).toEqual(['warm-mood', 'hours', 'phone'].map((id) => task.items.find((i: any) => i.id === id).ask));
  expect(memos.every((t) => t.status === 'done')).toBe(true);
  expect(record.satisfied).toBe(true);
  expect(record.times.designDone).toBeLessThanOrEqual(record.times.built);
  expect(s.finished).toBe(true);
}, 30_000);
