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
/** How often a file that does not build is looked at again, in case its next save was never told (watchBuilds). */
const LOOK_AGAIN_MS = 250;

/** The page's side of the conversation with the workspace. Runs in the app, only inside the workspace's frame. */
export function bridgeSource(workspaceOrigin, options = {}) {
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
    } else if (message.type === 'window') {
      setWindowed(message.on === true);
    } else if (message.type === 'scroll') {
      if (!windowed || !Number.isFinite(message.y)) return;
      toldY = Math.max(0, Math.round(message.y));
      window.scrollTo({ top: toldY, left: 0, behavior: 'instant' });
    }
  });

  // ---- shown as a window
  //
  // The workspace normally makes the frame as tall as the page and scrolls past it. A page with
  // a part fixed to the window (a 3D scene behind the page) is shown in a frame of a window's
  // height instead. The workspace still does the scrolling, so that what it draws over the page
  // keeps its place: it says how far, and the page is put there. The page is not scrolled by the
  // mouse here; when it moves by itself (a press that scrolls to a part), the workspace is told.
  let windowed = false;
  let toldY = 0;
  let still = null;
  const setWindowed = (on) => {
    windowed = on;
    if (on && !still) {
      still = document.createElement('style');
      still.textContent = 'html { overflow: hidden !important; }';
    }
    if (on) document.head.appendChild(still);
    else if (still) still.remove();
    lastHeight = -1;
    report();
  };
  window.addEventListener(
    'scroll',
    () => {
      if (!windowed) return;
      const y = Math.round(window.scrollY);
      if (Math.abs(y - toldY) > 1) post({ type: 'scrolled', y });
    },
    { passive: true },
  );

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
    // A part of a drawing.
    if (el.ownerSVGElement) return 'image';
    if (el.localName === 'input') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'button' || type === 'submit' || type === 'reset') return 'button';
      return type === 'checkbox' || type === 'radio' ? 'choice' : 'field';
    }
    return KINDS[el.localName] || 'area';
  };
  const fileIn = (value) => {
    const m = /^(.*):([0-9]+):([0-9]+)$/.exec(value || '');
    return m ? m[1] : null;
  };
  const folderOf = (file) => (file ? file.slice(0, file.lastIndexOf('/') + 1) : null);
  /**
   * A drawing counts as one thing when one file draws it. One that is put together from several
   * (the world of a scroll story, where each thing is a file of its own) is taken by its parts:
   * the nearest group around what the mouse is on that the same file wrote. What the drawing's
   * own kit draws inside it (the files beside the one that holds the <svg>) is not a part by
   * itself: it belongs to whoever used it.
   */
  const partOf = (el, top) => {
    const kit = folderOf(fileIn(top.getAttribute('data-mx')));
    if (!kit) return null;
    let found = null;
    for (let at = el; at && at !== top; at = at.parentElement) {
      const used = at.getAttribute('data-mx-at');
      const written = at.getAttribute('data-mx');
      if (!used && (!written || folderOf(fileIn(written)) === kit)) continue;
      const file = fileIn(used || written);
      if (!file) continue;
      if (!found) found = { el: at, file };
      else if (file !== found.file) break;
      if (at.localName === 'g') return at;
    }
    return found ? found.el : null;
  };
  /** The element a press or the mouse is on: the nearest one that says where it came from. */
  const marked = (node) => {
    let el = node instanceof Element ? node : node && node.parentElement;
    if (!el) return null;
    let top = el;
    while (top.ownerSVGElement) top = top.ownerSVGElement;
    if (top !== el) {
      const part = partOf(el, top);
      if (part) return part;
    }
    return top.closest('[data-mx], [data-mx-at]');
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

  // ---- a 3D scene (react-three-fiber)
  //
  // The things of a scene are not elements of the page. Each says where it came from in
  // userData.mx (see the dev server's marking), and where it is on the page is worked out
  // from the scene's camera. three.js is never imported here: its classes are taken from the
  // scene's own objects, so this is the same three.js the app runs.
  let roots3d = null;
  const SOURCE = /^(.*):([0-9]+):([0-9]+)$/;
  const scenes3d = () => {
    const out = [];
    if (!roots3d) return out;
    roots3d.forEach((root, canvas) => {
      try {
        const state = root.store.getState();
        if (canvas && canvas.isConnected && state && state.scene && state.camera) out.push({ canvas, scene: state.scene, camera: state.camera, state });
      } catch (err) {}
    });
    return out;
  };
  // Where it is used, when a part passed that on (userData.mxAt), before where it is written.
  const mark3 = (o) => {
    const data = o.userData || {};
    const value = typeof data.mxAt === 'string' && SOURCE.test(data.mxAt) ? data.mxAt : data.mx;
    return typeof value === 'string' && SOURCE.test(value) ? value : null;
  };
  const shown3 = (o) => {
    for (let p = o; p; p = p.parent) if (p.visible === false) return false;
    return true;
  };
  const inScene3 = (o) => {
    let top = o;
    while (top.parent) top = top.parent;
    return scenes3d().some((sc) => sc.scene === top);
  };
  const tag3 = (o) => 'three-' + (String(o.type || 'object').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'object');
  let Box3 = null;
  const box3Class = (scene) => {
    if (Box3) return Box3;
    scene.traverse((o) => {
      if (Box3 || !o.geometry || typeof o.geometry.computeBoundingBox !== 'function') return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      if (o.geometry.boundingBox) Box3 = o.geometry.boundingBox.constructor;
    });
    return Box3;
  };
  /** Where a thing of a scene is in the window: the box around it as the camera sees it, cut to the canvas. Null when it is out of sight. */
  const seen3 = (sc, o) => {
    const B = box3Class(sc.scene);
    if (!B || !shown3(o)) return null;
    const rect = sc.canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    try {
      const b = new B().setFromObject(o);
      // A group with nothing in it yet (a piece's placeholder) still has a place: a small box where it stands.
      if (b.isEmpty()) {
        if (!o.isGroup && o.type !== 'Object3D') return null;
        o.getWorldPosition(b.min);
        b.max.copy(b.min).addScalar(0.2);
        b.min.addScalar(-0.2);
      }
      const v = new sc.camera.position.constructor();
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      let front = 0;
      for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(sc.camera.matrixWorldInverse);
        // Behind the camera.
        if (v.z > -0.0001) continue;
        front += 1;
        v.applyMatrix4(sc.camera.projectionMatrix);
        x0 = Math.min(x0, v.x);
        x1 = Math.max(x1, v.x);
        y0 = Math.min(y0, v.y);
        y1 = Math.max(y1, v.y);
      }
      if (front === 0) return null;
      // Partly behind the camera: it reaches the edges of what is seen.
      if (front < 8) {
        x0 = -1;
        y0 = -1;
        x1 = 1;
        y1 = 1;
      }
      x0 = Math.max(-1, x0);
      y0 = Math.max(-1, y0);
      x1 = Math.min(1, x1);
      y1 = Math.min(1, y1);
      if (x1 - x0 <= 0 || y1 - y0 <= 0) return null;
      return [rect.left + ((x0 + 1) / 2) * rect.width, rect.top + ((1 - y1) / 2) * rect.height, rect.left + ((x1 + 1) / 2) * rect.width, rect.top + ((1 - y0) / 2) * rect.height];
    } catch (err) {
      return null;
    }
  };
  /** Every thing of every scene that says where it came from. */
  const things3 = () => {
    const out = [];
    for (const sc of scenes3d()) {
      sc.scene.traverse((o) => {
        const source = out.length < 600 ? mark3(o) : null;
        if (source) out.push({ sc, o, source });
      });
    }
    return out;
  };
  const describe3 = (t) => {
    const b = seen3(t.sc, t.o);
    const box = b ? [Math.round(b[0] + window.scrollX), Math.round(b[1] + window.scrollY), Math.round(b[2] - b[0]), Math.round(b[3] - b[1])] : [0, 0, 0, 0];
    return { source: t.source, tag: tag3(t.o), as: 'object', text: String(t.o.name || '').replace(GAPS, ' ').trim().slice(0, 60), box };
  };
  const CLEAR = /^transparent$|^rgba[(][^)]*,[ ]*0[)]$|[/][ ]*0[)]$/;
  /** The thing of a scene under a point of the window, where nothing of the page covers the scene. */
  const thingAt = (x, y) => {
    const list = scenes3d();
    if (list.length === 0) return null;
    let sc = null;
    for (const el of document.elementsFromPoint(x, y)) {
      sc = list.find((s) => s.canvas === el) || null;
      if (sc) break;
      if (el === document.documentElement || el === document.body) continue;
      // Words, a button or a picture over the scene are what was meant. An empty stretch of a section is not.
      if (kind(el) !== 'area') return null;
      const style = getComputedStyle(el);
      if (style.backgroundImage !== 'none' || !CLEAR.test(style.backgroundColor)) return null;
    }
    // A scene that lies behind the page takes no presses itself (the page hands them on), so it
    // is not among the elements at the point: then it is the one whose canvas is there.
    if (!sc) {
      sc = list.find((s) => {
        const r = s.canvas.getBoundingClientRect();
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && getComputedStyle(s.canvas.parentElement || s.canvas).pointerEvents === 'none';
      }) || null;
    }
    if (!sc) return null;
    try {
      const rect = sc.canvas.getBoundingClientRect();
      const ray = new sc.state.raycaster.constructor();
      // Dust and thin lines are caught only when the point is really on them: a speck in the air
      // in front of a thing is not what was pressed.
      if (ray.params.Points) ray.params.Points.threshold = 0.012;
      if (ray.params.Line) ray.params.Line.threshold = 0.03;
      ray.setFromCamera(new sc.state.pointer.constructor(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2), sc.camera);
      for (const hit of ray.intersectObjects(sc.scene.children, true)) {
        if (!shown3(hit.object)) continue;
        for (let o = hit.object; o; o = o.parent) {
          const source = mark3(o);
          if (source) return { sc, o, source };
        }
      }
    } catch (err) {}
    return null;
  };
  // What a press or the mouse is on: a thing of a scene ({ o }) or an element of the page ({ el }).
  const under = (event) => {
    const thing = thingAt(event.clientX, event.clientY);
    if (thing) return thing;
    const el = marked(event.target);
    return el ? { el } : null;
  };
  const sameThing = (a, b) => (a && b ? (a.o ? a.o === b.o : a.el === b.el) : a === b);
  const describeThing = (t) => (t.o ? describe3(t) : describe(t.el));
  const stillThere = (t) => (t.o ? inScene3(t.o) : t.el.isConnected);
  ${options.three ? "import('@react-three/fiber').then((m) => { roots3d = m._roots || null; }).catch(() => {});" : ''}

  let picking = false;
  let hovered = null;
  let seenAt = null;
  let moved3 = 0;
  let cross = null;
  const setPicking = (on) => {
    picking = on;
    // A game's marks over its things take presses only meanwhile (the game kit watches this).
    document.documentElement.toggleAttribute('data-mx-picking', on);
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
      // Finding the thing of a scene under the mouse casts a ray: not on every move.
      if (roots3d && roots3d.size > 0) {
        const now = performance.now();
        if (now - moved3 < 45) return;
        moved3 = now;
      }
      const thing = under(event);
      seenAt = { x: event.clientX, y: event.clientY, t: performance.now() };
      if (sameThing(thing, hovered)) return;
      hovered = thing;
      post({ type: 'hover', el: thing ? describeThing(thing) : null });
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
    // The things of a scene move. The one the mouse was shown to be on is the one meant when
    // the press comes at that same place soon after, even if it has moved on by then.
    const shown = hovered && hovered.o && seenAt && stillThere(hovered) && performance.now() - seenAt.t < 4000
      && Math.abs(event.clientX - seenAt.x) < 5 && Math.abs(event.clientY - seenAt.y) < 5;
    const thing = shown ? hovered : under(event);
    const el = thing && thing.el;
    const page = { w: document.documentElement.clientWidth, h: window.innerHeight };
    if (!thing) {
      post({ type: 'picked', el: null, x: Math.round(event.clientX + window.scrollX), y: Math.round(event.clientY + window.scrollY), ...page });
      return;
    }
    const d = describeThing(thing);
    // A press from the keyboard has no place of its own: the middle of the element.
    const mouse = event.detail > 0;
    const x = mouse ? event.clientX + window.scrollX : d.box[0] + d.box[2] / 2;
    const y = mouse ? event.clientY + window.scrollY : d.box[1] + d.box[3] / 2;
    const part = (v, from, size) => (size > 0 ? Math.min(1, Math.max(0, (v - from) / size)) : 0.5);
    // Which of the ones drawn by the same lines it is: a list's third row, a field's fifth crystal.
    const same = thing.o
      ? things3().filter((t) => t.source === d.source && tag3(t.o) === d.tag).map((t) => t.o)
      : Array.from(document.querySelectorAll('[data-mx], [data-mx-at]')).filter((o) => o.localName === d.tag && origin(o) === d.source);
    post({ type: 'picked', el: { ...d, nth: Math.max(0, same.indexOf(thing.o || el)), of: same.length, rx: part(x, d.box[0], d.box[2]), ry: part(y, d.box[1], d.box[3]) }, x: Math.round(x), y: Math.round(y), ...page });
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

  /** The same for a thing of a 3D scene: same file and kind, the nearest lines, and its turn among the ones those lines draw. */
  const again3 = (mark, things) => {
    const want = place(mark.source);
    if (!want) return null;
    let best = null;
    let least = Infinity;
    for (const t of things) {
      if (tag3(t.o) !== mark.tag) continue;
      const has = place(t.source);
      if (!has || has.file !== want.file) continue;
      const far = Math.abs(has.first - want.first);
      if (far > NEAR_LINES) continue;
      const score = far + (t.source === mark.source ? 0 : 0.5);
      if (score < least) {
        best = t;
        least = score;
      }
    }
    if (!best) return null;
    const group = things.filter((t) => tag3(t.o) === mark.tag && t.source === best.source);
    return group[Math.min(Number.isInteger(mark.nth) ? mark.nth : 0, group.length - 1)] || best;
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
    const note = (value, box) => {
      const m = /^(.*):([0-9]+):([0-9]+)$/.exec(value);
      if (!m) return;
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
    };
    for (const el of all) {
      if (el.getClientRects().length === 0) continue;
      const r = el.getBoundingClientRect();
      const box = [r.left + sx, r.top + sy, r.right + sx, r.bottom + sy];
      for (const value of origins(el)) note(value, box);
    }
    // The things of a 3D scene, where the camera sees them now.
    const things = things3();
    const seen = new Map();
    for (const t of things) {
      const b = seen3(t.sc, t.o);
      if (!b) continue;
      const box = [b[0] + sx, b[1] + sy, b[2] + sx, b[3] + sy];
      seen.set(t.o, box);
      note(t.source, box);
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
      if (mark.tag.startsWith('three-')) {
        const t = again3(mark, things);
        if (!t) continue;
        if (seen.has(t.o)) marks[mark.key] = round(seen.get(t.o));
        else unseen.push(mark.key);
        continue;
      }
      const el = again(mark, all);
      if (!el) continue;
      if (el.getClientRects().length === 0) unseen.push(mark.key);
      else marks[mark.key] = boxOf(el);
    }
    // What the mouse is on may have moved with the page, or be gone.
    let hover;
    if (picking && hovered) {
      if (!stillThere(hovered)) hovered = null;
      hover = hovered ? describeThing(hovered) : null;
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
  // It ends as the element is, not at one fixed look: a shape drawn faint stays faint. What is
  // put in its place by a transform (a part of a drawing, a thing a script moves) only fades in:
  // an animated transform would take its place from it for as long as it lasts.
  drawStyle.textContent =
    '[data-mx-wait]{opacity:0 !important}' +
    '[data-mx-in]{animation:mx-in .3s ease-out both}' +
    '[data-mx-in=fade]{animation-name:mx-fade}' +
    '@keyframes mx-in{from{opacity:0;transform:translateY(3px)}}' +
    '@keyframes mx-fade{from{opacity:0}}';
  const placed = (el) => {
    if (el.ownerSVGElement) return true;
    try {
      return getComputedStyle(el).transform !== 'none';
    } catch (err) {
      return false;
    }
  };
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
        el.setAttribute('data-mx-in', placed(el) ? 'fade' : '');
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
      if (!parse || !/\.[jt]sx?$/.test(file) || OUTSIDE.test(file)) return null;
      const rel = path.relative(root, file).split(path.sep).join('/');
      if (rel.startsWith('..') || path.isAbsolute(rel) || /["\\<>{}:]/.test(rel)) return null;
      // The parts of a game are not elements: each is told where it was written.
      const parts = markParts(code, rel);
      if (!/\.[jt]sx$/.test(file)) return parts;
      const marked = mark(parse, parts ? parts.code : code, rel);
      return marked ?? parts;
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
// Every plain name the page itself can draw (HTML and SVG). Any other plain name (`mesh`, `group`,
// `meshStandardMaterial`) belongs to a 3D scene: it is not an element of the page, so it cannot
// carry an attribute. It is marked on the thing it makes instead, as `userData.mx`, which
// react-three-fiber sets from `userData-mx`. Written last, so a `userData` of the app's own does not replace it.
const PAGE_TAGS = new Set(
  ('a abbr address area article aside audio b base bdi bdo blockquote body br button canvas caption cite code col colgroup data datalist dd del details dfn dialog div dl dt em embed ' +
    'fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd label legend li link main map mark menu meta meter nav noscript object ol ' +
    'optgroup option output p picture pre progress q rp rt ruby s samp script search section select slot small source span strong style sub summary sup table tbody td template textarea ' +
    'tfoot th thead time title tr track u ul var video wbr ' +
    'svg circle clipPath defs desc ellipse feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood ' +
    'feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence filter foreignObject ' +
    'g image line linearGradient marker mask metadata mpath path pattern polygon polyline radialGradient rect stop switch symbol text textPath tspan use view animate animateMotion animateTransform set'
  ).split(' '),
);
/** `div` and `my-element` are the page's; `mesh` is a scene's. */
export const ofThePage = (name) => name.includes('-') || PAGE_TAGS.has(name);

/**
 * A game's parts (`export const Slimes: Part = {`) are given the file and lines they are written
 * in, as `__mx`. The game kit passes that on to the things each part makes, so a memo left on
 * a thing of the game, and the pointer of the agent writing the part, find their place.
 */
export function markParts(code, rel) {
  const START = /^export const [A-Za-z_$][\w$]*\s*:\s*Part\s*=\s*\{/gm;
  const inserts = [];
  for (let m = START.exec(code); m; m = START.exec(code)) {
    const open = m.index + m[0].length;
    // To the brace that closes it, or the end of the file when the braces do not add up (a brace inside a string).
    let depth = 1;
    let end = open;
    while (end < code.length && depth > 0) {
      const ch = code[end++];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }
    const line = (pos) => code.slice(0, pos).split('\n').length;
    inserts.push([open, ` __mx: "${rel}:${line(m.index)}:${line(depth === 0 ? end - 1 : code.length - 1)}",`]);
  }
  if (inserts.length === 0) return null;
  let out = code;
  for (const [pos, text] of inserts.reverse()) out = out.slice(0, pos) + text + out.slice(pos);
  return { code: out, map: null };
}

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
        const scene = /^[a-z]/.test(name.name) && !ofThePage(name.name);
        const attr = scene ? 'userData-mx' : /^[a-z]/.test(name.name) ? 'data-mx' : 'data-mx-at';
        const has = (opening.attributes ?? []).some((a) => a.type === 'JSXAttribute' && a.name?.name === attr);
        // A scene's mark goes after everything else the element is given: before its closing `>` or `/>`.
        const close = opening.selfClosing ? code.lastIndexOf('/', opening.end - 1) : opening.end - 1;
        const at = scene && Number.isInteger(opening.end) && close > name.end ? close : name.end;
        if (!has) inserts.push([at, ` ${attr}="${rel}:${line(node.start)}:${line(Math.max(node.start, node.end - 1))}"${at === name.end ? '' : ' '}`]);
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

function bridge(workspaceOrigin, root) {
  return {
    name: 'matryoshka-bridge',
    apply: 'serve',
    resolveId(id) {
      return id === BRIDGE_PATH ? id : null;
    },
    load(id) {
      // With a 3D scene's packages in the project, the page can also say where the things of a scene are.
      return id === BRIDGE_PATH ? bridgeSource(workspaceOrigin, { three: fs.existsSync(path.join(root, 'node_modules', '@react-three', 'fiber', 'package.json')) }) : null;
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
        answer(503, JSON.stringify({ error: status === 'starting' ? 'The app server is starting again.' : 'The app server is not running.' }));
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

/**
 * The packages the dev server prepares at the start, of those the project has: every one a
 * piece may be the first to import. (React is prepared by its own plugin.)
 *
 * Left to itself the dev server prepares a package when the first file that uses it is saved.
 * Preparing one then also rewrites React under the open page: for a moment the app runs two
 * copies of it, stops with "Invalid hook call", and is loaded again under the user.
 */
export function prepared(root) {
  const installed = (name) => fs.existsSync(path.join(root, 'node_modules', ...name.split('/'), 'package.json'));
  return [
    // The icons of the design guide.
    'lucide-react',
    // The packages and the kit of a 3D scene.
    ...(installed('@react-three/fiber')
      ? [
          'three', '@react-three/fiber', '@react-three/postprocessing', 'postprocessing', '@react-three/rapier',
          'three/examples/jsm/environments/RoomEnvironment.js', 'three/examples/jsm/geometries/RoundedBoxGeometry.js', 'three/examples/jsm/utils/BufferGeometryUtils.js',
          'three/examples/jsm/loaders/GLTFLoader.js', 'three/examples/jsm/loaders/HDRLoader.js', 'three/examples/jsm/utils/SkeletonUtils.js', 'three/examples/jsm/objects/Reflector.js',
        ]
      : []),
  ].filter((name) => name.includes('/examples/') || installed(name));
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
  // The files that do not build, each with what was on disk when the build that failed began.
  const failing = new Map();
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
  /** A file as it is on disk now: another save gives another answer. Null when it is not there. */
  const onDisk = (rel) => {
    try {
      const stat = fs.statSync(path.join(root, rel));
      return `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
    } catch {
      return null;
    }
  };
  // The watcher tells of one change of a file in 50 ms and drops a second one for good. A file
  // saved wrong and then right again that fast would stay failed: the page is never told to load
  // it again, and the workspace would send an agent to an error that is no longer in the file.
  // So a file that does not build is looked at until it does. When it is no longer the file
  // whose build failed, the change is told here, as the watcher would have told it.
  let looking = null;
  const look = () => {
    for (const [rel, was] of failing) {
      const now = onDisk(rel);
      if (now === null || now === was) continue;
      failing.set(rel, now);
      dev.watcher?.emit('change', path.join(root, rel));
    }
  };
  const transform = env.transformRequest.bind(env);
  env.transformRequest = async (url, ...rest) => {
    const asked = inProject(path.join(root, String(url).split('?')[0]));
    // Before the build reads the file: a save after this is one the build may not have seen.
    const was = asked ? onDisk(asked) : null;
    try {
      const result = await transform(url, ...rest);
      if (asked && failing.delete(asked)) say({ build: { file: asked, ok: true } });
      if (failing.size === 0 && looking) {
        clearInterval(looking);
        looking = null;
      }
      return result;
    } catch (err) {
      const rel = inProject(err?.id ?? err?.loc?.file) ?? asked;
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
        failing.set(rel, (rel === asked ? was : null) ?? onDisk(rel));
        if (!looking) {
          looking = setInterval(look, LOOK_AGAIN_MS);
          looking.unref();
        }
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
  const ready = prepared(root);
  server = await vite.createServer({
    root,
    clearScreen: false,
    server: { host: '127.0.0.1', port, strictPort: true, open: false },
    plugins: [bridge(workspace, root), styles(), sources(root, parser), api],
    ...(ready.length > 0 ? { optimizeDeps: { include: ready } } : {}),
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
