import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Preview } from '../src/preview.js';
import { FakePreview, runner, scene, settled, templateDir, type Scene } from './scenario.js';

/**
 * The app being built, inside the workspace, in a real browser.
 *
 * The states that are slow or hard to cause (installing, failures) are set by hand on a
 * stand-in. Everything else runs the real thing: the template is installed once with npm
 * (which needs the network the first time), a small app of four screens is put on it, and the
 * real dev server serves it into the real page. Where npm cannot install, those checks are
 * skipped. As in ui.test.ts, the whole file is skipped where Playwright is not installed, and
 * MX_SHOTS keeps pictures and MX_VIDEO keeps a recording of each page.
 */
let playwright: any = null;
try {
  playwright = createRequire(import.meta.url)('playwright');
} catch {
  /* not installed: the suite is skipped */
}
const shots = process.env.MX_SHOTS ?? '';
const videos = process.env.MX_VIDEO ?? '';

describe.skipIf(!playwright)('the app in the workspace', () => {
  let browser: any;
  let s: Scene | null = null;
  /** A folder where the template's packages are installed, shared by every real app below. */
  let warm = '';
  let problems: string[] = [];
  const pages: any[] = [];

  beforeAll(async () => {
    browser = await playwright.chromium.launch();
    if (shots) fs.mkdirSync(shots, { recursive: true });
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-warm-')));
    const first = new Preview({ projectDir: dir, templateDir, runner, workspace: async () => 'http://127.0.0.1:9' });
    first.begin();
    const end = await settled(first);
    await first.stop();
    if (end.status === 'ready') warm = dir;
    else console.warn(`[preview-ui] the template could not be installed here, so the checks with a real app are skipped: ${end.error?.detail ?? end.status}`);
  }, 240_000);
  afterAll(async () => {
    await browser?.close();
    if (warm) fs.rmSync(warm, { recursive: true, force: true });
  });
  afterEach(async () => {
    for (const page of pages.splice(0)) await page.close();
    await s?.close();
    s = null;
  });

  async function open(width = 1440, height = 900) {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: shots ? 2 : 1,
      locale: 'ko-KR',
      ...(videos ? { recordVideo: { dir: videos, size: { width, height } } } : {}),
    });
    pages.push(page);
    page.setDefaultTimeout(8000);
    const seen: string[] = (problems = []);
    page.on('console', (m: any) => m.type() === 'error' && seen.push(m.text()));
    page.on('pageerror', (e: Error) => seen.push(String(e)));
    await page.goto(s!.http.url);
    await page.waitForSelector('#app[data-view="work"]');
    await page.evaluate(() => (document as any).fonts.ready);
    return page;
  }
  const shot = async (page: any, name: string) => {
    if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) });
  };
  const wide = (page: any): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  /** The app's own page, inside the frame. */
  const app = (page: any) => page.frameLocator('#page iframe');
  /** How the frame is laid out: its real size, how much it is scaled, and the box it shows through. */
  const layout = (page: any): Promise<{ w: number; h: number; z: number; boxW: number; boxH: number }> =>
    page.evaluate(() => {
      const frame = document.querySelector('#page iframe') as HTMLIFrameElement;
      const box = document.getElementById('page')!.getBoundingClientRect();
      return { w: parseFloat(frame.style.width), h: parseFloat(frame.style.height), z: Number(/scale\(([\d.]+)\)/.exec(frame.style.transform)?.[1] ?? 1), boxW: box.width, boxH: box.height };
    });
  const real = async (ctx: { skip: (note?: string) => void }, opts: Parameters<typeof scene>[0] = {}) => {
    if (!warm) ctx.skip('the template is not installed');
    s = await scene({ app: 'real', modules: warm, ...opts });
    return s;
  };

  it('keeps the tab shut while planning, then says what is happening until the app is up', async () => {
    s = await scene({ app: 'fake', until: 'plan' });
    const fake = s.preview as FakePreview;
    const page = await open();
    const tab = page.locator('.tab[data-tab="app"]');
    expect(await tab.textContent()).toBe('미리보기');
    expect(await tab.isDisabled()).toBe(true);
    expect(await tab.getAttribute('title')).toContain('디자인 단계');

    s.project.setStage('design');
    fake.set({ status: 'installing' });
    await page.waitForSelector('.tab[data-tab="app"]:not(:disabled)');
    // Nobody is moved off the plan they are reading: the tab opens when pressed.
    expect(await page.locator('.tab[aria-selected="true"]').textContent()).toBe('기획서');
    // The tab itself says what it is waiting for, whichever view is open.
    expect(await tab.textContent()).toBe('미리보기설치 중');
    await tab.click();
    await page.waitForSelector('#pstate h1.busy');
    expect(await page.textContent('#pstate h1')).toBe('패키지를 설치하는 중');
    expect(await page.textContent('#pstate .steps .now')).toBe('패키지 설치');
    expect(await page.isHidden('#nv')).toBe(true);
    expect(await page.isHidden('#sheet')).toBe(true);
    // The time it has taken moves by itself.
    const before = await page.textContent('#pstate p');
    await page.waitForFunction((was: string) => document.querySelector('#pstate p')?.textContent !== was, before);
    await shot(page, 'app-installing');

    fake.set({ status: 'starting' });
    await page.waitForFunction(() => document.querySelector('#pstate h1')?.textContent === '앱을 띄우는 중');
    expect(await page.textContent('#pstate .steps .now')).toBe('앱 띄우기');
    expect(await tab.textContent()).toBe('미리보기띄우는 중');
    expect(await wide(page)).toBe(false);
    expect(problems).toEqual([]);
  });

  it('says why when the app cannot be shown, with what was last printed, and tries again when asked', async () => {
    s = await scene({ app: 'fake' });
    const fake = s.preview as FakePreview;
    fake.set({
      status: 'failed',
      error: {
        kind: 'install',
        detail: 'npm ended with code 1.',
        log: ['npm error code ENOTFOUND', 'npm error syscall getaddrinfo', 'npm error network request to https://registry.npmjs.org/vite failed, reason: getaddrinfo ENOTFOUND registry.npmjs.org', 'npm error network This is a problem related to network connectivity.'],
      },
    });
    const page = await open();
    await page.click('.tab[data-tab="app"]');
    await page.waitForSelector('#pstate h1.bad');
    expect(await page.textContent('#pstate h1')).toBe('패키지를 설치하지 못했습니다');
    expect(await page.textContent('.tab[data-tab="app"] .tn.bad')).toBe('멈춤');
    expect(await page.textContent('#pstate')).toContain('에이전트의 작업은 멈추지 않습니다');
    expect(await page.textContent('#pstate pre')).toContain('ENOTFOUND registry.npmjs.org');
    expect(await page.textContent('#pstate .said')).toBe('npm ended with code 1.');
    await shot(page, 'app-failed-install');
    await page.click('#retry');
    await expect.poll(() => fake.retried).toBe(1);

    fake.set({ status: 'failed', error: { kind: 'port', detail: 'Port 5173 is used by another program.', log: [] } });
    await page.waitForFunction(() => document.querySelector('#pstate h1')?.textContent === '미리보기 주소를 다른 프로그램이 쓰고 있습니다');
    expect(await page.textContent('#pstate')).toContain('Port 5173 is used by another program.');
    expect(await page.locator('#pstate pre').count()).toBe(0);
    await shot(page, 'app-failed-port');

    for (const [kind, title] of [
      ['node', 'Node.js가 오래되어 앱을 띄울 수 없습니다'],
      ['not_vite', '이 폴더에는 이미 다른 프로젝트가 있습니다'],
      ['deps', '패키지가 설치되어 있지 않습니다'],
      ['start', '앱을 띄우지 못했습니다'],
      ['crash', '앱이 꺼졌습니다'],
    ] as const) {
      fake.set({ status: 'failed', error: { kind, detail: 'x', log: [] } });
      await page.waitForFunction((t: string) => document.querySelector('#pstate h1')?.textContent === t, title);
    }
    // The app moved to another address: the page loads itself again, because only a page served anew may frame it.
    await page.evaluate(() => ((window as any).before = true));
    fake.set({ status: 'starting', origin: 'http://127.0.0.1:10' });
    await page.waitForFunction(() => (window as any).before === undefined && document.querySelector('#app[data-view="work"]'));
    expect(await page.getAttribute('meta[name="mx-preview"]', 'content')).toBe('http://127.0.0.1:10');
    // In a narrow window the reason still fits.
    await page.setViewportSize({ width: 760, height: 900 });
    expect(await wide(page)).toBe(false);
    expect(problems).toEqual([]);
  });

  it('shows the real app once it is up: a tab per screen, the page at its full height, scaled to the room', async (ctx) => {
    await real(ctx);
    const page = await open();
    // The app comes up after the page is open, and the view moves to it once, by itself.
    await page.waitForSelector('.tab.scr[data-path="/admin"]', { timeout: 60_000 });
    expect(await page.locator('.tab.scr').allTextContents()).toEqual(['홈', '예약', '내 예약', '관리']);
    await page.waitForSelector('.tab.scr[data-path="/"][aria-selected="true"]');
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내일 아침 빵을 오늘 맡아 둡니다');
    expect(await page.textContent('#sheet-name')).toBe('홈');

    // The frame is as tall as the page, so the cell scrolls and the app does not.
    await expect.poll(async () => (await layout(page)).h).toBeGreaterThan(1000);
    const home = await layout(page);
    expect(home.w).toBe(1280);
    expect(home.z).toBeLessThan(1);
    expect(home.boxW).toBeCloseTo(1280 * home.z, 0);
    expect(home.boxH).toBeCloseTo(home.h * home.z, 0);
    expect(await app(page).locator('html').evaluate((el: HTMLElement) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    expect(await page.textContent('#sheet-w')).toBe(`1280px · ${Math.round(home.z * 100)}%`);
    await shot(page, 'app-home');

    // Another screen from its tab. A short one: the frame gets shorter again.
    await page.click('.tab.scr[data-path="/mine"]');
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내 예약');
    await expect.poll(async () => (await layout(page)).h).toBe(800);
    expect(await page.textContent('#sheet-name')).toBe('내 예약');

    // Moving about inside the app moves the tabs too. A press is a memo until the view is told to let the app have it.
    await page.click('[data-press="use"]');
    await app(page).locator('nav a', { hasText: '예약' }).first().click();
    await page.waitForSelector('.tab.scr[data-path="/book"][aria-selected="true"]');
    await expect.poll(async () => (await layout(page)).h).toBeGreaterThan(800);
    // And the app works: it is the real thing, not a picture.
    await app(page).locator('button[aria-label="소금빵 하나 더"]').click();
    expect(await app(page).locator('[data-total]').textContent()).toBe('9,600원');

    // Width and scale.
    await page.click('[data-width="phone"]');
    await expect.poll(async () => (await layout(page)).w).toBe(390);
    expect((await layout(page)).z).toBe(1);
    expect(await page.textContent('#sheet-w')).toBe('390px · 100%');
    await shot(page, 'app-phone');
    await page.click('[data-width="desktop"]');
    await page.click('[data-scale="50"]');
    await expect.poll(async () => (await layout(page)).z).toBe(0.5);
    await page.click('[data-scale="100"]');
    await expect.poll(async () => (await layout(page)).z).toBe(1);
    // Wider than the cell: the cell scrolls sideways, the window does not.
    expect(await page.evaluate(() => document.getElementById('well')!.scrollWidth > document.getElementById('well')!.clientWidth)).toBe(true);
    expect(await wide(page)).toBe(false);
    await page.click('[data-scale="fit"]');

    // Leaving for the plan and coming back does not load the app again: what was typed in it is still there.
    await page.click('.tab[data-tab="plan"]');
    expect(await page.isHidden('#appv')).toBe(true);
    await page.click('.tab.scr[data-path="/book"]');
    expect(await app(page).locator('[data-total]').textContent()).toBe('9,600원');

    // A memo about the screen that is showing.
    await page.click('button.nv-b');
    expect(await page.textContent('#target')).toContain('예약 화면');
    await page.fill('#whole', '합계를 더 크게 보여 주세요');
    await page.press('#whole', 'Enter');
    await expect.poll(() => s!.project.snapshot().tasks.at(-1)?.anchor?.label).toBe('예약 화면');

    // A link in the app that leaves for somewhere else: the frame may show the app and nothing else, so the
    // browser refuses, the workspace says so, and the tab brings the app back where it was.
    await app(page).locator('body').evaluate((body: HTMLElement, to: string) => {
      const a = body.ownerDocument.createElement('a');
      a.href = to;
      a.id = 'away';
      a.textContent = 'away';
      body.prepend(a);
    }, `${new URL(s!.http.url).origin}/style.css`);
    await app(page).locator('#away').click();
    await page.waitForFunction(() => document.querySelector('#pstate h1')?.textContent === '앱이 다른 곳으로 나가려 했습니다');
    await page.click('.tab[data-tab="app"]');
    await page.waitForSelector('#sheet:not([hidden])');
    await page.waitForSelector('.tab.scr[data-path="/book"]');

    const link = page.locator('a.nv-a');
    expect(await link.getAttribute('href')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#\/book$/);
    expect(await link.getAttribute('target')).toBe('_blank');
    // The one complaint is the browser refusing, as it should, to show another address in the frame.
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('violates the following Content Security Policy directive: "frame-src');
  }, 120_000);

  it('follows the files: an edit shows at once, a longer page grows, a shorter one shrinks back', async (ctx) => {
    const sc = await real(ctx);
    const page = await open();
    await page.waitForSelector('.tab.scr[data-path="/mine"]', { timeout: 60_000 });
    await page.click('.tab.scr[data-path="/mine"]');
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내 예약');
    await expect.poll(async () => (await layout(page)).h).toBe(800);

    const file = path.join(sc.dir, 'src/bakery/Mine.tsx');
    const original = fs.readFileSync(file, 'utf8');
    // An agent rewrites the piece: the words change without the page loading again.
    await app(page).locator('h1').evaluate((el: HTMLElement) => (el.dataset.kept = 'yes'));
    fs.writeFileSync(file, original.replace('아직 예약이 없습니다.', '예약한 빵이 여기에 보입니다.'));
    await expect.poll(() => app(page).locator('section p').textContent(), { timeout: 15_000 }).toBe('예약한 빵이 여기에 보입니다.');
    expect(await app(page).locator('h1').getAttribute('data-kept')).toBe('yes');

    // The piece gets long: the frame grows with it, by itself.
    fs.writeFileSync(file, original.replace('<p className="mt-6', '<div className="h-[1500px] bg-[#e9dcc6]" data-tall />\n        <p className="mt-6'));
    await app(page).locator('[data-tall]').waitFor({ timeout: 15_000 });
    await expect.poll(async () => (await layout(page)).h, { timeout: 10_000 }).toBeGreaterThan(1500);
    const tall = await layout(page);
    expect(tall.boxH).toBeCloseTo(tall.h * tall.z, 0);

    // And short again: checked once the edits pause.
    fs.writeFileSync(file, original);
    await app(page).locator('[data-tall]').waitFor({ state: 'detached', timeout: 15_000 });
    await expect.poll(async () => (await layout(page)).h, { timeout: 10_000 }).toBe(800);

    // A new screen in the app's list becomes a tab.
    const list = path.join(sc.dir, 'src/screens.tsx');
    fs.writeFileSync(list, fs.readFileSync(list, 'utf8').replace("  { name: '관리'", "  { name: '찾아오는 길', path: '/map', element: <Mine /> },\n  { name: '관리'"));
    await page.waitForSelector('.tab.scr[data-path="/map"]', { timeout: 15_000 });
    expect(await page.locator('.tab.scr').allTextContents()).toEqual(['홈', '예약', '내 예약', '찾아오는 길', '관리']);
    expect(problems).toEqual([]);
  }, 120_000);

  it('has the icon package ready from the start: the first piece to use an icon neither reloads the page nor stops the app', async (ctx) => {
    const sc = await real(ctx);
    const page = await open();
    await page.waitForSelector('.tab.scr[data-path="/mine"]', { timeout: 60_000 });
    await page.click('.tab.scr[data-path="/mine"]');
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내 예약');
    // Nothing in the app has used an icon so far, as when only the skeleton is written.
    for (const name of fs.readdirSync(path.join(sc.dir, 'src'), { recursive: true }) as string[]) {
      if (/\.tsx?$/.test(name)) expect(fs.readFileSync(path.join(sc.dir, 'src', name), 'utf8'), name).not.toContain('lucide-react');
    }
    // Whatever the workspace says about a stopped app from here on is kept, however briefly it shows.
    await page.evaluate(() => {
      const seen: string[] = ((window as any).__broke = []);
      const el = document.getElementById('broke')!;
      new MutationObserver(() => el.textContent && seen.push(el.textContent)).observe(el, { childList: true, subtree: true, characterData: true });
    });
    await app(page).locator('h1').evaluate((el: HTMLElement) => (el.dataset.kept = 'yes'));

    // An agent's piece is the first file to import an icon.
    const file = path.join(sc.dir, 'src/bakery/Mine.tsx');
    const original = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, `import { Clock } from 'lucide-react';\n${original.replace('아직 예약이 없습니다.', '<Clock data-icon className="inline size-4" /> 아직 예약이 없습니다.')}`);
    await app(page).locator('svg[data-icon]').waitFor({ timeout: 20_000 });
    // A reload that is on its way has the time to happen.
    await page.waitForTimeout(1500);
    await app(page).locator('svg[data-icon]').waitFor({ timeout: 20_000 });
    // The dev server did not prepare its packages again under the page: the page is the one that was open, and the app never stopped.
    expect.soft(await app(page).locator('h1').getAttribute('data-kept')).toBe('yes');
    expect.soft(await page.evaluate(() => (window as any).__broke)).toEqual([]);
    expect.soft(problems).toEqual([]);
  }, 120_000);

  it('says so when a half-done edit leaves the page blank, and takes it back when the app is drawn again', async (ctx) => {
    const sc = await real(ctx);
    const page = await open();
    await page.waitForSelector('.tab.scr[data-path="/mine"]', { timeout: 60_000 });
    await page.click('.tab.scr[data-path="/mine"]');
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내 예약');
    expect(await page.textContent('#broke')).toBe('');

    const file = path.join(sc.dir, 'src/bakery/Mine.tsx');
    const original = fs.readFileSync(file, 'utf8');
    // The first of an agent's two edits uses a name that its second edit will add.
    fs.writeFileSync(file, original.replace('아직 예약이 없습니다.', '{draft.name}'));
    await expect.poll(() => page.textContent('#broke'), { timeout: 15_000 }).toMatch(/앱이 잠깐 멈췄습니다|앱이 그려지지 않습니다/);
    expect(await page.getAttribute('#broke .why', 'title')).toContain('draft is not defined');
    await shot(page, 'app-broken');

    fs.writeFileSync(file, original);
    await expect.poll(() => page.textContent('#broke'), { timeout: 15_000 }).toBe('');
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내 예약');
    // The only complaints are the app's own, from the moment it could not draw.
    expect(problems.filter((line) => !/draft is not defined|error occurred in|error boundary/i.test(line))).toEqual([]);
  }, 120_000);

  it('styles a piece that was filled in after its screen, for a moment, could not load', async (ctx) => {
    if (!warm) ctx.skip('the template is not installed');
    s = await scene({ app: 'real', modules: warm });
    const dir = s.dir;
    const write = (file: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    };
    // As it is right after the template is put down: no screens in the list.
    fs.copyFileSync(path.join(templateDir, 'src/screens.tsx'), path.join(dir, 'src/screens.tsx'));
    const page = await open();
    await page.click('.tab[data-tab="app"]');
    await page.waitForFunction(() => document.querySelector('#pstate h1')?.textContent === '앱이 떴습니다. 아직 화면이 없습니다', null, { timeout: 60_000 });

    // What happened in a real session: the screen is written first and imports a piece that is not there yet.
    write('src/live/Shop.tsx', "import { Sign } from './Sign';\nexport function Shop() {\n  return <main className=\"p-8\"><Sign /></main>;\n}\n");
    write('src/screens.tsx', "import type { Screen } from './router';\nimport { Shop } from './live/Shop';\n\nexport const screens: Screen[] = [{ name: '가게', path: '/', element: <Shop /> }];\n");
    await new Promise((r) => setTimeout(r, 1500));
    write('src/live/Sign.tsx', 'export function Sign() {\n  return null;\n}\n');
    await page.waitForSelector('.tab.scr[data-path="/"]', { timeout: 20_000 });

    // Then an agent fills the piece in, with class names nothing has used before. They must take effect.
    write('src/live/Sign.tsx', 'export function Sign() {\n  return <h1 id="sign" className="bg-[#c8802d] text-[44px]">온기 베이커리</h1>;\n}\n');
    const look = () =>
      app(page)
        .locator('#sign')
        .evaluate((el: HTMLElement) => `${getComputedStyle(el).fontSize} ${getComputedStyle(el).backgroundColor}`)
        .catch(() => 'not there');
    await expect.poll(look, { timeout: 20_000 }).toBe('44px rgb(200, 128, 45)');
    // The only complaints are from the moment the import could not be found.
    expect(problems.filter((line) => !/500 \(Internal Server Error\)|Failed to resolve import|Failed to fetch dynamically imported module|Failed to reload/.test(line))).toEqual([]);
  }, 120_000);

  it('puts each agent\'s pointer on what it is editing, and says who is working off this screen', async (ctx) => {
    const sc = await real(ctx, { agents: 3, until: 'plan' });
    const p = sc.project;
    const abs = (file: string) => path.join(sc.dir, file);
    p.setStage('design');
    p.addPieces('design', '홈', [{ name: '홈 화면', file: 'src/bakery/Home.tsx', brief: 'x' }], { shared: 'x' });
    p.addPieces('design', '예약', [{ name: '예약 화면', file: 'src/bakery/Book.tsx', brief: 'x' }]);
    p.addPieces('design', '홈', [{ name: '틀과 메뉴', file: 'src/bakery/Shell.tsx', brief: 'x' }]);
    for (const n of [1, 2, 3]) {
      p.bindAgent(`id-${n}`, n);
      p.join(n);
      expect(p.nextTask(n)).toMatchObject({ kind: 'piece' });
    }
    const page = await open();
    await page.waitForSelector('.tab.scr[data-path="/"][aria-selected="true"]', { timeout: 60_000 });
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내일 아침 빵을 오늘 맡아 둡니다');
    // Every element the app's own files draw says where it came from. Only in the workspace's frame: the files are untouched.
    expect(await app(page).locator('h1').getAttribute('data-mx')).toBe('src/bakery/Home.tsx:9:9');
    expect(fs.readFileSync(abs('src/bakery/Home.tsx'), 'utf8')).not.toContain('data-mx');

    /** A box drawn over the app, in the app's own pixels. */
    const drawn = (selector: string): Promise<{ x: number; y: number; w: number; h: number } | null> =>
      page.evaluate((sel: string) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        if (!el || !el.classList.contains('on')) return null;
        const z = Number(/scale\(([\d.]+)\)/.exec((document.querySelector('#page iframe') as HTMLElement).style.transform)?.[1] ?? 1);
        const sheet = document.getElementById('page')!.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return { x: (r.left - sheet.left) / z, y: (r.top - sheet.top) / z, w: r.width / z, h: r.height / z };
      }, selector);
    const inApp = (selector: string) =>
      app(page)
        .locator(selector)
        .first()
        .evaluate((el: HTMLElement) => {
          const r = el.getBoundingClientRect();
          return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
        });

    // Agents 1 and 3 hold pieces of this screen: their pointers are on the page before they edit anything.
    await page.waitForSelector('#ov .cur.a1.on');
    await page.waitForSelector('#ov .cur.a3.on');
    expect(await page.textContent('#ov .cur.a1 .lb')).toBe('01홈 화면');
    // Agent 2 builds a piece of another screen: it is listed beside the app, under that screen.
    expect(await page.locator('#ov .cur.a2.on').count()).toBe(0);
    expect(await page.textContent('#away .aw')).toBe('예약 화면02');

    // An edit begins at a line of the file: the box opens on the element from that line, and the pointer goes there.
    p.hookPreEdit('id-1', abs('src/bakery/Home.tsx'), { find: '<p className="text-sm font-medium', offset: 80 });
    expect(p.snapshot().agents[0]).toMatchObject({ file: 'src/bakery/Home.tsx', line: 9, editing: true });
    const h1 = await inApp('h1');
    await expect
      .poll(async () => {
        const box = await drawn('#ov .sel.a1');
        return box ? [Math.round(box.x - h1.x), Math.round(box.y - h1.y), Math.round(box.w - h1.w), Math.round(box.h - h1.h)].map((v) => Math.abs(v) <= 2) : null;
      })
      .toEqual([true, true, true, true]);
    await expect
      .poll(async () => {
        const at = await drawn('#ov .cur.a1');
        return Boolean(at && at.x > h1.x && at.x < h1.x + h1.w && at.y > h1.y && at.y < h1.y + h1.h + 4);
      })
      .toBe(true);
    // The dashed line is the whole piece it holds, around the smaller thing it is changing.
    const piece = await drawn('#ov .reg.a1');
    expect(piece!.h).toBeGreaterThan(h1.h * 3);
    await shot(page, 'pointer-editing');

    // The edit ends: the box flashes once and goes. The pointer stays where the change was made.
    p.hookPostEdit('id-1', abs('src/bakery/Home.tsx'), { find: '<p className="text-sm font-medium', offset: 80 });
    await page.waitForSelector('#ov .sel.a1.fl');
    await page.waitForSelector('#ov .sel.a1:not(.on)');
    expect(await page.locator('#ov .cur.a1.on').count()).toBe(1);

    // A file written whole has no line: the box is everything that file draws.
    p.hookPreEdit('id-3', abs('src/bakery/Shell.tsx'));
    const shell = await page.evaluate(() => null).then(() => inApp('[data-mx^="src/bakery/Shell.tsx:"]'));
    await expect.poll(async () => Math.round((await drawn('#ov .sel.a3'))?.w ?? 0)).toBe(Math.round(shell.w));
    p.hookPostEdit('id-3', abs('src/bakery/Shell.tsx'));

    // The map: the pieces of this screen, the ones in hand in their agent's colour, a dot for each pointer.
    expect(await page.isVisible('#mini')).toBe(true);
    expect(await page.locator('#mini .mp.on.a1').count()).toBe(1);
    expect(await page.locator('#mini .md:not([hidden])').count()).toBe(2);
    // Pressing the map moves the view there.
    const mini = (await page.locator('#mini').boundingBox())!;
    await page.mouse.click(mini.x + mini.width / 2, mini.y + mini.height - 3);
    await expect.poll(() => page.evaluate(() => document.getElementById('well')!.scrollTop)).toBeGreaterThan(200);
    // Both pointers are above what is in view now: their numbers wait at the top edge, and take the view back.
    await expect.poll(() => page.locator('#edge-up .eg').allTextContents()).toEqual(['01 ↑', '03 ↑']);
    expect(await page.locator('#edge-down .eg').count()).toBe(0);
    await shot(page, 'pointer-edge');
    await page.click('#edge-up .eg.a1');
    await expect.poll(() => page.locator('#edge-up .eg').count()).toBe(0);
    await page.mouse.click(mini.x + mini.width / 2, mini.y + mini.height - 3);
    await expect.poll(() => page.evaluate(() => document.getElementById('well')!.scrollTop)).toBeGreaterThan(200);

    // A row of the timeline under the mouse: that agent's pointer stands out and says what it is working on.
    await page.hover('#roster .ag[data-a="3"]');
    await page.waitForSelector('#ov.dim .cur.a3.hi');
    expect(await page.isVisible('#ov .cur.a3 .lb span')).toBe(true);
    // Pressed: the view goes to where that agent is.
    await page.click('#roster .ag[data-a="3"]');
    await expect.poll(() => page.evaluate(() => document.getElementById('well')!.scrollTop)).toBe(0);
    await page.mouse.move(700, 300);

    // The Worker edits too (the frame of a screen, the shared files): it has a pointer of its own for a while.
    p.hookPreEdit(null, abs('src/bakery/Home.tsx'), { find: '<h2 className="text-2xl font-bold tracking-tight">오시는 길', offset: 0 });
    await page.waitForSelector('#ov .cur.a0.on');
    expect(await page.textContent('#ov .cur.a0 .lb')).toBe('작업자');
    p.hookPostEdit(null, abs('src/bakery/Home.tsx'));
    await shot(page, 'pointer-worker');

    // Going to the other screen from the list: now agent 2 is on the page. Agent 3's piece is the frame
    // around every screen, so it is here too. Those who work on the home screen are listed.
    await page.click('#away button.aw');
    await page.waitForSelector('.tab.scr[data-path="/book"][aria-selected="true"]');
    await page.waitForSelector('#ov .cur.a2.on');
    await page.waitForSelector('#ov .cur.a3.on');
    await expect.poll(() => page.locator('#away .aw').allTextContents()).toEqual(['홈 화면01작업자']);
    // A memo on agent 2's piece: it takes it at its next edit, and the box it draws is in my colour.
    const memo = p.addMemo('제목을 더 크게', { piece: p.snapshot().pieces[1]!.id });
    p.hookPreEdit('id-2', abs('src/bakery/Book.tsx'), { find: '<h1 className="text-3xl', offset: 0 });
    p.hookPostEdit('id-2', abs('src/bakery/Book.tsx'), { find: '<h1 className="text-3xl', offset: 0 });
    expect(p.snapshot().tasks.find((t) => t.id === memo.id)).toMatchObject({ status: 'working', agent: 2 });
    p.hookPreEdit('id-2', abs('src/bakery/Book.tsx'), { find: '<h1 className="text-3xl', offset: 0 });
    await page.waitForSelector('#ov .sel.a2.mine.on');
    expect(await page.textContent('#ov .cur.a2 .lb em')).toBe('메모 2');
    await shot(page, 'pointer-memo');

    // Nothing is drawn over the app once the work is finished.
    p.finish();
    await expect.poll(() => page.locator('#ov .cur.on').count()).toBe(0);
    expect(await wide(page)).toBe(false);
    expect(problems).toEqual([]);
  }, 120_000);

  it('draws what a save added an element at a time, with the pointer of whoever saved it', async (ctx) => {
    const sc = await real(ctx, { agents: 3, until: 'plan' });
    const p = sc.project;
    const abs = (file: string) => path.join(sc.dir, file);
    p.setStage('design');
    p.addPieces('design', '홈', [{ name: '홈 화면', file: 'src/bakery/Home.tsx', brief: 'x' }], { shared: 'x' });
    p.bindAgent('id-1', 1);
    p.join(1);
    expect(p.nextTask(1)).toMatchObject({ kind: 'piece' });
    const page = await open();
    await page.waitForSelector('.tab.scr[data-path="/"][aria-selected="true"]', { timeout: 60_000 });
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내일 아침 빵을 오늘 맡아 둡니다');
    await page.waitForSelector('#ov .cur.a1.on');
    // What the page tells the workspace while it draws, and what the frame looks like meanwhile.
    await page.evaluate(() => {
      (window as any).drawings = [];
      addEventListener('message', (e) => e.data?.type === 'drawing' && (window as any).drawings.push({ ...e.data, t: performance.now() }));
    });
    const drawings = (): Promise<{ file: string; box: number[]; done: boolean; t: number }[]> => page.evaluate(() => (window as any).drawings);

    // The agent saves a new list and a new heading.
    const items = ['바게트', '크루아상', '깜파뉴', '식빵', '브리오슈'];
    const before = fs.readFileSync(abs('src/bakery/Home.tsx'), 'utf8');
    const added = `<section data-new="1" className="px-6 py-10"><h2 className="text-2xl font-bold">새로 구운 빵 다섯 가지</h2><ul>${items.map((b) => `<li className="py-1">${b}</li>`).join('')}</ul></section>`;
    p.hookPreEdit('id-1', abs('src/bakery/Home.tsx'));
    fs.writeFileSync(abs('src/bakery/Home.tsx'), before.replace('      <section className="border-t border-[#e6dccb] px-6 py-14 sm:px-10">', `      ${added}\n      <section className="border-t border-[#e6dccb] px-6 py-14 sm:px-10">`));
    p.hookPostEdit('id-1', abs('src/bakery/Home.tsx'));
    // Part-way, the pointer is on what was just drawn.
    await expect.poll(async () => (await drawings()).length, { timeout: 10_000 }).toBeGreaterThan(1);
    expect(await page.locator('#ov .cur.a1.on').count()).toBe(1);
    await shot(page, 'drawing-a-save');
    // At the end: every element as React made it, every word whole, and the last step says so.
    await expect.poll(async () => (await drawings()).at(-1)?.done ?? false, { timeout: 10_000 }).toBe(true);
    const all = await drawings();
    expect(all.every((d) => d.file === 'src/bakery/Home.tsx')).toBe(true);
    // Not at once: the heading, then each line, over more than half a second.
    expect(all.length).toBeGreaterThanOrEqual(6);
    expect(all.at(-1)!.t - all[0]!.t).toBeGreaterThan(500);
    // What was there before and only moved down with the new section is not drawn again.
    expect(all.length).toBeLessThanOrEqual(8);
    expect(all.every((d) => (d.box[3] ?? 0) > 0)).toBe(true);
    expect(new Set(all.map((d) => d.box.join(','))).size).toBeGreaterThan(2);
    await expect.poll(() => app(page).locator('[data-mx-wait], [data-mx-in]').count()).toBe(0);
    expect(await app(page).locator('[data-new] li').allTextContents()).toEqual(items);
    expect(await app(page).locator('[data-new] h2').textContent()).toBe('새로 구운 빵 다섯 가지');
    // What was there before was not drawn again.
    expect(all.some((d) => (d.box[1] ?? 0) < 80)).toBe(false);

    // Going to another screen and back draws nothing: only a save does.
    const count = all.length;
    await page.click('.tab.scr[data-path="/book"]');
    await page.click('.tab.scr[data-path="/"]');
    await expect.poll(() => app(page).locator('[data-new] li').count()).toBe(5);
    await page.waitForTimeout(600);
    expect((await drawings()).length).toBe(count);

    // A save with something that never stops changing is still drawn, and soon, not hidden while it ticks.
    const ticking = `import { useEffect, useState } from 'react';\nfunction Tick() {\n  const [n, setN] = useState(0);\n  useEffect(() => {\n    const t = setInterval(() => setN((v) => v + 1), 30);\n    return () => clearInterval(t);\n  }, []);\n  return <p data-tick="1">tick {n}</p>;\n}\n`;
    const now = fs.readFileSync(abs('src/bakery/Home.tsx'), 'utf8');
    p.hookPreEdit('id-1', abs('src/bakery/Home.tsx'));
    const hours = ['7시', '9시', '11시', '1시', '3시'];
    const withTick = ticking + now.replace('<ul>', `<Tick /><h3>오늘 구운 시각</h3><ol>${hours.map((h) => `<li>${h}</li>`).join('')}</ol><ul>`);
    fs.writeFileSync(abs('src/bakery/Home.tsx'), withTick);
    p.hookPostEdit('id-1', abs('src/bakery/Home.tsx'));
    await expect.poll(async () => (await drawings()).length, { timeout: 10_000 }).toBeGreaterThan(count);
    // Another save while that one is being drawn: the first is not cut short, the second follows it.
    p.hookPreEdit('id-1', abs('src/bakery/Home.tsx'));
    fs.writeFileSync(abs('src/bakery/Home.tsx'), withTick.replace('<h3>', '<h4>마지막 판은 오후 3시</h4><h3>'));
    p.hookPostEdit('id-1', abs('src/bakery/Home.tsx'));
    await expect.poll(() => app(page).locator('[data-new] h4').count()).toBe(1);
    await expect.poll(async () => (await drawings()).at(-1)?.done ?? false, { timeout: 6000 }).toBe(true);
    await expect.poll(() => app(page).locator('[data-mx-wait], [data-mx-in]').count()).toBe(0);
    // The tick, the heading, the list and its five lines, and the new heading: each drawn in turn.
    expect((await drawings()).length - count).toBeGreaterThanOrEqual(9);
    expect(await app(page).locator('[data-new] h3').textContent()).toBe('오늘 구운 시각');
    expect(await app(page).locator('[data-new] h4').textContent()).toBe('마지막 판은 오후 3시');
    expect(await app(page).locator('[data-new] ol li').allTextContents()).toEqual(hours);
    await expect.poll(() => app(page).locator('[data-tick]').textContent()).toMatch(/^tick [0-9]+$/);
    expect(problems).toEqual([]);
  });

  it('turns a press on the app into a memo on that element, and keeps its number on it while the files change', async (ctx) => {
    const sc = await real(ctx, { agents: 2, until: 'plan' });
    const p = sc.project;
    const file = path.join(sc.dir, 'src/bakery/Home.tsx');
    p.setStage('design');
    const [piece] = p.addPieces('design', '홈', [{ name: '홈 화면', file: 'src/bakery/Home.tsx', brief: 'x' }], { shared: 'x' });
    p.bindAgent('id-1', 1);
    p.join(1);
    expect(p.nextTask(1)).toMatchObject({ kind: 'piece' });
    // What was left while planning is already there: these memos are numbered after it.
    const base = p.snapshot().tasks.length;
    const memos = () => p.snapshot().tasks.slice(base);
    const page = await open();
    await page.waitForSelector('.tab.scr[data-path="/"][aria-selected="true"]', { timeout: 60_000 });
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내일 아침 빵을 오늘 맡아 둡니다');

    /** A box drawn over the app, in the app's own pixels. */
    const drawn = (selector: string): Promise<{ x: number; y: number; w: number; h: number } | null> =>
      page.evaluate((sel: string) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        if (!el) return null;
        const z = Number(/scale\(([\d.]+)\)/.exec((document.querySelector('#page iframe') as HTMLElement).style.transform)?.[1] ?? 1);
        const sheet = document.getElementById('page')!.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return { x: (r.left - sheet.left) / z, y: (r.top - sheet.top) / z, w: r.width / z, h: r.height / z };
      }, selector);
    const inApp = (locator: any): Promise<{ x: number; y: number; w: number; h: number }> =>
      locator.evaluate((el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
      });
    /** Whether a memo's number sits on an element of the app: inside it, or on its corner when it is small. */
    const pinOn = async (id: string, locator: any): Promise<boolean> => {
      const pin = await drawn(`#mk .pin[data-pin="${id}"]`);
      const box = await inApp(locator).catch(() => null);
      if (!pin || !box) return false;
      const x = pin.x + pin.w / 2;
      const y = pin.y + pin.h / 2;
      return x >= box.x - 2 && x <= box.x + box.w + 10 && y >= box.y - 2 && y <= box.y + box.h + 2;
    };
    const cta = app(page).locator('section a', { hasText: '빵 예약하기' });

    // Memo mode is how the app starts, and the view says so.
    expect(await page.getAttribute('[data-press="memo"]', 'aria-pressed')).toBe('true');
    expect(await page.textContent('#nv-hint')).toContain('고칠 곳을 누르면 메모가 됩니다');

    // What the mouse is on is outlined and named.
    await app(page).locator('h1').hover();
    await page.waitForSelector('#mk .hov');
    expect(await page.textContent('#mk .hov-l')).toBe('제목 · 내일 아침 빵을 오늘 맡아…');
    const title = await inApp(app(page).locator('h1'));
    const outline = (await drawn('#mk .hov'))!;
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(outline[k] - title[k]), k).toBeLessThan(2);

    // A press on a link does not follow it. It asks what to change about the link.
    await cta.click();
    await page.waitForSelector('#mk .pop textarea:focus');
    expect(await page.textContent('#mk .pop-h b')).toBe('링크 · 빵 예약하기');
    expect(await page.textContent('#mk .pop-h i')).toBe(String(base + 1));
    expect(await page.getAttribute('.tab.scr[data-path="/"]', 'aria-selected')).toBe('true');
    const picked = (await drawn('#mk .pick'))!;
    const link = await inApp(cta);
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(picked[k] - link[k]), k).toBeLessThan(2);
    expect(await wide(page)).toBe(false);
    await shot(page, 'memo-pop');
    // In a narrower window the box is still whole and inside what is shown.
    for (const width of [1000, 760]) {
      await page.setViewportSize({ width, height: 700 });
      await expect.poll(() => wide(page)).toBe(false);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const r = document.querySelector('#mk .pop')!.getBoundingClientRect();
            const well = document.getElementById('well')!.getBoundingClientRect();
            return r.width >= 300 && r.left >= well.left && r.right <= well.right + 1;
          }),
        )
        .toBe(true);
      await shot(page, `memo-pop-${width}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    // Escape puts the box away and nothing was sent.
    await page.keyboard.press('Escape');
    await expect.poll(() => page.locator('#mk .pop').count()).toBe(0);
    expect(await page.locator('#mk .pin').count()).toBe(0);
    expect(memos()).toHaveLength(0);

    // Enter sends it. The link was written in the router, but it is the home screen's link: that is the file.
    await cta.click();
    await page.fill('#mk .pop textarea', '버튼을 더 크게 해 주세요');
    await page.press('#mk .pop textarea', 'Enter');
    await expect.poll(() => memos().length).toBe(1);
    const first = memos()[0]!;
    expect(first).toMatchObject({ kind: 'memo', text: '버튼을 더 크게 해 주세요', file: 'src/bakery/Home.tsx', piece: piece!.id });
    expect(first.anchor).toMatchObject({ source: 'src/bakery/Home.tsx:11:13', tag: 'a', text: '빵 예약하기', nth: 0, label: '링크 · 빵 예약하기', screen: '홈', viewport: { w: 1280 } });
    expect(first.anchor!.relative!.x).toBeGreaterThan(0);
    expect(first.anchor!.relative!.x).toBeLessThan(1);
    await expect.poll(() => page.locator('#mk .pop').count()).toBe(0);
    // Its number stays on the link, and the list says where it was left.
    await expect.poll(() => pinOn(first.id, cta)).toBe(true);
    expect(await page.textContent(`#mk .pin[data-pin="${first.id}"]`)).toBe(String(base + 1));
    expect(await page.textContent(`#memos [data-memo="${first.id}"] .mw`)).toBe('홈 › 홈 화면 › 링크 · 빵 예약하기');

    // A quick answer is the memo.
    await app(page).locator('h2', { hasText: '오늘의 빵' }).click();
    await page.waitForSelector('#mk .pop');
    expect(await page.textContent('#mk .pop-h i')).toBe(String(base + 2));
    await page.click('#mk .pop [data-quick="더 진하게"]');
    await expect.poll(() => memos().length).toBe(2);
    expect(memos()[1]).toMatchObject({ text: '더 진하게', file: 'src/bakery/Home.tsx', anchor: { source: 'src/bakery/Home.tsx:16:16', tag: 'h2', label: '제목 · 오늘의 빵' } });

    // One of several drawn by the same lines: which one is kept.
    const third = app(page).locator('li b').nth(2);
    const bread = (await third.textContent())!;
    await third.click();
    await page.waitForSelector('#mk .pop');
    expect(await page.textContent('#mk .pop-h b')).toBe(`글 · ${bread}`);
    await page.fill('#mk .pop textarea', '이름을 더 굵게');
    await page.click('#mk .pop button[type="submit"]');
    await expect.poll(() => memos().length).toBe(3);
    const third3 = memos()[2]!;
    expect(third3.anchor).toMatchObject({ source: 'src/bakery/Home.tsx:22:22', tag: 'b', text: bread, nth: 2, of: await app(page).locator('li b').count() });
    // One of a kind says nothing of the sort.
    expect(first.anchor).not.toHaveProperty('of');
    await expect.poll(() => pinOn(third3.id, third)).toBe(true);
    expect(await pinOn(third3.id, app(page).locator('li b').nth(0))).toBe(false);
    await shot(page, 'memo-pins');

    // The files change under the memos: lines move down, and the words on the link are rewritten.
    const original = fs.readFileSync(file, 'utf8');
    const padded = original.replace('      <section className="px-6 py-16', '      <div className="h-40 bg-[#e9dcc6]" data-pad />\n      <div className="h-2" />\n      <section className="px-6 py-16');
    // A memo is being written when that happens. A press elsewhere does not throw its words away,
    await app(page).locator('h1').click();
    await page.fill('#mk .pop textarea', '제목을 짧게');
    await app(page).locator('h2', { hasText: '오늘의 빵' }).click({ position: { x: 12, y: 8 } });
    await page.waitForSelector('#mk .pop.nudge');
    expect(await page.textContent('#mk .pop-h b')).toBe('제목 · 내일 아침 빵을 오늘 맡아…');
    expect(await page.inputValue('#mk .pop textarea')).toBe('제목을 짧게');
    expect(await page.locator('#mk .pop').count()).toBe(1);
    const titleBefore = await inApp(app(page).locator('h1'));
    fs.writeFileSync(file, padded);
    await app(page).locator('[data-pad]').waitFor({ timeout: 15_000 });
    // and the box stays on its element as the page moves under it.
    const titleAfter = await inApp(app(page).locator('h1'));
    expect(titleAfter.y - titleBefore.y).toBeGreaterThan(100);
    await expect.poll(async () => Math.abs((await drawn('#mk .pick'))!.y - titleAfter.y), { timeout: 10_000 }).toBeLessThan(2);
    expect(await page.inputValue('#mk .pop textarea')).toBe('제목을 짧게');
    await page.press('#mk .pop textarea', 'Escape');
    await expect.poll(() => page.locator('#mk .pop').count()).toBe(0);
    expect(memos()).toHaveLength(3);
    await expect.poll(() => pinOn(first.id, cta), { timeout: 10_000 }).toBe(true);
    await expect.poll(() => pinOn(third3.id, third), { timeout: 10_000 }).toBe(true);
    const reworded = padded.replace('빵 예약하기', '지금 예약');
    fs.writeFileSync(file, reworded);
    const renamed = app(page).locator('section a', { hasText: '지금 예약' });
    await renamed.waitFor({ timeout: 15_000 });
    await expect.poll(() => pinOn(first.id, renamed), { timeout: 10_000 }).toBe(true);
    expect(await page.locator(`#memos [data-memo="${first.id}"] .gone`).count()).toBe(0);

    // The number on the page leads to its memo, and the memo leads back to the page.
    await page.click(`#mk .pin[data-pin="${third3.id}"]`);
    await page.waitForSelector(`#memos .memo.lit[data-memo="${third3.id}"]`);
    await page.evaluate(() => (document.getElementById('well')!.scrollTop = 0));
    await page.click(`#memos [data-show-memo="${third3.id}"]`);
    await expect.poll(() => page.evaluate(() => document.getElementById('well')!.scrollTop)).toBeGreaterThan(100);

    // A finished memo's number becomes a check.
    // The agent building that file is handed the memos before it may call the piece done, each with its element.
    expect(() => p.finishPiece(1, piece!.id, 'x')).toThrow('left on the <a> that reads "빵 예약하기", at lines 11 to 13 of src/bakery/Home.tsx when the memo was left');
    p.resolveTask(1, first.id, '버튼을 키웠습니다');
    await page.waitForSelector(`#mk .pin.done[data-pin="${first.id}"] svg`);

    // The element is taken out: its number goes, and the memo says its place is gone.
    fs.writeFileSync(file, reworded.replace(/\{BREADS\.map[\s\S]*?\)\)\}/, ''));
    await expect.poll(() => app(page).locator('li b').count(), { timeout: 15_000 }).toBe(0);
    await expect.poll(() => page.locator(`#mk .pin[data-pin="${third3.id}"]`).count(), { timeout: 10_000 }).toBe(0);
    await expect.poll(() => page.textContent(`#memos [data-memo="${third3.id}"] .mw`), { timeout: 10_000 }).toContain('위치 없음');
    // The others are where they were.
    const second = memos()[1]!;
    expect(await page.locator(`#memos [data-memo="${second.id}"] .gone`).count()).toBe(0);
    // One that is still in the page but not drawn (hidden at this width, say) has no number, and is not called gone.
    await page.waitForSelector(`#mk .pin[data-pin="${second.id}"]`);
    const gone = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, gone.replace('<h2 className="text-2xl', '<h2 className="hidden text-2xl'));
    await expect.poll(() => page.locator(`#mk .pin[data-pin="${second.id}"]`).count(), { timeout: 15_000 }).toBe(0);
    await new Promise((r) => setTimeout(r, 2200));
    expect(await page.locator(`#memos [data-memo="${second.id}"] .gone`).count()).toBe(0);
    fs.writeFileSync(file, gone);
    await page.waitForSelector(`#mk .pin[data-pin="${second.id}"]`, { timeout: 15_000 });

    // On another screen the home screen's numbers are not drawn, and nothing is called gone for that.
    await page.click('.tab.scr[data-path="/mine"]');
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내 예약');
    await expect.poll(() => page.locator('#mk .pin').count()).toBe(0);
    await new Promise((r) => setTimeout(r, 2200));
    expect(await page.locator('#memos .gone').count()).toBe(1);
    await page.click('.tab.scr[data-path="/"]');
    await expect.poll(() => page.locator('#mk .pin').count()).toBeGreaterThan(0);

    // "눌러 보기": the app is the app again.
    await page.click('[data-press="use"]');
    expect(await page.textContent('#nv-hint')).toBe('눌러 볼 수 있는 실제 앱입니다.');
    await app(page).locator('h1').hover();
    expect(await page.locator('#mk .hov').count()).toBe(0);
    await renamed.click();
    await page.waitForSelector('.tab.scr[data-path="/book"][aria-selected="true"]');
    expect(await page.locator('#mk .pop').count()).toBe(0);
    expect(memos()).toHaveLength(3);

    // Back in memo mode, a press where nothing of the app's own is drawn is a memo on the screen.
    await page.click('[data-press="memo"]');
    // The page has been told once its pointer is the one for pointing at things.
    await expect.poll(() => app(page).locator('head style').evaluateAll((all: HTMLElement[]) => all.some((el) => (el.textContent ?? '').includes('crosshair')))).toBe(true);
    await app(page).locator('body').evaluate((body: HTMLElement) => body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 6, clientY: 6, detail: 1 })));
    await page.waitForSelector('#mk .pop');
    expect(await page.textContent('#mk .pop-h b')).toBe('예약 화면');
    await page.fill('#mk .pop textarea', '여백을 넓게');
    await page.press('#mk .pop textarea', 'Enter');
    await expect.poll(() => memos().length).toBe(4);
    expect(memos()[3]).toMatchObject({ file: null, anchor: { label: '예약 화면', screen: '예약' } });
    expect(memos()[3]!.anchor!.source).toBeUndefined();
    // After the work is called done, the app is only the app.
    p.finish();
    await expect.poll(() => page.textContent('#nv-hint')).toBe('눌러 볼 수 있는 실제 앱입니다.');
    expect(problems).toEqual([]);
  }, 180_000);

  it('sends an agent to an error that stays, drops one that the next save took away, and keeps the record of it', async (ctx) => {
    // An error must stay a second and a half here (six seconds for real).
    const sc = await real(ctx, { agents: 3, checks: 1500 });
    const page = await open();
    await page.waitForSelector('.tab.scr[data-path="/mine"]', { timeout: 60_000 });
    await page.click('.tab.scr[data-path="/mine"]');
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내 예약');
    expect(await page.textContent('#checks')).toBe('');
    const checks = () => sc.project.snapshot().tasks.filter((t) => t.kind === 'check');
    const file = path.join(sc.dir, 'src/bakery/Mine.tsx');
    const original = fs.readFileSync(file, 'utf8');

    // 1. A file that does not build, saved right again at once: an agent's two edits. Nobody is sent.
    // The second save follows the first within 50 ms, where the dev server's watcher drops a change
    // and never tells of it: the runner has to see by itself that the file is another one now.
    fs.writeFileSync(file, original.replace('</h1>', '</h2>'));
    await expect.poll(() => sc.project.snapshot().problems?.map((x) => [x.source, x.file]), { timeout: 15_000, interval: 2 }).toEqual([['build', 'src/bakery/Mine.tsx']]);
    fs.writeFileSync(file, original);
    await expect.poll(() => sc.project.snapshot().problems, { timeout: 15_000 }).toEqual([]);
    await page.waitForTimeout(2000);
    expect(checks()).toEqual([]);
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내 예약');

    // 2. It stays broken: it becomes a check, shown under my memos, with the file and the line.
    fs.writeFileSync(file, original.replace('</h1>', '</h2>'));
    await page.waitForSelector('#checks .memo.ck', { timeout: 20_000 });
    expect(checks()).toHaveLength(1);
    expect(checks()[0]).toMatchObject({ status: 'waiting', file: 'src/bakery/Mine.tsx', check: { source: 'build' } });
    expect(checks()[0]!.check!.line).toBeGreaterThan(0);
    expect(await page.textContent('#checks .ckh')).toBe('점검앱이 알린 오류 · 고치는 중 1');
    expect(await page.textContent('#checks .memo.ck .mw')).toMatch(/^빌드 오류 · src\/bakery\/Mine\.tsx \d+줄$/);
    expect(await page.textContent('#checks .memo.ck .mt')).not.toMatch(/^Transform failed/);
    await expect.poll(() => page.locator('.feed .f.check, #feed [data-kind="check"]').count().then((n: number) => n >= 0)).toBe(true);
    await shot(page, 'check');
    // Saved right by hand before anyone took it: the check closes by itself.
    fs.writeFileSync(file, original);
    await expect.poll(() => checks()[0]!.status, { timeout: 15_000 }).toBe('done');
    expect(checks()[0]!.agent).toBeNull();
    await expect.poll(() => page.textContent('#checks .ckh')).toBe('점검앱이 알린 오류 · 모두 고침');
    expect(await page.textContent('#checks .memo.ck')).toContain('다음 저장에서 사라졌습니다');
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내 예약');

    // 3. The page throws while it draws, and stays that way: an agent gets it, with the file it was thrown in.
    fs.writeFileSync(file, original.replace('아직 예약이 없습니다.', '{draft.name}'));
    await expect.poll(() => checks().length, { timeout: 20_000 }).toBe(2);
    const thrown = checks()[1]!;
    expect(thrown).toMatchObject({ status: 'waiting', file: 'src/bakery/Mine.tsx', check: { source: 'runtime' }, anchor: { screen: '내 예약' } });
    expect(thrown.text).toContain('draft is not defined');
    await expect.poll(() => page.textContent('#broke')).toContain('점검이 이 오류를 에이전트에게 맡겼습니다');
    // A fourth agent is started for it. Memos that were waiting come first.
    sc.project.setSettings({ agents: 4 });
    sc.project.bindAgent('id-4', 4);
    sc.project.join(4);
    for (;;) {
      const work = sc.project.nextTask(4);
      if (work.kind !== 'task') throw new Error(`expected the check, got ${work.kind}`);
      if (work.task.id === thrown.id) break;
      sc.project.resolveTask(4, work.task.id, '고쳤습니다.');
    }
    await expect.poll(() => page.textContent(`#checks [data-check="${thrown.id}"]`)).toContain('고치는 중');
    expect(sc.project.hookPreEdit('id-4', file)).toEqual({});
    fs.writeFileSync(file, original);
    sc.project.hookPostEdit('id-4', file);
    sc.project.resolveTask(4, thrown.id, '없는 이름을 쓰던 줄을 되돌렸습니다.');
    await expect.poll(() => app(page).locator('h1').textContent(), { timeout: 15_000 }).toBe('내 예약');
    await expect.poll(() => page.textContent('#broke')).toBe('');
    expect(sc.project.snapshot().problems).toEqual([]);
    // It does not come back.
    await page.waitForTimeout(2500);
    expect(checks()).toHaveLength(2);

    // 4. The record tells all of it.
    await page.click('.tab[data-tab="record"]');
    await page.waitForSelector('.rec .rec-n');
    expect(await page.textContent('.rec .rec-q')).toContain('동네 빵집 예약 사이트');
    const figures = Object.fromEntries(await page.$$eval('.rec-n div', (list: Element[]) => list.map((d) => [d.querySelector('dt')!.textContent, d.querySelector('dd')!.textContent])));
    expect(figures).toMatchObject({ 에이전트: '4명', 점검: '2건' });
    expect(Number.parseInt(figures['만든 조각'])).toBeGreaterThan(0);
    const heads = await page.$$eval('.rec .sec h3', (list: Element[]) => list.map((h) => h.firstChild!.textContent));
    expect(heads).toEqual(['홈', '예약', '내 예약', '관리', '내 메모', '결정', '점검', '에이전트', '시간']);
    const rows = await page.$$eval('.rec .sec', (list: Element[]) => Object.fromEntries(list.map((x) => [x.querySelector('h3')!.firstChild!.textContent, [...x.querySelectorAll('li')].map((li) => li.textContent)])));
    expect(rows['점검']).toHaveLength(2);
    expect(rows['점검'][0]).toContain('다음 저장에서 사라짐');
    expect(rows['점검'][1]).toContain('draft is not defined');
    expect(rows['점검'][1]).toContain('없는 이름을 쓰던 줄을 되돌렸습니다.');
    expect(rows['점검'][1]).toMatch(/04|4/);
    expect(rows['에이전트']).toHaveLength(5);
    expect(rows['에이전트'][4]).toContain('작업자');
    expect(rows['결정'].length).toBeGreaterThanOrEqual(1);
    expect(await wide(page)).toBe(false);
    await shot(page, 'record');
    // It follows the work while it is open: a memo left now shows up in it.
    const before = rows['내 메모'].length;
    sc.project.addMemo('바닥글에 전화번호를 넣어 주세요');
    await expect.poll(() => page.locator('.rec .sec:has(h3:text("내 메모")) li').count(), { timeout: 10_000 }).toBe(before + 1);
    // The only complaints are the app's own, from the moments it could not build or draw.
    expect(problems.filter((line) => !/draft is not defined|error occurred in|error boundary|Failed to load resource|Internal Server Error|\[vite\]|Transform failed|Failed to fetch dynamically|Failed to reload/i.test(line))).toEqual([]);
  }, 180_000);

  it('shows a scroll story in a window: a drawn thing is a thing to press, and the pointer of one further along waits at the edge', async (ctx) => {
    const sc = await real(ctx, { agents: 3, until: 'plan', story: true });
    const p = sc.project;
    const abs = (file: string) => path.join(sc.dir, file);
    p.setStage('design');
    p.addPieces(
      'design',
      '홈',
      [
        { name: '헛간', file: 'src/tale/Shed.tsx', brief: 'x' },
        { name: '가로등', file: 'src/tale/Lamp.tsx', brief: 'x' },
        { name: '방앗간', file: 'src/tale/Mill.tsx', brief: 'x' },
      ],
      { shared: 'x' },
    );
    for (const n of [1, 2]) {
      p.bindAgent(`id-${n}`, n);
      p.join(n);
      expect(p.nextTask(n)).toMatchObject({ kind: 'piece' });
    }
    const base = p.snapshot().tasks.length;
    const memos = () => p.snapshot().tasks.slice(base);
    const page = await open();
    await page.waitForSelector('.tab.scr[data-path="/"][aria-selected="true"]', { timeout: 60_000 });
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('헛간을 나섭니다');

    // The plan says the app is a story, so it is shown as a window: the picture is fixed to it.
    await expect.poll(() => page.getAttribute('[data-tall="window"]', 'aria-pressed')).toBe('true');
    await expect.poll(() => page.evaluate(() => document.getElementById('page')!.classList.contains('window'))).toBe(true);
    const sheet = () =>
      page.evaluate(() => {
        const r = document.getElementById('page')!.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      });
    /** Where something drawn over the app is, in the sheet's own pixels. */
    const over = (selector: string): Promise<{ x: number; y: number; w: number; h: number } | null> =>
      page.evaluate((sel: string) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        if (!el || (el.matches('.cur, .sel, .reg') && !el.classList.contains('on'))) return null;
        const s = document.getElementById('page')!.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return { x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height };
      }, selector);
    /** Where a drawn thing is in the frame, in the sheet's pixels (the frame is scaled). */
    const inSheet = async (locator: any) => {
      const z = (await layout(page)).z;
      const top = await page.evaluate(() => Number(/translateY\(([\d.]+)px\)/.exec((document.querySelector('#page iframe') as HTMLElement).style.transform)?.[1] ?? 0));
      const r = await locator.evaluate((el: Element) => {
        const b = el.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height };
      });
      return { x: r.x * z, y: r.y * z + top, w: r.w * z, h: r.h * z };
    };
    const shed = app(page).locator('g[aria-label="헛간"]');
    const lamp = app(page).locator('g[aria-label="가로등"]');
    /** How far along the way the cart stands from a thing of the world, in the world's own units. */
    const cartFrom = (thing: string): Promise<number> =>
      app(page)
        .locator('.story-spot')
        .evaluateAll((spots: Element[], name: string) => {
          const read = (label: string) => {
            const spot = spots.find((s) => s.querySelector(`g[aria-label="${label}"]`)) as SVGGElement | undefined;
            const m = /translate\(([-\d.]+)px,\s*[-\d.]+px\)\s*scale\(([\d.]+)\)/.exec(spot?.style.transform ?? '');
            return m ? { x: Number(m[1]), k: Number(m[2]) } : null;
          };
          const cart = read('수레');
          const other = read(name);
          return cart && other ? (cart.x - other.x) / cart.k : NaN;
        }, thing);
    // What travels stands where its Follow says, from the point the camera looks at: the shed's, in the first chapter.
    await expect.poll(async () => Math.round(await cartFrom('헛간'))).toBe(-290);

    // Agent 1 builds the shed, which is in the picture: its pointer is on it.
    await page.waitForSelector('#ov .cur.a1.on');
    await page.waitForSelector('#ov .cur.a2.on');
    const width = (await sheet()).w;
    await expect
      .poll(async () => {
        const at = await over('#ov .cur.a1');
        const box = await inSheet(shed);
        return Boolean(at && at.x > box.x - 4 && at.x < box.x + box.w + 4 && at.y > box.y - 4 && at.y < box.y + box.h + 8);
      })
      .toBe(true);
    // Agent 2 builds the lamp at the end of the way, far off to the right: its pointer waits at that edge, with no box.
    expect((await inSheet(lamp)).x).toBeGreaterThan(width);
    await expect.poll(async () => Math.round(width - ((await over('#ov .cur.a2'))?.x ?? 0))).toBeLessThanOrEqual(16);
    expect(await page.locator('#ov .sel.a2.on, #ov .reg.a2.on').count()).toBe(0);
    expect(await page.locator('#away .aw').count()).toBe(0);
    expect(await wide(page)).toBe(false);
    await shot(page, 'story-window');

    // A drawing put together from several files is taken by its parts. The door is a group of the shed's file.
    const door = app(page).locator('g[aria-label="헛간 문"]');
    await door.locator('rect').hover();
    await page.waitForSelector('#mk .hov');
    expect(await page.textContent('#mk .hov-l')).toBe('그림 · 헛간 문');
    expect(await page.locator('#mk .hov.all').count()).toBe(0);
    const outline = (await over('#mk .hov'))!;
    const doorBox = await inSheet(door);
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(outline[k] - doorBox[k]), k).toBeLessThan(3);
    await door.locator('rect').click();
    await page.waitForSelector('#mk .pop textarea:focus');
    expect(await page.textContent('#mk .pop-h b')).toBe('그림 · 헛간 문');
    await page.fill('#mk .pop textarea', '문을 초록색으로 해 주세요');
    await page.press('#mk .pop textarea', 'Enter');
    await expect.poll(() => memos().length).toBe(1);
    await page.waitForSelector(`#mk .pin[data-pin="${memos()[0]!.id}"]`);
    expect(memos()[0]!.anchor).toMatchObject({ tag: 'g', text: '헛간 문' });
    expect(memos()[0]!.anchor!.source).toMatch(/^src\/tale\/Shed\.tsx:\d+:\d+$/);
    // It is the shed's memo: the agent that builds the shed gets it.
    expect(memos()[0]).toMatchObject({ file: 'src/tale/Shed.tsx', for: 'agent' });
    // A shape that stands by itself in the thing's file is the whole thing.
    await shed.locator('> path').hover();
    await expect.poll(() => page.textContent('#mk .hov-l')).toBe('그림 · 헛간');
    // What the kit draws for the screen (the ground) is the screen's, where it was put.
    await app(page).locator('.story-ground > rect').nth(1).hover({ position: { x: 300, y: 40 } });
    await expect.poll(() => page.textContent('#mk .hov-l')).toBe('그림');
    await shot(page, 'story-press');
    // The empty sky is the picture as a whole, and the picture is the kit's: a memo there is the Worker's.
    await app(page).locator('.story-sky').hover({ position: { x: 640, y: 120 } });
    await expect.poll(() => page.textContent('#mk .hov-l')).toContain('그림 · 수레가 헛간에서');
    // Something as large as the page is outlined and named, not tinted: the tint would colour the whole picture.
    expect(await page.locator('#mk .hov.all').count()).toBe(1);
    expect(await page.locator('#mk .hov.all').evaluate((el: Element) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    await app(page).locator('.story-sky').click({ position: { x: 640, y: 120 } });
    await page.waitForSelector('#mk .pop textarea:focus');
    await page.fill('#mk .pop textarea', '하늘을 조금 더 밝게 해 주세요');
    await page.press('#mk .pop textarea', 'Enter');
    await expect.poll(() => memos().length).toBe(2);
    expect(memos()[1]).toMatchObject({ file: 'src/story/Story.tsx', for: 'worker' });
    expect(memos()[1]!.anchor).toMatchObject({ tag: 'svg' });

    // Down the page the camera travels: the lamp comes into the picture, and its pointer goes to it.
    await page.evaluate(() => {
      const well = document.getElementById('well')!;
      well.scrollTop = well.scrollHeight;
    });
    await expect.poll(async () => (await inSheet(lamp)).x, { timeout: 10_000 }).toBeLessThan(width - 40);
    // The last view says where the cart stands in it, and there it is: nearer the lamp than its own `dx` would put it.
    await expect.poll(async () => Math.round(await cartFrom('가로등')), { timeout: 10_000 }).toBe(-180);
    await expect
      .poll(async () => {
        const at = await over('#ov .cur.a2');
        const box = await inSheet(lamp);
        return Boolean(at && at.x > box.x - 6 && at.x < box.x + box.w + 6);
      }, { timeout: 10_000 })
      .toBe(true);
    // And the shed is behind now, off to the left: agent 1's pointer waits at that edge,
    // and the number of the memo on its door is put away with it. The one on the sky stays.
    await expect.poll(async () => Math.round((await over('#ov .cur.a1'))?.x ?? 999)).toBeLessThanOrEqual(8);
    await expect.poll(() => page.locator(`#mk .pin[data-pin="${memos()[0]!.id}"]`).isHidden()).toBe(true);
    expect(await page.locator(`#mk .pin[data-pin="${memos()[1]!.id}"]`).isVisible()).toBe(true);
    await shot(page, 'story-end');

    // A save is drawn in where the thing stands: what is added fades in, in its place.
    await page.evaluate(() => {
      (window as any).drawings = [];
      addEventListener('message', (e) => e.data?.type === 'drawing' && (window as any).drawings.push({ ...e.data }));
    });
    const before = fs.readFileSync(abs('src/tale/Lamp.tsx'), 'utf8');
    p.hookPreEdit('id-2', abs('src/tale/Lamp.tsx'));
    fs.writeFileSync(abs('src/tale/Lamp.tsx'), before.replace('    </g>\n  );', '      <g aria-label="나방" data-new="1"><circle cx="60" cy="-360" r="8" fill="#161615" /><circle cx="78" cy="-384" r="6" fill="#161615" /></g>\n    </g>\n  );'));
    p.hookPostEdit('id-2', abs('src/tale/Lamp.tsx'));
    await expect.poll(() => app(page).locator('[data-new] circle').count(), { timeout: 10_000 }).toBe(2);
    const drawings = (): Promise<{ file: string; box: number[]; done: boolean }[]> => page.evaluate(() => (window as any).drawings);
    await expect.poll(async () => (await drawings()).at(-1)?.done ?? false, { timeout: 10_000 }).toBe(true);
    const z = (await layout(page)).z;
    const lampNow = await lamp.evaluate((el: Element) => {
      const b = el.getBoundingClientRect();
      return { x: b.left, w: b.width };
    });
    // Each was drawn near the lamp, not at the corner of the picture where an animated transform would have thrown it.
    for (const d of await drawings()) {
      expect(d.file).toBe('src/tale/Lamp.tsx');
      expect(d.box[0]!).toBeGreaterThan(lampNow.x - 20);
      expect(d.box[0]!).toBeLessThan(lampNow.x + lampNow.w + 120);
    }
    expect(z).toBeGreaterThan(0);
    await expect.poll(() => app(page).locator('[data-mx-wait], [data-mx-in]').count()).toBe(0);
    expect(problems).toEqual([]);

    // A thing that throws while it is drawn (an agent part-way through its file) is left out of the
    // picture, and the rest stays: the page does not go blank, and the error is told with its file.
    const mill = fs.readFileSync(abs('src/tale/Mill.tsx'), 'utf8');
    fs.writeFileSync(abs('src/tale/Mill.tsx'), mill.replace('  return (', '  const lean = NOT_WRITTEN_YET * 2;\n  return ('));
    await expect.poll(() => app(page).locator('g[aria-label="방앗간"]').count(), { timeout: 10_000 }).toBe(0);
    expect(await app(page).locator('g[aria-label="가로등"]').count()).toBe(1);
    expect(await app(page).locator('g[aria-label="헛간"]').count()).toBe(1);
    await expect.poll(() => (sc.project.snapshot().problems ?? []).map((x) => x.file), { timeout: 10_000 }).toContain('src/tale/Mill.tsx');
    expect(await page.locator('#broke .why').count()).toBe(0);
    // Mended, it is drawn again where it stood.
    fs.writeFileSync(abs('src/tale/Mill.tsx'), mill);
    await expect.poll(() => app(page).locator('g[aria-label="방앗간"]').count(), { timeout: 10_000 }).toBe(1);
    expect(await app(page).locator('g[aria-label="가로등"]').count()).toBe(1);
    // Nothing else was said than that one error.
    expect(problems.filter((said) => !said.includes('NOT_WRITTEN_YET'))).toEqual([]);
  }, 180_000);

  it('says so when part of the page follows the window height, and does not grow without end', async (ctx) => {
    const sc = await real(ctx);
    const file = path.join(sc.dir, 'src/bakery/Mine.tsx');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('<section className="', '<section className="h-screen '));
    const page = await open();
    await page.waitForSelector('.tab.scr[data-path="/mine"]', { timeout: 60_000 });
    await page.click('.tab.scr[data-path="/mine"]');
    await expect.poll(() => app(page).locator('h1').textContent()).toBe('내 예약');
    await page.waitForSelector('.nv-hint.warn');
    expect(await page.textContent('.nv-hint')).toContain('창 높이에 맞춘 부분');
    const a = (await layout(page)).h;
    await page.waitForTimeout(1500);
    expect((await layout(page)).h).toBe(a);
    expect(a).toBeLessThan(1200);
    expect(problems).toEqual([]);
  }, 120_000);

  it('shows it when the dev server ends, and brings the app back when asked', async (ctx) => {
    const sc = await real(ctx);
    const page = await open();
    await page.waitForSelector('.tab.scr[data-path="/admin"]', { timeout: 60_000 });
    await page.waitForSelector('#page iframe');
    // The dev server is taken away from under the page.
    const child = (sc.preview as unknown as { child: { kill(): void } }).child;
    child.kill();
    await page.waitForSelector('#pstate h1.bad');
    expect(await page.textContent('#pstate h1')).toBe('앱이 꺼졌습니다');
    expect(await page.locator('#page iframe').count()).toBe(0);
    await shot(page, 'app-crash');
    await page.click('#retry');
    await page.waitForSelector('#page iframe', { timeout: 30_000 });
    await expect.poll(() => app(page).locator('h1').first().textContent(), { timeout: 15_000 }).toBeTruthy();
    await page.waitForSelector('#sheet:not([hidden])');
    // The browser's own word that the connection was refused is the one complaint there may be.
    expect(problems.filter((p) => !/ERR_CONNECTION|WebSocket|Failed to load resource/i.test(p))).toEqual([]);
  }, 120_000);

  it('fits a narrow window, and waits for a first screen when the app has none yet', async (ctx) => {
    if (!warm) ctx.skip('the template is not installed');
    s = await scene({ app: 'real', modules: warm });
    // As it is right after the template is put down: no screens in the list.
    fs.copyFileSync(path.join(templateDir, 'src/screens.tsx'), path.join(s.dir, 'src/screens.tsx'));
    const page = await open(1000, 800);
    await page.click('.tab[data-tab="app"]');
    await page.waitForFunction(() => document.querySelector('#pstate h1')?.textContent === '앱이 떴습니다. 아직 화면이 없습니다', null, { timeout: 60_000 });
    expect(await page.locator('.tab.scr').allTextContents()).toEqual(['미리보기']);
    await shot(page, 'app-no-screens');

    fs.cpSync(path.join(import.meta.dirname, 'fixtures/bakery/screens.tsx'), path.join(s.dir, 'src/screens.tsx'));
    await page.waitForSelector('.tab.scr[data-path="/book"]', { timeout: 15_000 });
    await page.waitForSelector('#sheet:not([hidden])');
    await expect.poll(async () => (await layout(page)).h).toBeGreaterThan(1000);
    expect(await wide(page)).toBe(false);
    await shot(page, 'app-1000');
    await page.setViewportSize({ width: 760, height: 900 });
    await expect.poll(async () => (await layout(page)).boxW).toBeLessThan(600);
    expect(await wide(page)).toBe(false);
    await shot(page, 'app-760');
    expect(problems).toEqual([]);
  }, 120_000);
  it("shows the app's server: its API, every request the app sends, a failing one with its file and line, and a memo on it", async (ctx) => {
    const sc = await real(ctx, { agents: 3, checks: 1500, backend: true });
    const page = await open();
    page.on('dialog', (d: any) => d.accept());
    await page.waitForSelector('.tab.scr[data-path="/book"]', { timeout: 60_000 });
    // The plan says what the app keeps and its API.
    await page.click('.tab[data-tab="plan"]');
    const heads = await page.$$eval('.doc .sec h3', (list: Element[]) => list.map((h) => h.firstChild!.textContent));
    expect(heads).toEqual(expect.arrayContaining(['저장하는 것', 'API']));
    expect(await page.textContent('.rows.api')).toContain('POST /api/bookings · 예약하기');

    // The app uses its server: the booking screen asks for the breads, and booking sends one.
    await page.click('.tab.scr[data-path="/book"]');
    await page.click('[data-press="use"]');
    await expect.poll(() => app(page).locator('li b').first().textContent(), { timeout: 20_000 }).toBe('소금빵');
    await app(page).locator('input[aria-label="이름"]').fill('박하늘');
    await app(page).locator('input[aria-label="전화번호"]').fill('010-2222-3333');
    await app(page).locator('button', { hasText: '받기로 예약' }).click();
    await expect.poll(() => app(page).locator('h1').textContent(), { timeout: 15_000 }).toBe('내 예약');
    await expect.poll(() => app(page).locator('li').count()).toBe(2);

    await page.click('.tab[data-tab="api"]');
    await page.waitForSelector('.apis');
    expect(await page.textContent('.api-st b')).toBe('서버 켜짐');
    const rows = () => page.$$eval('.aq-r', (list: Element[]) => list.map((r) => `${r.querySelector('.vb')!.textContent} ${r.querySelector('.pa')!.textContent} ${r.querySelector('.cd')!.textContent}`));
    // Newest first. In development React runs each screen's first load twice, so each GET is there twice.
    await expect.poll(rows).toEqual(['GET /api/bookings 200', 'GET /api/bookings 200', 'POST /api/bookings 201', 'GET /api/breads 200', 'GET /api/breads 200']);
    const routes = await page.$$eval('.ar:not(.ar-top)', (list: Element[]) => list.map((r) => [r.querySelector('.vb')!.textContent, r.querySelector('.pa')!.textContent, r.querySelector('.lc')!.textContent!.trim()]));
    expect(routes.map((r: (string | null)[]) => `${r[0]} ${r[1]}`)).toEqual(['GET /api/breads', 'GET /api/bookings', 'POST /api/bookings', 'DELETE /api/bookings/:id']);
    expect(routes[2]![2]).toMatch(/^201 \d+ms$/);
    expect(routes[3]![2]).toBe('요청 없음');
    // What was sent and answered, on asking.
    await page.click('.aq-r >> nth=2');
    await page.waitForSelector('.aq-b');
    expect(await page.textContent('.aq-b')).toContain('"name":"박하늘"');
    expect(await page.textContent('.aq-b')).toContain('"id":2');
    await page.click('.aq-r >> nth=2');
    expect(await page.$('.aq-b')).toBeNull();

    // A route breaks: the request says so, with the file and the line, and the tab says how many.
    const file = path.join(sc.dir, 'backend/routes/breads.ts');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('FROM breads', 'FROM bread'));
    await expect.poll(() => sc.preview!.snapshot().api?.status, { timeout: 15_000 }).toBe('starting');
    await expect.poll(() => sc.preview!.snapshot().api?.status, { timeout: 15_000 }).toBe('up');
    await fetch(`${sc.preview!.snapshot().origin}/api/breads`);
    await page.waitForSelector('.aq.fail');
    expect(await page.textContent('.tab[data-tab="api"]')).toBe('API오류 1');
    expect(await page.textContent('.aq.fail .er')).toBe('breads.ts:7');
    await page.click('.aq.fail .aq-r');
    await page.waitForSelector('.aq-e');
    expect(await page.textContent('.aq-e')).toBe('서버 오류 no such table: bread backend/routes/breads.ts:7');
    await shot(page, 'api');

    // A memo on it reaches the route file's piece, with the request.
    await page.click('[data-req-memo]');
    expect(await page.textContent('#target')).toContain('GET /api/breads · 500에 남깁니다');
    await page.fill('#whole', '빵 목록이 안 나와요');
    await page.press('#whole', 'Enter');
    await expect.poll(() => sc.project.snapshot().tasks.find((t) => t.text === '빵 목록이 안 나와요')?.anchor?.request?.status).toBe(500);
    const memo = sc.project.snapshot().tasks.find((t) => t.text === '빵 목록이 안 나와요')!;
    expect(memo).toMatchObject({ kind: 'memo', for: 'agent', anchor: { request: { method: 'GET', path: '/api/breads', error: 'no such table: bread' } } });
    expect(memo.file).toBe('backend/routes/breads.ts');

    // It stays: an agent is sent, and the check says it is the server's.
    await page.waitForSelector('#checks .memo.ck', { timeout: 20_000 });
    expect(await page.textContent('#checks .memo.ck .mw')).toBe('서버 오류 · backend/routes/breads.ts 7줄');

    // Fixed: the server starts again and the error is forgotten. Emptying the data brings the samples back.
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('FROM bread ', 'FROM breads '));
    await expect.poll(() => sc.project.snapshot().problems, { timeout: 15_000 }).toEqual([]);
    await expect.poll(() => page.textContent('.api-st b'), { timeout: 15_000 }).toBe('서버 켜짐');
    await page.click('#api-reset');
    await expect.poll(async () => ((await (await fetch(`${sc.preview!.snapshot().origin}/api/bookings`)).json()) as unknown[]).length, { timeout: 15_000 }).toBe(1);
    expect(await wide(page)).toBe(false);
    expect(problems).toEqual([]);
  }, 120_000);
});
