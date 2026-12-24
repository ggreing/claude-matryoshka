/**
 * The checks themselves, in a real browser, on hand-written apps: every item must hold on the
 * "good" app of its task and fail on the "bad" one. Skipped where Playwright or its browser
 * is missing (`npx playwright install chromium`).
 *
 *   node --test bench/test/*.test.mjs
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import { judge, loadPlaywright } from '../lib/judge.mjs';
import { TASKS } from '../tasks/index.mjs';
import { pages as first } from './fixtures.mjs';
import { more } from './fixtures2.mjs';

const pages = { ...first, ...more };

const playwright = loadPlaywright();
let browser = null;
try {
  browser = playwright ? await playwright.chromium.launch() : null;
} catch {
  browser = null;
}

describe('the checks on hand-written apps', { skip: browser ? false : 'Playwright with Chromium is not installed' }, () => {
  let server;
  let base;
  let late = null;
  before(async () => {
    server = http.createServer((req, res) => {
      let name = req.url.split('/')[1];
      // "-late": nothing on the page for the first five seconds, as while an agent saves a file.
      if (name.endsWith('-late')) {
        late ??= Date.now();
        name = Date.now() - late < 5000 ? 'blank' : name.slice(0, -5);
      }
      if (name === 'blank') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<!doctype html><html><body><div id="root"><div></div></div></body></html>');
      if (!pages[name]) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(pages[name]);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    await browser?.close();
    server?.close();
  });

  test('a page that is blank for a moment is looked at again, not judged as it is', async () => {
    const task = TASKS.todo;
    const results = await judge(browser, `${base}/todo-good-late`, task, { only: ['count'] });
    assert.equal(results.count.pass, true, results.count.note);
    // A page that stays blank fails, after the same few looks.
    const never = await judge(browser, `${base}/blank`, task, { only: ['count'] });
    assert.equal(never.count.pass, false);
  });

  test('the colour that shows around a short page is the colour of the page', async () => {
    // The body ends after the list, and its cream is painted over the whole window.
    const results = await judge(browser, `${base}/todo-cream`, TASKS.todo, { only: ['minimal-mood'] });
    assert.equal(results['minimal-mood'].pass, false, results['minimal-mood'].note);
    assert.match(results['minimal-mood'].note, /background #f7f4ee/);
  });

  for (const task of Object.values(TASKS)) {
    for (const kind of ['good', 'good2', 'good3', 'good4', 'good5', 'bad'].filter((k) => pages[`${task.id}-${k}`])) {
      test(`${task.id}: every item ${kind === 'bad' ? 'fails' : 'holds'} on the ${kind} app`, async () => {
        const results = await judge(browser, `${base}/${task.id}-${kind}`, task);
        const wrong = task.items.filter((i) => results[i.id].pass !== (kind !== 'bad')).map((i) => `${i.id}: ${results[i.id].note}`);
        assert.deepEqual(wrong, []);
      });
    }
  }
});
