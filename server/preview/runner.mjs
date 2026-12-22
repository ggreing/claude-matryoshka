// Runs the dev server of the app being built, for the preview in the workspace.
//
//   node runner.mjs <project folder> <port> <workspace origin>
//
// It uses the Vite installed in the project and the project's own vite.config, and adds two
// things from outside: a small script in the page that tells the workspace how tall the page
// is, which screens it has and where on the page each file's elements are; and, on every
// element the app's own files draw, an attribute saying which file and lines it came from, so
// an agent's edit can be pointed at on the page. Nothing is written to the project for this,
// so the app stays a plain Vite app that runs the same with `npm run dev`.
//
// When the app has a server of its own (backend/main.ts), the runner runs that too and sends
// the page's /api requests to it (see "the app's server" below).
//
// One JSON line goes to stdout when the server is up ({ ready, port }) or could not start
// ({ error }), and one for each thing the Matryoshka server is told: { build }, { api },
// { apiError }, { request }. It reads JSON lines on stdin ({ reset } empties the app's data),
// and ends when its stdin closes, so it never outlives the server that started it.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [rootArg, portArg, workspace = ''] = process.argv.slice(2);
const root = path.resolve(rootArg ?? '.');
const port = Number(portArg);
const say = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

let server = null;
let api = null;
let stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  // A dev server that will not close must not keep the process alive.
  setTimeout(() => process.exit(code), 2000).unref();
  try {
    await api?.stop();
    await server?.close();
  } finally {
    process.exit(code);
  }
}
const BRIDGE_PATH = '/@matryoshka/bridge.js';

