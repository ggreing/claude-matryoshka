import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startHttp, type HttpHandle, type PreviewLike } from '../src/http.js';
import { Preview, type PreviewSnapshot } from '../src/preview.js';
import { Project } from '../src/store.js';

/**
 * A project driven the way Claude Code would drive it, without Claude Code: a Worker and
 * `agents` agents that take pieces, edit, ask the proxy and answer memos. Used by the UI
 * checks, and handy for looking at the workspace by hand.
 *
 * The story is told on a clock that ends at the real present, because the browser compares
 * the state's timestamps with the server's real clock.
 */
export interface Scene {
  project: Project;
  http: HttpHandle;
  dir: string;
  /** The app's preview: the real one, a stand-in whose status the test sets, or none. */
  preview: Preview | FakePreview | null;
  close(): Promise<void>;
}

const root = path.resolve(import.meta.dirname, '../..');
export const templateDir = path.join(root, 'template');
export const runner = path.join(root, 'server/preview/runner.mjs');
export const backendTemplateDir = path.join(root, 'template-backend');
export const sceneTemplateDir = path.join(root, 'template-3d');
export const storyTemplateDir = path.join(root, 'template-story');
export const gameTemplateDir = path.join(root, 'template-game');
export const game3dTemplateDir = path.join(root, 'template-game3d');

/** The bakery's server, as the plan says it (with `backend`). */
export const BACKEND_PLAN = {
  data: ['빵: 이름, 값, 품절 여부', '예약: 이름, 전화번호, 받을 날, 빵과 개수'],
  api: [
    { method: 'GET' as const, path: '/api/breads', what: '빵 목록', screens: ['예약'] },
    { method: 'GET' as const, path: '/api/bookings', what: '예약 목록', screens: ['내 예약', '관리'] },
    { method: 'POST' as const, path: '/api/bookings', what: '예약하기', screens: ['예약'] },
    { method: 'DELETE' as const, path: '/api/bookings/:id', what: '예약 취소', screens: ['내 예약'] },
  ],
};

/** A preview that is whatever the test says it is: for the states that are slow or hard to cause for real. */
export class FakePreview extends EventEmitter implements PreviewLike {
  retried = 0;
  private now: PreviewSnapshot = { status: 'off', origin: 'http://127.0.0.1:9', since: new Date().toISOString(), error: null, api: null, requests: [] };
  snapshot(): PreviewSnapshot {
    return this.now;
  }
  set(next: Partial<PreviewSnapshot>): void {
    this.now = { ...this.now, since: new Date().toISOString(), error: null, ...next };
    this.emit('change');
  }
  reserve(): Promise<number> {
    return Promise.resolve(9);
  }
  retry(): void {
    this.retried++;
  }
}

/** Instead of installing: point at the packages of a folder where they are installed already. */
export const linkModules = (from: string) => ({
  command: process.execPath,
  args: ['-e', `require('node:fs').symlinkSync(${JSON.stringify(path.join(from, 'node_modules'))}, 'node_modules', 'junction')`],
});

