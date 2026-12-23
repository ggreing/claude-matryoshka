#!/usr/bin/env node
/**
 * One run of the small benchmark: one task, one condition, one repetition.
 *
 *   node bench/run.mjs --task bakery --condition matryoshka [--rep 1] [--agents 3] [--budget 6]
 *   node bench/run.mjs --task bakery --condition baseline
 *   node bench/run.mjs --task bakery --condition baseline-answers
 *   node bench/run.mjs --plan            # the runs of the small benchmark, without running them
 *
 * Each run uses the Claude Code you are signed in to, so it uses your subscription. See
 * bench/README.md before running it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { startClaude, runClaude } from './lib/claude.mjs';
import { prepareTemplate, startVite } from './lib/devserver.mjs';
import { judge, loadPlaywright } from './lib/judge.mjs';
import { baselineUser, LIMITS, matryoshkaClient, matryoshkaUser, newRecord } from './lib/simuser.mjs';
import { totalCost } from './report.mjs';
import { getTask, TASKS } from './tasks/index.mjs';

const repo = path.resolve(import.meta.dirname, '..');
export const CONDITIONS = ['baseline', 'baseline-answers', 'matryoshka'];

const LABELS = {
  pace: { fast: '빨리 완성', balanced: '균형', quality: '완성도' },
  mood: { warm: '따뜻하고 친근', minimal: '깔끔하고 미니멀', bold: '선명하고 대담' },
  scope: { minimal: '꼭 필요한 것만', moderate: '적당히', rich: '풍부하게' },
};

/** The same facts Matryoshka's skills give its agents about the project, so the baseline is not lost in the template. */
const ENVIRONMENT = [
  '(작업 환경: 이 폴더에는 React + Vite + Tailwind 4로 된 빈 앱이 있고, 패키지는 이미 설치되어 있습니다.',
  '화면은 src/screens.tsx에 { name, path, element }로 등록하고, 화면 사이 이동은 src/router.tsx의 Link와 navigate를 씁니다.',
  '새 패키지는 설치하지 마세요. 다른 주소에서 그림이나 글꼴을 불러오지 마세요.)',
].join(' ');

/** The three start answers, written the way the workspace asks them (PLANNING.md 4.2). */
export function answersLine(profile) {
  return `원하는 것: 무엇이 더 중요한가요? ${LABELS.pace[profile.pace]} / 어떤 분위기? ${LABELS.mood[profile.mood]} / 기능은? ${LABELS.scope[profile.scope]}`;
}

export function baselinePrompt(task, withAnswers) {
  return [task.request, ...(withAnswers ? [answersLine(task.profile)] : []), ENVIRONMENT].join('\n\n');
}

/** The small benchmark: every task, every condition, `reps` times. */
export function smallPlan(reps = 3, conditions = CONDITIONS) {
  const runs = [];
  for (let rep = 1; rep <= reps; rep++) for (const task of Object.keys(TASKS)) for (const condition of conditions) runs.push({ task, condition, rep });
  return runs;
}

/**
 * Opens the workspace once the server is up and records it. Returns the function that stops the
 * recording, or null when the server never came up.
 */
async function recordWorkspace(browser, appDir, dir, exited) {
  const pointer = path.join(appDir, '.matryoshka', 'server.json');
  for (let i = 0; i < 1200 && !fs.existsSync(pointer); i++) {
    if (exited()) return null;
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!fs.existsSync(pointer)) return null;
  await new Promise((r) => setTimeout(r, 500));
  const { port, token } = JSON.parse(fs.readFileSync(pointer, 'utf8'));
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', recordVideo: { dir, size: { width: 1440, height: 900 } } });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${port}/?t=${token}`).catch(() => {});
  return () => context.close();
}