/** The page's side of the conversation with the workspace. Runs in the app, only inside the workspace's frame. */
export function bridgeSource(workspaceOrigin) {
  let allowed = [];
  try {
    const url = new URL(workspaceOrigin);
    // The workspace may be open under either name of this computer.
    allowed = [`http://127.0.0.1:${url.port}`, `http://localhost:${url.port}`];
  } catch {
    allowed = [];
  }
  return `const ALLOWED = ${JSON.stringify(allowed)};
if (window.parent !== window && ALLOWED.length > 0) {
  // Known once the workspace has said hello from one of the allowed addresses.
  let workspace = null;
  let screens = [];
  let current = null;
  // The app keeps a list of its screens and has told us (the template's router does).
  let registry = false;
  let echoUntil = 0;
  let lastHeight = -1;
  let queued = false;

  const path = () => window.location.hash.replace(/^#/, '') || '/';
  const post = (message) => {
    if (workspace) window.parent.postMessage({ mx: 1, ...message }, workspace);
  };
  const height = () =>
    Math.ceil(Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0));
  const settled = () =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, 160);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          clearTimeout(timer);
          resolve();
        }),
      );
    });
  const report = () => {
    if (queued) return;
    queued = true;
    void settled().then(() => {
      queued = false;
      const value = height();
      if (value === lastHeight) return;
      lastHeight = value;
      // "echo": the height changed because the frame itself was resized, not because the page did.
      post({ type: 'height', value, viewport: window.innerHeight, echo: performance.now() < echoUntil });
    });
  };
  const tell = () => post({ type: 'screens', registry, screens, current, path: path() });

  window.addEventListener('resize', () => {
    echoUntil = performance.now() + 300;
    report();
  });
  const watch = new ResizeObserver(report);
  watch.observe(document.documentElement);
  if (document.body) watch.observe(document.body);

  window.addEventListener('mx:screens', (event) => {
    const detail = event.detail ?? {};
    registry = true;
    screens = Array.isArray(detail.screens)
      ? detail.screens
          .filter((s) => s && typeof s.name === 'string' && typeof s.path === 'string')
          .slice(0, 40)
          .map((s) => ({ name: s.name.slice(0, 60), path: s.path.slice(0, 200) }))
      : [];
    current = typeof detail.current === 'string' ? detail.current : null;
    tell();
  });
  window.addEventListener('hashchange', tell);

  // An error that leaves nothing drawn: most often an agent is part-way through a file, and
  // the next save brings the app back. The workspace says so in place of a blank page.
  const ASIDE = ['SCRIPT', 'STYLE', 'LINK', 'VITE-ERROR-OVERLAY'];
  const drawn = () => Array.from(document.body.children).some((el) => !ASIDE.includes(el.tagName) && el.childElementCount > 0);
  // What the page throws, for the server's checks. Which file: the first place in the trace
  // that is the project's own. The same error is not told twice within a second.
  const told = new Map();
  const fileOf = (trace) => {
    for (const line of String(trace || '').split(String.fromCharCode(10))) {
      if (line.indexOf('node_modules') >= 0) continue;
      const m = /[/](src[/][^?:)]+)/.exec(line);
      if (m) return m[1];
    }
    return null;
  };
  const problem = (message, trace) => {
    const text = String(message || '').slice(0, 300);
    if (!text) return;
    const file = fileOf(trace);
    const key = (file || '') + '|' + text;
    const now = Date.now();
    if (told.size > 200) told.clear();
    if (now - (told.get(key) || 0) < 1000) return;
    told.set(key, now);
    post({ type: 'problem', message: text, file });
  };
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    problem(reason && reason.message ? reason.message : reason, reason && reason.stack);
  });
  let broken = false;
  window.addEventListener('error', (event) => {
    problem(event.message, (event.error && event.error.stack) || event.filename);
    const message = String(event.message || '').slice(0, 160);
    setTimeout(() => {
      if (drawn()) return;
      broken = true;
      post({ type: 'broken', message });
    }, 80);
  });
  const mended = () => {
    setTimeout(() => {
      if (!broken || !drawn()) return;
      broken = false;
      post({ type: 'mended' });
    }, 160);
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || !ALLOWED.includes(event.origin)) return;
    const message = event.data;
    if (!message || message.mx !== 1) return;
    if (message.type === 'hello') {
      workspace = event.origin;
      post({ type: 'hello' });
      tell();
      lastHeight = -1;
      report();
    } else if (message.type === 'go') {
      if (typeof message.path === 'string' && message.path.startsWith('/')) window.location.hash = message.path;
    } else if (message.type === 'measure') {
      void settled().then(() => {
        lastHeight = height();
        post({ type: 'height', value: lastHeight, viewport: window.innerHeight, id: message.id });
      });
    } else if (message.type === 'look') {
      const list = (value, most) => (Array.isArray(value) ? value.slice(0, most) : []);
      post({ type: 'look', id: message.id, ...look(list(message.targets, 60), list(message.marks, 200)) });
    } else if (message.type === 'pick') {
      setPicking(message.on === true);
    }
  });

  // ---- pointing at things: the workspace's memo mode
  //
  // While it is on, a press in the app is not the app's. It tells the workspace which element
  // was pressed, and the workspace asks the user what to change about it.
  const GAPS = new RegExp('[' + String.fromCharCode(1) + '- ' + String.fromCharCode(160) + ']+', 'g');
  /** The start of what an element says, for its name in the workspace and to find it again. */
  const words = (el) => {
    const tag = el.localName;
    let text = '';
    if (tag === 'img') text = el.getAttribute('alt') || '';
    else if (tag === 'input' || tag === 'textarea' || tag === 'select') text = el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
    else text = el.getAttribute('aria-label') || el.textContent || '';
    return text.replace(GAPS, ' ').trim().slice(0, 60);
  };
  const KINDS = {
    button: 'button', summary: 'button', a: 'link',
    h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading',
    img: 'image', svg: 'image', picture: 'image', canvas: 'image', video: 'image', figure: 'image',
    textarea: 'field', select: 'field',
    p: 'text', span: 'text', strong: 'text', em: 'text', b: 'text', i: 'text', small: 'text', label: 'text', blockquote: 'text', time: 'text',
    ul: 'list', ol: 'list', dl: 'list', li: 'item', dt: 'item', dd: 'item',
    nav: 'nav', header: 'header', footer: 'footer', form: 'form', table: 'table', tr: 'row', td: 'cell', th: 'cell',
  };
  const kind = (el) => {
    if (el.getAttribute('role') === 'button') return 'button';
    if (el.localName === 'input') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'button' || type === 'submit' || type === 'reset') return 'button';
      return type === 'checkbox' || type === 'radio' ? 'choice' : 'field';
    }
    return KINDS[el.localName] || 'area';
  };
  /** The element a press or the mouse is on: the nearest one that says where it came from. A drawing counts as one thing. */
  const marked = (node) => {
    let el = node instanceof Element ? node : node && node.parentElement;
    if (!el) return null;
    while (el.ownerSVGElement) el = el.ownerSVGElement;
    return el.closest('[data-mx], [data-mx-at]');
  };
  // Where an element came from: the place it was used (when a component passed that down to
  // it) before the place it was written. "The button on the home screen" is in the home
  // screen's file, though the <a> itself is written in the router.
  const origins = (el) => [el.getAttribute('data-mx-at'), el.getAttribute('data-mx')].filter(Boolean);
  const origin = (el) => origins(el)[0] || '';
  const boxOf = (el) => {
    const r = el.getBoundingClientRect();
    return [Math.round(r.left + window.scrollX), Math.round(r.top + window.scrollY), Math.round(r.width), Math.round(r.height)];
  };
  const describe = (el) => ({ source: origin(el), tag: el.localName, as: kind(el), text: words(el), box: boxOf(el) });

  let picking = false;
  let hovered = null;
  let cross = null;
  const setPicking = (on) => {
    picking = on;
    hovered = null;
    if (on && !cross) {
      cross = document.createElement('style');
      cross.textContent = '* { cursor: crosshair !important; }';
    }
    if (on) document.head.appendChild(cross);
    else if (cross) cross.remove();
  };
  window.addEventListener(
    'mousemove',
    (event) => {
      if (!picking) return;
      const el = marked(event.target);
      if (el === hovered) return;
      hovered = el;
      post({ type: 'hover', el: el ? describe(el) : null });
    },
    true,
  );
  document.documentElement.addEventListener('mouseleave', () => {
    if (!picking || !hovered) return;
    hovered = null;
    post({ type: 'hover', el: null });
  });
  const press = (event) => {
    if (!picking) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type !== 'click') return;
    const el = marked(event.target);
    const page = { w: document.documentElement.clientWidth, h: window.innerHeight };
    if (!el) {
      post({ type: 'picked', el: null, x: Math.round(event.clientX + window.scrollX), y: Math.round(event.clientY + window.scrollY), ...page });
      return;
    }
    const d = describe(el);
    // A press from the keyboard has no place of its own: the middle of the element.
    const mouse = event.detail > 0;
    const x = mouse ? event.clientX + window.scrollX : d.box[0] + d.box[2] / 2;
    const y = mouse ? event.clientY + window.scrollY : d.box[1] + d.box[3] / 2;
    const part = (v, from, size) => (size > 0 ? Math.min(1, Math.max(0, (v - from) / size)) : 0.5);
    const same = Array.from(document.querySelectorAll('[data-mx], [data-mx-at]')).filter((o) => o.localName === d.tag && origin(o) === d.source);
    post({ type: 'picked', el: { ...d, nth: Math.max(0, same.indexOf(el)), of: same.length, rx: part(x, d.box[0], d.box[2]), ry: part(y, d.box[1], d.box[3]) }, x: Math.round(x), y: Math.round(y), ...page });
  };
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'submit']) {
    window.addEventListener(type, press, true);
  }

  /**
   * The element a memo was left on, found again after the files changed. Its lines may have
   * moved and its words may have been rewritten, so: same file and same tag, the same words
   * if any still has them, otherwise the nearest lines. Null when nothing is close enough,
   * which is how the workspace learns that the element is gone.
   */
  const NEAR_LINES = 12;
  const place = (value) => {
    const m = /^(.*):([0-9]+):([0-9]+)$/.exec(value || '');
    return m ? { file: m[1], first: Number(m[2]) } : null;
  };
  const again = (mark, all) => {
    const want = place(mark.source);
    if (!want) return null;
    let best = null;
    let least = Infinity;
    for (const el of all) {
      if (el.localName !== mark.tag) continue;
      const value = origin(el);
      const has = place(value);
      if (!has || has.file !== want.file) continue;
      const sameWords = Boolean(mark.text) && words(el) === mark.text;
      const far = Math.abs(has.first - want.first);
      if (!sameWords && far > NEAR_LINES) continue;
      const score = (sameWords ? 0 : 100000) + far + (value === mark.source ? 0 : 0.5);
      if (score < least) {
        best = el;
        least = score;
      }
    }
    if (!best) return null;
    // The same lines may draw several (a list): the one it was, by its words or its turn.
    const value = origin(best);
    const group = all.filter((el) => el.localName === mark.tag && origin(el) === value);
    if (group.length < 2) return best;
    const turn = group[Math.min(Number.isInteger(mark.nth) ? mark.nth : 0, group.length - 1)];
    if (!mark.text || words(turn) === mark.text) return turn;
    return group.find((el) => words(el) === mark.text) || turn;
  };

  // Where things are on the page, for the pointers and the map in the workspace. Every element
  // drawn by one of the app's own files says which file and which lines it came from
  // (data-mx="file:first:last", added by the dev server the workspace started), and where it
  // was used when a component passed that on (data-mx-at). It counts as part of both files.
  //   files: for each file, the box around everything it draws on this screen
  //   at:    for each asked { key, file, line }, the box of the innermost element around that line
  //   marks: for each asked memo { key, source, tag, text, nth }, the box of its element now
  //   unseen: the memos whose element is there but not drawn (hidden at this width)
  const look = (targets, memos) => {
    const sx = window.scrollX;
    const sy = window.scrollY;
    const files = {};
    const own = new Map();
    const all = Array.from(document.querySelectorAll('[data-mx], [data-mx-at]'));
    for (const el of all) {
      if (el.getClientRects().length === 0) continue;
      const r = el.getBoundingClientRect();
      const box = [r.left + sx, r.top + sy, r.right + sx, r.bottom + sy];
      for (const value of origins(el)) {
        const m = /^(.*):([0-9]+):([0-9]+)$/.exec(value);
        if (!m) continue;
        const f = files[m[1]];
        if (!f) files[m[1]] = box.slice();
        else {
          f[0] = Math.min(f[0], box[0]);
          f[1] = Math.min(f[1], box[1]);
          f[2] = Math.max(f[2], box[2]);
          f[3] = Math.max(f[3], box[3]);
        }
        if (!own.has(m[1])) own.set(m[1], []);
        own.get(m[1]).push({ first: Number(m[2]), last: Number(m[3]), box });
      }
    }
    const round = (b) => [Math.round(b[0]), Math.round(b[1]), Math.round(b[2] - b[0]), Math.round(b[3] - b[1])];
    const at = {};
    for (const t of targets) {
      if (!t || typeof t.key !== 'string' || typeof t.file !== 'string' || !Number.isInteger(t.line)) continue;
      let best = null;
      for (const e of own.get(t.file) || []) {
        if (e.first > t.line || e.last < t.line) continue;
        // The innermost: the fewest lines, and of those the one drawn last.
        if (!best || e.last - e.first <= best.last - best.first) best = e;
      }
      if (best) at[t.key] = round(best.box);
    }
    for (const name of Object.keys(files)) files[name] = round(files[name]);
    const marks = {};
    const unseen = [];
    for (const mark of memos) {
      if (!mark || typeof mark.key !== 'string' || typeof mark.source !== 'string' || typeof mark.tag !== 'string') continue;
      const el = again(mark, all);
      if (!el) continue;
      if (el.getClientRects().length === 0) unseen.push(mark.key);
      else marks[mark.key] = boxOf(el);
    }
    // What the mouse is on may have moved with the page, or be gone.
    let hover;
    if (picking && hovered) {
      if (!hovered.isConnected) hovered = null;
      hover = hovered ? describe(hovered) : null;
    }
    return { files, at, marks, unseen, ...(hover === undefined ? {} : { hover }), w: document.documentElement.scrollWidth, h: height() };
  };

  // ---- drawing what was saved
  //
  // A save swaps a piece from empty to finished in one frame, which looks like nothing at work.
  // So what one save added appears an element at a time, in the order it is written, with its
  // words typed out, and the workspace moves the pointer of whoever saved from one to the next.
  // Only the elements of the saved files are drawn this way: a screen remounting around them
  // is not redrawn. Nothing of the app changes; at the end every element is as React made it.
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const drawStyle = document.createElement('style');
  drawStyle.textContent =
    '[data-mx-wait]{opacity:0 !important}' +
    '[data-mx-in]{animation:mx-in .3s ease-out both}' +
    '@keyframes mx-in{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}';
  const NO_TYPE = ['SCRIPT', 'STYLE', 'TEXTAREA', 'OPTION', 'TITLE'];
  const DRAW_MOST = 320;
  let updating = null;
  let fresh = [];
  let touched = [];
  // What is still to be drawn, of every save that came: one save does not cut another short.
  let queue = [];
  let pace = { every: 140, per: 1 };
  // What the saved files showed just before the save, by what each element looked like. One section
  // put in above others makes React make those again, and what was already there is not drawn again.
  let before = new Set();
  const looks = (el) => el.tagName + '|' + (el.getAttribute('class') || '') + '|' + el.childElementCount + '|' + (el.textContent || '').slice(0, 300);
  const remember = (files) => {
    const all = document.querySelectorAll('[data-mx]');
    for (let i = 0; i < all.length && before.size < 4000; i++) if (files.includes(fileOfEl(all[i]))) before.add(looks(all[i]));
  };
  const texts = new Map();
  let drawTimer = 0;
  let typeTimer = 0;
  let watchdog = 0;
  let startTimer = 0;
  let giveUp = 0;
  // React draws the update a little after Vite has applied it: drawing starts once it is quiet,
  // or a quarter of a second after it began where something on the page never stops changing.
  let soonSince = 0;
  const soon = () => {
    const now = performance.now();
    if (!startTimer) soonSince = now;
    clearTimeout(startTimer);
    startTimer = setTimeout(() => {
      startTimer = 0;
      startDrawing();
    }, now - soonSince > 250 ? 0 : 70);
  };
  const fileOfEl = (el) => {
    const m = /^(.*):([0-9]+):([0-9]+)$/.exec(el.getAttribute('data-mx') || '');
    return m ? m[1] : null;
  };
  const ours = (el) => Boolean(updating) && updating.has(fileOfEl(el));
  const hideText = (node) => {
    if (texts.has(node) || !node.parentElement || NO_TYPE.includes(node.parentElement.tagName)) return;
    const full = node.data;
    if (!full.trim()) return;
    texts.set(node, { full, shown: '', on: false });
    node.data = '';
  };
  const seeNew = new MutationObserver((records) => {
    if (!updating || calm.matches) return;
    for (const r of records) {
      if (r.type === 'characterData') {
        const el = r.target.parentElement && r.target.parentElement.closest('[data-mx]');
        if (el && ours(el)) {
          hideText(r.target);
          if (!touched.includes(el)) touched.push(el);
          soon();
        }
        continue;
      }
      for (const node of r.addedNodes) {
        if (node.nodeType === 3) {
          const el = node.parentElement && node.parentElement.closest('[data-mx]');
          if (el && ours(el)) {
            hideText(node);
            if (!el.hasAttribute('data-mx-wait') && !touched.includes(el)) touched.push(el);
            soon();
          }
          continue;
        }
        if (node.nodeType !== 1) continue;
        const list = [node, ...node.querySelectorAll('[data-mx]')];
        const same = [];
        for (const el of list) {
          if (!el.hasAttribute || !el.hasAttribute('data-mx') || !ours(el)) continue;
          if (same.some((s) => s.contains(el))) continue;
          if (before.has(looks(el))) {
            same.push(el);
            continue;
          }
          if (fresh.length >= DRAW_MOST) break;
          el.setAttribute('data-mx-wait', '');
          fresh.push(el);
          for (const child of el.childNodes) if (child.nodeType === 3) hideText(child);
          soon();
        }
      }
    }
  });
  seeNew.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  // Its words, a few letters at a time; left alone as soon as React writes something else there.
  const typeOn = (el) => {
    for (const [node, t] of texts) if (!t.on && el.contains(node)) t.on = true;
    if (!typeTimer) typeTimer = setInterval(typeStep, 28);
  };
  const typeStep = () => {
    let left = false;
    for (const [node, t] of texts) {
      // Taken away by React before its turn came: nothing left to type.
      if (!node.isConnected) {
        texts.delete(node);
        continue;
      }
      if (!t.on) {
        left = true;
        continue;
      }
      if (node.data !== t.shown) {
        texts.delete(node);
        continue;
      }
      t.shown = t.full.slice(0, t.shown.length + Math.max(2, Math.ceil(t.full.length / 14)));
      node.data = t.shown;
      if (t.shown.length >= t.full.length) texts.delete(node);
      else left = true;
    }
    if (!left && texts.size === 0) {
      clearInterval(typeTimer);
      typeTimer = 0;
    }
  };
  const finishDrawing = () => {
    clearTimeout(drawTimer);
    clearTimeout(watchdog);
    clearTimeout(startTimer);
    clearTimeout(giveUp);
    clearInterval(typeTimer);
    startTimer = 0;
    updating = null;
    drawTimer = 0;
    typeTimer = 0;
    for (const el of [...fresh, ...queue]) el.removeAttribute('data-mx-wait');
    for (const [node, t] of texts) if (node.data === t.shown) node.data = t.full;
    texts.clear();
    fresh = [];
    touched = [];
    queue = [];
    before = new Set();
  };
  const step = () => {
    drawTimer = 0;
    queue = queue.filter((el) => el.isConnected);
    if (queue.length === 0) {
      clearTimeout(watchdog);
      return;
    }
    const now = queue.splice(0, pace.per);
    for (const el of now) {
      if (el.hasAttribute('data-mx-wait')) {
        el.removeAttribute('data-mx-wait');
        el.setAttribute('data-mx-in', '');
        setTimeout(() => el.removeAttribute('data-mx-in'), 400);
      }
      typeOn(el);
    }
    const el = now[now.length - 1];
    const file = fileOfEl(el);
    // Done: nothing more of that file to draw, whatever other saves still have. Where it is, once its
    // first letters are there: with none, a line of text has no height yet.
    const done = !queue.some((q) => fileOfEl(q) === file);
    if (file) setTimeout(() => el.isConnected && el.getClientRects().length > 0 && post({ type: 'drawing', file, box: boxOf(el), done }), 60);
    if (queue.length > 0) drawTimer = setTimeout(step, pace.every);
    else clearTimeout(watchdog);
  };
  const startDrawing = () => {
    const order = (a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1);
    const steps = [...fresh, ...touched.filter((el) => !fresh.includes(el))].filter((el) => el.isConnected).sort(order);
    updating = null;
    fresh = [];
    touched = [];
    before = new Set();
    clearTimeout(giveUp);
    if (steps.length === 0) return;
    queue.push(...steps.filter((el) => !queue.includes(el)));
    // About two seconds for a whole piece, quicker for a small change; several at a time when there are many.
    pace = { every: Math.max(45, Math.min(140, Math.round(2200 / queue.length))), per: Math.max(1, Math.ceil(queue.length / 40)) };
    // Whatever happens, everything is shown within a few seconds of the last save.
    clearTimeout(watchdog);
    watchdog = setTimeout(finishDrawing, 6000);
    if (!drawTimer) step();
  };
  const savedFiles = (payload) =>
    ((payload && payload.updates) || [])
      .map((u) => String(u.path || u.acceptedPath || '').split('?')[0].replace(/^[/]+/, ''))
      .filter((f) => f && f.indexOf('node_modules') < 0 && !/[.]css$/.test(f));

  if (import.meta.hot) {
    import.meta.hot.on('vite:beforeUpdate', (payload) => {
      // The stylesheets are rebuilt after every save (see styles()): that is no new save.
      const files = savedFiles(payload);
      if (files.length === 0 || !workspace || calm.matches) return;
      clearTimeout(giveUp);
      updating = new Set([...(updating || []), ...files]);
      before = new Set();
      remember([...updating]);
      if (!drawStyle.isConnected) document.head.appendChild(drawStyle);
    });
    import.meta.hot.on('vite:afterUpdate', () => {
      post({ type: 'changed' });
      mended();
      // A save that changed nothing drawn: stop watching for it.
      if (updating) giveUp = setTimeout(() => {
        if (!startTimer) updating = null;
      }, 800);
    });
  }
}
`;
}