/** Wait until the preview is up (or has failed). */
export async function settled(preview: Preview, ms = 180_000): Promise<PreviewSnapshot> {
  const end = Date.now() + ms;
  for (;;) {
    const now = preview.snapshot();
    if (now.status === 'ready' || now.status === 'failed' || Date.now() > end) return now;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

export type Until = 'start' | 'plan' | 'build';

const SCREENS: [string, string[]][] = [
  ['홈', ['상단 메뉴', '대표 배너', '오늘의 빵', '가게 소개', '오시는 길', '하단 정보']],
  ['예약', ['날짜 고르기', '빵 고르기', '수량과 합계', '연락처 입력', '예약 확인']],
  ['내 예약', ['예약 목록', '예약 취소', '빈 목록 안내']],
  ['관리', ['오늘 예약 표', '품절 처리', '영업일 설정', '로그인']],
];
const SAYS = ['간격을 맞추는 중', '글자 크기를 정하는 중', '버튼 상태를 만드는 중', '좁은 화면을 맞추는 중', '빈 상태를 채우는 중', '색을 토큰으로 바꾸는 중'];

export async function scene(
  opts: {
    agents?: number;
    until?: Until;
    seconds?: number;
    /** 'real': the template with a small app on it, installed and running. 'fake': a stand-in. */
    app?: 'real' | 'fake';
    /** With a real app: a folder whose installed packages are used instead of installing again. */
    modules?: string;
    /** Send agents to the app's errors, as the server does, once an error has stayed this long (ms). */
    checks?: number;
    /** With a real app: the app has a server (the plan has an API), and it is built already. */
    backend?: boolean;
    /** With a real app: the app is a scroll story (the plan says so), a short one that is drawn already. */
    story?: boolean;
  } = {},
): Promise<Scene> {
  const agents = opts.agents ?? 10;
  const until = opts.until ?? 'build';
  const total = opts.seconds ?? (until === 'start' ? 12 : until === 'plan' ? 75 : 260);
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-scene-')));
  let behind = total * 1000;
  const project = new Project(dir, { now: () => Date.now() - behind, staleMs: 3_600_000, ...(opts.checks ? { settleMs: opts.checks } : {}) });
  /** Move the story to `sec` seconds after its start. */
  const at = (sec: number) => (behind = Math.max(0, (total - sec) * 1000));
  const abs = (file: string) => path.join(dir, file);
  // A small generator, so the same story is told every time.
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  project.init('동네 빵집 예약 사이트. 손님이 빵을 미리 예약하고, 사장님이 품절을 표시할 수 있게.');
  if (agents !== 10) project.setSettings({ agents });

  if (until !== 'start') {
    at(6);
    project.setProfile({ pace: 'balanced', mood: 'warm', scope: 'minimal' });
    at(20);
    const [asked] = project.openDecisions({ agent: 0 }, [
      {
        question: '예약할 때 로그인을 받을까요?',
        options: [
          { key: 'A', label: '전화번호만 받기', tradeoff: '빠르지만 예약 변경은 전화로 해야 합니다' },
          { key: 'B', label: '회원 가입 받기', tradeoff: '예약 내역을 볼 수 있지만 가입이 번거롭습니다' },
        ],
        impact: 'medium',
        recommendation: 'A',
      },
    ]);
    at(24);
    project.submitChoices([{ id: asked!.id, choice: 'A', confidence: 0.86, reason: '기능은 꼭 필요한 것만 원하셨고, 동네 가게 예약은 전화번호로 충분합니다.' }]);
    at(38);
    project.setPlan({
      summary: '동네 빵집의 빵을 전날까지 예약하고, 사장님이 품절을 바로 표시하는 사이트',
      screens: SCREENS.map(([name]) => name),
      features: [
        { label: '날짜와 빵을 골라 예약하기', status: 'must' },
        { label: '전화번호로 내 예약 보기와 취소', status: 'must' },
        { label: '사장님의 품절 처리', status: 'must' },
        { label: '온라인 결제', status: 'excluded' },
        { label: '회원 가입', status: 'excluded' },
      ],
      checks: [
        { quote: '손님이 빵을 미리 예약하고', reflectedAs: '예약 화면: 날짜, 빵, 수량, 연락처' },
        { quote: '사장님이 품절을 표시', reflectedAs: '관리 화면: 품절 처리' },
      ],
      ...(opts.backend ? BACKEND_PLAN : {}),
      ...(opts.story ? { story: true } : {}),
    });
    at(52);
    const memo = project.addMemo('예약 마감 시간도 보여 주세요', { label: '기획서 › 넣을 것 › 날짜와 빵을 골라 예약하기' });
    at(55);
    project.workerWork();
    if (until === 'build') {
      at(64);
      project.resolveTask(0, memo.id, '예약 화면에 “전날 오후 8시 마감”을 넣기로 했습니다.');
    }
  }

  if (until === 'build') {
    at(70);
    project.setStage('design', '화면 네 개를 조각으로 나눕니다.');
    for (const [screen, names] of SCREENS) {
      project.addPieces(
        'design',
        screen,
        names.map((name, i) => ({ name, file: `src/${screen === '홈' ? 'home' : screen === '예약' ? 'book' : screen === '내 예약' ? 'mine' : 'admin'}/Part${i + 1}.tsx`, brief: name })),
        { shared: '색과 글꼴은 src/tokens.css 에 있습니다.' },
      );
    }
    /** What each agent holds in this telling: the id of its piece, when it took it, and how long it will take. */
    const held = new Map<number, { piece: string; file: string; until: number; task?: string }>();
    const take = (n: number, sec: number) => {
      const work = project.nextTask(n);
      if (work.kind === 'piece' || work.kind === 'polish') {
        held.set(n, { piece: work.piece.id, file: work.piece.file, until: sec + (work.kind === 'polish' ? 25 : 50) + Math.floor(rand() * 110) });
        project.report(n, SAYS[Math.floor(rand() * SAYS.length)]!);
      } else if (work.kind === 'task') {
        held.set(n, { piece: '', file: work.task.file ?? '', until: sec + 25, task: work.task.id });
      } else held.delete(n);
    };
    for (let n = 1; n <= agents; n++) {
      at(72 + n * 0.4);
      project.bindAgent(`id-${n}`, n);
      project.join(n);
      take(n, 72);
    }
    let memos = 0;
    let asks = 0;
    for (let sec = 78; sec < total; sec += 3) {
      at(sec);
      if (memos === 0 && sec >= 150) {
        const target = [...held.values()].find((h) => h.piece && !h.task);
        if (target) project.addMemo('이 부분 글자를 조금 더 크게 해 주세요', { piece: target.piece });
        memos++;
      }
      if (memos === 1 && sec >= total - 45) {
        project.addMemo('전체적으로 여백을 조금 줄여 주세요');
        memos++;
      }
      for (let n = 1; n <= agents; n++) {
        const h = held.get(n);
        if (!h) {
          if (rand() < 0.3) take(n, sec);
          continue;
        }
        // A memo about the file an agent is editing reaches it on its next edit.
        const mine = project.snapshot().tasks.find((t) => t.status === 'working' && t.agent === n);
        if (mine && !h.task) Object.assign(h, { task: mine.id, taskUntil: sec + 24 });
        const taskUntil = (h as { taskUntil?: number }).taskUntil ?? h.until;
        if (h.task && sec >= taskUntil) {
          project.resolveTask(n, h.task, '고쳤습니다.');
          if (!h.piece) take(n, sec);
          else Object.assign(h, { task: undefined, taskUntil: undefined });
          continue;
        }
        if (h.piece && !h.task && sec >= h.until) {
          project.finishPiece(n, h.piece, '시안대로 만들었습니다.');
          take(n, sec);
          continue;
        }
        if (h.file && rand() < 0.45) {
          project.hookPreEdit(`id-${n}`, abs(h.file));
          project.hookPostEdit(`id-${n}`, abs(h.file));
        }
        if (h.piece && !h.task && asks < 3 && sec >= 100 + asks * 45 && rand() < 0.5) {
          const unsure = asks === 1;
          const [d] = project.openDecisions({ agent: n, piece: h.piece }, [
            {
              question: unsure ? '품절된 빵을 목록에 남겨 둘까요?' : asks === 0 ? '날짜는 달력으로 고를까요?' : '합계에 포장비를 따로 적을까요?',
              options: [
                { key: 'A', label: unsure ? '흐리게 남기기' : asks === 0 ? '달력' : '따로 적기' },
                { key: 'B', label: unsure ? '목록에서 빼기' : asks === 0 ? '일주일 줄' : '합쳐서 적기' },
              ],
              impact: 'medium',
              recommendation: asks === 0 ? 'B' : 'A',
            },
          ]);
          project.submitChoices([
            unsure
              ? { id: d!.id, choice: 'A', confidence: 0.41, reason: '어느 쪽도 요청에 적혀 있지 않습니다. 다시 오는 손님이 무엇이 있었는지 알 수 있어 남기는 쪽을 골랐습니다.' }
              : asks === 0
                ? { id: d!.id, choice: 'B', confidence: 0.82, reason: '예약은 가까운 며칠 안에서 고르므로 한 줄이면 충분합니다.' }
                : { id: d!.id, choice: 'A', confidence: 0.78, reason: '합계가 왜 그 금액인지 손님이 바로 알 수 있습니다.' },
          ]);
          asks++;
        }
      }
    }
  }
  at(total);

  let http: HttpHandle | null = null;
  const preview =
    opts.app === 'real'
      ? new Preview({
          projectDir: dir,
          templateDir,
          runner,
          workspace: async () => new URL(http!.url).origin,
          // As the server wires it (index.ts).
          onBuild: (word) => {
            if (word.saved) project.fileSaved(word.file);
            else if (word.ok) project.clearProblems('build', word.file);
            else project.reportProblem({ source: 'build', file: word.file, message: word.message ?? 'The file does not build.', line: word.line ?? null });
          },
          ...(opts.modules ? { install: linkModules(opts.modules) } : {}),
          backendTemplateDir,
          storyTemplateDir,
          gameTemplateDir,
          game3dTemplateDir,
          onApi: (word) => project.apiSaid(word),
        })
      : opts.app === 'fake'
        ? new FakePreview()
        : null;
  http = await startHttp(project, { uiDir: path.resolve(import.meta.dirname, '../ui'), ...(preview ? { preview } : {}) });
  if (preview instanceof Preview) {
    preview.begin({ backend: opts.backend === true, story: opts.story === true });
    // What the Worker and the agents would have written by now: four screens of a small app,
    // or one long page over a drawn picture.
    fs.cpSync(path.join(import.meta.dirname, opts.story ? 'fixtures/story' : 'fixtures/bakery'), path.join(dir, 'src'), { recursive: true });
    // And its server: the shared files, two routes, and the screens that use them.
    if (opts.backend) fs.cpSync(path.join(import.meta.dirname, 'fixtures/bakery-server'), dir, { recursive: true });
  }
  const handle = http;
  const checking = opts.checks ? setInterval(() => project.checkProblems(), Math.min(500, opts.checks)) : null;
  return {
    project,
    http: handle,
    dir,
    preview,
    async close() {
      if (checking) clearInterval(checking);
      if (preview instanceof Preview) await preview.stop();
      await handle.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
