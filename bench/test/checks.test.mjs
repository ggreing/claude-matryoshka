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
  before(async () => {
    server = http.createServer((req, res) => {
      const name = req.url.split('/')[1];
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