/**
 * Marks every element the app's own files draw with where it came from.
 *
 * `<h1 className="t">` in src/components/Hero.tsx, lines 12 to 14, is served to the workspace's
 * frame as `<h1 data-mx="src/components/Hero.tsx:12:14" className="t">`. When an agent edits
 * line 13 of that file, the workspace can ask the page where that element is and put the
 * agent's pointer on it. The files on disk are not touched, and `npm run dev` serves the app
 * without any of this.
 *
 * The app's files are read with the parser that comes with the project's own Vite. Without
 * it nothing is marked, and the pointers stay with the list of pieces.
 */
function sources(root, parser) {
  const OUTSIDE = /[\\/](?:node_modules|\.git|\.matryoshka|dist)[\\/]/;
  let parse = null;
  return {
    name: 'matryoshka-sources',
    apply: 'serve',
    enforce: 'pre',
    async buildStart() {
      try {
        parse = await parser();
      } catch {
        parse = null;
      }
    },
    transform(code, id) {
      const file = id.split('?')[0];
      if (!parse || !/\.[jt]sx$/.test(file) || OUTSIDE.test(file)) return null;
      const rel = path.relative(root, file).split(path.sep).join('/');
      if (rel.startsWith('..') || path.isAbsolute(rel) || /["\\<>{}:]/.test(rel)) return null;
      return mark(parse, code, rel);
    },
  };
}

/**
 * A component (`Hero`, `Link`) gets `data-mx-at` instead: where it is used. One that hands its
 * props on to the element it draws (the template's `Link` does) makes that element say both
 * where it is written and where it is used. One that does not simply ignores it.
 *
 * The code with `data-mx` on every plain element (`div`, `h1`), `data-mx-at` on every component, or null when there
 * is none or the file cannot be read (half-written files are common here: they are served as
 * they are, and the app's own tools report what is wrong with them).
 *
 * `parse(code)` returns the file as an ESTree with JSX, each node with `start` and `end`.
 */
const NOT_MARKED = new Set(['Fragment', 'Suspense', 'StrictMode', 'Profiler', 'Activity', 'ViewTransition']);

export function mark(parse, code, rel) {
  let tree;
  try {
    tree = parse(code);
  } catch {
    return null;
  }
  const breaks = [];
  for (let i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) breaks.push(i);
  const line = (pos) => {
    let lo = 0;
    let hi = breaks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (breaks[mid] < pos) lo = mid + 1;
      else hi = mid;
    }
    return lo + 1;
  };
  const inserts = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    if (node.type === 'JSXElement') {
      const opening = node.openingElement;
      const name = opening?.name;
      // Plain names only: not React.Fragment or Theme.Provider, and not the parts of React that take no props of their own.
      if (name?.type === 'JSXIdentifier' && Number.isInteger(name.end) && !NOT_MARKED.has(name.name)) {
        const attr = /^[a-z]/.test(name.name) ? 'data-mx' : 'data-mx-at';
        const has = (opening.attributes ?? []).some((a) => a.type === 'JSXAttribute' && a.name?.name === attr);
        if (!has) inserts.push([name.end, ` ${attr}="${rel}:${line(node.start)}:${line(Math.max(node.start, node.end - 1))}"`]);
      }
    }
    for (const key of Object.keys(node)) if (key !== 'type' && key !== 'start' && key !== 'end') visit(node[key]);
  };
  visit(tree);
  if (inserts.length === 0) return null;
  inserts.sort((a, b) => b[0] - a[0]);
  let out = code;
  for (const [pos, text] of inserts) out = out.slice(0, pos) + text + out.slice(pos);
  // Nothing moves to another line, so the lines of the map that follows still hold.
  return { code: out, map: null };
}

