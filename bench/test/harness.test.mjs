/**
 * Tests of the benchmark harness that need nothing installed: the simulated user against a
 * stand-in Matryoshka server and a stand-in Claude Code, the report, and the task files.
 *
 *   node --test bench/test
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { runClaude } from '../lib/claude.mjs';
import { valueFor } from '../lib/judge.mjs';
import { baselineUser, composeMessage, matryoshkaClient, matryoshkaUser, newRecord } from '../lib/simuser.mjs';
import { markdown, reduction, summarize, totalCost } from '../report.mjs';
import { answersLine, baselinePrompt, smallPlan } from '../run.mjs';
import { TASKS } from '../tasks/index.mjs';

const FAST = { perItem: 2, rounds: 3, settleMs: 5, pollMs: 5, roundTimeoutMs: 5000, startTimeoutMs: 5000 };

/** A task of four items, small enough to follow by hand. */
const task = {
  id: 'tiny',
  profile: { pace: 'balanced', mood: 'warm', scope: 'minimal' },
  items: [
    { id: 'a', kind: 'req', when: 'develop', ask: 'A를 해 주세요.' },
    { id: 'b', kind: 'asked', when: 'design', ask: 'B를 해 주세요.' },
    { id: 'c', kind: 'hidden', when: 'design', ask: 'C를 해 주세요.' },
    { id: 'd', kind: 'hidden', when: 'develop', ask: 'D를 해 주세요.' },
  ],
};

/** A judge that passes whatever `fixed` holds. */
const judgeOf = (fixed) => async (...args) => {
  const ids = args.at(-1);
  return Object.fromEntries(ids.map((id) => [id, { pass: fixed.has(id), note: '' }]));
};

test('the message after a build lists every change once, numbered', () => {
  assert.equal(composeMessage(task.items.slice(0, 2)), '만든 것을 봤어요. 이것만 고쳐 주세요.\n1. A를 해 주세요.\n2. B를 해 주세요.');
});

test('plain Claude Code: asks in rounds until every item holds', async () => {
  const fixed = new Set(['a']);
  const messages = [];
  const record = newRecord(task, 'baseline');
  await baselineUser({
    task,
    record,
    limits: FAST,
    build: async () => {},
    // Each message fixes what it asks for, except D, which takes two asks.
    revise: async (m) => {
      messages.push(m);
      for (const it of task.items) if (m.includes(it.ask) && (it.id !== 'd' || messages.length > 1)) fixed.add(it.id);
    },
    judgeAt: judgeOf(fixed),
  });
  assert.equal(record.satisfied, true);
  assert.equal(messages.length, 2);
  assert.deepEqual(
    record.requests.map((r) => `${r.item}${r.round}`),
    ['b1', 'c1', 'd1', 'd2'],
  );
  assert.equal(record.rounds, 2);
  assert.deepEqual(record.judgments.map((j) => j.phase), ['built', 'after-round-1', 'after-round-2']);
});

test('plain Claude Code: an item that never holds is asked twice, then the user gives up', async () => {
  const record = newRecord(task, 'baseline');
  let calls = 0;
  await baselineUser({ task, record, limits: FAST, build: async () => {}, revise: async () => calls++, judgeAt: judgeOf(new Set(['a', 'b', 'c'])) });
  assert.equal(record.satisfied, false);
  assert.equal(record.requests.length, 2);
  assert.equal(calls, 2);
});

/**
 * A stand-in for the Matryoshka server: the same routes and token as server/src/http.ts, and a
 * build that moves on by itself. A memo becomes a task that is done two polls later.
 */
