import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { browserCapture, captureArgs, captureBrowser } from '../src/capture.js';
import { startHttp, type HttpHandle } from '../src/http.js';
import { Project, referenceView } from '../src/store.js';

/** Pictures of the sites a memo gives as references: taken before anyone takes the memo. */
let dir: string;
let project: Project;
let server: HttpHandle;
let taken: { url: string; file: string }[];
let release: (() => void) | null;

beforeEach(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-capture-')));
  project = new Project(dir);
  project.init('빵집 사이트');
  project.setSettings({ agents: 1 });
  project.setStage('design');
  project.addPieces('design', '홈', [{ name: '머리글', file: 'src/Header.tsx', brief: '' }]);
  project.join(1);
  project.nextTask(1);
  project.finishPiece(1, project.snapshot().pieces[0]!.id, '머리글');
  // Polishing passes too, so the agent has nothing left but memos.
  for (let i = 0; i < 5 && project.nextTask(1).kind === 'polish'; i++) project.finishPiece(1, project.snapshot().pieces[0]!.id, '다듬음');
  taken = [];
  release = null;
  // A capture that waits until the test lets it go, and fails for addresses with "broken" in them.
  const capture = (url: string, file: string) =>
    new Promise<boolean>((resolve) => {
      taken.push({ url, file });
      release = () => {
        if (url.includes('broken')) return resolve(false);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, 'png');
        resolve(true);
      };
    });
  server = await startHttp(project, { uiDir: path.resolve(import.meta.dirname, '../ui'), capture });
});
afterEach(async () => {
  await server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const memo = async (text: string) => {
  const res = await fetch(`http://127.0.0.1:${server.port}/api/memos`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-mx-token': server.token },
    body: JSON.stringify({ text }),
  });
  return ((await res.json()) as { id: string }).id;
};
const task = (id: string) => project.snapshot().tasks.find((t) => t.id === id)!;

describe('reference sites', () => {
  it('holds the memo while its site is pictured, then gives the picture with it', async () => {
    const id = await memo('https://nodejs.org/en 처럼 머리글을 초록색으로');
    expect(taken).toEqual([{ url: 'https://nodejs.org/en', file: path.join(dir, '.matryoshka', 'refs', `${id}-1.png`) }]);
    expect(task(id).capturing).toBe(true);
    // Nobody takes it yet, and the Worker is not asked to start anyone for it.
    expect(project.nextTask(1)).toMatchObject({ kind: 'none' });
    release!();
    await project.waitFor(() => task(id).capturing === false, 2000);
    expect(task(id).refs).toEqual([{ url: 'https://nodejs.org/en', shot: path.join(dir, '.matryoshka', 'refs', `${id}-1.png`) }]);
    const work = project.nextTask(1);
    expect(work).toMatchObject({ kind: 'task', task: { id } });
    expect(referenceView(task(id))).toMatchObject({ addresses: ['https://nodejs.org/en'], screenshots: [task(id).refs![0]!.shot], do_this_first: expect.stringMatching(/Read tool/) });
  });

  it('still lets the memo go when no picture could be taken, and says so', async () => {
    const id = await memo('참고: https://broken.example/');
    release!();
    await project.waitFor(() => task(id).capturing === false, 2000);
    expect(task(id).refs).toEqual([{ url: 'https://broken.example/', shot: null }]);
    expect(referenceView(task(id))).toMatchObject({ screenshots: [], do_this_first: expect.stringMatching(/No picture of the site could be taken.*WebFetch/) });
  });

  it('takes no picture for a memo without an address, and forgets an unfinished one on restart', async () => {
    const plain = await memo('글자를 키워 주세요');
    expect(taken).toEqual([]);
    expect(task(plain).capturing).toBeUndefined();
    const id = await memo('https://a.example/ 참고');
    expect(task(id).capturing).toBe(true);
    const again = new Project(dir);
    expect(again.snapshot().tasks.find((t) => t.id === id)!.capturing).toBe(false);
  });
});

describe('the capture itself', () => {
  it('runs the browser headless with a fresh profile, and only for web addresses', async () => {
    const args = captureArgs('https://a.example/', '/tmp/x.png', '/tmp/p', false);
    expect(args).toEqual(expect.arrayContaining(['--headless=new', '--user-data-dir=/tmp/p', '--screenshot=/tmp/x.png']));
    expect(args.at(-1)).toBe('https://a.example/');
    expect(captureArgs('https://a.example/', '/tmp/x.png', '/tmp/p', true)[0]).toBe('--no-sandbox');
    expect(captureBrowser({ MATRYOSHKA_CAPTURE: 'off', MATRYOSHKA_CAPTURE_BROWSER: '/x' })).toBeNull();
    expect(captureBrowser({ MATRYOSHKA_CAPTURE_BROWSER: '/x/chrome' })).toBe('/x/chrome');
    expect(await browserCapture('/no/such/browser')('file:///etc/passwd', path.join(dir, 'x.png'))).toBe(false);
    expect(await browserCapture('/no/such/browser')('https://a.example/', path.join(dir, 'x.png'))).toBe(false);
  });

  const chrome = captureBrowser();
  it.skipIf(!chrome)('takes a picture of a page with the Chrome on this computer', async () => {
    const page = http.createServer((_req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<body style="background:#264d2a"><h1 style="color:white">Hello</h1></body>'));
    await new Promise<void>((r) => page.listen(0, '127.0.0.1', r));
    const file = path.join(dir, 'refs', 'shot.png');
    const ok = await browserCapture(chrome!)(`http://127.0.0.1:${(page.address() as { port: number }).port}/`, file);
    page.close();
    expect(ok).toBe(true);
    expect(fs.readFileSync(file).subarray(1, 4).toString()).toBe('PNG');
  }, 40_000);
});
