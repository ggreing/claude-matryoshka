import { createRequire } from 'node:module';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { installHelpers } from './inpage.mjs';

/**
 * The judge: opens the app being built in a real browser and runs a task's checklist on it.
 * Every item gets a fresh browser context, so what one check typed (local storage, a filled
 * form) cannot help or hurt the next.
 */

/** Playwright from this repository if it is installed here, otherwise the global one. */
export function loadPlaywright() {
  const tries = [import.meta.url];
  try {
    tries.push(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'noop.js'));
  } catch {
    /* no npm: only the local one */
  }
  for (const from of tries) {
    try {
      return createRequire(from)('playwright');
    } catch {
      /* next */
    }
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * One app, opened fresh: the page, the screens the router announced, and small helpers the
 * checks use. `origin` is where the dev server serves the app (http://127.0.0.1:5173).
 */
export async function openApp(browser, origin, { width = 1280, height = 900 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, locale: 'ko-KR' });
  await context.addInitScript(installHelpers);
  const page = await context.newPage();
  const dialogs = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.accept().catch(() => {});
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message ?? e)));
  await page.goto(`${origin}/`, { waitUntil: 'load', timeout: 30_000 });
  await page.waitForFunction(() => (document.getElementById('root')?.children.length ?? 0) > 0, null, { timeout: 15_000 }).catch(() => {});
  await sleep(600);

  let screens = await page.evaluate(() => window.__mxScreens ?? null);
  if (!screens?.length) {
    // An app that does not use the template's router: follow its in-page links instead.
    const links = await page.evaluate(() => [...document.querySelectorAll('a[href^="#/"], a[href="#"]')].map((a) => ({ name: a.innerText.trim().slice(0, 30), path: a.getAttribute('href').slice(1) || '/' })));
    const seen = new Map([['/', { name: 'first', path: '/' }]]);
    for (const l of links) if (!seen.has(l.path)) seen.set(l.path, l);
    screens = [...seen.values()];
  }

  const app = {
    origin,
    page,
    context,
    screens,
    dialogs,
    errors,
    async go(screenPath) {
      await page.evaluate((p) => {
        window.location.hash = p;
      }, screenPath);
      await sleep(500);
    },
    call(name, ...args) {
      return page.evaluate(([n, a]) => window.__bench[n](...a), [name, args]);
    },
    text() {
      return page.evaluate(() => document.body.innerText);
    },
    /**
     * The screen that matches, and leaves the page on it. A screen named for it comes before one
     * that only mentions it: the home screen of a booking site says "book" too.
     */
    async screenWith(re) {
      const named = screens.find((s) => re.test(s.name) || re.test(s.path));
      if (named) {
        await app.go(named.path);
        return named;
      }
      for (const s of screens) {
        await app.go(s.path);
        if (re.test(await app.text())) return s;
      }
      return null;
    },
    /** The words of every screen, one after another. */
    async allText() {
      const parts = [];
      for (const s of screens) {
        await app.go(s.path);
        parts.push(await app.text());
      }
      return parts.join('\n');
    },
    async reload() {
      await page.reload({ waitUntil: 'load' });
      await sleep(600);
    },
    close: () => context.close(),
  };
  return app;
}

const tomorrow = () => {
  const d = new Date(Date.now() + 36 * 3600_000);
  return d.toISOString().slice(0, 10);
};

/** What a person would type into a field, from what the field says it wants. */
export function valueFor({ type, hint }) {
  if (type === 'date') return tomorrow();
  if (type === 'time') return '11:00';
  if (type === 'datetime-local') return `${tomorrow()}T11:00`;
  if (type === 'number' || type === 'range') return '2';
  if (type === 'tel' || /전화|연락처|휴대|핸드폰|phone|tel/i.test(hint)) return '010-1234-5678';
  if (type === 'email' || /메일|email/i.test(hint)) return 'test@example.com';
  if (/이름|성함|name/i.test(hint)) return '홍길동';
  return '좋아요. 다음에도 올게요';
}

/**
 * Fill every visible, empty field of the page the way a patient person would. `skipRadios`
 * leaves radio buttons alone: all of them (true), or the groups whose name or labels match.
 */