function bridge(workspaceOrigin) {
  return {
    name: 'matryoshka-bridge',
    apply: 'serve',
    resolveId(id) {
      return id === BRIDGE_PATH ? id : null;
    },
    load(id) {
      return id === BRIDGE_PATH ? bridgeSource(workspaceOrigin) : null;
    },
    transformIndexHtml() {
      return [{ tag: 'script', attrs: { type: 'module', src: BRIDGE_PATH }, injectTo: 'head-prepend' }];
    },
  };
}

/**
 * Keeps the app's stylesheets in step with files that appear while the server runs.
 *
 * The CSS is generated from the class names found in the app's files. Several agents write
 * those files at the same time, and for a moment one of them can import a file that is not
 * there yet. After such a moment the dev server no longer regenerates the CSS for the files
 * involved: they stay unstyled, also after a reload, until the stylesheet itself is touched.
 * So after every source file that is added, changed or removed, the app's own stylesheets are
 * rebuilt and sent to the page. Nothing is written to the project for this.
 */
function styles() {
  const SOURCE = /\.(?:[cm]?[jt]sx?|html|mdx?|vue|svelte|astro)$/;
  const OUTSIDE = /[\\/](?:node_modules|\.git|\.matryoshka|dist)[\\/]/;
  return {
    name: 'matryoshka-styles',
    apply: 'serve',
    configureServer(dev) {
      let timer = null;
      const refresh = () => {
        timer = null;
        const client = dev.environments?.client;
        const graph = client?.moduleGraph ?? dev.moduleGraph;
        for (const mod of [...graph.idToModuleMap.values()]) {
          if (!mod.file || !/\.css$/.test(mod.file) || OUTSIDE.test(mod.file)) continue;
          const reloading = client?.reloadModule ? client.reloadModule(mod) : dev.reloadModule(mod);
          void Promise.resolve(reloading).catch(() => {});
        }
      };
      const changed = (file) => {
        if (!SOURCE.test(file) || OUTSIDE.test(file)) return;
        clearTimeout(timer);
        timer = setTimeout(refresh, 80);
      };
      for (const event of ['add', 'change', 'unlink']) dev.watcher.on(event, changed);
    },
  };
}

