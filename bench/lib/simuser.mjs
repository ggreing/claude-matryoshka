import fs from 'node:fs';
import path from 'node:path';

/**
 * The simulated user (PLANNING.md 12.2): a person with a hidden preference profile who looks
 * at the app and asks for changes until every item of the task's checklist holds.
 *
 * It asks the same way in both conditions. One request is one checklist item that does not
 * hold, said once, in the item's own words (`ask`). An item is asked about at most
 * `perItem` times. After the build there are at most `rounds` rounds of asking.
 *
 * The only difference is when it can speak. With plain Claude Code it sees the app when the
 * session is over and answers with a new message. With Matryoshka it sees the app while it is
 * being built: once every design piece is built (the stage moves to develop) it judges the
 * items about the look and leaves a memo for each that does not hold, while the agents go on
 * with the develop stage. Everything else is judged once the build is done, as in the other
 * condition.
 */

export const LIMITS = { perItem: 2, rounds: 3, settleMs: 8000, pollMs: 4000, roundTimeoutMs: 12 * 60_000, startTimeoutMs: 10 * 60_000 };

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** What one run of the simulated user produced; filled in as it goes and saved after each step. */
export function newRecord(task, condition) {
  return {
    task: task.id,
    condition,
    requests: [],
    judgments: [],
    rounds: 0,
    satisfied: false,
    times: {},
    notes: [],
  };
}

function failing(task, results) {
  return task.items.filter((i) => results[i.id] && !results[i.id].pass);
}

function request(record, item, phase, round, at) {
  record.requests.push({ item: item.id, kind: item.kind, phase, round, at });
}

function askedTimes(record, id) {
  return record.requests.filter((r) => r.item === id).length;
}

/** The message a person would type after seeing the finished app: every change at once. */
export function composeMessage(items) {
  const lines = items.map((it, i) => `${i + 1}. ${it.ask}`);
  return `만든 것을 봤어요. 이것만 고쳐 주세요.\n${lines.join('\n')}`;
}

/**
 * Plain Claude Code. `build()` runs the first session, `revise(message)` resumes it with one
 * message, `judgeAt(ids)` judges the app as it stands (the harness keeps a dev server on it).
 */
export async function baselineUser({ task, build, revise, judgeAt, limits = LIMITS, clock = Date.now, save = () => {}, record }) {
  const t0 = clock();
  const since = () => clock() - t0;
  await build();
  record.times.built = since();
  record.times.firstView = record.times.built;
  save();
  for (let round = 1; ; round++) {
    const results = await judgeAt(task.items.map((i) => i.id));
    record.judgments.push({ at: since(), phase: round === 1 ? 'built' : `after-round-${round - 1}`, results });
    save();
    const bad = failing(task, results);
    if (bad.length === 0) {
      record.satisfied = true;
      record.times.satisfied = since();
      break;
    }
    if (round > limits.rounds) break;
    const ask = bad.filter((i) => askedTimes(record, i.id) < limits.perItem);
    if (ask.length === 0) break;
    for (const item of ask) request(record, item, 'after', round, since());
    record.rounds = round;
    save();
    await revise(composeMessage(ask));
  }
  record.times.total = since();
  save();
  return record;
}