export async function fillFields(page, { skipRadios = false } = {}) {
  const fields = page.locator('input:visible, textarea:visible, select:visible');
  const count = await fields.count();
  const radioGroups = new Set();
  for (let i = 0; i < count; i++) {
    const f = fields.nth(i);
    try {
      if (!(await f.isEnabled())) continue;
      const tag = await f.evaluate((el) => el.tagName.toLowerCase());
      const type = ((await f.getAttribute('type')) ?? '').toLowerCase();
      if (tag === 'select') {
        const v = await f.inputValue();
        if (!v) {
          const options = await f.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
          if (options[0]) await f.selectOption(options[0]);
        }
        continue;
      }
      if (type === 'radio') {
        if (skipRadios === true) continue;
        const name = (await f.getAttribute('name')) ?? `#${i}`;
        if (radioGroups.has(name)) continue;
        radioGroups.add(name);
        if (skipRadios instanceof RegExp) {
          const about = await f.evaluate((el) => {
            const group = el.name ? [...document.querySelectorAll('input[type=radio]')].filter((r) => r.name === el.name) : [el];
            return `${el.name} ${group.map((r) => `${r.closest('label')?.innerText ?? ''} ${r.getAttribute('aria-label') ?? ''}`).join(' ')}`;
          });
          if (skipRadios.test(about)) continue;
        }
        const checked = await page.locator(`input[type=radio][name="${name}"]:checked`).count().catch(() => 0);
        if (!checked) await f.check({ force: true });
        continue;
      }
      if (type === 'checkbox') {
        const hint = await f.evaluate((el) => `${el.closest('label')?.innerText ?? ''} ${el.getAttribute('aria-label') ?? ''}`);
        if ((await f.getAttribute('required')) !== null || /동의|확인했/.test(hint)) await f.check({ force: true });
        continue;
      }
      if (['submit', 'button', 'hidden', 'file', 'color'].includes(type)) continue;
      const current = await f.inputValue();
      if (current && !(type === 'number' && Number(current) === 0)) continue;
      const hint = await f.evaluate((el) => {
        const label = (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.innerText) || el.closest('label')?.innerText || '';
        return `${label} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('name') ?? ''} ${el.getAttribute('aria-label') ?? ''}`;
      });
      await f.fill(valueFor({ type, hint }));
    } catch {
      /* a field that would not take it: leave it */
    }
  }
}

/**
 * Choose one in every group of choices where nothing is chosen yet: buttons that say whether
 * they are pressed (aria-pressed, aria-checked, role=radio) and sit side by side, such as the
 * pick-up times of a booking form. A person filling the form would pick one of each. Groups
 * whose words match `skip` are left alone. Returns how many groups it chose in.
 */
export async function chooseInGroups(app, { skip, max = 8 } = {}) {
  let chosen = 0;
  for (let i = 0; i < max; i++) {
    const found = await app.page.evaluate(
      ([skipSource, skipFlags]) => {
        const skipRe = skipSource ? new RegExp(skipSource, skipFlags) : null;
        // A card around a hidden radio button is a choice too: what it holds says whether it is chosen.
        const inside = (el) => (el.tagName === 'LABEL' ? el.querySelector('input[type=radio]') : null);
        const on = (el) => Boolean(inside(el)?.checked) || el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true';
        const seen = (el) => {
          const r = el.getBoundingClientRect();
          const st = getComputedStyle(el);
          return r.width > 2 && r.height > 2 && st.visibility !== 'hidden' && Number(st.opacity) > 0.05;
        };
        const off = (el) => (inside(el) ?? el).disabled || el.getAttribute('aria-disabled') === 'true';
        const toggles = [...document.querySelectorAll('button[aria-pressed], [role=button][aria-pressed], [role=radio], button[aria-checked], label')].filter((el) => seen(el) && (el.tagName !== 'LABEL' || (inside(el) && !seen(inside(el)))));
        const groups = new Map();
        for (const el of toggles) {
          const key = (inside(el)?.name && `radio:${inside(el).name}`) || (el.closest('[role=radiogroup], [role=group], fieldset') ?? el.parentElement);
          groups.set(key, [...(groups.get(key) ?? []), el]);
        }
        for (const [, members] of groups) {
          if (members.length < 2 || members.some(on) || members.some((el) => el.dataset.benchTried)) continue;
          const words = members.map((el) => `${el.innerText} ${el.getAttribute('aria-label') ?? ''}`).join(' ');
          if (skipRe?.test(words)) continue;
          const pick = members.find((el) => !off(el));
          if (!pick) continue;
          for (const el of members) el.dataset.benchTried = '1';
          pick.dataset.benchPick = '1';
          return true;
        }
        return false;
      },
      [skip?.source ?? '', skip?.flags ?? ''],
    );
    if (!found) break;
    const pick = app.page.locator('[data-bench-pick="1"]').first();
    await pick.click({ timeout: 3000 }).catch(() => {});
    await pick.evaluate((el) => delete el.dataset.benchPick).catch(() => {});
    chosen++;
    await sleep(250);
  }
  return chosen;
}