// ---------------------------------------------------------------- the app's server
//
// An app with a server has backend/main.ts. The runner starts it with this Node, gives it a
// free port, starts it again a moment after a file under backend/ (or src/api/) changes, and
// sends the page's /api requests on to it. Each request is told to the Matryoshka server
// (method, address, status, time, and the start of what was sent and answered), and so is
// every error the app's server reports, with the file and line it came from.

/** What may be shown of a body: passwords and keys are blanked, the rest cut short. */
const BODY_KEPT = 2000;
const SECRET_KEY = /pass(word)?|secret|token|api[-_]?key|authorization|credential/i;
export function shown(text) {
  if (typeof text !== 'string' || text === '') return '';
  let out = text;
  try {
    const value = JSON.parse(text);
    const blank = (v) => {
      if (Array.isArray(v)) return v.map(blank);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_KEY.test(k) && x !== null && typeof x !== 'object' ? '•••' : blank(x)]));
      return v;
    };
    out = JSON.stringify(blank(value));
  } catch {
    /* not JSON: as it is */
  }
  return out.length > BODY_KEPT ? `${out.slice(0, BODY_KEPT)}…` : out;
}

/** The first place in a stack that is the project's own file, as { file, line }. */
export function placeIn(stack, root) {
  const rootUrl = pathToFileURL(root).href;
  for (const raw of String(stack || '').split('\n')) {
    const m = /((?:file:\/\/)?\/[^\s():]+\.[cm]?[jt]s):(\d+)/.exec(raw);
    if (!m) continue;
    let file = m[1];
    if (file.startsWith('file://')) {
      if (!file.startsWith(rootUrl)) continue;
      file = file.slice(rootUrl.length + 1);
    } else {
      const rel = path.relative(root, file);
      if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
      file = rel;
    }
    file = decodeURIComponent(file).split(path.sep).join('/');
    if (file.startsWith('node_modules/') || file.includes('/node_modules/')) continue;
    return { file, line: Number(m[2]) };
  }
  return { file: null, line: null };
}