async function main() {
  const { values } = parseArgs({
    options: {
      task: { type: 'string' },
      condition: { type: 'string' },
      rep: { type: 'string', default: '1' },
      agents: { type: 'string', default: '3' },
      model: { type: 'string', default: 'sonnet' },
      // Outside the plugin's folder: Claude Code refuses edits inside a --plugin-dir as sensitive files.
      out: { type: 'string', default: path.join(path.dirname(repo), 'matryoshka-bench-runs') },
      claude: { type: 'string', default: process.env.BENCH_CLAUDE ?? 'claude' },
      reps: { type: 'string', default: '3' },
      budget: { type: 'string', default: '6' },
      plan: { type: 'boolean', default: false },
    },
  });
  if (values.plan) {
    for (const r of smallPlan(Number(values.reps))) console.log(`node bench/run.mjs --task ${r.task} --condition ${r.condition} --rep ${r.rep}`);
    return;
  }
  const task = getTask(values.task ?? '');
  const condition = values.condition ?? '';
  if (!CONDITIONS.includes(condition)) throw new Error(`--condition is one of ${CONDITIONS.join(', ')}`);

  const out = path.resolve(values.out);
  if (out === repo || out.startsWith(repo + path.sep)) throw new Error(`--out must be outside ${repo}: Claude Code refuses edits inside the plugin's folder.`);
  const playwright = loadPlaywright();
  if (!playwright) throw new Error('Playwright is not installed. See bench/README.md.');
  const browser = await playwright.chromium.launch();

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  const runDir = path.join(out, `${stamp}-${task.id}-${condition}-r${values.rep}`);
  const appDir = path.join(runDir, 'app');
  fs.mkdirSync(appDir, { recursive: true });
  const logs = (name) => path.join(runDir, name);
  const record = newRecord(task, condition);
  Object.assign(record, { rep: Number(values.rep), agents: condition === 'matryoshka' ? Number(values.agents) : 1, model: values.model, startedAt: new Date().toISOString(), sessions: [], limits: LIMITS });
  const save = () => fs.writeFileSync(path.join(runDir, 'result.json'), JSON.stringify(record, null, 2));
  // Every run is recorded: what the judge looks at, in both conditions, and for Matryoshka the
  // workspace from start to finish (video/, next to result.json).
  const videoDir = logs('video');
  const recording = {
    newContext: (o = {}) => browser.newContext({ ...o, recordVideo: { dir: path.join(videoDir, 'judge'), size: { width: o.viewport?.width ?? 1280, height: o.viewport?.height ?? 800 } } }),
  };
  const judgeAt = (origin, ids) => judge(recording, origin, task, { only: ids });
  const claudeEnv = { MATRYOSHKA_OPEN: 'none' };
  // The same for every condition: only the project's own settings (none, in a new folder), so
  // that plugins, hooks and permissions of the person running it do not differ between runs,
  // and a ceiling on what one session may spend.
  const common = ['--setting-sources', 'project', '--max-budget-usd', values.budget, '--output-format', 'stream-json', '--verbose', '--model', values.model];
  console.log(`[bench] ${task.id} / ${condition} / rep ${values.rep} -> ${runDir}`);

  try {
    if (condition === 'matryoshka') {
      const session = startClaude({
        bin: values.claude,
        cwd: appDir,
        env: claudeEnv,
        logFile: logs('session.jsonl'),
        args: ['-p', `/matryoshka:start "${task.request.replace(/"/g, "'")}"`, '--plugin-dir', repo, '--permission-mode', 'acceptEdits', '--allowedTools', 'mcp__plugin_matryoshka_mx', 'mcp__plugin_matryoshka_mx__*', ...common],
      });
      const workspace = recordWorkspace(browser, appDir, path.join(videoDir, 'workspace'), session.exited);
      await matryoshkaUser({ task, client: matryoshkaClient(appDir), judgeAt, exited: session.exited, agents: Number(values.agents), save, record });
      // "Finish" lets the Worker end its turn. If it does not within five minutes, stop it.
      const ended = await Promise.race([session.done, new Promise((r) => setTimeout(() => r(null), 5 * 60_000).unref())]);
      if (!ended) record.notes.push('the session was still running five minutes after finish and was stopped');
      record.sessions.push(ended ?? (await session.stop()));
      await (await workspace)?.().catch(() => {});
    } else {
      prepareTemplate(path.join(repo, 'template'), appDir, logs('install.log'));
      let sessionId = null;
      let vite = null;
      const call = async (prompt, resume) => {
        const r = await runClaude({
          bin: values.claude,
          cwd: appDir,
          env: claudeEnv,
          logFile: logs('session.jsonl'),
          args: ['-p', prompt, ...(resume ? ['--resume', resume] : []), '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash(npm run build)', 'Bash(npx tsc:*)', ...common],
        });
        record.sessions.push(r);
        sessionId = r.sessionId ?? sessionId;
        save();
      };
      await baselineUser({
        task,
        record,
        save,
        build: async () => {
          await call(baselinePrompt(task, condition === 'baseline-answers'));
          vite = await startVite(appDir, logs('vite.log'));
        },
        revise: async (message) => {
          await call(message, sessionId);
          await new Promise((r) => setTimeout(r, 3000));
        },
        judgeAt: (ids) => judgeAt(vite.origin, ids),
      });
      await vite?.stop();
    }

    // The same last look for every condition: a plain dev server on the finished folder.
    const vite = await startVite(appDir, logs('vite.log')).catch((e) => {
      record.notes.push(`final judge: ${e.message}`);
      return null;
    });
    if (vite) {
      record.final = await judgeAt(vite.origin, task.items.map((i) => i.id));
      await vite.stop();
    }
    record.costUsd = totalCost(record.sessions);
    record.endedAt = new Date().toISOString();
    save();
    const passed = Object.values(record.final ?? {}).filter((r) => r.pass).length;
    console.log(`[bench] requests ${record.requests.length}, satisfied ${record.satisfied}, final ${passed}/${task.items.length}, $${record.costUsd.toFixed(2)}`);
  } finally {
    await browser.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
