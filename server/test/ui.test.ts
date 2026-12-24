import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { scene, type Scene } from './scenario.js';

/**
 * The workspace in a real browser, against the real server, with agents that are scripted.
 *
 * Playwright is not a dependency of this project: these checks run where it is installed
 * (`npm i --no-save playwright && npx playwright install chromium`) and are skipped elsewhere.
 * Set MX_SHOTS to a directory to keep a picture of each state.
 */
let playwright: any = null;
try {
  playwright = createRequire(import.meta.url)('playwright');
} catch {
  /* not installed: the suite is skipped */
}
const shots = process.env.MX_SHOTS ?? '';

describe.skipIf(!playwright)('the workspace in a browser', () => {
  let browser: any;
  let s: Scene | null = null;
  let problems: string[] = [];
  const pages: any[] = [];

  beforeAll(async () => {
    browser = await playwright.chromium.launch();
    if (shots) fs.mkdirSync(shots, { recursive: true });
  });
  afterAll(async () => browser?.close());
  afterEach(async () => {
    for (const page of pages.splice(0)) await page.close();
    await s?.close();
    s = null;
  });

  /** Open the workspace. Anything the page complains about (script errors, blocked styles) is collected. */
  async function open(width = 1440, height = 900, locale = 'ko-KR') {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: shots ? 2 : 1, locale });
    pages.push(page);
    page.setDefaultTimeout(5000);
    const seen: string[] = (problems = []);
    page.on('console', (m: any) => m.type() === 'error' && seen.push(m.text()));
    page.on('pageerror', (e: Error) => seen.push(String(e)));
    await page.goto(s!.http.url);
    await page.waitForSelector('#app[data-view="work"]');
    await page.evaluate(() => (document as any).fonts.ready);
    return page;
  }
  const shot = async (page: any, name: string) => {
    if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
  };
  /** Nothing is wider than the window, and no line of a cell header is cut off. */
  const fits = (page: any) =>
    page.evaluate(() => {
      const out: string[] = [];
      if (document.documentElement.scrollWidth > innerWidth) out.push(`page is ${document.documentElement.scrollWidth}px wide in a ${innerWidth}px window`);
      for (const el of document.querySelectorAll('.top, .ch')) {
        const r = el.getBoundingClientRect();
        for (const child of el.children) {
          const c = child.getBoundingClientRect();
          if (c.width > 0 && (c.right > r.right + 0.5 || c.left < r.left - 0.5)) out.push(`${el.className} > ${child.className || child.tagName} sticks out`);
        }
      }
      return out;
    });
  const state = () => s!.project.snapshot();

  it('shows ten agents at work: four cells, one row each, the timeline in step with the list', async () => {
    s = await scene({ agents: 10 });
    const page = await open();
    for (const cell of ['.top', '.pv', '.mine', '.tl', '.log']) expect(await page.isVisible(cell), cell).toBe(true);
    expect(await page.locator('#roster .ag').count()).toBe(10);
    expect(await page.locator('#tl-tracks .trk').count()).toBe(10);
    // Each agent's row in the list sits at the same height as its row on the timeline.
    const tops: number[] = await page.evaluate(() =>
      [...document.querySelectorAll('#roster .ag')].map((row, i) => Math.abs(row.getBoundingClientRect().top - document.querySelectorAll('#tl-tracks .trk')[i]!.getBoundingClientRect().top)),
    );
    expect(Math.max(...tops)).toBeLessThan(1);
    // Bars are where the script put them (the markup may not carry styles): past work, live work, a memo.
    const clips: { cls: string; w: number; x: number }[] = await page.evaluate(() => [...document.querySelectorAll('#tl-tracks .clip')].map((c) => ({ cls: c.className, w: c.getBoundingClientRect().width, x: c.getBoundingClientRect().left })));
    expect(clips.length).toBeGreaterThan(10);
    expect(clips.some((c) => c.cls.includes('live'))).toBe(true);
    expect(clips.some((c) => c.cls.includes('c-memo'))).toBe(true);
    expect(new Set(clips.map((c) => Math.round(c.x))).size).toBeGreaterThan(5);
    expect(clips.every((c) => c.w >= 2)).toBe(true);
    // The live bar of an agent is drawn in that agent's colour.
    const colours: string[] = await page.evaluate(() => [...document.querySelectorAll('#tl-tracks .clip.live:not(.c-memo)')].map((c) => getComputedStyle(c).backgroundColor));
    expect(new Set(colours).size).toBeGreaterThan(1);
    // The board lists every design piece under its screen, and the tab opened on its own.
    expect(await page.getAttribute('[data-tab="pieces"]', 'aria-selected')).toBe('true');
    expect(await page.locator('.pr').count()).toBe(18);
    expect(await page.locator('.pg-h').count()).toBe(4);
    expect(await page.locator('#feed .fi').count()).toBeGreaterThan(5);
    expect(await page.locator('#decide .dcard').count()).toBeGreaterThan(0);
    expect(await fits(page)).toEqual([]);
    await shot(page, 'build-10');
    expect(problems).toEqual([]);
    await page.close();
  });

  it('takes a memo on a piece, a changed decision, the agent count, a pause and the finish', async () => {
    s = await scene({ agents: 10 });
    const page = await open();

    // A memo on one piece: the place is named above the box, and the memo lands on that piece.
    const row = page.locator('.pr.s-building').first();
    const name = await row.locator('.nm span').first().innerText();
    await row.locator('.mbtn').click();
    expect(await page.innerText('#target')).toContain(name);
    await page.fill('#whole', '버튼을 오른쪽으로 옮겨 주세요');
    await page.press('#whole', 'Enter');
    await page.waitForFunction(() => document.querySelector('#memos')!.textContent!.includes('버튼을 오른쪽으로'));
    const memo = state().tasks.at(-1)!;
    expect(memo.text).toBe('버튼을 오른쪽으로 옮겨 주세요');
    expect(state().pieces.find((p) => p.id === memo.piece)?.name).toBe(name);
    expect(await page.isHidden('#target')).toBe(true);
    expect(await page.inputValue('#whole')).toBe('');
    // The same memo shows as a numbered mark on its piece and as a flag on the ruler.
    expect(await page.locator('.pr .no').count()).toBeGreaterThan(0);
    expect(await page.locator('#tl-ruler .flag').count()).toBeGreaterThan(0);

    // A memo on the whole thing.
    await page.fill('#whole', '전체 메모');
    await page.click('#composer button');
    await page.waitForFunction(() => document.querySelector('#memos')!.textContent!.includes('전체 메모'));
    expect(state().tasks.at(-1)).toMatchObject({ text: '전체 메모', piece: null });

    // The decision the proxy was not sure of is on top; picking the other option changes it.
    const unsure = state().decisions.find((d) => d.flags.includes('unsure'))!;
    const card = page.locator('#decide .dcard').first();
    expect(await card.innerText()).toContain(unsure.question);
    await card.locator('button[data-choice="B"]').click();
    await page.waitForFunction(() => document.querySelector('#decide .dcard')!.textContent!.includes('내가 바꾼 결정'));
    expect(state().decisions.find((d) => d.id === unsure.id)).toMatchObject({ chosen: 'B', decidedBy: 'user' });

    // The other decisions are one press away.
    await page.click('#dmore');
    expect(await page.locator('#decide .dcard.plain').count()).toBeGreaterThan(0);

    // Agent count.
    await page.click('#inc');
    await page.waitForFunction(() => document.querySelector('#count')!.textContent === '11');
    expect(state().settings.agents).toBe(11);
    expect(await page.locator('#roster .ag').count()).toBe(11);
    await page.click('#dec');
    await page.waitForFunction(() => document.querySelector('#count')!.textContent === '10');
    // Fewer agents: the ones above the count keep their rows while they finish what they hold.
    s.project.setSettings({ agents: 8 });
    await page.waitForFunction(() => document.querySelector('#count')!.textContent === '8');
    expect(await page.locator('#roster .ag').count()).toBe(10);
    s.project.setSettings({ agents: 10 });
    await page.waitForFunction(() => document.querySelector('#count')!.textContent === '10');

    // Stop on low confidence.
    await page.click('#low');
    await page.waitForFunction(() => document.querySelector('#low')!.getAttribute('aria-pressed') === 'true');
    expect(state().settings.stopOnLowConfidence).toBe(true);

    // Pause and go on.
    await page.click('#pause');
    await page.waitForFunction(() => document.querySelector('#pause-l')!.textContent === '이어서 하기');
    expect(state().paused).toBe(true);
    expect(await page.innerText('#clock-l')).toBe('멈춤');
    await shot(page, 'paused');
    await page.click('#pause');
    await page.waitForFunction(() => document.querySelector('#pause-l')!.textContent === '잠시 멈춤');
    expect(state().paused).toBe(false);

    // The window of the timeline, and folding it away.
    await page.click('[data-win="60"]');
    expect(await page.getAttribute('[data-win="60"]', 'aria-pressed')).toBe('true');
    await page.click('[data-win="all"]');
    expect(await page.locator('#tl-tracks .clip.c-write').count()).toBeGreaterThan(10);
    await page.click('#tl-toggle');
    expect(await page.isHidden('#tl-scroll')).toBe(true);
    await page.click('#tl-toggle');
    expect(await page.isVisible('#tl-scroll')).toBe(true);

    // The plan, and a memo on one line of it.
    await page.click('[data-tab="plan"]');
    expect(await page.innerText('#body')).toContain('온라인 결제');
    await page.locator('.rows li', { hasText: '사장님의 품절 처리' }).locator('.mbtn').click();
    await page.fill('#whole', '품절 알림도');
    await page.press('#whole', 'Enter');
    await page.waitForFunction(() => document.querySelector('#memos')!.textContent!.includes('품절 알림도'));
    expect(state().tasks.at(-1)!.anchor?.label).toBe('기획서 › 넣을 것 › 사장님의 품절 처리');
    expect(await page.locator('.rows li', { hasText: '사장님의 품절 처리' }).locator('.no').count()).toBe(1);
    await shot(page, 'plan-tab');

    // Finish asks first, then says so across the top.
    page.once('dialog', (d: any) => d.accept());
    await page.click('#finish');
    await page.waitForSelector('#band:not([hidden])');
    expect(state().finished).toBe(true);
    expect(await page.innerText('#band')).toContain('완료했습니다');
    expect(await page.isDisabled('#finish')).toBe(true);
    // Pressing finish opens the record: what was made, by whom, and what came of what I asked.
    await page.waitForSelector('.tab[data-tab="record"][aria-selected="true"]');
    await page.waitForSelector('.rec .rec-n');
    expect(await page.innerText('.rec .rec-s')).toBe('완료');
    expect(await page.innerText('.rec .rec-q')).toContain('동네 빵집 예약 사이트');
    const record = await page.innerText('.rec');
    for (const word of ['일한 시간', '에이전트\n10명', '홈', '관리', '내 메모', '품절 알림도', '결정', '내가 바꿈', '시간', '완료']) expect(record).toContain(word);
    // No app reported an error here, so there is nothing under that name.
    expect(await page.locator('.rec .sec h3', { hasText: '점검' }).count()).toBe(0);
    expect(await page.locator('#body').evaluate((el: Element) => el.scrollWidth > el.clientWidth)).toBe(false);
    await shot(page, 'record-done');
    expect(await fits(page)).toEqual([]);
    expect(problems).toEqual([]);
    await page.close();
  });

  it('gives twenty agents a row each, the second ten told apart by a hollow mark', async () => {
    s = await scene({ agents: 20 });
    const page = await open();
    expect(await page.locator('#roster .ag').count()).toBe(20);
    expect(await page.locator('#roster .ag.twin').count()).toBe(10);
    expect(await page.locator('#tl-tracks .clip.live.twin').count()).toBeGreaterThan(0);
    // Agent 11 has agent 1's colour.
    const [a, b] = await page.evaluate(() => [1, 11].map((n) => getComputedStyle(document.querySelector(`#roster .ag.a${n}`)!).getPropertyValue('--cb')));
    expect(a).toBe(b);
    // Twenty rows do not fit the fixed height of the cell: the list and the timeline scroll together.
    const scroll = await page.evaluate(() => {
      const el = document.querySelector('#tl-scroll')!;
      el.scrollTop = 9999;
      return { moved: el.scrollTop > 0, last: document.querySelector('#roster .ag:last-child')!.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 6 };
    });
    expect(scroll).toEqual({ moved: true, last: true });
    expect(await fits(page)).toEqual([]);
    await shot(page, 'build-20');
    expect(problems).toEqual([]);
    await page.close();
  });

  it('opens on the three questions, goes on without an answer, and takes one', async () => {
    s = await scene({ until: 'start' });
    const page = await open();
    expect(await page.getAttribute('[data-tab="start"]', 'aria-selected')).toBe('true');
    expect(await page.isDisabled('[data-tab="pieces"]')).toBe(true);
    // While the Worker plans, the timeline has the Worker's row only.
    expect(await page.locator('#roster .ag').count()).toBe(1);
    expect(await page.locator('#tl-tracks .clip.live').count()).toBe(1);
    await shot(page, 'start');
    await page.click('[data-q="pace"][data-v="quality"]');
    await page.click('[data-q="mood"][data-v="minimal"]');
    expect(await page.getAttribute('[data-q="pace"][data-v="quality"]', 'aria-pressed')).toBe('true');
    await page.click('.q [data-count="1"]');
    await page.waitForFunction(() => document.querySelector('.q output')!.textContent === '11');
    await page.click('#go');
    await page.waitForFunction(() => !document.querySelector('[data-tab="start"]'));
    expect(state().profile).toEqual({ pace: 'quality', mood: 'minimal', scope: 'auto' });
    expect(await page.getAttribute('[data-tab="plan"]', 'aria-selected')).toBe('true');
    expect(await fits(page)).toEqual([]);
    expect(problems).toEqual([]);
    await page.close();
  });

  it('shows the plan while it is written, with the memo the Worker is working on', async () => {
    s = await scene({ until: 'plan' });
    const page = await open();
    expect(await page.getAttribute('[data-tab="plan"]', 'aria-selected')).toBe('true');
    expect(await page.innerText('#body')).toContain('동네 빵집의 빵을 전날까지 예약');
    expect(await page.innerText('#roster')).toContain('메모 1 반영하는 중');
    expect(await page.locator('#tl-tracks .clip.c-memo.live').count()).toBe(1);
    expect(await page.innerText('#feed')).toContain('예약할 때 로그인을 받을까요?');
    await shot(page, 'plan');
    expect(await fits(page)).toEqual([]);
    expect(problems).toEqual([]);
    await page.close();
  });

  it('stops one piece for my answer when asked to, and says when the Worker rests', async () => {
    s = await scene({ agents: 10 });
    const page = await open();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    s.project.setSettings({ stopOnLowConfidence: true });
    const piece = state().pieces.find((p) => p.status === 'building')!;
    const [asked] = s.project.openDecisions({ agent: piece.agent!, piece: piece.id }, [
      { question: '취소는 하루 전까지만 받을까요?', options: [{ key: 'A', label: '하루 전까지' }, { key: 'B', label: '언제든' }], impact: 'high', recommendation: 'A' },
    ]);
    await page.waitForFunction(() => document.querySelector('#feed')!.textContent!.includes('대리인에게 묻는 중'));
    s.project.submitChoices([{ id: asked!.id, choice: 'A', confidence: 0.3, reason: '요청에 적혀 있지 않습니다.' }]);
    // What waits for me goes above what was only unsure.
    const card = page.locator('#decide .dcard').first();
    await page.waitForFunction(() => document.querySelector('#decide .dcard')!.textContent!.includes('내 답을 기다립니다'));
    expect(await card.innerText()).toContain('취소는 하루 전까지만 받을까요?');
    expect(await page.innerText(`#roster .ag.a${piece.agent}`)).toContain('내 답을 기다리는 중');
    await card.locator('button[data-choice="B"]').click();
    await page.waitForFunction(() => !document.querySelector('#decide')!.textContent!.includes('내 답을 기다립니다'));
    expect(state().decisions.at(-1)).toMatchObject({ status: 'decided', chosen: 'B', decidedBy: 'user' });

    s.project.rest();
    await page.waitForSelector('.lead.rest');
    expect(await page.innerText('#clock-l')).toBe('쉬는 중');
    await page.click('#copy');
    await page.waitForFunction(() => document.querySelector('#copy')!.textContent === '복사했습니다');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('/matryoshka:start');
    await shot(page, 'resting');
    expect(await fits(page)).toEqual([]);
    expect(problems).toEqual([]);
    await page.close();
  });

  it('keeps the keyboard where it was when the screen redraws, and a bar under the pointer in place', async () => {
    s = await scene({ agents: 10 });
    const page = await open();
    await page.focus('[data-tab="pieces"]');
    await page.keyboard.press('ArrowLeft');
    expect(await page.getAttribute('[data-tab="plan"]', 'aria-selected')).toBe('true');
    expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.tab)).toBe('plan');
    await page.keyboard.press('ArrowRight');
    expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.tab)).toBe('pieces');
    // A memo button keeps the focus while the server sends new states.
    await page.focus('.pr .mbtn');
    const focused = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.memoPiece);
    s.project.addMemo('다른 창에서 남긴 메모');
    await page.waitForFunction(() => document.querySelector('#memos')!.textContent!.includes('다른 창에서 남긴 메모'));
    expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.memoPiece)).toBe(focused);
    // Pressing an agent's row leads to the piece it holds, and the two light up together.
    await page.click('[data-tab="plan"]');
    const held = state().pieces.find((p) => p.agent === 2 && (p.status === 'building' || p.status === 'polishing'))!;
    await page.click('#roster .ag.a2');
    expect(await page.getAttribute('[data-tab="pieces"]', 'aria-selected')).toBe('true');
    expect(await page.locator(`.pr.hot[data-piece="${held.id}"]`).count()).toBe(1);
    expect(await page.locator('#tl-tracks .trk.a2.hot').count()).toBe(1);
    // Time passing moves the bars; it does not replace them.
    await page.evaluate(() => ((window as any).kept = document.querySelector('#tl-tracks .clip.live')));
    const before: number = await page.evaluate(() => (window as any).kept.getBoundingClientRect().width);
    await page.waitForTimeout(2300);
    const after: { same: boolean; width: number } = await page.evaluate(() => ({
      same: (window as any).kept === document.querySelector('#tl-tracks .clip.live'),
      width: (window as any).kept.getBoundingClientRect().width,
    }));
    expect(after.same).toBe(true);
    expect(after.width).not.toBe(before);
    expect(problems).toEqual([]);
    await page.close();
  });

  it('goes back through the timeline by the arrows, dragging and scrolling, and returns to now', async () => {
    s = await scene({ agents: 10 });
    const page = await open();
    await page.click('[data-win="60"]');
    const now = page.locator('[data-pan="now"]');
    expect(await now.getAttribute('aria-pressed')).toBe('true');
    expect(await page.isDisabled('[data-pan="fwd"]')).toBe(true);
    /** The earliest time written on the ruler, in seconds. */
    const first = () =>
      page.$$eval('#tl-ruler .tk', (els: Element[]) => {
        const t = els.map((e) => e.textContent ?? '').find(Boolean)!;
        const [m, sec] = t.split(':').map(Number);
        return m! * 60 + sec!;
      });
    const following = await first();
    await page.click('[data-pan="back"]');
    expect(await now.getAttribute('aria-pressed')).toBe('false');
    expect(await now.innerText()).toContain('지금으로');
    const back = await first();
    expect(following - back).toBeGreaterThanOrEqual(20);
    expect(await page.isVisible('#tl-now')).toBe(false);
    // It stays where it was put while time goes on.
    await page.waitForTimeout(1300);
    expect(await first()).toBe(back);
    await shot(page, 'timeline-back');
    // Dragging to the right goes further back.
    const box = (await page.locator('#tl-body').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + box.width / 3, box.y + 40, { steps: 6 });
    await page.mouse.up();
    const dragged = await first();
    expect(back - dragged).toBeGreaterThanOrEqual(10);
    // Scrolling sideways goes forward again; going past now follows now.
    await page.mouse.wheel(box.width / 6, 0);
    expect(await first()).toBeGreaterThan(dragged);
    await page.mouse.wheel(box.width * 4, 0);
    expect(await now.getAttribute('aria-pressed')).toBe('true');
    await page.click('[data-pan="back"]');
    await page.click('[data-pan="now"]');
    expect(await now.getAttribute('aria-pressed')).toBe('true');
    expect(await page.isVisible('#tl-now')).toBe(true);
    // The whole session has nowhere to move to.
    await page.click('[data-win="all"]');
    expect(await page.isDisabled('[data-pan="back"]')).toBe(true);
    expect(await fits(page)).toEqual([]);
    expect(problems).toEqual([]);
  });

  it('still works in a narrow window beside a terminal', async () => {
    s = await scene({ agents: 10 });
    for (const width of [1000, 760]) {
      const page = await open(width, 800);
      expect(await fits(page), `${width}px`).toEqual([]);
      expect(await page.locator('#roster .ag').count()).toBe(10);
      await page.locator('.pr .mbtn').first().click();
      expect(await page.isVisible('#target')).toBe(true);
      await shot(page, `narrow-${width}`);
      expect(problems, `${width}px`).toEqual([]);
      await page.close();
    }
  });

  it("speaks the browser's language, fits in it, and keeps the one picked", async () => {
    s = await scene({ agents: 10 });
    // Words the workspace itself shows: not the request, the plan or what agents say, which are the user's.
    const chrome = (page: any) =>
      page.evaluate(() =>
        ['.top-r > :not(#lang)', '.tl-h > :not(#lead):not(#waitlist)', '#tabs', '.pb-top', '.pb-foot', '#mine-h', '#log-h', '.tl-cap', '.composer', '.dmore', '#memo-n', '#low']
          .flatMap((q) => [...document.querySelectorAll(q)])
          .map((el) => `${(el as HTMLElement).innerText} ${el.getAttribute('title') ?? ''} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('placeholder') ?? ''}`)
          .join(' '),
      );
    const finish = { 'en-US': 'Finish', 'ja-JP': '完了', 'zh-CN': '完成' } as const;
    for (const [locale, word] of Object.entries(finish)) {
      for (const width of [1440, 760]) {
        const page = await open(width, 900, locale);
        expect(await page.getAttribute('html', 'lang'), locale).toBe(locale === 'zh-CN' ? 'zh-CN' : locale.slice(0, 2));
        expect(await page.textContent('#finish'), locale).toBe(word);
        expect(await chrome(page), `${locale}: Korean left in the workspace's own words`).not.toMatch(/[\uac00-\ud7a3]/);
        expect(await fits(page), `${locale} ${width}px`).toEqual([]);
        await shot(page, `lang-${locale}-${width}`);
        expect(problems, locale).toEqual([]);
        await page.close();
      }
    }
    // Picked by hand, the language wins over the browser's and stays after a reload.
    const page = await open(1440, 900, 'en-US');
    await Promise.all([page.waitForURL(/lang=ko/), page.selectOption('#lang', 'ko')]);
    await page.waitForSelector('#app[data-view="work"]');
    expect(await page.textContent('#finish')).toBe('완료');
    expect(await page.evaluate(() => localStorage.getItem('matryoshka.lang'))).toBe('ko');
    await page.goto(s!.http.url);
    await page.waitForSelector('#app[data-view="work"]');
    expect(await page.textContent('#finish')).toBe('완료');
    expect(problems).toEqual([]);
    await page.close();
  });

  it("shows what the server wrote in the page's language: an error of the app, and a click it turned down", async () => {
    s = await scene({ agents: 3, backend: true, checks: 50 });
    // A screen asks for an address the plan never had. Nobody edits anything, so it becomes a check.
    s.project.apiSaid({ kind: 'request', request: { id: 'q1', at: new Date().toISOString(), method: 'GET', path: '/api/reviews/3', status: 404, ms: 3, sent: '', got: '', missing: true } });
    await expect.poll(() => state().tasks.filter((t) => t.kind === 'check').map((t) => t.text)).toEqual(['GET /api/reviews/:id: a screen called an API that is not in the plan (404)']);
    // And the server turns down a twenty-first agent.
    s.project.setSettings({ agents: 20 });
    // One more piece, added on its own: the page tells of it, and English says one of a thing as one.
    s.project.addPieces('design', '홈', [{ name: '공지', file: 'src/home/Notice.tsx', brief: '공지 한 줄' }]);
    const alone = {
      'ko-KR': '‘홈’ 화면을 조각 1개로 나눴습니다.',
      'en-US': 'One piece for the ‘홈’ screen.',
      'ja-JP': '「홈」画面を 1 個のピースに分けました。',
      'zh-CN': '已把“홈”页面拆成 1 个片段。',
    } as const;
    const words = {
      'ko-KR': ['GET /api/reviews/:id: 화면이 기획서에 없는 API를 불렀습니다 (404)', '반영하지 못했습니다: 에이전트 수는 1명에서 20명 사이여야 합니다.'],
      'en-US': ['GET /api/reviews/:id: a screen called an API that is not in the plan (404)', 'Could not apply that: The number of agents must be between 1 and 20.'],
      'ja-JP': ['GET /api/reviews/:id：画面が企画書にない API を呼び出しました (404)', '反映できませんでした：エージェントの数は 1 人から 20 人の間にしてください。'],
      'zh-CN': ['GET /api/reviews/:id：页面调用了规划中没有的 API (404)', '未能应用：智能体数量必须在 1 到 20 个之间。'],
    } as const;
    for (const [locale, [check, refusal]] of Object.entries(words)) {
      const page = await open(1440, 900, locale);
      expect(await page.textContent('#checks .memo.ck .mt'), locale).toBe(check);
      if (locale !== 'ko-KR') expect(await page.innerText('#checks'), `${locale}: Korean left in the checks`).not.toMatch(/[\uac00-\ud7a3]/);
      expect(await page.innerText('#feed'), locale).toContain(alone[locale as keyof typeof alone]);
      if (locale === 'en-US') expect(await page.innerText('body')).not.toMatch(/\b1 (other )?(pieces|edits|errors|decisions|sites|screenshots)\b/);
      // The button is off at twenty: pressed anyway, the server's answer is what the page shows.
      await page.evaluate(() => ((document.getElementById('inc') as HTMLButtonElement).disabled = false));
      await page.click('#inc');
      await expect.poll(() => page.textContent('#error'), { message: locale }).toBe(refusal);
      expect(await page.isVisible('#error'), locale).toBe(true);
      await shot(page, `said-${locale}`);
      expect(problems.filter((line) => !line.includes('409')), locale).toEqual([]);
      await page.close();
    }
    expect(state().settings.agents).toBe(20);
  });

  it('says so when the connection is lost, and keeps what was on screen', async () => {
    s = await scene({ agents: 10 });
    const page = await open();
    const rows = await page.locator('.pr').count();
    await s.http.close();
    await page.waitForSelector('#band:not([hidden])', { timeout: 10_000 });
    expect(await page.innerText('#band')).toContain('연결이 끊겼습니다');
    expect(await page.locator('.pr').count()).toBe(rows);
    expect(await page.innerText('#clock-l')).toBe('끊김');
    await shot(page, 'offline');
    await page.close();
  });

  it('says calmly that the session ended when the connection closes after finish', async () => {
    s = await scene({ agents: 3 });
    const page = await open();
    s.project.finish();
    await page.waitForSelector('#band.calm:not([hidden])');
    await s.http.close();
    await page.waitForFunction(() => document.querySelector('#band')!.textContent!.includes('세션이 끝나'), null, { timeout: 10_000 });
    const band = await page.innerText('#band');
    expect(band).toContain('완료했습니다');
    expect(band).not.toContain('연결이 끊겼습니다');
    expect(await page.locator('#band.calm').count()).toBe(1);
    await page.close();
  });
});