/** Node 22.13+ has node:sqlite without a flag; before 22.18 TypeScript needs one. */
export function nodeRunsBackend(version) {
  const [major = 0, minor = 0] = String(version).split('.').map(Number);
  if (major !== 22) return major > 22 ? { ok: true, flags: [] } : { ok: false };
  if (minor < 13) return { ok: false };
  return { ok: true, flags: minor < 18 ? ['--experimental-strip-types'] : [] };
}

function backend(root) {
  const main = path.join(root, 'backend', 'main.ts');
  let child = null;
  let port = null;
  let status = 'off';
  let waiting = [];
  let restartTimer = null;
  let seq = 0;
  let generation = 0;
  // Errors of a request, told by the app's server on stderr, kept for the request's own line.
  const errors = new Map();

  const setStatus = (next, error = null) => {
    status = next;
    say({ api: { status: next, port: next === 'up' ? port : null, ...(error ? { error } : {}) } });
    if (next !== 'starting') {
      const list = waiting;
      waiting = [];
      for (const done of list) done();
    }
  };

  process.on('exit', () => child?.kill());

  const stopChild = () =>
    new Promise((resolve) => {
      const was = child;
      child = null;
      if (!was || was.exitCode !== null || was.signalCode !== null) return resolve();
      const hard = setTimeout(() => was.kill('SIGKILL'), 1500);
      was.once('exit', () => {
        clearTimeout(hard);
        resolve();
      });
      was.kill();
    });

  const start = async () => {
    const gen = ++generation;
    // Requests that come while it is replaced wait for the new one instead of reaching the old one as it goes.
    if (fs.existsSync(main) && status !== 'starting') setStatus('starting');
    await stopChild();
    if (gen !== generation) return;
    if (!fs.existsSync(main)) {
      port = null;
      if (status !== 'off') setStatus('off');
      return;
    }
    const can = nodeRunsBackend(process.versions.node);
    if (!can.ok) {
      setStatus('down', { message: `Node ${process.versions.node}. The app's server needs Node 22.13 or later.`, file: null, line: null });
      return;
    }
    port = await freePortNumber();
    if (gen !== generation) return;
    if (status !== 'starting') setStatus('starting');
    const proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', ...can.flags, main], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PORT: String(port), FORCE_COLOR: '0', NO_COLOR: '1' },
    });
    child = proc;
    const tail = [];
    let up = false;
    const lines = (stream, each) => {
      let rest = '';
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        const parts = (rest + chunk).split(/\r?\n/);
        rest = parts.pop() ?? '';
        for (const line of parts) if (line.trim()) each(line);
      });
    };
    lines(proc.stdout, (line) => {
      if (line.startsWith('{"mxApiReady"')) {
        up = true;
        if (child === proc) setStatus('up');
        return;
      }
      tail.push(line.slice(0, 300));
      if (tail.length > 40) tail.shift();
    });
    lines(proc.stderr, (line) => {
      if (line.startsWith('{"mxApi')) {
        try {
          const word = JSON.parse(line);
          const e = word.mxApiError ?? word.mxApiLoad;
          if (e) {
            const at = word.mxApiLoad ? { file: e.file, line: placeIn(e.stack, root).line } : placeIn(e.stack, root);
            const error = { message: String(e.message ?? '').slice(0, 300), file: at.file, line: at.line, method: e.method ?? null, path: e.path ?? null };
            if (e.id) errors.set(e.id, error);
            if (errors.size > 100) errors.delete(errors.keys().next().value);
            say({ apiError: error });
            return;
          }
        } catch {
          /* not ours */
        }
      }
      tail.push(line.slice(0, 300));
      if (tail.length > 40) tail.shift();
    });
    proc.once('exit', (code, signal) => {
      if (child !== proc && child !== null) return;
      if (child === proc) child = null;
      if (signal === 'SIGTERM' || signal === 'SIGKILL') return;
      // It ended by itself: the stack it printed says where.
      const text = tail.join('\n');
      const at = placeIn(text, root);
      const said = tail.find((l) => /^\w*Error\b|^\w+Error:|\[ERR_/.test(l)) ?? tail[tail.length - 1] ?? `The app's server ended (code ${code ?? 'none'}).`;
      setStatus('down', { message: said.slice(0, 300), file: at.file, line: at.line, log: tail.slice(-12) });
    });
    setTimeout(() => {
      if (child === proc && !up && status === 'starting') setStatus('down', { message: "The app's server did not start in time.", file: null, line: null, log: tail.slice(-12) });
    }, 15000).unref();
  };

  const restartSoon = () => {
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => void start(), 250);
  };

  /** Wait (a few seconds at most) while the server is starting. */
  const ready = () =>
    status === 'starting'
      ? new Promise((resolve) => {
          const t = setTimeout(resolve, 8000);
          waiting.push(() => {
            clearTimeout(t);
            resolve();
          });
        })
      : Promise.resolve();

  const readBody = (req) =>
    new Promise((resolve, reject) => {
      const parts = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > 5 * 1024 * 1024) {
          reject(new Error('too large'));
          req.destroy();
        } else parts.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(parts)));
      req.on('error', reject);
    });

  const DROP = new Set(['host', 'connection', 'content-length', 'accept-encoding', 'keep-alive', 'transfer-encoding', 'upgrade']);
  const handle = async (req, res) => {
    const id = `r${++seq}`;
    const started = Date.now();
    const method = req.method ?? 'GET';
    const address = req.originalUrl ?? req.url ?? '/';
    let sent = '';
    let got = '';
    let code = 0;
    let missing = false;
    const answer = (status, body, type = 'application/json; charset=utf-8') => {
      code = status;
      got = body;
      res.statusCode = status;
      res.setHeader('content-type', type);
      res.end(body);
    };
    try {
      const body = await readBody(req);
      sent = (req.headers['content-type'] ?? '').includes('json') || body.length < 4000 ? body.toString('utf8') : `(${body.length} bytes)`;
      await ready();
      if (status !== 'up' || !port) {
        answer(503, JSON.stringify({ error: status === 'starting' ? '서버가 다시 켜지는 중입니다.' : '서버가 꺼져 있습니다.' }));
      } else {
        const headers = {};
        for (const [k, v] of Object.entries(req.headers)) if (!DROP.has(k) && typeof v === 'string') headers[k] = v;
        headers['x-mx-request'] = id;
        const reply = await fetch(`http://127.0.0.1:${port}${address}`, {
          method,
          headers,
          body: method === 'GET' || method === 'HEAD' || body.length === 0 ? undefined : body,
          redirect: 'manual',
        });
        const buf = Buffer.from(await reply.arrayBuffer());
        const type = reply.headers.get('content-type') ?? '';
        res.statusCode = reply.status;
        for (const [k, v] of reply.headers) if (!DROP.has(k) && k !== 'content-encoding') res.setHeader(k, v);
        code = reply.status;
        missing = reply.headers.get('x-mx-missing') === '1';
        got = /json|text/.test(type) ? buf.toString('utf8') : buf.length ? `(${buf.length} bytes)` : '';
        res.end(buf);
      }
    } catch (err) {
      if (!res.headersSent) answer(502, JSON.stringify({ error: 'The app server is not answering.' }));
      else res.end();
      code ||= 502;
      got ||= String(err?.message ?? err);
    }
    // The error the app's server told for this request comes on its stderr, a moment apart.
    setTimeout(() => {
      const error = errors.get(id) ?? null;
      errors.delete(id);
      say({ request: { id, at: new Date(started).toISOString(), method, path: address.slice(0, 300), status: code, ms: Date.now() - started, sent: shown(sent), got: shown(got), ...(error ? { error } : {}), ...(missing ? { missing: true } : {}) } });
    }, code >= 500 ? 60 : 0);
  };

  /** Start again with no data: the database file goes, and the seed rows come back. */
  const reset = async () => {
    generation++;
    if (status !== 'starting') setStatus('starting');
    await stopChild();
    for (const end of ['', '-wal', '-shm']) fs.rmSync(path.join(root, '.data', `app.db${end}`), { force: true });
    say({ api: { reset: true } });
    await start();
  };

  return {
    name: 'matryoshka-backend',
    apply: 'serve',
    config: () => ({ server: { watch: { ignored: ['**/.data/**'] } } }),
    configureServer(dev) {
      const ours = (file) => {
        const rel = path.relative(root, file).split(path.sep).join('/');
        return rel.startsWith('backend/') || rel.startsWith('src/api/');
      };
      for (const event of ['add', 'change', 'unlink']) dev.watcher.on(event, (file) => ours(file) && restartSoon());
      // Only an app that has a server: any other keeps its /api to itself (its own proxy, say).
      dev.middlewares.use('/api', (req, res, next) => (fs.existsSync(main) ? void handle(req, res) : next()));
      dev.httpServer?.once('close', () => void stopChild());
      void start();
    },
    reset,
    stop: () => {
      generation++;
      return stopChild();
    },
  };
}

