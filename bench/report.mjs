#!/usr/bin/env node
/**
 * Read every <runs>/<run>/result.json and print the results as a Markdown table.
 *
 *   node bench/report.mjs [--runs ../matryoshka-bench-runs]
 *
 * The headline (PLANNING.md 12.2): revision-request reduction
 *   (baseline requests - matryoshka requests) / baseline requests
 * per task and over all tasks, with the requests split by why the item was missed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const KINDS = ['req', 'asked', 'hidden'];

/**
 * What the sessions of one run cost. Claude Code reports the cost of a session so far, so a
 * session that was resumed twice reports three growing totals: the last one is the cost, not
 * their sum.
 */
export function totalCost(sessions = []) {
  const bySession = new Map();
  sessions.forEach((s, i) => {
    const key = s.sessionId ?? `#${i}`;
    bySession.set(key, Math.max(bySession.get(key) ?? 0, s.costUsd ?? 0));
  });
  return [...bySession.values()].reduce((a, b) => a + b, 0);
}

export function loadRuns(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .map((name) => path.join(dir, name, 'result.json'))
    .filter((file) => fs.existsSync(file))
    .map((file) => JSON.parse(fs.readFileSync(file, 'utf8')))
    .filter((r) => r.endedAt)
    // Runs recorded before the sum was corrected hold the sum of the growing totals.
    .map((r) => (r.sessions?.length ? { ...r, costUsd: totalCost(r.sessions) } : r));
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const sd = (xs) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
};
const fmt = (xs, digits = 1) => (xs.length ? `${mean(xs).toFixed(digits)}${xs.length > 1 ? ` ± ${sd(xs).toFixed(digits)}` : ''}` : '–');
const minutes = (ms) => (typeof ms === 'number' ? ms / 60_000 : null);
const passCount = (results) => Object.values(results ?? {}).filter((r) => r.pass).length;

/** One row per task and condition. */
export function summarize(runs) {
  const groups = new Map();
  for (const r of runs) {
    const key = `${r.task}\u0000${r.condition}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const rows = [];
  for (const [key, rs] of groups) {
    const [task, condition] = key.split('\u0000');
    const items = Object.keys(rs[0].final ?? rs[0].judgments.at(-1)?.results ?? {}).length;
    const firstBuilt = (r) => r.judgments.find((j) => j.phase === 'built');
    rows.push({
      task,
      condition,
      n: rs.length,
      items,
      requests: rs.map((r) => r.requests.length),
      byKind: Object.fromEntries(KINDS.map((k) => [k, rs.map((r) => r.requests.filter((q) => q.kind === k).length)])),
      during: rs.map((r) => r.requests.filter((q) => q.phase === 'during').length),
      satisfied: rs.filter((r) => r.satisfied).length,
      builtPass: rs.map((r) => passCount(firstBuilt(r)?.results)),
      finalPass: rs.map((r) => passCount(r.final)),
      firstView: rs.map((r) => minutes(r.times.firstView)).filter((x) => x !== null),
      built: rs.map((r) => minutes(r.times.built)).filter((x) => x !== null),
      total: rs.map((r) => minutes(r.times.total)).filter((x) => x !== null),
      cost: rs.map((r) => r.costUsd ?? 0),
    });
  }
  return rows.sort((a, b) => a.task.localeCompare(b.task) || a.condition.localeCompare(b.condition));
}

export function reduction(rows, task) {
  const pick = (c) => rows.filter((r) => r.condition === c && (!task || r.task === task)).flatMap((r) => r.requests);
  const b = mean(pick('baseline'));
  const m = mean(pick('matryoshka'));
  return Number.isFinite(b) && Number.isFinite(m) && b > 0 ? (b - m) / b : null;
}

export function markdown(runs) {
  const rows = summarize(runs);
  const out = [];
  out.push('| 과제 | 조건 | 판 | 수정 요청 | 요청에 있던 것 | 시작 질문이 다루는 것 | 아무도 모르는 것 | 만드는 중에 한 요청 | 처음 다 만든 때 통과 | 마지막 통과 | 만족 | 첫 화면(분) | 다 만들기까지(분) | 전체(분) | 금액($) |');
  out.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    out.push(
      `| ${r.task} | ${r.condition} | ${r.n} | ${fmt(r.requests)} | ${fmt(r.byKind.req)} | ${fmt(r.byKind.asked)} | ${fmt(r.byKind.hidden)} | ${fmt(r.during)} | ${fmt(r.builtPass)}/${r.items} | ${fmt(r.finalPass)}/${r.items} | ${r.satisfied}/${r.n} | ${fmt(r.firstView)} | ${fmt(r.built)} | ${fmt(r.total)} | ${fmt(r.cost, 2)} |`,
    );
  }
  out.push('');
  const tasks = [...new Set(rows.map((r) => r.task))];
  const parts = tasks.map((t) => {
    const x = reduction(rows, t);
    return `${t} ${x === null ? '–' : `${Math.round(x * 100)}%`}`;
  });
  const all = reduction(rows);
  out.push(`수정 요청 감소율 (baseline 대비 matryoshka): ${all === null ? '–' : `${Math.round(all * 100)}%`} (과제별: ${parts.join(', ')})`);
  return out.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({ options: { runs: { type: 'string', default: path.join(import.meta.dirname, '..', '..', 'matryoshka-bench-runs') } } });
  const runs = loadRuns(values.runs);
  if (runs.length === 0) console.log(`No finished runs in ${values.runs}.`);
  else console.log(markdown(runs));
}