/** Press one short button (not a link) whose words match: a choice such as a day or a time. */
export async function pressChoice(app, re) {
  const all = app.page.locator('button:visible, [role=button]:visible, [role=radio]:visible, label:has(input[type=radio]):visible');
  const n = await all.count();
  for (let i = 0; i < n; i++) {
    const b = all.nth(i);
    // A calendar's button may say only "23" and tell the rest in its label ("December 23 (Wed)").
    const [words, label, off] = await b
      .evaluate((el) => [(el.innerText || el.getAttribute('aria-label') || '').trim(), (el.getAttribute('aria-label') || '').trim(), el.tagName === 'LABEL' && Boolean(el.querySelector('input')?.disabled)])
      .catch(() => ['', '', true]);
    const says = (words.length <= 16 && re.test(words)) || (label.length <= 30 && re.test(label));
    if (says && !off && (await b.isEnabled().catch(() => false))) {
      await b.click({ timeout: 3000 }).catch(() => {});
      await sleep(300);
      return true;
    }
  }
  return false;
}

/**
 * Visible buttons (and submit inputs) whose words or label match, last on the page first.
 * With `buttonsFirst`, links come after real buttons: what sends a form is a button, and a
 * link with the same words ("book" in the header) only goes somewhere.
 */
async function buttonsMatching(page, re, { disabled = false, buttonsFirst = false, links: withLinks = true } = {}) {
  const all = page.locator('button:visible, input[type=submit]:visible, [role=button]:visible, a:visible');
  const n = await all.count();
  const hits = [];
  const links = [];
  for (let i = 0; i < n; i++) {
    const b = all.nth(i);
    const [words, isLink] = await b.evaluate((el) => [`${el.innerText || el.value || ''} ${el.getAttribute('aria-label') || ''}`.trim(), el.tagName === 'A' && el.getAttribute('role') !== 'button']).catch(() => ['', false]);
    if (isLink && !withLinks) continue;
    if (re.test(words) && (await b.isEnabled().catch(() => false)) !== disabled) (buttonsFirst && isLink ? links : hits).push(b);
  }
  return [...hits.reverse(), ...links.reverse()];
}

/** Whether a button that matches is there but cannot be pressed. */
export async function disabledButton(app, re) {
  return (await buttonsMatching(app.page, re, { disabled: true })).length > 0;
}

/** Press the first enabled button that matches. Returns whether one was pressed. */
export async function press(app, re) {
  const [b] = await buttonsMatching(app.page, re);
  if (!b) return false;
  await b.click({ timeout: 3000 }).catch(() => {});
  await sleep(500);
  return true;
}

/**
 * Press what a person would press for a word: the first button, tab or choice card of the page
 * that says it; failing that a link; failing that the entry of a list (`select`). Only short
 * words count (a card that tells a whole story is not a button for one word), and `not` leaves
 * out what says something else too ("calculate again"). Returns the words pressed, or null.
 */
export async function pressNamed(app, re, { not, links = true, max = 24 } = {}) {
  const says = (s) => Boolean(s) && s.length <= max && re.test(s) && !(not && not.test(s));
  const all = app.page.locator('button:visible, [role=button]:visible, [role=tab]:visible, [role=radio]:visible, label:has(input[type=radio]):visible, label:has(input[type=checkbox]):visible, a:visible');
  const n = await all.count();
  const later = [];
  for (let i = 0; i < n; i++) {
    const b = all.nth(i);
    const [words, label, isLink, off] = await b
      .evaluate((el) => [
        (el.innerText || el.value || '').trim(),
        (el.getAttribute('aria-label') || el.getAttribute('title') || '').trim(),
        el.tagName === 'A' && !['button', 'tab'].includes(el.getAttribute('role') ?? ''),
        (el.tagName === 'LABEL' && Boolean(el.querySelector('input')?.disabled)) || el.getAttribute('aria-disabled') === 'true',
      ])
      .catch(() => ['', '', false, true]);
    if (!(says(words) || says(label)) || off || !(await b.isEnabled().catch(() => false))) continue;
    if (isLink) {
      later.push([b, words || label]);
      continue;
    }
    await b.click({ timeout: 3000 }).catch(() => {});
    await sleep(400);
    return words || label;
  }
  if (links && later.length) {
    const [b, words] = later[0];
    await b.click({ timeout: 3000 }).catch(() => {});
    await sleep(500);
    return words;
  }
  const lists = app.page.locator('select:visible');
  for (let i = 0; i < (await lists.count()); i++) {
    const options = await lists.nth(i).locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.text.trim() })));
    const hit = options.find((o) => says(o.text));
    if (!hit) continue;
    await lists.nth(i).selectOption(hit.value).catch(() => {});
    await sleep(400);
    return hit.text;
  }
  return null;
}