async function fakeMatryoshka(dir) {
  const seen = { profile: null, settings: null, memos: [], finished: false };
  let polls = 0;
  const tasks = [];
  const state = () => {
    polls++;
    const stage = polls < 4 ? 'planning' : polls < 8 ? 'design' : polls < 14 ? 'develop' : 'done';
    for (const t of tasks) if (polls - t.made >= 2) t.status = 'done';
    return {
      state: { stage, pieces: [{ status: polls < 6 ? 'building' : 'done' }], tasks: tasks.map((t) => ({ status: t.status })) },
      preview: polls >= 5 ? { status: 'ready', origin: 'http://127.0.0.1:9' } : { status: 'installing', origin: null },
    };
  };
  const server = http.createServer(async (req, res) => {
    if (req.headers['x-mx-token'] !== 'tok') {
      res.writeHead(401).end();
      return;
    }
    let body = '';
    for await (const c of req) body += c;
    const json = body ? JSON.parse(body) : {};
    const send = (o) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(o));
    if (req.url === '/api/state') return send(state());
    if (req.url === '/api/profile') seen.profile = json;
    if (req.url === '/api/settings') seen.settings = json;
    if (req.url === '/api/finish') seen.finished = true;
    if (req.url === '/api/memos') {
      seen.memos.push({ text: json.text, at: polls });
      tasks.push({ status: 'waiting', made: polls });
      return send({ ok: true, id: `t${tasks.length}` });
    }
    send({ ok: true });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  fs.mkdirSync(path.join(dir, '.matryoshka'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.matryoshka', 'server.json'), JSON.stringify({ port: server.address().port, token: 'tok' }));
  return { seen, close: () => new Promise((r) => server.close(r)), polls: () => polls };
}

test('Matryoshka: answers the questions, speaks about the look while it is built, the rest after', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-bench-'));
  const fake = await fakeMatryoshka(dir);
  const fixed = new Set(['a']);
  const record = newRecord(task, 'matryoshka');
  try {
    await matryoshkaUser({
      task,
      record,
      limits: FAST,
      agents: 3,
      client: matryoshkaClient(dir),
      exited: () => false,
      judgeAt: async (origin, ids) => {
        assert.equal(origin, 'http://127.0.0.1:9');
        // A memo is applied by the time its task is done.
        for (const m of fake.seen.memos) for (const it of task.items) if (m.text === it.ask) fixed.add(it.id);
        return judgeOf(fixed)(ids);
      },
    });
  } finally {
    await fake.close();
  }
  assert.deepEqual(fake.seen.profile, task.profile);
  assert.deepEqual(fake.seen.settings, { agents: 3 });
  assert.equal(fake.seen.finished, true);
  assert.equal(record.satisfied, true);
  // B and C are about the look: asked as soon as the design was built, before the build was done.
  assert.deepEqual(
    record.requests.map((r) => `${r.item}:${r.phase}`),
    ['b:during', 'c:during', 'd:after'],
  );
  assert.ok(record.times.designDone < record.times.built);
  assert.deepEqual(record.judgments.map((j) => j.phase), ['design-done', 'built', 'after-round-1']);
});

test('Matryoshka: a session that never opens the workspace is recorded, not waited on for ever', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-bench-'));
  const record = newRecord(task, 'matryoshka');
  await matryoshkaUser({ task, record, limits: FAST, client: matryoshkaClient(dir), exited: () => true, judgeAt: async () => ({}), sleep: async () => {} });
  assert.deepEqual(record.notes, ['the workspace never opened']);
  assert.equal(record.requests.length, 0);
});

test('runClaude reads the session id and the cost from the stream', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-bench-'));
  const fake = path.join(dir, 'fake-claude.mjs');
  fs.writeFileSync(
    fake,
    [
      '#!/usr/bin/env node',
      "console.log(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's-1' }));",
      "console.log('not json');",
      "console.log(JSON.stringify({ type: 'result', session_id: 's-1', total_cost_usd: 0.42, num_turns: 7, is_error: false, args: process.argv.slice(2) }));",
    ].join('\n'),
  );
  fs.chmodSync(fake, 0o755);
  const r = await runClaude({ bin: process.execPath, args: [fake, '-p', 'hi'], cwd: dir, logFile: path.join(dir, 'log.jsonl') });
  assert.equal(r.code, 0);
  assert.equal(r.sessionId, 's-1');
  assert.equal(r.costUsd, 0.42);
  assert.equal(r.turns, 7);
  assert.equal(r.isError, false);
  assert.match(fs.readFileSync(path.join(dir, 'log.jsonl'), 'utf8'), /not json/);
});