function freePortNumber() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
  });
}

if (isMain()) await run();

function isMain() {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

async function run() {
process.stdin.on('end', () => void stop(0));
/**
 * Say when a file of the project does not build, and when it builds again. Every module the
 * page asks for goes through the dev server's transformRequest, so that is where it is seen.
 * If this Vite has no such thing, nothing is reported and the app is served as before.
 */
function watchBuilds(dev, root) {
  const env = dev.environments?.client;
  if (!env || typeof env.transformRequest !== 'function') return;
  const failing = new Set();
  const inProject = (id) => {
    if (typeof id !== 'string') return null;
    const file = id.split('?')[0];
    const rel = path.relative(root, file);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
    const parts = rel.split(path.sep);
    // The workspace's own notes and the app's data are written all the time: no save of the project.
    if (parts.includes('node_modules') || ['.matryoshka', '.data', '.git'].includes(parts[0])) return null;
    return parts.join('/');
  };
  // Every save of a file of the project, whoever made it: an error seen before the save may be gone.
  dev.watcher?.on('change', (file) => {
    const rel = inProject(file);
    if (rel) say({ build: { file: rel, ok: true, saved: true } });
  });
  const transform = env.transformRequest.bind(env);
  env.transformRequest = async (url, ...rest) => {
    try {
      const result = await transform(url, ...rest);
      const rel = inProject(path.join(root, String(url).split('?')[0]));
      if (rel && failing.delete(rel)) say({ build: { file: rel, ok: true } });
      return result;
    } catch (err) {
      const rel = inProject(err?.id ?? err?.loc?.file) ?? inProject(path.join(root, String(url).split('?')[0]));
      if (rel) {
        const text = String(err?.message ?? err);
        // "Transform failed with 1 error:" says nothing: the lines under it do.
        const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
        // The parser's own word for it, when there is one: its first line, without the drawing under it.
        const own = Array.isArray(err?.errors) ? err.errors[0] : null;
        const ownLine = typeof own?.message === 'string' ? own.message.split('\n')[0].trim() : '';
        const first = ownLine || (/^Transform failed/.test(lines[0] ?? '') && lines[1] ? lines[1] : (lines[0] ?? 'The file does not build.'));
        const at = /:([0-9]+):[0-9]+ ?\]/.exec(text);
        const line = err?.loc?.line ?? own?.loc?.line ?? (at ? Number(at[1]) : null);
        failing.add(rel);
        say({ build: { file: rel, ok: false, message: first.slice(0, 300), line: Number.isInteger(line) ? line : null } });
      }
      throw err;
    }
  };
}

// Words from the Matryoshka server, one JSON line each.
let heard = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  const parts = (heard + chunk).split('\n');
  heard = parts.pop() ?? '';
  for (const line of parts) {
    let word = null;
    try {
      word = JSON.parse(line);
    } catch {
      continue;
    }
    if (word?.reset) void api?.reset();
  }
});
process.stdin.on('close', () => void stop(0));
process.stdin.on('error', () => void stop(0));
process.stdin.resume();
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void stop(0));
try {
  if (!Number.isInteger(port) || port <= 0) throw new Error('No port given.');
  process.chdir(root);
  // The app's own vite.config leaves its server to us (see the template's vite.config.ts).
  process.env.MATRYOSHKA_RUNNER = '1';
  api = backend(root);
  const require = createRequire(path.join(root, 'package.json'));
  const vite = await import(pathToFileURL(require.resolve('vite')).href);
  // Vite's own parser (it comes with Vite, wherever npm put it).
  const parser = async () => {
    const { parseAst } = await import(pathToFileURL(createRequire(require.resolve('vite')).resolve('rolldown/parseAst')).href);
    return (code) => parseAst(code, { lang: 'tsx' });
  };
  server = await vite.createServer({
    root,
    clearScreen: false,
    server: { host: '127.0.0.1', port, strictPort: true, open: false },
    plugins: [bridge(workspace), styles(), sources(root, parser), api],
  });
  watchBuilds(server, root);
  await server.listen();
  say({ ready: true, port, vite: vite.version ?? null });
} catch (err) {
  const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : null;
  const message = err instanceof Error ? err.message : String(err);
  say({ error: { code: /EADDRINUSE|already in use/i.test(`${code} ${message}`) ? 'EADDRINUSE' : code, message } });
  await stop(1);
}
}