/**
 * What a person sees of a form that comes in steps: the fields and buttons of every step of
 * every screen. Each step is filled in (`prepare`, then the empty fields) and "next" is pressed,
 * for as long as there is a "next". Nothing is sent.
 */
export async function alongTheWay(app, { prepare, steps = 5 } = {}) {
  const seen = [];
  for (const s of app.screens) {
    await app.go(s.path);
    for (let step = 0; step < steps; step++) {
      seen.push({ screen: s.name, step, fields: await app.call('fields'), buttons: await app.call('buttons') });
      if (prepare) await prepare(app);
      await fillFields(app.page);
      const [next] = await buttonsMatching(app.page, /^\s*(다음|계속|next)/i, { links: false });
      if (!next) break;
      await next.click({ timeout: 3000 }).catch(() => {});
      await sleep(400);
    }
  }
  return seen;
}

/**
 * Go through a form the way a person would: get it ready (`prepare`), fill what is empty,
 * press the button that sends it, and look for a confirmation that was not there before
 * (on the page or in a dialog). Up to four steps, pressing "next" between them.
 */
export async function fillAndSubmit(app, { submit, success, prepare, steps = 6, skipRadios = false }) {
  const lines = async () => (await app.text()).split('\n').map((s) => s.trim()).filter(Boolean);
  const counted = (list) => list.reduce((m, s) => m.set(s, (m.get(s) ?? 0) + 1), new Map());
  const before = counted(await lines());
  const dialogsBefore = app.dialogs.length;
  let pressed = false;
  // What the page says now that it did not say before. The words on buttons are not news: a
  // button that reads "complete the booking" is not the booking being complete.
  const news = async () => {
    const onButtons = new Set(await app.page.evaluate(() => [...document.querySelectorAll('button, a, [role=button], input[type=submit]')].map((el) => (el.innerText || el.value || '').trim())));
    // A line the page already had is news when it is there once more: a notice that repeats
    // the hint above it ("choose a rating") was said again, and said for a reason.
    const fresh = [...counted(await lines()).entries()].filter(([s, n]) => n > (before.get(s) ?? 0) && !onButtons.has(s)).map(([s]) => s);
    return [...fresh, ...app.dialogs.slice(dialogsBefore)].join('\n');
  };
  for (let step = 0; step < steps; step++) {
    if (prepare) await prepare(app);
    await fillFields(app.page, { skipRadios });
    // A real button that sends it; failing that a "next" step; failing that a link with the words.
    let [send] = await buttonsMatching(app.page, submit, { links: false });
    if (!send && (await press(app, /^\s*(다음|계속|next)/i))) continue;
    if (!send) [send] = await buttonsMatching(app.page, submit);
    if (send) {
      await send.click({ timeout: 3000 }).catch(() => {});
      pressed = true;
      await sleep(1200);
      // Said so: done. Otherwise the form may want one more thing or one more press (a
      // "confirm" step), which the next turn of the loop gives it.
      if (success.test(await news())) break;
      continue;
    }
    break;
  }
  const said = await news();
  return { pressed, ok: pressed && success.test(said), said: said.slice(0, 200) };
}

/**
 * Run every item of a task on the app at `origin`. Returns { [itemId]: { pass, note } }.
 * `only` limits it to some items. A check that throws counts as a fail, with the reason.
 */
const BLANK_LOOKS = 3;
const BLANK_WAIT_MS = 4000;

export async function judge(browser, origin, task, { only } = {}) {
  const out = {};
  for (const item of task.items) {
    if (only && !only.includes(item.id)) continue;
    // An app that is looked at while it is built can be blank for a moment, between two saves
    // of an agent. A person waits and looks again; so does the judge, a few times.
    for (let look = 0; !out[item.id]; look++) {
      let app = null;
      try {
        app = await openApp(browser, origin, item.viewport ?? {});
        const r = await item.check(app);
        const blank = !r.pass && look < BLANK_LOOKS && (await app.page.evaluate(() => document.body.innerText.trim().length < 20).catch(() => false));
        if (!blank) out[item.id] = { pass: Boolean(r.pass), note: String(r.note ?? '').slice(0, 200) };
      } catch (err) {
        out[item.id] = { pass: false, note: `check failed: ${String(err?.message ?? err).slice(0, 160)}` };
      } finally {
        await app?.close().catch(() => {});
      }
      if (!out[item.id]) await sleep(BLANK_WAIT_MS);
    }
  }
  return out;
}