test('the baseline prompt adds the start answers only in baseline-answers', () => {
  const bakery = TASKS.bakery;
  assert.equal(answersLine(bakery.profile), '원하는 것: 무엇이 더 중요한가요? 균형 / 어떤 분위기? 따뜻하고 친근 / 기능은? 꼭 필요한 것만');
  assert.ok(!baselinePrompt(bakery, false).includes('원하는 것'));
  assert.ok(baselinePrompt(bakery, true).includes('따뜻하고 친근'));
  assert.ok(baselinePrompt(bakery, true).startsWith(bakery.request));
  assert.equal(smallPlan(3).length, 27);
  assert.equal(smallPlan(2, ['baseline', 'matryoshka']).length, 12);
});

test('every task is complete and its items are well formed', () => {
  const values = { pace: ['fast', 'balanced', 'quality'], mood: ['warm', 'minimal', 'bold'], scope: ['minimal', 'moderate', 'rich'] };
  for (const t of Object.values(TASKS)) {
    assert.ok(t.request.length > 10, t.id);
    for (const [k, v] of Object.entries(values)) assert.ok(v.includes(t.profile[k]), `${t.id} ${k}`);
    const ids = t.items.map((i) => i.id);
    assert.equal(new Set(ids).size, ids.length, `${t.id}: duplicate item`);
    for (const i of t.items) {
      assert.ok(['req', 'asked', 'hidden'].includes(i.kind), `${t.id}/${i.id} kind`);
      assert.ok(['design', 'develop'].includes(i.when), `${t.id}/${i.id} when`);
      assert.ok(i.ask.endsWith('.'), `${t.id}/${i.id} ask`);
      assert.equal(typeof i.check, 'function');
    }
    // Each kind is there, so the report can tell where a difference comes from.
    for (const k of ['req', 'asked', 'hidden']) assert.ok(t.items.some((i) => i.kind === k), `${t.id} has no ${k} item`);
  }
});

test('form values follow what the field asks for', () => {
  assert.equal(valueFor({ type: 'text', hint: '연락처' }), '010-1234-5678');
  assert.equal(valueFor({ type: 'text', hint: '성함' }), '홍길동');
  assert.equal(valueFor({ type: 'email', hint: '' }), 'test@example.com');
  assert.match(valueFor({ type: 'date', hint: '' }), /^\d{4}-\d{2}-\d{2}$/);
});

test('a session that was resumed is paid for once: its last total, not the sum of its totals', () => {
  // Claude Code reports the cost of the session so far each time it stops.
  const resumed = [{ sessionId: 'a', costUsd: 0.667 }, { sessionId: 'a', costUsd: 0.818 }, { sessionId: 'a', costUsd: 1.002 }];
  assert.equal(totalCost(resumed), 1.002);
  assert.equal(totalCost([...resumed, { sessionId: 'b', costUsd: 0.5 }]), 1.502);
  assert.equal(totalCost([{ costUsd: 0.2 }, { costUsd: 0.3 }]), 0.5);
  assert.equal(totalCost([]), 0);
});

test('the report: means per task and condition, and the reduction', () => {
  const run = (taskId, condition, n, kinds) => ({
    task: taskId,
    condition,
    endedAt: 'x',
    satisfied: true,
    requests: kinds.slice(0, n).map((kind) => ({ kind, phase: 'after' })),
    judgments: [{ phase: 'built', results: { a: { pass: true }, b: { pass: false } } }],
    final: { a: { pass: true }, b: { pass: true } },
    times: { firstView: 60_000, built: 120_000, total: 300_000 },
    costUsd: 1,
  });
  const runs = [run('t', 'baseline', 4, ['req', 'asked', 'hidden', 'hidden']), run('t', 'baseline', 2, ['asked', 'hidden']), run('t', 'matryoshka', 1, ['hidden']), run('t', 'matryoshka', 2, ['hidden', 'hidden'])];
  const rows = summarize(runs);
  assert.deepEqual(rows.map((r) => [r.condition, r.n, r.requests]), [
    ['baseline', 2, [4, 2]],
    ['matryoshka', 2, [1, 2]],
  ]);
  assert.equal(reduction(rows), 0.5);
  assert.match(markdown(runs), /수정 요청 감소율 \(baseline 대비 matryoshka\): 50%/);
});
