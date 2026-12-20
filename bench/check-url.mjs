#!/usr/bin/env node
/**
 * Run one task's checklist on an app that is already running, without any Claude Code session.
 * Free, and the first thing to do before spending a session on the benchmark.
 *
 *   node bench/check-url.mjs --task bakery --url http://127.0.0.1:5173
 */
import { parseArgs } from 'node:util';
import { judge, loadPlaywright } from './lib/judge.mjs';
import { getTask } from './tasks/index.mjs';

const { values } = parseArgs({ options: { task: { type: 'string' }, url: { type: 'string' } } });
const task = getTask(values.task ?? '');
const playwright = loadPlaywright();
if (!playwright) throw new Error('Playwright is not installed. See bench/README.md.');
const browser = await playwright.chromium.launch();
try {
  const results = await judge(browser, (values.url ?? '').replace(/\/$/, ''), task);
  for (const item of task.items) {
    const r = results[item.id];
    console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${item.kind.padEnd(6)} ${item.id.padEnd(14)} ${r.note}`);
  }
} finally {
  await browser.close();
}