/** Talks to a running Matryoshka server the way its workspace page does. */
export function matryoshkaClient(projectDir) {
  let base = null;
  let token = null;
  const call = async (method, route, body) => {
    const res = await fetch(`${base}${route}`, {
      method,
      headers: { 'x-mx-token': token, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${await res.text().catch(() => '')}`);
    return res.json();
  };
  return {
    /** True once the server has written where it listens (.matryoshka/server.json). */
    connect() {
      try {
        const { port, token: t } = JSON.parse(fs.readFileSync(path.join(projectDir, '.matryoshka', 'server.json'), 'utf8'));
        base = `http://127.0.0.1:${port}`;
        token = t;
        return true;
      } catch {
        return false;
      }
    },
    state: () => call('GET', '/api/state'),
    profile: (p) => call('POST', '/api/profile', p),
    settings: (s) => call('POST', '/api/settings', s),
    memo: (text) => call('POST', '/api/memos', { text }),
    finish: () => call('POST', '/api/finish', {}),
  };
}

const busy = (s) => s.pieces.some((p) => p.status === 'building' || p.status === 'polishing') || s.tasks.some((t) => t.status !== 'done');

/**
 * Matryoshka. `client` is matryoshkaClient(), `judgeAt(origin, ids)` judges the app at the
 * preview's address, `exited()` says whether the Claude Code session has ended.
 */
export async function matryoshkaUser({ task, client, judgeAt, exited, agents = 3, limits = LIMITS, clock = Date.now, sleep = realSleep, save = () => {}, record }) {
  const t0 = clock();
  const since = () => clock() - t0;
  const memoIds = new Map();

  // 1. The workspace opens: answer the three questions at once and set the number of agents.
  while (!client.connect()) {
    if (exited() || since() > limits.startTimeoutMs) {
      record.notes.push('the workspace never opened');
      record.times.total = since();
      save();
      return record;
    }
    await sleep(1000);
  }
  let s = null;
  while (!s?.payload?.state) {
    try {
      s = { payload: await client.state() };
    } catch {
      /* the server is still coming up */
    }
    if (exited()) break;
    if (!s?.payload?.state) await sleep(1000);
  }
  await client.profile(task.profile).catch((e) => record.notes.push(`profile: ${e.message}`));
  await client.settings({ agents }).catch((e) => record.notes.push(`settings: ${e.message}`));
  record.times.answered = since();
  save();

  const ask = async (items, phase, round) => {
    for (const item of items) {
      const r = await client.memo(item.ask);
      memoIds.set(r.id, item.id);
      request(record, item, phase, round, since());
    }
    save();
  };
  const ready = (p) => p.preview?.status === 'ready' && p.preview.origin;

  // 2. While it is built: speak about the look once the design is built.
  let designJudged = false;
  for (;;) {
    if (exited()) {
      record.notes.push('the session ended before the build was done');
      break;
    }
    const p = await client.state().catch(() => null);
    const st = p?.state;
    if (st && ready(p) && record.times.firstView === undefined && st.pieces.some((x) => x.status === 'done')) {
      record.times.firstView = since();
      save();
    }
    if (st && ready(p) && !designJudged && (st.stage === 'develop' || st.stage === 'done')) {
      designJudged = true;
      record.times.designDone = since();
      await sleep(limits.settleMs);
      const ids = task.items.filter((i) => i.when === 'design').map((i) => i.id);
      const results = await judgeAt(p.preview.origin, ids);
      record.judgments.push({ at: since(), phase: 'design-done', results });
      await ask(failing(task, results), 'during', 0);
    }
    if (st?.stage === 'done') {
      record.times.built = since();
      save();
      break;
    }
    await sleep(limits.pollMs);
  }

  // 3. After the build: the same rounds as with plain Claude Code, by memo.
  const quiet = async () => {
    const until = clock() + limits.roundTimeoutMs;
    while (clock() < until && !exited()) {
      const p = await client.state().catch(() => null);
      if (p?.state && p.state.stage === 'done' && !busy(p.state) && ready(p)) {
        await sleep(limits.settleMs);
        const again = await client.state().catch(() => null);
        if (again?.state && !busy(again.state)) return again;
      }
      await sleep(limits.pollMs);
    }
    return null;
  };
  if (record.times.built !== undefined) {
    for (let round = 1; ; round++) {
      const p = await quiet();
      if (!p) {
        record.notes.push(`round ${round}: the app did not settle in time`);
        break;
      }
      const results = await judgeAt(p.preview.origin, task.items.map((i) => i.id));
      record.judgments.push({ at: since(), phase: round === 1 ? 'built' : `after-round-${round - 1}`, results });
      save();
      const bad = failing(task, results);
      if (bad.length === 0) {
        record.satisfied = true;
        record.times.satisfied = since();
        break;
      }
      if (round > limits.rounds) break;
      const items = bad.filter((i) => askedTimes(record, i.id) < limits.perItem);
      if (items.length === 0) break;
      record.rounds = round;
      await ask(items, 'after', round);
    }
  }

  // 4. Done: press "finish", which lets the Worker end its turn.
  await client.finish().catch((e) => record.notes.push(`finish: ${e.message}`));
  record.times.total = since();
  record.memos = Object.fromEntries(memoIds);
  save();
  return record;
}
