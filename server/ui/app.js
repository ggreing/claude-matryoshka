// Matryoshka workspace. Shows the state the server sends and posts what the user does.
// No inline styles or scripts in the markup: the page is served with a strict content security
// policy. Positions on the timeline are therefore set from script after the markup is in place.

import { LANGS, LANG_NAMES, T, isSaid, lang, said, setLang, translatePage } from './i18n.js';

const token = new URLSearchParams(location.search).get('t') ?? '';
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** What kind of error a check is about. */
const sourceWord = (source) => (source === 'build' ? T('빌드 오류') : source === 'backend' ? T('서버 오류') : T('실행 오류'));

/** Replace an element's content only when it changed, so focus, hover and scroll survive frequent updates. */
const lastHtml = new WeakMap();
function setHtml(el, html) {
  if (lastHtml.get(el) === html) return false;
  lastHtml.set(el, html);
  // What had the keyboard focus is found again in the new markup, by its id or its data attributes.
  const active = el.contains(document.activeElement) ? focusKey(document.activeElement) : null;
  el.innerHTML = html;
  if (active) el.querySelector(active)?.focus({ preventScroll: true });
  return true;
}
function focusKey(node) {
  if (node.id) return `#${CSS.escape(node.id)}`;
  const data = Object.entries(node.dataset)
    .map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`)
    .join('');
  return data ? node.tagName.toLowerCase() + data : null;
}

const STAGE_NAMES = { planning: T('기획'), design: T('디자인'), develop: T('개발') };
const PIECE_STATUS = { waiting: T('대기'), building: T('만드는 중'), polishing: T('다듬는 중'), done: T('끝') };
const SPAN_NAMES = { plan: T('기획서'), write: T('쓰기'), polish: T('다듬기'), memo: T('내 메모'), redo: T('결정 변경'), check: T('점검 고침') };
const QUESTIONS = [
  { key: 'pace', title: T('무엇이 더 중요한가요?'), options: [['fast', T('빨리 완성')], ['balanced', T('균형')], ['quality', T('완성도')]], use: T('조각을 얼마나 다듬을지, 대리인이 얼마나 확신해야 그냥 진행할지에 씁니다') },
  { key: 'mood', title: T('어떤 분위기를 원하나요?'), options: [['warm', T('따뜻하고 친근')], ['minimal', T('깔끔하고 미니멀')], ['bold', T('선명하고 대담')]], use: T('디자인 단계의 색, 글꼴, 배치를 고를 때 씁니다') },
  { key: 'scope', title: T('기능은 어느 쪽이 좋나요?'), options: [['minimal', T('꼭 필요한 것만')], ['moderate', T('적당히')], ['rich', T('풍부하게')]], use: T('기획 단계에서 기능을 넣을지 뺄지 고를 때 씁니다') },
];
const SPAWN_GRACE_MS = 120000;
const NOW_AT = 0.9; // where "now" sits on the timeline once the window is full
const CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';
const COMMAND = '/matryoshka:start';
/** The one address this page was allowed to show in a frame when it was served. */
const FRAMED = document.querySelector('meta[name="mx-preview"]')?.content ?? '';
/** The widths the app can be looked at in, each with the window height a page of that width is measured at. */
const WIDTHS = { desktop: { w: 1280, h: 800 }, phone: { w: 390, h: 844 } };

let state = null;
/** The app being built: installing, starting, up at an address, or failed and why. Null when the server shows none. */
let preview = null;
/** Server clock minus this browser's clock, so elapsed times do not depend on the user's clock. */
let skew = 0;
let connected = false;
let everConnected = false;
/** The server turned the address down: a wrong or missing access token. */
let refused = false;
let lostAt = 0;
const ui = {
  /** What the user is writing on the steps of the plan, before it is sent: step id -> question id (or "note") -> text. */
  brief: {},
  briefSeen: 0,
  tab: null,
  tabChosen: false,
  /** The record tab: what the server last said, and whether it is being asked. */
  record: { data: null, loading: false, failed: false, asked: '', at: 0, timer: 0 },
  /** I pressed finish on this page: show me the record once it is finished. */
  wantRecord: false,
  sawPieces: false,
  sawApp: false,
  boardStage: null,
  boardStageChosen: false,
  /** Where the next memo goes: null for the whole thing, or { piece } / { label } / { label, request }. */
  target: null,
  /** The API tab: the request opened, and what was sent and answered for those asked for. */
  api: { open: null, detail: {} },
  answers: { pace: 'auto', mood: 'auto', scope: 'auto' },
  allDecisions: false,
  window: 300,
  /** Where the user moved the timeline to: the time standing where "now" would. Null follows now. */
  tlAt: null,
  /** The timeline as last drawn, for moving it. */
  tl: null,
  hot: null,
  /** The memo under the mouse in the list, and the one whose number on the page was just pressed. */
  hotMemo: null,
  litMemo: null,
  copied: 0,
};

// ---------------------------------------------------------------- server

async function post(route, body) {
  const res = await fetch(route, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-mx-token': token },
    body: JSON.stringify(body ?? {}),
  }).catch(() => {
    throw new Error(T('서버에 닿지 못했습니다. 다시 연결되면 한 번 더 해 주세요.'));
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    throw new Error(detail.error ? T('반영하지 못했습니다: {why}', { why: said(detail.error) }) : `${T('반영하지 못했습니다')} (${res.status})`);
  }
  return res.json();
}

function connect() {
  const source = new EventSource(`/api/events?t=${encodeURIComponent(token)}`);
  let opened = false;
  source.onopen = () => (opened = true);
  source.addEventListener('state', (event) => {
    const data = JSON.parse(event.data);
    state = data.state;
    preview = data.preview ?? null;
    // The app moved to another address (its port was taken): only a page served anew may frame it.
    if (preview?.origin && preview.origin !== FRAMED && sessionStorage.getItem('mx-framed') !== preview.origin) {
      sessionStorage.setItem('mx-framed', preview.origin);
      location.reload();
      return;
    }
    skew = Date.parse(data.now) - Date.now();
    connected = true;
    everConnected = true;
    render();
  });
  source.onerror = () => {
    if (connected) lostAt = Date.now();
    connected = false;
    // The browser retries by itself unless the server answered with a refusal; then it gives up for good.
    if (source.readyState === EventSource.CLOSED) {
      if (!opened && !everConnected) refused = true;
      else setTimeout(connect, 3000);
    }
    render();
  };
}

const serverNow = () => Date.now() + skew;
/** The moment the screen shows: frozen at the last word from the server while the connection is down. */
const shownNow = () => (connected || !lostAt ? serverNow() : lostAt + skew);

// ---------------------------------------------------------------- words and numbers

const nn = (n) => String(n).padStart(2, '0');
const agentName = (n) => (n ? T('에이전트 {n}', { n: nn(n) }) : T('작업자'));
const av = (n) => (n ? `<i class="an a${n}${n > 10 ? ' twin' : ''}">${nn(n)}</i>` : `<b>${T('작업자')}</b>`);
/** Seconds since the project started, for a timestamp. */
const at = (iso) => Math.max(0, (Date.parse(iso) - Date.parse(state.createdAt)) / 1000);
function clock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const ss = String(s % 60).padStart(2, '0');
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
function dur(sec) {
  const s = Math.max(1, Math.round(sec));
  if (s < 60) return T('{s}초', { s });
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? T('{m}분 {s}초', { m, s: s % 60 }) : T('{m}분', { m });
  return T('{h}시간 {m}분', { h: Math.floor(m / 60), m: m % 60 });
}

function memoNumbers() {
  const map = new Map();
  let n = 0;
  // A part of a memo the Worker handed on to a screen goes by that memo's number.
  for (const t of state.tasks) if (t.kind === 'memo') map.set(t.id, t.from ? map.get(t.from) : ++n);
  return map;
}
const pieceById = (id) => state.pieces.find((p) => p.id === id);
/** A memo the user left (not a part of one the Worker handed on to a screen). */
const ownMemo = (t) => t.kind === 'memo' && !t.from;
/**
 * A memo as the user should see it: the Worker may have resolved its shared part while the
 * screens' parts it handed on are still being made. It is done when they are.
 */
function withParts(t) {
  const parts = state.tasks.filter((x) => x.from === t.id);
  if (t.status !== 'done' || parts.length === 0) return t;
  const open = parts.find((x) => x.status === 'working') ?? parts.find((x) => x.status !== 'done');
  if (open) return { ...open, id: t.id, text: t.text, anchor: t.anchor, createdAt: t.createdAt, from: undefined };
  const doneAt = parts.reduce((a, x) => (Date.parse(x.doneAt) > Date.parse(a) ? x.doneAt : a), t.doneAt);
  return { ...t, doneAt, summary: [t.summary, ...parts.map((x) => x.summary)].filter(Boolean).join(' ') };
}
const optionLabel = (d, key) => `${key} ${d.options.find((o) => o.key === key)?.label ?? ''}`.trim();
const isUnsure = (d) => d.status === 'needs_user' || d.flags.includes('unsure');
const planning = () => state.stage === 'start' || state.stage === 'planning';
const buildStage = () => (state.stage === 'design' || state.stage === 'develop' ? state.stage : state.stage === 'done' ? 'develop' : null);

/** Where a memo was left, in words. */
function whereOf(task) {
  const piece = task.piece ? pieceById(task.piece) : null;
  // A memo left by pressing the page also says which element: "홈 › 메인 소개 › 버튼 · 예약하기".
  // And one left on a request in the API tab, which request: "API › 빵 목록 API › GET /api/breads · 500".
  const el = (task.anchor?.source && task.anchor.tag) || task.anchor?.request ? (task.anchor.label ?? null) : null;
  if (piece) return `${piece.screen} › ${piece.name}${el && el !== piece.name ? ` › ${el}` : ''}`;
  if (el && task.anchor.screen) return `${task.anchor.screen} › ${el}`;
  return task.anchor?.label ?? T('전체');
}
/** What a task is called on the timeline and in the lists. */
/** Where a check's error was seen: "빌드 오류 · src/components/Hero.tsx 12줄". */
function checkWhere(t) {
  const kind = sourceWord(t.check?.source);
  const at = t.file ? ` · ${t.file}${t.check?.line ? ` ${T('{n}줄', { n: t.check.line })}` : ''}` : t.anchor?.screen ? ` · ${T('{name} 화면', { name: t.anchor.screen })}` : '';
  return kind + at;
}

function taskName(task, numbers) {
  if (task.kind === 'memo') return T('메모 {n}', { n: numbers.get(task.id) });
  if (task.kind === 'redo') return T('결정 변경');
  if (task.kind === 'sync') return T('계약 변경');
  return T('점검 고침');
}

/** What one agent is doing now: the piece or task it holds, a line of words, and what was counted. */
function agentLine(n, numbers) {
  const a = state.agents.find((x) => x.n === n);
  const task = state.tasks.find((t) => t.status === 'working' && t.agent === n);
  const piece = state.pieces.find((p) => p.agent === n && (p.status === 'building' || p.status === 'polishing'));
  const span = state.spans.findLast((x) => x.agent === n && x.to === null);
  const count = T('수정 {n}', { n: span ? span.edits.length : 0 });
  // Only questions about what it holds now: one left behind by an agent that ended does not count.
  const pending = state.decisions.filter((d) => d.askedBy === n && d.status !== 'decided' && (d.piece ?? null) === (piece?.id ?? null));
  const asking = pending.some((d) => d.status === 'needs_user') ? T('내 답을 기다리는 중') : pending.length ? T('대리인에게 묻는 중') : '';
  const next = state.tasks.find((t) => t.status === 'waiting' && t.kind === 'memo' && t.file && piece && t.file === piece.file);
  const tail = next ? ` · ${T('다음은 메모 {n}', { n: numbers.get(next.id) })}` : '';
  if (a?.live && task) {
    const target = task.piece ? pieceById(task.piece)?.name : null;
    const what = task.kind === 'memo' ? T('메모 {n} 고치는 중', { n: numbers.get(task.id) }) : task.kind === 'redo' ? T('바뀐 결정대로 다시 만드는 중') : task.kind === 'sync' ? T('바뀐 계약에 맞추는 중') : T('점검에서 나온 오류를 고치는 중');
    return { name: target ?? (task.kind === 'memo' ? T('전체') : taskName(task, numbers)), st: what, pg: task.kind === 'memo' ? T('메모') : count, cls: task.kind === 'memo' || task.kind === 'redo' ? ' is-memo' : '' };
  }
  if (a?.live && piece) {
    const doing = piece.status === 'polishing' ? T('다듬기') : '';
    const st = asking || [doing, a.say || (doing ? '' : T('만드는 중'))].filter(Boolean).join(' · ');
    return { name: piece.name, st: st + tail, pg: count, cls: asking ? ' is-ask' : '' };
  }
  if (a?.live) return { name: T('맡은 것 없음'), st: asking || T('다음 일을 받는 중'), pg: '', cls: ' is-idle' };
  if (a?.spawnedAt && serverNow() - Date.parse(a.spawnedAt) < SPAWN_GRACE_MS) return { name: T('시작하는 중'), st: T('작업자가 부르는 중'), pg: '', cls: ' is-idle' };
  const last = state.spans.findLast((x) => x.agent === n);
  if (n > state.settings.agents) return { name: T('빠짐'), st: T('에이전트 수를 줄여서 빠졌습니다'), pg: T('쉼'), cls: ' gone' };
  if (!last) return { name: T('쉬는 중'), st: planning() ? T('디자인 단계부터 일합니다') : T('일이 생기면 작업자가 부릅니다'), pg: T('쉼'), cls: ' is-idle' };
  return { name: spanName(last, numbers), st: T('끝냈습니다'), pg: T('끝'), cls: ' is-idle' };
}
function spanName(span, numbers) {
  if (span.kind === 'plan') return T('기획서');
  if (span.kind === 'write' || span.kind === 'polish') return pieceById(span.target)?.name ?? T('조각');
  const task = state.tasks.find((t) => t.id === span.target);
  if (!task) return SPAN_NAMES[span.kind];
  const piece = task.piece ? pieceById(task.piece) : null;
  return `${taskName(task, numbers)}${piece ? ` · ${piece.name}` : ''}`;
}

// ---------------------------------------------------------------- render

function render() {
  const app = $('app');
  if (!state) {
    app.dataset.view = everConnected ? 'none' : 'loading';
    $('blank-text').textContent = everConnected
      ? T('아직 프로젝트가 없습니다. Claude Code에서 {command} "만들고 싶은 것"을 실행하세요.', { command: COMMAND })
      : !token || refused
        ? T('이 주소로는 열 수 없습니다. Claude Code가 알려 준 주소로 다시 열어 주세요.')
        : T('불러오는 중…');
    return;
  }
  app.dataset.view = 'work';
  app.classList.toggle('off', !connected);
  app.classList.toggle('paused', state.paused);
  app.classList.toggle('rest', state.resting && !state.finished);
  document.title = `${state.request.slice(0, 30)} · Matryoshka`;
  const numbers = memoNumbers();
  renderTop();
  renderPreview(numbers);
  renderMine(numbers);
  renderTimeline(numbers);
  renderFeed(numbers);
  syncHands();
  drawBroke();
  tellPick();
  syncPins();
  lookSoon();
}

function renderTop() {
  $('request').textContent = state.request;
  $('request').title = state.request;
  const order = ['planning', 'design', 'develop'];
  const now = state.stage === 'done' ? 3 : Math.max(0, order.indexOf(state.stage));
  setHtml($('stages'), order
    .map((s, i) => `<li class="${i < now ? 'past' : i === now ? 'now' : ''}"${i === now ? ' aria-current="step"' : ''}>${STAGE_NAMES[s]}</li>`)
    .join(''));
  $('finish').disabled = state.finished;
  $('finish').textContent = state.finished ? T('완료함') : T('완료');

  const band = $('band');
  let html = '';
  let calm = false;
  if (!connected && state.finished) {
    // After finish the session may simply have ended: that is not a fault, and nothing is being retried in vain.
    calm = true;
    html = `<b>${T('완료했습니다')}</b><span>${T('Claude Code 세션이 끝나 연결이 닫혔습니다. 화면과 기록은 마지막 모습이고, 만든 것은 프로젝트 폴더에 있습니다.')}</span><span>${T('더 고치려면 같은 폴더에서 {command} 를 다시 실행하세요.', { command: `<code>${COMMAND}</code>` })}</span>`;
  } else if (!connected) {
    html = `<b>${T('연결이 끊겼습니다')}</b><span>${T('다시 연결하는 중입니다. 화면은 끊기기 전 모습입니다.')}</span><span>${T('Claude Code를 닫았다면 같은 폴더에서 {command} 를 다시 실행하면 이어서 합니다.', { command: `<code>${COMMAND}</code>` })}</span>`;
  } else if (state.finished) {
    calm = true;
    html = `<b>${T('완료했습니다')}</b><span>${T('만든 것은 프로젝트 폴더에 있습니다. 더 고치려면 Claude Code에서 {command} 를 다시 실행하세요.', { command: `<code>${COMMAND}</code>` })}</span>`;
  }
  band.hidden = !html;
  band.classList.toggle('calm', calm);
  setHtml(band, html);
}

// ---- the cell that shows what is being made

function tabsFor() {
  const list = [];
  if (!state.profile && !state.finished) list.push('start');
  list.push('plan', 'pieces');
  if (preview) list.push('app');
  // The app's server, once the plan has one.
  if (state.plan?.api?.length) list.push('api');
  // What was made, by whom: once there is something to tell.
  if (state.pieces.length > 0) list.push('record');
  return list;
}

function renderPreview(numbers) {
  const tabs = tabsFor();
  const hasPieces = state.pieces.length > 0;
  // The tab stays where the user put it. It moves on its own only twice: off the first
  // questions once they are answered, and to the board the first time pieces exist.
  if (hasPieces && !ui.sawPieces) {
    ui.sawPieces = true;
    // Not from under someone who is still answering the first questions.
    if (!ui.tabChosen && ui.tab !== 'start') ui.tab = 'pieces';
  }
  syncFrame();
  // A third time: to the app itself, the first time it is on screen.
  if (appLive() && !ui.sawApp) {
    ui.sawApp = true;
    if (!ui.tabChosen && ui.tab !== 'start') ui.tab = 'app';
  }
  const appOpen = !planning() || preview?.status !== 'off';
  // A fourth time: to the record, when I press finish here.
  if (ui.wantRecord && state.finished) {
    ui.wantRecord = false;
    if (tabs.includes('record')) ui.tab = 'record';
  }
  if (!tabs.includes(ui.tab) || (ui.tab === 'pieces' && !hasPieces) || (ui.tab === 'app' && !appOpen)) {
    ui.tab = ui.tab === null && tabs[0] === 'start' ? 'start' : hasPieces ? 'pieces' : 'plan';
    ui.tabChosen = false;
  }

  // A fifth time: to the plan, each time the Worker puts a step of it to me.
  const rounds = (state.brief ?? []).reduce((n, x) => n + x.round, 0);
  if (rounds > ui.briefSeen) {
    ui.briefSeen = rounds;
    // Not from under someone who is still answering the first questions: the tab's name says a step waits.
    if (tabs.includes('plan') && ui.tab !== 'app' && (ui.tab !== 'start' || state.profile)) ui.tab = 'plan';
  }
  const asked = planning() ? (state.brief ?? []).filter((x) => x.status === 'asked').length : 0;
  const label = { start: T('시작 질문'), plan: asked ? T('기획서 · 답할 것 {n}', { n: asked }) : T('기획서'), pieces: T('조각'), api: 'API', record: T('기록') };
  setHtml($('tabs'), tabs
    .flatMap((id) => {
      if (id === 'app') {
        // One tab per screen of the app, once the app has said which screens it has.
        if (!appOpen) return [`<button type="button" role="tab" class="tab scr first" data-tab="app" aria-controls="appv" aria-selected="false" tabindex="-1" disabled title="${T('디자인 단계에서 앱이 뜨면 열립니다')}">${T('미리보기')}</button>`];
        // Until the app is on screen the one tab says, in a word, what it is waiting for.
        const wait = appLive() ? '' : preview.status === 'failed' ? `<span class="tn bad">${T('멈춤')}</span>` : preview.status === 'copying' || preview.status === 'installing' ? `<span class="tn">${T('설치 중')}</span>` : preview.status === 'starting' ? `<span class="tn">${T('띄우는 중')}</span>` : '';
        const screens = appLive() && pv.screens.length ? pv.screens : [{ name: T('미리보기'), path: null }];
        const here = screens.some((s) => s.path === pv.path) ? pv.path : screens[0].path;
        return screens.map((s, i) => {
          const on = ui.tab === 'app' && s.path === here;
          return `<button type="button" role="tab" class="tab scr${i ? '' : ' first'}" data-tab="app"${s.path === null ? '' : ` data-path="${esc(s.path)}"`} aria-controls="appv" aria-selected="${on}" tabindex="${on ? 0 : -1}">${esc(s.name)}${wait}</button>`;
        });
      }
      const off = id === 'pieces' && !hasPieces;
      const failing = id === 'api' ? failingNow() : 0;
      const n =
        id === 'pieces' && hasPieces
          ? `<span class="tn">${state.pieces.filter((p) => p.stage === boardStage()).length}</span>`
          : id === 'api' && (failing || preview?.api?.status === 'down')
            ? `<span class="tn bad">${preview?.api?.status === 'down' ? T('멈춤') : T('오류 {n}', { n: failing })}</span>`
            : '';
      return [`<button type="button" role="tab" class="tab${id === 'record' ? ' rtab' : ''}" data-tab="${id}" aria-controls="body" aria-selected="${ui.tab === id}" tabindex="${ui.tab === id ? 0 : -1}"${off ? ` disabled title="${T('디자인 단계에서 조각을 나누면 열립니다')}"` : ''}>${label[id]}${n}</button>`];
    })
    .join(''));

  const stage = boardStage();
  const mine = state.pieces.filter((p) => p.stage === stage);
  const done = mine.filter((p) => p.status === 'done' || p.status === 'polishing').length;
  const working = state.agents.some((a) => a.live);
  let st;
  if (state.finished) st = T('완료|상태');
  else if (state.resting) st = T('쉬는 중');
  else if (planning() && state.settings.planning === 'deep') {
    const asked = (state.brief ?? []).filter((x) => x.status === 'asked').length;
    st = asked ? T('기획 중 · 답을 기다립니다') : T('기획 중 · 다음 단계를 쓰고 있습니다');
  } else if (planning()) st = state.profile ? T('기획서 쓰는 중') : T('기획서 쓰는 중 · 답하지 않아도 진행합니다');
  else if (state.stage === 'done') st = working ? T('메모를 반영하는 중') : T('다 만들었습니다');
  else st = mine.length && done === mine.length ? T('다듬는 중') : T('{stage} 중', { stage: STAGE_NAMES[state.stage] });
  const stagesWithPieces = ['design', 'develop'].filter((s) => state.pieces.some((p) => p.stage === s));
  const seg = ui.tab === 'pieces' && stagesWithPieces.length > 1
    ? `<span class="seg" role="group" aria-label="${T('어느 단계의 조각을 볼지')}">${stagesWithPieces.map((s) => `<button type="button" data-board="${s}" aria-pressed="${stage === s}">${STAGE_NAMES[s]}</button>`).join('')}</span>`
    : '';
  const bar = mine.length
    ? `<span>${T('만든 조각 {n}', { n: `${done}/${mine.length}` })}</span><span class="pbar" aria-hidden="true">${mine
        .map((p) => `<i class="${p.status === 'done' ? 'done' : p.status === 'waiting' ? '' : `on a${p.agent}`}" title="${esc(p.name)} · ${PIECE_STATUS[p.status]}"></i>`)
        .join('')}</span>`
    : '';
  setHtml($('pv-st'), `${seg}<span class="st">${st}</span>${bar}`);

  renderApp();
  if (ui.tab === 'app') return;
  const body = $('body');
  const changedTab = body.dataset.tab !== ui.tab;
  body.dataset.tab = ui.tab;
  if (ui.tab === 'record') {
    if (!ui.record.data && !ui.record.loading) loadRecord();
    else refreshRecord();
  }
  if (setHtml(body, ui.tab === 'start' ? startSheet() : ui.tab === 'plan' ? planSheet(numbers) : ui.tab === 'record' ? recordSheet() : ui.tab === 'api' ? apiSheet() : boardSheet(numbers, stage)) && ui.tab === 'plan') fillBrief();
  if (changedTab) body.scrollTop = 0;
}

/** The stage whose pieces the board shows: the one being built, until the user picks another. */
function boardStage() {
  const have = ['design', 'develop'].filter((s) => state.pieces.some((p) => p.stage === s));
  if (ui.boardStageChosen && have.includes(ui.boardStage)) return ui.boardStage;
  ui.boardStageChosen = false;
  const now = buildStage();
  ui.boardStage = now && have.includes(now) ? now : (have.at(-1) ?? 'design');
  return ui.boardStage;
}

function startSheet() {
  const count = state.settings.agents;
  const deep = state.settings.planning === 'deep';
  const how = planning()
    ? `<section class="sec"><h3>${T('기획 방식')}</h3><div class="q"><b id="q-planning">${T('기획을 어떻게 할까요?')}</b><div class="choice" role="group" aria-labelledby="q-planning"><button type="button" data-planning="deep" aria-pressed="${deep}">${T('단계별로 함께 (깊게)')}</button><button type="button" data-planning="quick" aria-pressed="${!deep}">${T('작업자가 혼자 (빠르게)')}</button></div><small>${deep ? T('기획이 가장 오래 걸리고 가장 중요한 작업입니다. 열 단계 이상을 하나씩 쓰고, 묻고, 승인받은 뒤에야 만들기 시작합니다.') : T('작업자가 짧은 기획을 혼자 쓰고 바로 만들기 시작합니다. 결정은 대리인이 대신합니다.')}</small></div></section>`
    : '';
  return `<div class="doc"><div class="doc-h"><h1>${deep ? T('기획부터 함께 합니다') : T('작업은 이미 시작됐습니다')}</h1><p>${deep ? T('기획서 탭에 단계가 하나씩 올라옵니다. 읽고, 답하고, 승인해 주세요. 아래 세 가지는 만들 때의 기준입니다.') : T('세 가지를 알려 주시면 대리인이 그 기준으로 고릅니다. 답하지 않아도 진행합니다.')}</p></div>
    ${how}
    ${QUESTIONS.map((q, i) => `<section class="sec"><h3>${T('질문 {n}', { n: i + 1 })}</h3><div class="q"><b id="q-${q.key}">${q.title}</b><div class="choice" role="group" aria-labelledby="q-${q.key}">${[...q.options, ['auto', T('알아서')]]
      .map(([value, text]) => `<button type="button" data-q="${q.key}" data-v="${value}" aria-pressed="${ui.answers[q.key] === value}">${text}</button>`)
      .join('')}</div><small>${q.use}</small></div></section>`).join('')}
    <section class="sec"><h3>${T('에이전트')}</h3><div class="q"><b id="q-count">${T('동시에 몇 명이 만들까요?')}</b><span class="count" role="group" aria-labelledby="q-count"><button type="button" data-count="-1" aria-label="${T('에이전트 한 명 줄이기')}"${count <= 1 ? ' disabled' : ''}>−</button><output>${count}</output><button type="button" data-count="1" aria-label="${T('에이전트 한 명 늘리기')}"${count >= 20 ? ' disabled' : ''}>+</button></span><small>${T('1명에서 20명까지. 늘리면 빨리 끝나지만 구독 사용량도 그만큼 빨리 줄어듭니다. 아래 칸에서 언제든 바꿀 수 있습니다.')}</small></div></section>
    <section class="sec"><h3></h3><div class="go"><button type="button" class="ok" id="go">${T('이대로 진행')}</button><button type="button" class="tb" id="skip">${T('건너뛰기')}</button></div></section></div>`;
}

/** Memos left on one line of the plan, as number marks. */
function planMarks(label, numbers) {
  return state.tasks
    .filter((t) => t.kind === 'memo' && !t.piece && t.anchor?.label === label)
    .map((t) => `<i class="no${t.status === 'done' ? ' done' : ''}" title="${T('메모 {n}', { n: numbers.get(t.id) })}">${numbers.get(t.id)}</i>${t.status === 'done' ? '' : `<span class="new">${T('메모 {n}', { n: numbers.get(t.id) })} ${t.status === 'working' ? T('반영 중') : T('기다리는 중')}</span>`}`)
    .join('');
}
/** A step's text as the Worker wrote it: "## " lines are headings, "- " lines a list, the rest paragraphs. */
function briefBody(text) {
  const out = [];
  let list = [];
  const flush = () => { if (list.length) out.push(`<ul>${list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`); list = []; };
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (line.startsWith('- ')) { list.push(line.slice(2)); continue; }
    flush();
    if (!line) continue;
    out.push(line.startsWith('## ') ? `<h4>${esc(line.slice(3))}</h4>` : `<p>${esc(line)}</p>`);
  }
  flush();
  return out.join('');
}
function briefPanels(panels) {
  if (!panels.length) return '';
  const long = panels.some((p) => p.seconds);
  return `<div class="bf-pn"><table><thead><tr><th>#</th><th>${T('어디')}</th><th>${T('보이는 것')}</th><th>${T('하는 것')}</th><th>${T('느낌과 글')}</th>${long ? `<th>${T('길이')}</th>` : ''}</tr></thead><tbody>${panels
    .map((p) => `<tr><td class="n">${esc(p.n)}</td><td>${esc(p.where)}</td><td>${esc(p.sees)}</td><td>${esc(p.does)}</td><td>${p.feels ? esc(p.feels) : ''}${p.words ? `<q>${esc(p.words)}</q>` : ''}</td>${long ? `<td class="n">${p.seconds ? T('{n}초', { n: p.seconds }) : ''}</td>` : ''}</tr>`)
    .join('')}</tbody></table></div>`;
}
/** The pictures a step puts to the user: sketches that were drawn, pictures made of them. */
function briefPictures(pictures) {
  if (!pictures?.length) return '';
  return `<div class="bf-pic">${pictures
    .map((p, i) => `<figure><a href="/api/picture?file=${encodeURIComponent(p.file)}&t=${encodeURIComponent(token)}" target="_blank" rel="noopener"><img src="/api/picture?file=${encodeURIComponent(p.file)}&t=${encodeURIComponent(token)}" alt="${esc(p.caption || p.file)}" loading="lazy"></a><figcaption><b>${i + 1}</b> ${esc(p.caption || p.file)}</figcaption></figure>`)
    .join('')}</div>`;
}
/** The deep plan: its steps in order, each with what the Worker asks and a place to answer. */
function briefSheet() {
  const steps = state.brief ?? [];
  const open = planning();
  const tops = steps.filter((x) => !x.id.includes('-'));
  const approved = steps.filter((x) => x.status === 'approved').length;
  const secs = steps.reduce((n, x) => n + x.panels.reduce((m, p) => m + (p.seconds || 0), 0), 0);
  const panels = steps.reduce((n, x) => n + x.panels.length, 0);
  const head = `<div class="doc-h"><h1>${T('기획')}</h1><p>${T('기획이 가장 오래 걸리고 가장 중요한 작업입니다. 단계마다 읽고, 답하고, 승인해 주세요. 열 단계 이상이 모두 승인돼야 만들기 시작합니다.')}</p><p class="bf-sum">${T('단계 {n}', { n: tops.length })} · ${T('승인 {n}', { n: `${approved}/${steps.length}` })}${panels ? ` · ${T('콘티 {n}컷', { n: panels })}` : ''}${secs ? ` · ${T('{n}분 분량', { n: Math.round(secs / 6) / 10 })}` : ''}</p></div>`;
  const one = (x) => {
    const sub = x.id.includes('-');
    const mine = open && x.status !== 'approved';
    const word = x.status === 'approved' ? T('승인함') : x.status === 'answered' ? T('답함 · 작업자가 다시 쓰는 중') : T('답을 기다립니다');
    const draft = ui.brief[x.id] ?? {};
    const qs = x.questions
      .map((q) => {
        if (!mine) return `<div class="bf-q"><b>${esc(q.text)}</b><p class="bf-a">${q.answer ? esc(q.answer) : `<i>${T('답하지 않음')}</i>`}</p></div>`;
        const now = draft[q.id] ?? q.answer ?? '';
        const opts = (q.options ?? []).map((o) => `<button type="button" data-bf-step="${esc(x.id)}" data-bf-q="${esc(q.id)}" data-bf-opt="${esc(o)}" aria-pressed="${now === o}">${esc(o)}</button>`).join('');
        return `<div class="bf-q"><b id="bfl-${esc(x.id)}-${esc(q.id)}">${esc(q.text)}</b>${opts ? `<div class="choice" role="group" aria-labelledby="bfl-${esc(x.id)}-${esc(q.id)}">${opts}</div>` : ''}<textarea id="bf-${esc(x.id)}-${esc(q.id)}" data-bf-step="${esc(x.id)}" data-bf-q="${esc(q.id)}" rows="2" aria-labelledby="bfl-${esc(x.id)}-${esc(q.id)}" placeholder="${esc(opts ? T('직접 쓰기') : T('답을 써 주세요'))}"></textarea></div>`;
      })
      .join('');
    const note = mine
      ? `<div class="bf-q"><b id="bfl-${esc(x.id)}-note">${T('이 단계에 더 하고 싶은 말')}</b><textarea id="bf-${esc(x.id)}-note" data-bf-step="${esc(x.id)}" data-bf-q="note" rows="2" aria-labelledby="bfl-${esc(x.id)}-note" placeholder="${esc(T('고칠 곳, 빠진 것, 더 깊게 다뤘으면 하는 것'))}"></textarea></div><div class="go"><button type="button" class="ok" data-bf-send="${esc(x.id)}" data-bf-approve="1">${T('이 단계 승인')}</button><button type="button" class="tb" data-bf-send="${esc(x.id)}">${T('승인하지 않고 답만 보내기')}</button></div>`
      : x.note
        ? `<div class="bf-q"><b>${T('내가 남긴 말')}</b><p class="bf-a">${esc(x.note)}</p></div>`
        : '';
    return `<section class="sec bf s-${x.status}${sub ? ' sub' : ''}" data-step="${esc(x.id)}"><h3>${T('단계 {n}', { n: esc(x.id) })}<small>${word}</small></h3><div><h2>${esc(x.title)}</h2><div class="bf-b">${briefBody(x.body)}</div>${briefPictures(x.pictures)}${briefPanels(x.panels)}${qs}${note}</div></section>`;
  };
  const writing = open && !state.finished && !state.resting && !steps.some((x) => x.status === 'asked') ? `<section class="sec"><h3></h3><div><p class="writing">${T('작업자가 다음 단계를 쓰는 중')}</p></div></section>` : '';
  return `${head}${steps.map(one).join('')}${writing}`;
}
/** What the user was writing is put back after the sheet is drawn again. */
function fillBrief() {
  for (const el of document.querySelectorAll('#body textarea[data-bf-step]')) {
    const text = ui.brief[el.dataset.bfStep]?.[el.dataset.bfQ];
    if (text !== undefined && el.value !== text) el.value = text;
    else if (text === undefined && el.dataset.bfQ !== 'note') {
      const q = (state.brief ?? []).find((x) => x.id === el.dataset.bfStep)?.questions.find((o) => o.id === el.dataset.bfQ);
      if (q?.answer && !(q.options ?? []).includes(q.answer)) el.value = q.answer;
    }
  }
}
function planSheet(numbers) {
  const plan = state.plan;
  const writing = planning() && !state.finished && !state.resting ? `<p class="writing">${T('작업자가 쓰는 중')}</p>` : '';
  const brief = state.settings.planning === 'deep' || (state.brief ?? []).length ? briefSheet() : '';
  if (brief && !plan) return `<div class="doc">${brief}</div>`;
  if (brief) return `<div class="doc">${brief}<section class="sec bf-end"><h3></h3><div><h2>${T('기획 요약')}</h2></div></section>${planSummary(plan, numbers, writing)}</div>`;
  if (!plan) return `<div class="doc"><section class="sec"><h3>${T('한 줄 정의')}</h3><div>${writing || `<p class="writing">${T('기획서가 없습니다')}</p>`}</div></section></div>`;
  return `<div class="doc">${planSummary(plan, numbers, writing)}</div>`;
}
function planSummary(plan, numbers, writing) {
  const row = (group, text, i) => {
    const label = `${T('기획서')} › ${group} › ${text}`.slice(0, 120);
    const picked = ui.target?.label === label;
    return `<li class="${picked ? 'picked' : ''}"><span class="ix">${i + 1}</span><span class="tx">${esc(text)}</span>${planMarks(label, numbers)}<button type="button" class="mbtn" data-memo-label="${esc(label)}" aria-label="${esc(T('{name}에 메모 남기기', { name: text }))}">${T('메모')}</button></li>`;
  };
  const list = (title, group, items, cls = '') =>
    items.length ? `<section class="sec"><h3>${title}<small>${T('{n}개', { n: items.length })}</small></h3><ol class="rows${cls}">${items.map((x, i) => row(group, x, i)).join('')}</ol></section>` : '';
  const must = plan.features.filter((f) => f.status === 'must').map((f) => f.label);
  const out = plan.features.filter((f) => f.status === 'excluded').map((f) => f.label);
  const checks = plan.checks.map((c) => `<dt>“${esc(c.quote)}”</dt><dd>${esc(c.reflectedAs)}</dd>`).join('');
  return `
    <section class="sec"><h3>${T('한 줄 정의')}</h3><div>${plan.summary ? `<p class="sum">${esc(plan.summary)}</p>` : writing}</div></section>
    <section class="sec"><h3>${T('만드는 틀')}</h3><div><p class="kit">${plan.game3d ? T('3D 게임 키트') : plan.scene3d ? T('3D 장면 키트') : plan.story ? T('스크롤 이야기 키트') : plan.game ? T('게임 키트') : T('일반 앱 (키트 없음)')}${(plan.api ?? []).length ? ` · ${T('서버 포함')}` : ''}</p></div></section>
    ${list(T('화면'), T('화면'), plan.screens)}${list(T('넣을 것'), T('넣을 것'), must)}${list(T('이번에는 뺄 것'), T('이번에는 뺄 것'), out, ' out')}
    ${list(T('저장하는 것'), T('저장하는 것'), plan.data ?? [])}${list('API', 'API', (plan.api ?? []).map((r) => `${r.method} ${r.path} · ${r.what}`), ' api')}
    ${checks || writing ? `<section class="sec"><h3>${T('요청 대조')}<small>${T('요청의 말 → 기획')}</small></h3><div>${checks ? `<dl class="chk">${checks}</dl>` : ''}${checks ? '' : writing}</div></section>` : ''}
    ${checks && writing ? `<section class="sec"><h3></h3><div>${writing}</div></section>` : ''}`;
}

function boardSheet(numbers, stage) {
  const mine = state.pieces.filter((p) => p.stage === stage);
  const groups = [];
  for (const p of mine) if (!groups.includes(p.screen)) groups.push(p.screen);
  const row = (p) => {
    const active = p.status === 'building' || p.status === 'polishing';
    const agent = p.agent ? state.agents.find((a) => a.n === p.agent) : null;
    const editing = active && agent?.editing && agent.file === p.file;
    const memos = state.tasks.filter((t) => t.kind === 'memo' && t.piece === p.id);
    const open = memos.find((t) => t.status === 'working') ?? memos.find((t) => t.status === 'waiting');
    const marks = memos.map((t) => `<i class="no${t.status === 'done' ? ' done' : ''}" title="${T('메모 {n}', { n: numbers.get(t.id) })}">${numbers.get(t.id)}</i>`).join('');
    let doing = '';
    if (open?.status === 'working') doing = `${av(open.agent)}${T('메모 {n} 고치는 중', { n: numbers.get(open.id) })}`;
    else if (open) doing = `${T('메모 {n}', { n: numbers.get(open.id) })} · ${esc(waitReason(open))}`;
    else if (active) doing = esc([p.status === 'polishing' ? T('다듬기') : '', agent?.say].filter(Boolean).join(' · '));
    else if (p.summary) doing = esc(p.summary);
    return `<div class="pr s-${p.status}${open ? ' has-memo' : ''}${editing ? ' editing' : ''}${p.agent ? ` a${p.agent}` : ''}${ui.target?.piece === p.id ? ' picked' : ''}" data-piece="${esc(p.id)}"${active && p.agent ? ` data-a="${p.agent}"` : ''}>
      <span class="nm"><span>${esc(p.name)}</span>${marks}</span><span class="fl" title="${esc(p.file)}"><bdi>${esc(p.file)}</bdi></span><span class="sx">${PIECE_STATUS[p.status]}</span><span class="ac">${p.agent ? av(p.agent) : ''}</span><span class="sy">${doing}</span><span class="ed">${p.edits || ''}</span><button type="button" class="mbtn" data-memo-piece="${esc(p.id)}" aria-label="${esc(T('{name} 조각에 메모 남기기', { name: p.name }))}">${T('메모')}</button></div>`;
  };
  return `<div class="pb"><div class="pb-top"><span>${T('조각')}</span><span class="c-fl">${T('파일')}</span><span>${T('상태')}</span><span>${T('에이전트|열')}</span><span class="c-sy">${T('지금 하는 일')}</span><span class="r">${T('수정')}</span><span></span></div>
    ${groups
      .map((g) => {
        const list = mine.filter((p) => p.screen === g);
        const count = (s) => list.filter((p) => p.status === s).length;
        const parts = [T('조각 {n}', { n: list.length }), ...['done', 'polishing', 'building', 'waiting'].map((s) => (count(s) ? `${PIECE_STATUS[s]} ${count(s)}` : ''))];
        return `<div class="pg-h"><b>${esc(g)}</b><span>${parts.filter(Boolean).join(' · ')}</span></div>${list.map(row).join('')}`;
      })
      .join('')}
    <p class="pb-foot">${T('{stage} 단계의 조각입니다. 한 파일은 한 조각만 고칩니다. 화면에 보이지 않는 조각에도 여기에서 메모를 남길 수 있습니다.', { stage: STAGE_NAMES[stage] })}</p></div>`;
}

// ---- the app's server: its API as planned, and the requests the app sent it

/** The route file that answers an address, as the app's server mounts them. */
const routeFile = (p) => {
  const m = /^\/api\/([A-Za-z0-9_-]+)(?:[/?#]|$)/.exec(p);
  return m ? `backend/routes/${m[1]}.ts` : null;
};
/** Does an address fit a planned path ("/api/bookings/:id")? */
const fits = (pattern, p) => {
  const re = new RegExp(`^${pattern.split('/').map((part) => (part.startsWith(':') ? '[^/]+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('/')}$`);
  return re.test(p.split('?')[0]);
};
// Amber only for what needs looking at (a server error); a refused request is the app doing its job, 501 is not built yet.
const codeClass = (status) => (status === 501 ? 'dim' : status >= 500 || status === 0 ? 'bad' : status >= 400 ? '' : 'ok');
const hms = (iso) => {
  const d = new Date(iso);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
};
const API_STATUS = { off: T('서버 없음'), starting: T('서버를 켜는 중'), up: T('서버 켜짐'), down: T('서버 멈춤') };
/** Requests that failed since the app's server last started: a fix starts it again, and they no longer count. */
const failingNow = () => {
  const since = preview?.api?.since ?? '';
  return (preview?.requests ?? []).filter((r) => r.status >= 500 && r.at >= since).length;
};

function apiSheet() {
  const routes = state.plan?.api ?? [];
  const api = preview?.api ?? null;
  const requests = [...(preview?.requests ?? [])].reverse();
  const failing = failingNow();
  const where = (e) => (e?.file ? `${e.file}${e.line ? `:${e.line}` : ''}` : '');
  const status = !appLive() && preview?.status !== 'ready' ? T('앱이 아직 뜨지 않았습니다') : API_STATUS[api?.status ?? 'off'];
  const head = `<div class="api-st"><span class="dot ${api?.status ?? 'off'}" aria-hidden="true"></span><b>${status}</b>${requests.length ? `<span>${T('요청 {n}', { n: requests.length })}${failing ? ` · <em class="bad">${T('오류 {n}', { n: failing })}</em>` : ''}</span>` : ''}
    <button type="button" class="tb" id="api-reset" ${api?.status === 'up' ? '' : 'disabled'} title="${T('데이터베이스를 지우고 처음 넣는 예시 데이터로 되돌립니다')}">${T('데이터 비우기')}</button></div>
    ${api?.status === 'down' && api.error ? `<div class="api-down"><p><b>${esc(said(api.error.message))}</b>${where(api.error) ? ` <span class="mono">${esc(where(api.error))}</span>` : ''}</p>${api.error.log?.length ? `<pre>${esc(api.error.log.join('\n'))}</pre>` : ''}</div>` : ''}`;

  const routeRow = (r) => {
    const file = routeFile(r.path);
    const piece = file ? [...state.pieces].reverse().find((p) => p.file === file) : null;
    const last = requests.find((q) => q.method === r.method && fits(r.path, q.path));
    const active = piece && (piece.status === 'building' || piece.status === 'polishing');
    const editing = active && state.agents.some((a) => a.n === piece.agent && a.editing && a.file === file);
    return `<div class="ar${active && piece.agent ? ` a${piece.agent}` : ''}${editing ? ' editing' : ''}"><span class="vb m-${r.method}">${r.method}</span><span class="pa mono"><bdi>${esc(r.path)}</bdi></span><span class="wh">${esc(r.what)}${r.screens?.length ? `<small>${esc(r.screens.join(' · '))}</small>` : ''}</span><span class="fl mono" title="${esc(file ?? '')}">${esc(file ? file.replace('backend/routes/', '') : '')}</span><span class="sx">${piece ? `${piece.agent && active ? av(piece.agent) : ''}${PIECE_STATUS[piece.status]}` : `<span class="dim">${T('조각 없음')}</span>`}</span><span class="lc">${last ? `<b class="${codeClass(last.status)}">${last.status || '—'}</b> <span>${last.ms}ms</span>` : `<span class="dim">${T('요청 없음')}</span>`}</span></div>`;
  };

  const open = ui.api.open;
  const reqRow = (q) => {
    const on = open === q.id;
    const d = on ? ui.api.detail[q.id] : null;
    const detail = on
      ? `<div class="aq-d">${
          d
            ? `${q.error ? `<p class="aq-e"><b>${T('서버 오류')}</b> ${esc(q.error.message)}${where(q.error) ? ` <span class="mono">${esc(where(q.error))}</span>` : ''}</p>` : ''}
              <div class="aq-b"><div><h4>${T('보낸 것')}</h4><pre>${esc(d.sent || T('(없음)'))}</pre></div><div><h4>${T('받은 것')}</h4><pre>${esc(d.got || T('(없음)'))}</pre></div></div>
              <div class="aq-x"><button type="button" class="tb" data-replay="${esc(q.id)}">${T('다시 보내기')}</button><button type="button" class="tb" data-req-memo="${esc(q.id)}">${T('이 요청에 메모')}</button></div>`
            : `<p class="dim">${T('불러오는 중')}</p>`
        }</div>`
      : '';
    return `<div class="aq${on ? ' open' : ''}${q.error ? ' fail' : ''}"><button type="button" class="aq-r" data-req="${esc(q.id)}" aria-expanded="${on}"><span class="tm">${hms(q.at)}</span><span class="vb m-${esc(q.method)}">${esc(q.method)}</span><span class="pa mono"><bdi>${esc(q.path)}</bdi></span><b class="cd ${codeClass(q.status)}">${q.status || '—'}</b><span class="aq-ms">${q.ms}ms</span><span class="er mono" title="${esc(where(q.error))}">${q.error ? esc(where(q.error).split('/').pop() || T('서버 오류')) : ''}</span></button>${detail}</div>`;
  };

  return `<div class="pb apis">${head}
    <div class="pg-h"><b>API</b><span>${T('기획서의 {n}개 · 파일은 backend/routes/', { n: routes.length })}</span></div>
    <div class="ar ar-top"><span>${T('방식')}</span><span>${T('주소')}</span><span>${T('하는 일')}</span><span>${T('파일')}</span><span>${T('조각')}</span><span>${T('마지막 응답')}</span></div>
    ${routes.map(routeRow).join('')}
    <div class="pg-h"><b>${T('요청')}</b><span>${requests.length ? T('앱이 보낸 순서, 새것이 위 · 누르면 보낸 것과 받은 것') : T('앱에서 화면을 쓰면 여기에 쌓입니다')}</span></div>
    ${requests.map(reqRow).join('')}
    <p class="pb-foot">${T('요청은 미리보기의 개발 서버를 거쳐 앱의 서버로 갑니다. 비밀번호와 키 같은 값은 가려서 보여 줍니다. 오류가 남아 있으면 그 파일을 맡은 에이전트에게 점검으로 갑니다.')}</p></div>`;
}

/** Open or close one request, and fetch what was sent and answered the first time. */
function toggleRequest(id) {
  ui.api.open = ui.api.open === id ? null : id;
  if (ui.api.open && !ui.api.detail[id]) {
    fetch(`/api/backend/requests/${encodeURIComponent(id)}`, { headers: { 'x-mx-token': token } })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then(
        (body) => {
          ui.api.detail[id] = body.request;
          render();
        },
        () => {
          ui.api.detail[id] = { sent: T('(더 이상 남아 있지 않습니다)'), got: '' };
          render();
        },
      );
  }
  render();
}

// ---- what is waiting on me

/** Why a waiting memo has not been picked up yet, and who will. */
function waitReason(t) {
  if (state.finished) return T('완료를 눌러 아무도 맡지 않습니다');
  if (t.capturing) return T('참고 사이트를 찍는 중입니다');
  if (state.resting) return T('쉬던 작업자를 깨우는 중입니다');
  if (t.for === 'worker') return T('작업자가 곧 봅니다');
  const owner = t.file ? state.pieces.find((p) => p.file === t.file && (p.status === 'building' || p.status === 'polishing'))?.agent : null;
  if (owner) return T('하던 편집을 끝내면 바로 고칩니다');
  const fixer = t.file ? state.tasks.find((x) => x.status === 'working' && x.file === t.file && x.agent > 0)?.agent : null;
  if (fixer) return T('같은 파일을 고치는 일이 끝나면 맡습니다');
  if (t.file && state.pieces.some((p) => p.file === t.file && p.status === 'waiting' && p.stage === state.stage)) return T('그 조각을 만들 때 함께 반영합니다');
  if (state.paused) return T('멈춤을 풀면 먼저 끝나는 에이전트가 맡습니다');
  return T('먼저 손이 비는 에이전트가 맡습니다');
}
function waitOwner(t) {
  if (!t.file || state.resting || state.finished) return 0;
  return (
    state.pieces.find((p) => p.file === t.file && (p.status === 'building' || p.status === 'polishing'))?.agent ??
    state.tasks.find((x) => x.status === 'working' && x.file === t.file && x.agent > 0)?.agent ??
    0
  );
}

function decisionCard(d) {
  const redo = state.tasks.find((t) => t.kind === 'redo' && t.decision === d.id && t.status !== 'done');
  const who = agentName(d.askedBy);
  const pct = d.proxy ? T('대리인의 확신 {pct}%', { pct: Math.round(d.proxy.confidence * 100) }) : T('{who}의 결정', { who });
  let cls = ' plain';
  let head = pct;
  let why;
  if (d.status === 'needs_user') {
    cls = '';
    head = d.unsure === 'disagreement' ? T('내 답을 기다립니다 · 의견이 갈렸습니다') : `${T('내 답을 기다립니다')} · ${pct}`;
    why = T('{who}가 물었고, 이 조각은 답을 기다리는 중입니다. 다른 조각은 계속 만듭니다.', { who });
  } else if (redo) {
    cls = ' mine-d';
    head = T('내가 바꾼 결정');
    why = redo.status === 'working' ? `${T('바꾼 대로 그 부분만 다시 만드는 중입니다')} · ${agentName(redo.agent)}` : T('바꾼 대로 다시 만들 차례를 기다리는 중입니다.');
  } else if (d.flags.includes('unsure') && d.decidedBy !== 'user') {
    cls = '';
    const split = d.unsure === 'disagreement';
    head = split ? T('확인 필요 · 의견이 갈렸습니다') : `${T('확인 필요')} · ${pct}`;
    why = `${split ? T('{who}는 {rec}를 권했고 대리인은 {pick}를 골랐습니다.', { who, rec: esc(d.recommendation), pick: esc(d.proxy.choice) }) : T('{who}가 물었습니다.', { who })} ${T('기다리지 않고 {chosen}로 만들었습니다. 바꾸면 그 부분만 다시 만듭니다.', { chosen: esc(d.chosen) })}`;
  } else {
    why = d.decidedBy === 'user' ? T('내가 골랐습니다.') : d.proxy ? esc(d.proxy.reason) : T('대리인에게 묻지 않고 정했습니다.');
  }
  const options = d.options
    .map((o) => {
      const chosen = d.chosen === o.key;
      let note;
      if (chosen) note = d.decidedBy === 'user' ? T('내가 고름') : T('지금 이대로');
      else if (d.status === 'needs_user') note = d.proxy?.choice === o.key ? T('대리인의 의견') : T('이걸로 정하기');
      else note = d.proxy?.choice === o.key && d.decidedBy === 'user' ? T('대리인이 골랐던 것') : T('이걸로 바꾸기');
      return `<button type="button" class="${chosen ? 'cur-pick' : ''}" data-decision="${esc(d.id)}" data-choice="${esc(o.key)}" aria-pressed="${chosen}"${o.tradeoff ? ` title="${esc(o.tradeoff)}"` : ''}><b>${esc(o.key)} ${esc(o.label)}</b><span>${note}</span></button>`;
    })
    .join('');
  return `<div class="dcard${cls}"><p class="dk">${head}</p><p class="dq">${esc(d.question)}</p><p class="dw">${why}</p><div class="opts">${options}</div></div>`;
}

function renderMine(numbers) {
  const memos = state.tasks.filter(ownMemo).map(withParts);
  const open = memos.filter((t) => t.status !== 'done').length;
  $('memo-n').textContent = memos.length ? (open ? T('처리 중 {n}', { n: open }) : T('모두 반영')) : '';
  const low = $('low');
  low.setAttribute('aria-pressed', String(state.settings.stopOnLowConfidence));
  setHtml(low, `${T('확신이 낮으면 멈춤')} <b>${state.settings.stopOnLowConfidence ? T('켬') : T('끔')}</b>`);

  const settled = state.decisions.filter((d) => d.status !== 'open');
  const redoing = (d) => state.tasks.some((t) => t.kind === 'redo' && t.decision === d.id && t.status !== 'done');
  // On top: what waits for me, what the proxy was not sure of and I have not looked at, what I changed and is being redone.
  const mine = settled
    .filter((d) => d.status === 'needs_user' || (d.flags.includes('unsure') && d.decidedBy !== 'user') || redoing(d))
    .sort((a, b) => Number(b.status === 'needs_user') - Number(a.status === 'needs_user'));
  const rest = settled.filter((d) => !mine.includes(d));
  const more = rest.length
    ? `<button type="button" class="dmore" id="dmore" aria-expanded="${ui.allDecisions}"><span>${mine.length ? T('그 밖에 정해진 결정 {n}건', { n: rest.length }) : T('정해진 결정 {n}건', { n: rest.length })}</span><span>${ui.allDecisions ? T('접기') : T('보기 · 바꾸기')}</span></button>${ui.allDecisions ? rest.toReversed().map(decisionCard).join('') : ''}`
    : '';
  setHtml($('decide'), mine.map(decisionCard).join('') + more);

  const now = shownNow();
  const order = [...memos].reverse().sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done'));
  setHtml($('memos'), order.length
    ? order
        .map((t) => {
          const n = numbers.get(t.id);
          let st;
          if (t.status === 'done') {
            st = `<span class="ms">${av(t.agent)}<span>${T('고쳤습니다')} · ${dur((Date.parse(t.doneAt) - Date.parse(t.createdAt)) / 1000)}</span></span>${t.summary ? `<p class="msum">${esc(t.summary)}</p>` : ''}`;
          } else if (t.status === 'working') {
            st = `<span class="ms">${av(t.agent)}<span>${T('고치는 중 · {t}째', { t: dur((now - Date.parse(t.takenAt)) / 1000) })}</span></span>`;
          } else {
            const owner = waitOwner(t);
            const held = state.resting || state.finished;
            st = `<span class="ms ${held ? 'held' : 'wait'}">${owner ? av(owner) : ''}<span>${esc(waitReason(t))}</span></span>`;
          }
          // A memo left on the page leads back to it. One whose element is gone says so.
          const onPage = Boolean(t.anchor?.source && t.anchor.tag);
          const gone = onPage && t.status !== 'done' && lost.has(t.id) ? ` · <span class="gone">${T('위치 없음')}</span>` : '';
          const where = onPage
            ? `<button type="button" class="mw mwb" data-show-memo="${esc(t.id)}" title="${T('화면에서 보기')}">${esc(whereOf(t))}${gone}</button>`
            : `<span class="mw">${esc(whereOf(t))}</span>`;
          // The sites the memo points at, and whether the agent was given a picture of them.
          const shots = (t.refs ?? []).filter((r) => r.shot).length;
          const refs = t.refs?.length ? `<span class="mw">${T('참고 사이트 {n}곳', { n: t.refs.length })} · ${shots ? T('화면 {n}장을 찍어 넘김', { n: shots }) : T('화면을 찍지 못해 주소만 넘김')}</span>` : '';
          return `<div class="memo${t.status === 'done' ? ' done' : ''}${ui.litMemo === t.id ? ' lit' : ''}" data-memo="${esc(t.id)}"><span class="no${t.status === 'done' ? ' done' : ''}">${t.status === 'done' ? CHECK : n}</span><span class="mb"><span class="mt">${esc(t.text)}</span>${where}${refs}</span>${st}</div>`;
        })
        .join('')
    : `<p class="empty">${T('아직 남긴 메모가 없습니다. 미리보기에서 고칠 곳을 누르거나, 기획서의 항목이나 조각 옆의 “메모”를 누르거나, 아래에 적으면 작업을 멈추지 않고 반영합니다.')}</p>`);

  // Under my memos: what the app itself reported and an agent was given to fix. Not mine, so not orange.
  const checks = state.tasks.filter((t) => t.kind === 'check');
  const shownChecks = [...checks].reverse().sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done')).slice(0, 8);
  setHtml($('checks'), shownChecks.length
    ? `<p class="ckh"><b>${T('점검')}</b><span>${T('앱이 알린 오류')} · ${checks.filter((t) => t.status !== 'done').length ? T('고치는 중 {n}', { n: checks.filter((t) => t.status !== 'done').length }) : T('모두 고침')}</span></p>` +
      shownChecks
        .map((t) => {
          let st;
          if (t.status === 'done') {
            st = t.agent
              ? `<span class="ms">${av(t.agent)}<span>${T('고쳤습니다')} · ${dur((Date.parse(t.doneAt) - Date.parse(t.createdAt)) / 1000)}</span></span>${t.summary ? `<p class="msum">${esc(t.summary)}</p>` : ''}`
              : `<span class="ms"><span>${T('다음 저장에서 사라졌습니다')}</span></span>`;
          } else if (t.status === 'working') {
            st = `<span class="ms">${av(t.agent)}<span>${T('고치는 중 · {t}째', { t: dur((now - Date.parse(t.takenAt)) / 1000) })}</span></span>`;
          } else {
            const owner = waitOwner(t);
            st = `<span class="ms ${state.resting || state.finished ? 'held' : 'wait'}">${owner ? av(owner) : ''}<span>${esc(waitReason(t))}</span></span>`;
          }
          return `<div class="memo ck${t.status === 'done' ? ' done' : ''}" data-check="${esc(t.id)}"><span class="no ck${t.status === 'done' ? ' done' : ''}">${t.status === 'done' ? CHECK : '!'}</span><span class="mb"><span class="mt${isSaid(t.text) ? ' prose' : ''}">${esc(said(t.text))}</span><span class="mw">${esc(checkWhere(t))}</span></span>${st}</div>`;
        })
        .join('')
    : '');

  // The target of the next memo: gone if the thing it pointed at is gone.
  if (ui.target?.piece && !pieceById(ui.target.piece)) ui.target = null;
  const target = $('target');
  const name = ui.target?.piece ? `${pieceById(ui.target.piece).screen} › ${pieceById(ui.target.piece).name}` : ui.target?.label;
  target.hidden = !name;
  setHtml(target, name ? `<span>${T('{name}에 남깁니다', { name: `<b>${esc(name)}</b>` })}</span><button type="button" class="tb" id="untarget">${T('전체로')}</button>` : '');
  $('whole').placeholder = name ? T('여기에 남길 메모') : T('전체에 남길 메모');
}

// ---- who did what, when

function renderTimeline(numbers) {
  const pause = $('pause');
  pause.setAttribute('aria-pressed', String(state.paused));
  pause.disabled = state.finished;
  $('pause-l').textContent = state.paused ? T('이어서 하기') : T('잠시 멈춤');
  const now = shownNow();
  const nowSec = (now - Date.parse(state.createdAt)) / 1000;
  $('clock-t').textContent = clock(nowSec);
  const working = state.agents.some((a) => a.live) || planning();
  $('clock-l').textContent = !connected ? T('끊김') : state.finished ? T('완료|상태') : state.resting ? T('쉬는 중') : state.paused ? T('멈춤|일시') : working ? T('작업 중') : T('기다리는 중');
  const count = state.settings.agents;
  $('count').textContent = String(count);
  $('dec').disabled = count <= 1;
  $('inc').disabled = count >= 20;

  const lead = $('lead');
  const resting = state.resting && !state.finished;
  lead.classList.toggle('rest', resting);
  if (resting) {
    setHtml(lead, `<b>${T('작업자 쉬는 중')}</b><span>${T('메모를 남기면 깨어나 이어서 처리합니다. 깨어나지 않으면 터미널에서 {command}', { command: `<code>${COMMAND}</code>` })}</span><button type="button" class="cp" id="copy">${Date.now() - ui.copied < 2000 ? T('복사했습니다') : T('명령 복사')}</button>`);
  } else {
    const last = state.feed.findLast((f) => f.who === 'worker');
    setHtml(lead, `<b>${T('작업자')}</b><span>${last ? esc(feedWords(last, numbers).line) : T('기획을 시작합니다')}</span>`);
  }
  const stage = buildStage();
  const waiting = state.pieces.filter((p) => p.stage === stage && p.status === 'waiting');
  setHtml($('waitlist'), waiting.length ? `<b>${T('대기 {n}', { n: waiting.length })}</b>${waiting.slice(0, 6).map((p) => `<i>${esc(p.name)}</i>`).join('')}` : '');
  for (const b of $('win').querySelectorAll('button')) b.setAttribute('aria-pressed', String(String(ui.window) === b.dataset.win));

  // The window: its length is fixed, and "now" stays near the right edge once enough time has passed.
  const body = $('tl-body');
  const W = body.clientWidth;
  const span = ui.window === 'all' ? Math.max(60, nowSec / NOW_AT) : ui.window;
  // Moved back by the user: the window stays where it was put while time goes on.
  if (ui.window === 'all' || (ui.tlAt !== null && ui.tlAt >= nowSec)) ui.tlAt = null;
  const end = ui.tlAt ?? nowSec;
  const t0 = ui.window === 'all' ? 0 : Math.max(0, end - span * NOW_AT);
  const pps = W / span;
  const x = (t) => (t - t0) * pps;
  ui.tl = { nowSec, span, pps };
  const movable = ui.window !== 'all' && nowSec > span * NOW_AT;
  const pan = $('tl-pan');
  pan.querySelector('[data-pan="back"]').disabled = !movable || t0 <= 0;
  pan.querySelector('[data-pan="fwd"]').disabled = ui.tlAt === null;
  const live = pan.querySelector('[data-pan="now"]');
  live.disabled = ui.window === 'all';
  live.setAttribute('aria-pressed', String(ui.tlAt === null));
  live.textContent = ui.tlAt === null ? T('지금') : `${clock(end)} · ${T('지금으로')}`;
  body.classList.toggle('can-pan', movable);

  // Rows: the Worker alone while it plans; then one per agent. An agent above the count stays, dimmed, while it still shows.
  const plans = planning();
  const shown = (n) => state.spans.some((s) => s.agent === n && (s.to === null || at(s.to) >= t0));
  const top = Math.max(count, ...state.agents.filter((a) => a.live || (a.n > count && shown(a.n))).map((a) => a.n), 0);
  const rows = plans ? [0] : Array.from({ length: top }, (_, i) => i + 1);
  const gone = (n) => n > count && !state.agents.find((a) => a.n === n)?.live;

  setHtml($('roster'), rows
    .map((n) => {
      if (n === 0) {
        const task = state.tasks.find((t) => t.status === 'working' && t.agent === 0);
        const open = state.spans.findLast((s) => s.agent === 0 && s.to === null);
        const asked = state.settings.planning === 'deep' && (state.brief ?? []).some((x) => x.status === 'asked');
        const st = task ? (task.kind === 'memo' ? T('메모 {n} 반영하는 중', { n: numbers.get(task.id) }) : T('바뀐 결정대로 고치는 중')) : asked ? T('기획 단계의 답을 기다리는 중') : state.plan ? T('기획서를 고쳐 쓰는 중') : T('기획서를 쓰는 중');
        const saves = state.spans.filter((s) => s.agent === 0 && s.kind === 'plan').reduce((sum, s) => sum + s.edits.length, 0);
        return `<button type="button" class="ag lead-row${task ? ' is-memo' : ''}${open ? '' : ' is-idle'}" data-a="0"><i class="sw"></i><span class="nn">00</span><span class="nm">${T('작업자')}</span><span class="st">${open ? st : state.stage === 'start' ? T('시작하는 중') : plans ? T('쉬는 중') : T('끝냈습니다')}</span><span class="pg">${plans && saves ? T('저장 {n}', { n: saves }) : ''}</span></button>`;
      }
      const line = agentLine(n, numbers);
      return `<button type="button" class="ag a${n}${n > 10 ? ' twin' : ''}${line.cls}" data-a="${n}"><i class="sw"></i><span class="nn">${nn(n)}</span><span class="nm">${esc(line.name)}</span><span class="st" title="${esc(line.st)}">${esc(line.st)}</span><span class="pg">${line.pg}</span></button>`;
    })
    .join('') + (plans ? `<p class="tl-note">${T('에이전트 {n}명은 디자인 단계부터 일합니다.', { n: count })}</p>` : ''));

  if (!W) return;
  const step = span <= 90 ? 10 : span <= 450 ? 30 : span <= 1800 ? 60 : span <= 7200 ? 300 : 1800;
  // A label on every tick that has room for one: the same ticks keep their labels as the window slides.
  const every = Math.max(span <= 90 ? 1 : span <= 450 ? 2 : span <= 1800 ? 5 : 1, Math.ceil((nowSec >= 3600 ? 58 : 46) / (step * pps)));
  const flags = state.tasks.filter((t) => ownMemo(t) && at(t.createdAt) >= t0).map((t) => ({ id: numbers.get(t.id), t: at(t.createdAt) }));
  const groups = [];
  for (const f of flags) {
    const g = groups.at(-1);
    if (g && x(f.t) - x(g.t) < 17) Object.assign(g, { to: f.id, t: f.t });
    else groups.push({ from: f.id, to: f.id, t: f.t });
  }
  let ruler = '';
  for (let t = Math.ceil(t0 / step) * step, i = Math.round(t / step); t < t0 + span; t += step, i++) {
    const px = x(t);
    const hide = i % every !== 0 || px > W - 34 || Math.abs(px + 14 - x(nowSec)) < 38 || groups.some((g) => x(g.t) > px && x(g.t) - 20 < px + 44);
    ruler += `<span class="tk" data-x="${px.toFixed(1)}">${hide ? '' : clock(t)}</span>`;
  }
  for (const g of groups) ruler += `<span class="flag" data-x="${x(g.t).toFixed(1)}" title="${T('메모를 남긴 때')}">${g.from === g.to ? g.from : `${g.from}–${g.to}`}</span>`;
  if (x(nowSec) <= W) ruler += `<span class="nowtag" data-x="${x(nowSec).toFixed(1)}">${connected ? T('지금') : T('끊긴 때')}</span>`;
  if (setHtml($('tl-ruler'), ruler)) place($('tl-ruler'));

  // The rows carry times, not pixels, so the markup stays the same from one second to the next
  // and only positions move: a bar under the pointer is not replaced while its tooltip is read.
  // What has slid out of the window is dropped in steps of half a minute.
  const cut = Math.floor(t0 / 30) * 30;
  const ticks = pps > 0.6;
  let grid = '';
  for (let t = Math.ceil(cut / step) * step; t < cut + span + 30; t += step) grid += `<i class="grid" data-t="${t}"></i>`;
  const tracks = rows
    .map((n) => {
      const clips = state.spans
        .filter((s) => s.agent === n && (s.to === null || at(s.to) >= cut))
        .map((s) => {
          const live = s.to === null;
          const from = at(s.from);
          const marks = ticks ? s.edits.map((e) => `<b class="e" data-t="${at(e).toFixed(1)}"></b>`).join('') : '';
          const parts = [spanName(s, numbers), s.kind === 'write' || s.kind === 'polish' ? SPAN_NAMES[s.kind] : '', live ? T('하는 중') : dur(at(s.to) - from), `${s.kind === 'plan' ? T('저장') : T('수정')} ${s.edits.length}`];
          return `<i class="clip c-${s.kind}${live ? ' live' : ''}${live && n > 10 ? ' twin' : ''}" data-f="${from.toFixed(1)}" data-e="${live ? '' : at(s.to).toFixed(1)}" title="${esc(parts.filter(Boolean).join(' · '))}">${marks}</i>`;
        })
        .join('');
      const asks = state.decisions
        .filter((d) => d.askedBy === n && at(d.createdAt) >= cut)
        .map((d) => `<i class="ask${isUnsure(d) ? ' unsure' : ''}" data-t="${at(d.createdAt).toFixed(1)}" title="${T('대리인에게 물은 때')} · ${esc(d.question)}"></i>`)
        .join('');
      return `<div class="trk a${n}${gone(n) ? ' gone' : ''}" data-a="${n}">${clips}${asks}</div>`;
    })
    .join('');
  setHtml($('tl-tracks'), grid + tracks);
  const move = (el) => {
    const px = x(Number(el.dataset.t));
    el.hidden = px < 0 || px > W;
    if (!el.hidden) el.style.transform = `translateX(${px.toFixed(1)}px)`;
  };
  for (const row of $('tl-tracks').children) {
    if (row.classList.contains('grid')) {
      move(row);
      continue;
    }
    for (const clip of row.children) {
      if (clip.classList.contains('ask')) {
        move(clip);
        continue;
      }
      const right = Math.min(W, x(clip.dataset.e ? Number(clip.dataset.e) : nowSec));
      const left = Math.max(0, x(Number(clip.dataset.f)));
      clip.hidden = right < 0 || left >= W;
      if (clip.hidden) continue;
      const width = Math.max(2, right - left - 1.5);
      clip.style.transform = `translateX(${left.toFixed(1)}px)`;
      clip.style.width = `${width.toFixed(1)}px`;
      for (const mark of clip.children) {
        const px = x(Number(mark.dataset.t)) - left;
        mark.hidden = px <= 1 || px >= width - 1;
        if (!mark.hidden) mark.style.transform = `translateX(${px.toFixed(1)}px)`;
      }
    }
  }
  $('tl-now').hidden = x(nowSec) > W;
  $('tl-now').style.transform = `translateX(${x(nowSec).toFixed(1)}px)`;
  markHot();
}

/** Put what was just drawn where its data says: the markup itself may not carry styles. */
function place(root) {
  for (const el of root.querySelectorAll('[data-x]')) el.style.transform = `translateX(${el.dataset.x}px)`;
}
function markHot() {
  for (const el of document.querySelectorAll('#roster [data-a], #tl-tracks [data-a], #body .pr[data-a]')) el.classList.toggle('hot', el.dataset.a === ui.hot);
  markHands();
}

// ---- what was said

/** One line of the conversation in words: who it is about, the line, and a smaller line under it. */
function feedWords(item, numbers) {
  const d = item.data;
  const task = d.task ? state.tasks.find((t) => t.id === d.task) : null;
  const decision = d.decision ? state.decisions.find((x) => x.id === d.decision) : null;
  const name = task ? taskName(task, numbers) : '';
  const extra = d.text ? ` ${d.text}` : '';
  switch (item.kind) {
    case 'request':
      return { head: T('요청|처음'), line: d.text };
    case 'stage':
      return { line: (d.stage === 'done' ? T('모든 조각을 다 만들었습니다. 메모는 계속 받습니다.') : T('{stage} 단계를 시작합니다.', { stage: STAGE_NAMES[d.stage] })) + extra };
    case 'brief':
      if (item.who === 'user') return { head: T('기획 {n}단계', { n: d.step }), line: (d.approved ? T('‘{title}’ 단계를 승인했습니다.', { title: d.title }) : T('‘{title}’ 단계에 답했습니다. 더 다듬어 주세요.', { title: d.title })) + extra };
      return { line: d.round > 1 ? T('기획 {n}단계 ‘{title}’을 다시 썼습니다. 확인해 주세요.', { n: d.step, title: d.title }) : T('기획 {n}단계 ‘{title}’을 썼습니다. 읽고 답해 주세요.', { n: d.step, title: d.title }) };
    case 'split':
      return { line: T('‘{screen}’ 화면을 조각 {n}개로 나눴습니다.', { screen: d.screen, n: d.pieces.length }) + extra, sub: d.pieces.join(' · ') };
    case 'say':
      return { line: d.text };
    case 'memo':
      return { head: task ? `${name} · ${whereOf(task)}` : T('메모'), line: task?.text ?? '' };
    case 'task_taken':
      if (task?.kind === 'memo') return { line: T('{name}를 맡았습니다.', { name }) };
      return { line: task?.kind === 'check' ? T('점검에서 나온 오류를 고칩니다.') : task?.kind === 'sync' ? T('작업자가 바꾼 계약에 맞춥니다.') : T('바뀐 결정에 맞춰 그 부분을 다시 만듭니다.'), sub: said(task?.text) };
    case 'sync':
      return { head: T('계약 변경'), line: T('공용 파일을 바꿔, 바뀐 것을 쓰는 조각 {n}개를 거기에 맞춥니다.', { n: d.tasks.length }), sub: `${d.file} · ${d.names.join(', ')}` };
    case 'check':
      return { head: T('점검'), line: task?.for === 'worker' ? T('{error}가 남아 있어 작업자에게 맡깁니다.', { error: sourceWord(d.source) }) : T('{error}가 남아 있어 에이전트에게 맡깁니다.', { error: sourceWord(d.source) }), sub: task ? `${d.file ? `${d.file} · ` : ''}${said(task.text)}` : '' };
    case 'task_passed':
      if (d.from) return { line: T('메모의 화면 쪽 일을 {who}에게 맡깁니다.', { who: d.to ? agentName(d.to) : T('에이전트') }), sub: `${d.file}${task?.note ? ` · ${task.note}` : ''}` };
      if (d.to === 0) return { line: T('{name}를 작업자에게 넘겼습니다.', { name }), sub: T('서버의 공용 파일을 바꿔야 해서, 작업자가 고칩니다.') };
      return { line: T('{name}를 {who}에게 넘겼습니다.', { name, who: agentName(d.to) }), sub: T('고칠 파일을 그 에이전트가 만드는 중이라, 이어서 고칩니다.') };
    case 'task_done':
      return { line: task?.kind === 'memo' ? T('{name}를 고쳤습니다.', { name }) : task?.kind === 'check' ? T('점검에서 나온 오류를 고쳤습니다.') : task?.kind === 'sync' ? T('바뀐 계약에 맞췄습니다.') : T('바뀐 결정대로 다시 만들었습니다.'), sub: task?.summary };
    case 'changed':
      return { head: T('결정 변경'), line: decision?.question ?? '', sub: `${d.from} → ${d.to}` };
    case 'confirmed':
      return { head: T('결정'), line: T('그대로 둡니다: {q}', { q: decision?.question ?? '' }) };
    case 'count':
      return { head: T('에이전트 수'), line: T('{n}명으로 바꿨습니다.', { n: d.agents }) };
    case 'pause':
      return { head: d.on ? T('잠시 멈춤') : T('이어서 하기'), line: d.on ? T('새 일을 나눠 주지 않습니다. 에이전트는 하던 조각까지만 끝냅니다.') : T('다시 일을 나눠 줍니다.') };
    case 'finished':
      return { head: T('완료'), line: T('완료를 눌렀습니다.') };
    default:
      return { line: '' };
  }
}

function answerNest(d) {
  if (d.status === 'open') return `<div class="ans"><p class="wait">${T('대리인에게 묻는 중')}</p></div>`;
  let html;
  if (!d.proxy) {
    html = `<div class="ah"><b class="opt">${esc(optionLabel(d, d.chosen))}</b><span>${T('{who}가 정함', { who: agentName(d.askedBy) })}</span></div><p>${T('대리인에게 묻지 않고 정했습니다.')}</p>`;
  } else {
    const reason = d.unsure === 'disagreement' ? T('물은 쪽이 권한 것과 달라') : T('확신이 낮아');
    const note = d.status === 'needs_user' ? ` ${T('{reason} 이 조각은 내 답을 기다립니다.', { reason })}` : d.flags.includes('unsure') ? ` ${T('{reason} 내 메모 칸 맨 위에 따로 올렸습니다.', { reason })}` : '';
    html = `<div class="ah"><b class="opt">${esc(optionLabel(d, d.proxy.choice))}</b><span>${T('대리인')}</span><span class="pct">${T('확신 {pct}%', { pct: Math.round(d.proxy.confidence * 100) })}</span></div><p>${esc(d.proxy.reason)}${note}</p>`;
  }
  if (d.decidedBy === 'user' && d.chosen !== d.proxy?.choice) html += `<p class="mine-pick"><b>${T('나')}</b> ${T('{choice}로 바꿨습니다.', { choice: esc(optionLabel(d, d.chosen)) })}</p>`;
  return `<div class="ans${isUnsure(d) && d.decidedBy !== 'user' ? ' low' : ''}">${html}</div>`;
}

let lastFeedKey = '';
function renderFeed(numbers) {
  const answered = state.decisions.filter((d) => d.proxy && d.decidedBy !== 'asker').length;
  $('proxy-st').textContent = answered ? T('대리인이 {n}건을 대신 답했습니다', { n: answered }) : '';
  // Decisions and tasks inside a line change after the line is written, so the key covers them too.
  const key = `${state.feedSeq}:${state.decisions.map((d) => `${d.status}${d.chosen}`).join()}:${state.tasks.map((t) => t.status).join()}`;
  if (key === lastFeedKey) return;
  lastFeedKey = key;
  const feed = $('feed');
  const atBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60;
  const who = (item) => (item.who === 'user' ? `<b>${T('나')}</b>` : item.who === 'worker' ? `<b>${T('작업자')}</b>` : av(item.agent));
  const line = (time, head, body, cls = '') => `<div class="fi${cls}"><time>${time}</time><div class="fb"><div class="fh">${head}</div>${body}</div></div>`;
  setHtml(feed, state.feed
    .map((item) => {
      const time = clock(at(item.at));
      if (item.kind === 'ask') {
        return item.data.decisions
          .map((id) => state.decisions.find((x) => x.id === id))
          .filter(Boolean)
          .map((d) => line(time, `${who(item)}<span>${T('대리인에게')}</span>`, `<p>${esc(d.question)}</p>${answerNest(d)}`))
          .join('');
      }
      const w = feedWords(item, numbers);
      return line(time, `${who(item)}${w.head ? `<span>${esc(w.head)}</span>` : ''}`, `<p>${esc(w.line)}</p>${w.sub ? `<p class="sub">${esc(w.sub)}</p>` : ''}`, item.who === 'user' ? ' me' : '');
    })
    .join(''));
  if (atBottom) feed.scrollTop = feed.scrollHeight;
}

// ---------------------------------------------------------------- the app in its frame

/** Where the frame is: created once the app is up, kept while the tabs change, so the app does not reload. */
const pv = {
  frame: null,
  origin: null,
  /** The page's script has answered. */
  hello: false,
  /** It had answered, then loaded another page and went silent. */
  left: false,
  /** The app threw and has nothing drawn: what it said. Null once it is drawn again. */
  broken: null,
  /** What a press in the app does: 'memo' leaves a memo on what was pressed, 'use' is the app's own. */
  press: 'memo',
  /** What the page was last told about that. Null: not told since it loaded. */
  pickSent: null,
  awaiting: false,
  silence: 0,
  /** The app keeps a list of its screens (the template does). */
  registry: false,
  screens: [],
  path: '/',
  height: 0,
  scale: 'fit',
  width: 'desktop',
  z: 1,
  measuring: 0,
  measureId: 0,
  /** The height may be out of date: measure when the app is next on screen. */
  stale: true,
  /** Part of the page follows the window's height, so it grows with the frame. */
  stretch: false,
  quiet: 0,
  /**
   * How tall the frame is. 'page': as tall as the page, which the workspace scrolls past.
   * 'window': as tall as the room there is, like a browser window, and the page scrolls inside
   * it. A page with a part fixed to the window (a 3D scene behind the page) only works that way.
   */
  tall: 'page',
  /** I chose that myself: the plan no longer decides it. */
  tallChosen: false,
  /** In 'window': the frame's height, and how far the page inside it was last told to be scrolled. */
  viewH: 0,
  scrollY: -1,
  /** Which of the two the page was last told. Null: not told since it loaded. */
  tallSent: null,
  /** When the workspace last followed a scroll the page made by itself. */
  followed: 0,
};
const windowed = () => pv.tall === 'window';

const busyPreview = () => preview && (preview.status === 'copying' || preview.status === 'installing' || preview.status === 'starting');
/** The app is on screen: up, answering, and (if it lists screens) with at least one. */
const appLive = () => Boolean(pv.frame && pv.hello && (!pv.registry || pv.screens.length > 0));
const screenNow = () => pv.screens.find((s) => s.path === pv.path) ?? null;

function syncFrame() {
  const want = preview?.status === 'ready' && preview.origin === FRAMED ? preview.origin : null;
  if (pv.origin === want) return;
  pv.frame?.remove();
  clearTimeout(pv.silence);
  Object.assign(pv, { frame: null, origin: want, hello: false, left: false, awaiting: false, height: 0, measuring: 0, stale: true, stretch: false, scrollY: -1, tallSent: null });
  if (!want) return;
  const frame = document.createElement('iframe');
  frame.title = T('만들어지는 앱');
  // The app may run scripts and keep its own storage, but it cannot take over the page around it.
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads');
  frame.addEventListener('load', () => {
    pv.awaiting = true;
    frame.contentWindow?.postMessage({ mx: 1, type: 'hello' }, want);
    // The app answers at once, also after it reloads itself. A page that loads and stays silent is not the app.
    clearTimeout(pv.silence);
    pv.silence = setTimeout(() => {
      if (!pv.awaiting || pv.frame !== frame) return;
      pv.left = pv.hello;
      pv.hello = false;
      render();
    }, 1500);
  });
  frame.src = `${want}/${pv.path !== '/' ? `#${pv.path}` : ''}`;
  pv.frame = frame;
  $('page').append(frame);
}

const tellFrame = (message) => pv.frame?.contentWindow?.postMessage({ mx: 1, ...message }, pv.origin);

addEventListener('message', (event) => {
  if (!pv.frame || event.source !== pv.frame.contentWindow || event.origin !== pv.origin) return;
  const m = event.data;
  if (!m || m.mx !== 1) return;
  if (m.type === 'hello') {
    // What it shows follows at once, in its next message: the screen is drawn then.
    pv.awaiting = false;
    pv.hello = true;
    pv.left = false;
    // A page that has just loaded knows nothing of how it is shown: it is told again.
    pv.tallSent = null;
    pv.scrollY = -1;
    pv.stale = true;
    pv.broken = null;
    pv.pickSent = null;
    hov = null;
    drawBroke();
  } else if (m.type === 'hover') {
    const el = pressedEl(m.el);
    hov = el ? { box: el.box, label: el.label } : null;
    drawHover();
  } else if (m.type === 'picked') {
    openPop(m);
  } else if (m.type === 'problem') {
    // The page threw. The server watches it, and hands it to an agent if it stays.
    if (typeof m.message === 'string' && state && !state.finished) {
      post('/api/problems', { message: m.message.slice(0, 600), file: typeof m.file === 'string' ? m.file.slice(0, 300) : null, screen: screenNow()?.name ?? null }).catch(() => {});
    }
  } else if (m.type === 'broken') {
    pv.broken = { message: typeof m.message === 'string' ? m.message.slice(0, 160) : '' };
    drawBroke();
  } else if (m.type === 'mended') {
    pv.broken = null;
    drawBroke();
  } else if (m.type === 'screens') {
    if (Array.isArray(m.screens)) {
      pv.screens = m.screens.filter((s) => s && typeof s.name === 'string' && typeof s.path === 'string').slice(0, 40);
      pv.registry = m.registry === true;
    }
    const path = typeof m.path === 'string' ? m.path : '/';
    // The address the app shows may be inside a screen ("/menu/3"): the tab is the screen the app says it is on.
    const moved = (typeof m.current === 'string' ? m.current : path) !== pv.path;
    pv.path = typeof m.current === 'string' ? m.current : path;
    if (moved) {
      $('well').scrollTop = 0;
      // What was pressed is on the screen that was left.
      closePop();
      hov = null;
    }
    render();
    measure();
  } else if (m.type === 'scrolled' && Number.isFinite(m.y)) {
    // The page moved by itself (a link to a part of it, a press that scrolls): the workspace follows.
    if (windowed()) {
      // Not told back to the page: it is already there, and may still be moving.
      pv.scrollY = m.y;
      pv.followed = performance.now();
      $('well').scrollTop = Math.max(0, m.y * pv.z);
      placeWindow();
    }
  } else if (m.type === 'height' && Number.isFinite(m.value)) {
    const base = WIDTHS[pv.width].h;
    if (windowed()) {
      // The frame is a window: what the page says is its real height.
      pv.measuring = 0;
      if (m.value !== pv.height) {
        pv.height = m.value;
        layoutFrame();
      }
    } else if (m.id !== undefined) {
      if (m.id !== pv.measuring) return;
      pv.measuring = 0;
      pv.height = m.value;
      layoutFrame();
    } else if (pv.measuring) {
      // An answer to the measuring is on its way.
    } else if (m.echo) {
      // The page grew only because the frame did: something in it follows the window's height.
      const stretch = m.value > Math.max(base, pv.height) + 1;
      if (stretch !== pv.stretch) {
        pv.stretch = stretch;
        renderApp();
      }
    } else if (m.value > pv.height) {
      pv.height = m.value;
      layoutFrame();
    }
  } else if (m.type === 'changed') {
    // A file changed. Growing shows by itself; whether the page got shorter is checked once the edits pause.
    clearTimeout(pv.quiet);
    pv.quiet = setTimeout(measure, 1200);
    // What the agents drew may have moved, or only now be there.
    lookSoon();
    setTimeout(lookSoon, 700);
  } else if (m.type === 'look') {
    onLook(m);
  } else if (m.type === 'drawing') {
    onDrawing(m);
  }
  if (m.type === 'height' || m.type === 'screens') lookSoon();
});

/**
 * Whether someone scrolled down is looking at the part of the page that measuring empties (below
 * a window's height). At the top it is measured as before: a first measuring cannot wait.
 */
function measureShows() {
  const well = $('well');
  const base = WIDTHS[pv.width].h;
  return well.scrollTop > 1 && pv.height > base && well.scrollTop + well.clientHeight > $('sheet').offsetTop + base * pv.z + 1;
}

/**
 * Ask the page how tall it is at a normal window height. The frame is as tall as the page, so
 * the page cannot say by itself that it got shorter: the frame is put back first, then asked.
 */
function measure() {
  if (!pv.frame || !pv.hello) return;
  if (ui.tab !== 'app') {
    pv.stale = true;
    return;
  }
  pv.stale = false;
  pv.stretch = false;
  if (windowed()) {
    layoutFrame();
    return;
  }
  // Putting the frame back empties everything below a window's height for a moment. Someone looking
  // at that part would see it blink at every save of an agent, and jump up when the page came back
  // shorter: it waits until they are back near the top.
  if (measureShows()) {
    pv.measureLater = true;
    return;
  }
  pv.measureLater = false;
  const id = ++pv.measureId;
  pv.measuring = id;
  pv.frame.style.height = `${WIDTHS[pv.width].h}px`;
  tellFrame({ type: 'measure', id });
  // No answer: put the frame back as it was.
  setTimeout(() => {
    if (pv.measuring !== id) return;
    pv.measuring = 0;
    layoutFrame();
  }, 1500);
}

/** Sizes are set here, from script: the frame at the screen's real width, scaled down to the room there is. */
function layoutFrame() {
  if (!pv.frame || ui.tab !== 'app') return;
  const { w, h } = WIDTHS[pv.width];
  const room = $('well').clientWidth - 48;
  pv.z = pv.scale === 'fit' ? Math.min(1, Math.max(0.2, room / w)) : Number(pv.scale) / 100;
  // As a window: as tall as the room below the sheet's top, at the frame's own scale.
  const below = $('well').clientHeight - $('sheet').offsetTop - 12;
  // A phone's window has a phone's proportions: when it is made to fit, the whole phone is shown, smaller.
  if (windowed() && pv.width === 'phone' && pv.scale === 'fit') pv.z = Math.min(pv.z, Math.max(0.2, below / h));
  pv.viewH = windowed() ? Math.max(320, Math.round(below / pv.z)) : 0;
  if (windowed() && pv.width === 'phone' && pv.scale === 'fit') pv.viewH = Math.min(pv.viewH, h);
  const height = windowed() ? Math.max(pv.viewH, pv.height) : Math.max(h, pv.height);
  const frame = pv.frame.style;
  frame.width = `${w}px`;
  if (windowed()) frame.height = `${pv.viewH}px`;
  else if (!pv.measuring) frame.height = `${height}px`;
  // Scaled down, the frame takes less room than its box: without this it would stop short of the page's end.
  frame.marginBottom = windowed() ? `${-Math.round(pv.viewH * (1 - pv.z))}px` : '';
  frame.top = windowed() ? `${$('sheet').offsetTop}px` : '';
  if (!windowed()) frame.transform = `scale(${pv.z})`;
  $('page').classList.toggle('window', windowed());
  if (pv.tallSent !== pv.tall && pv.hello) {
    pv.tallSent = pv.tall;
    pv.scrollY = -1;
    tellFrame({ type: 'window', on: windowed() });
  }
  const page = $('page').style;
  page.width = `${Math.round(w * pv.z)}px`;
  page.height = `${Math.round(height * pv.z)}px`;
  $('sheet').style.width = page.width;
  // The line above the sheet stays within what is visible, however wide the sheet is.
  $('sheet-cap').style.width = `${Math.min(Math.round(w * pv.z), Math.max(120, room))}px`;
  $('sheet-w').textContent = `${w}px · ${Math.round(pv.z * 100)}%`;
  placeWindow();
  drawMap();
  drawHover();
  placePop();
  syncPins();
}

/**
 * As a window, the frame stays where it is on screen while the workspace scrolls, and the page
 * inside it is scrolled by the same amount. So everything drawn over the page (pointers,
 * numbers, the map) keeps its place in the page, exactly as when the frame is the whole page.
 *
 * The style sheet holds the frame in place (position: sticky), not this function: a browser
 * scrolls before it runs a script, so a frame moved back by script was drawn out of place for
 * a moment at every step of the wheel, and the app shook up and down.
 */
function placeWindow() {
  if (!pv.frame || !windowed()) return;
  const most = Math.max(0, (Math.max(pv.viewH, pv.height) - pv.viewH) * pv.z);
  const top = Math.min(most, Math.max(0, $('well').scrollTop));
  pv.frame.style.transform = `scale(${pv.z})`;
  const y = Math.round(top / pv.z);
  const slack = performance.now() - pv.followed < 250 ? 3 : 0;
  if (Math.abs(y - pv.scrollY) <= slack || !pv.hello) return;
  pv.scrollY = y;
  tellFrame({ type: 'scroll', y });
  // What is fixed to the window, and a scene whose camera follows the scroll, are somewhere else now.
  lookSoon(90);
  // A picture that eases after the scroll (a scene's camera, a story's) comes to rest a little later.
  clearTimeout(pv.rest);
  pv.rest = setTimeout(lookSoon, 480);
}

function goScreen(path) {
  if (path === pv.path) return;
  pv.path = path;
  $('well').scrollTop = 0;
  tellFrame({ type: 'go', path });
}

const STEPS = [T('바탕 넣기'), T('패키지 설치'), T('앱 띄우기')];
const steps = (now) => `<ol class="steps">${STEPS.map((s, i) => `<li class="${i < now ? 'past' : i === now ? 'now' : ''}">${s}</li>`).join('')}</ol>`;
const FAILS = {
  node: [T('Node.js가 오래되어 앱을 띄울 수 없습니다'), T('미리보기에는 Node 20.19 이상이나 22.12 이상이 필요합니다. Node를 올린 뒤 Claude Code를 다시 열어 주세요.')],
  not_vite: [T('이 폴더에는 이미 다른 프로젝트가 있습니다'), T('Vite로 만든 앱만 미리 볼 수 있습니다. 빈 폴더에서 시작하면 앱의 바탕을 넣어 드립니다.')],
  deps: [T('패키지가 설치되어 있지 않습니다'), T('이 프로젝트의 패키지는 바탕과 달라서 대신 설치하지 않았습니다. 프로젝트 폴더에서 npm install 을 실행한 뒤 다시 시도해 주세요.')],
  install: [T('패키지를 설치하지 못했습니다'), T('인터넷 연결을 확인한 뒤 다시 시도해 주세요.')],
  port: [T('미리보기 주소를 다른 프로그램이 쓰고 있습니다'), T('다시 시도하면 비어 있는 주소를 찾아 띄웁니다.')],
  start: [T('앱을 띄우지 못했습니다'), T('vite.config 나 package.json 에 문제가 있을 수 있습니다.')],
  crash: [T('앱이 꺼졌습니다'), T('개발 서버가 멈췄습니다. 다시 시도하면 다시 띄웁니다.')],
};

/** What is said in place of the app while there is none to show. */
function previewState() {
  const since = preview ? Math.max(0, (shownNow() - Date.parse(preview.since)) / 1000) : 0;
  const board = state.pieces.length ? `<p>${T('에이전트는 기다리지 않고 만들고 있습니다. 진행은 조각 탭에서 볼 수 있습니다.')}</p>` : '';
  const status = preview?.status ?? 'off';
  if (status === 'failed' && preview.error) {
    const [title, help] = FAILS[preview.error.kind] ?? FAILS.start;
    const log = preview.error.log.length ? `<p class="said">${T('마지막으로 남긴 말')}</p><pre tabindex="0">${esc(preview.error.log.join('\n'))}</pre>` : '';
    return `<h1 class="bad">${title}</h1><p>${help}</p><p>${T('에이전트의 작업은 멈추지 않습니다. 만든 것은 프로젝트 폴더에 그대로 쌓입니다.')}</p>
      <p class="said">${esc(preview.error.detail)}</p>${log}<div class="go"><button type="button" class="ok" id="retry">${T('다시 시도')}</button></div>`;
  }
  if (status === 'copying' || status === 'installing') {
    return `<h1 class="busy">${T('패키지를 설치하는 중')}</h1><p>${T('처음 한 번만 합니다. 보통 1분 안에 끝납니다')} · ${clock(since)}</p>${board}${steps(1)}`;
  }
  if (status === 'starting') return `<h1 class="busy">${T('앱을 띄우는 중')}</h1><p>${T('곧 여기에 나타납니다')} · ${clock(since)}</p>${board}${steps(2)}`;
  if (status === 'ready') {
    if (pv.frame && pv.hello) return `<h1>${T('앱이 떴습니다. 아직 화면이 없습니다')}</h1><p>${T('작업자가 첫 화면의 뼈대를 쓰면 여기에 나타납니다.')}</p>${board}`;
    if (pv.left) return `<h1>${T('앱이 다른 곳으로 나가려 했습니다')}</h1><p>${T('앱 안의 링크가 바깥 주소를 열었습니다. 이 칸에는 만들고 있는 앱만 보여 줍니다. 위의 미리보기 탭을 누르면 앱으로 돌아옵니다.')}</p>`;
    return `<h1 class="busy">${T('앱을 여는 중')}</h1><p>${T('잠시 뒤에도 나타나지 않으면 이 페이지를 새로 고쳐 주세요.')}</p>`;
  }
  return `<h1 class="busy">${T('미리보기를 준비하는 중')}</h1><p>${T('디자인 단계가 시작되면 앱의 바탕을 넣고 띄웁니다.')}</p>`;
}

function renderApp() {
  const shown = ui.tab === 'app';
  $('body').hidden = shown;
  $('appv').hidden = !shown;
  if (!shown) return;
  const live = appLive();
  $('appv').classList.toggle('solo', !live);
  $('sheet').hidden = !live;
  $('pstate').hidden = live;
  $('nv').hidden = !live;
  setHtml($('pstate'), live ? '' : previewState());
  if (!live) return;

  // An app with a 3D scene, or one that is a scroll story, is shown as a window unless I chose otherwise: its picture is fixed to the window.
  if (!pv.tallChosen) {
    const want = state?.plan?.scene3d || state?.plan?.story || state?.plan?.game || state?.plan?.game3d ? 'window' : 'page';
    if (want !== pv.tall) Object.assign(pv, { tall: want, height: 0, stale: true });
  }
  const screen = screenNow();
  $('sheet-name').textContent = screen?.name ?? T('미리보기');
  const seg = (group, key, options) =>
    `<div class="seg" role="group" aria-label="${group}">${options.map(([value, text]) => `<button type="button" data-${key}="${value}" aria-pressed="${String(pv[key]) === String(value)}">${text}</button>`).join('')}</div>`;
  const address = `${pv.origin}/${pv.path !== '/' ? `#${pv.path}` : ''}`;
  setHtml($('nv-c'), `
    <div class="nv-g"><span class="nv-l">${T('배율')}</span>${seg(T('배율'), 'scale', [['fit', T('맞춤')], ['50', '50'], ['100', '100']])}</div>
    <div class="nv-g"><span class="nv-l">${T('너비')}</span>${seg(T('너비'), 'width', [['desktop', T('데스크톱')], ['phone', T('휴대폰')]])}</div>
    <div class="nv-g"><span class="nv-l">${T('높이')}</span>${seg(T('높이'), 'tall', [['page', T('페이지')], ['window', T('창')]])}</div>
    <div class="nv-g"><span class="nv-l">${T('누르면')}</span>${seg(T('앱을 누르면'), 'press', [['memo', T('메모')], ['use', T('눌러 보기')]])}</div>
    ${screen ? `<div class="nv-g"><span class="nv-l">${T('메모')}</span><button type="button" class="nv-b" data-memo-label="${esc(T('{name} 화면', { name: screen.name }))}" data-memo-screen="${esc(screen.name)}">${T('이 화면에 메모')}</button></div>` : ''}
    <div class="nv-g"><span class="nv-l">${T('앱')}</span><a class="nv-b nv-a" href="${esc(address)}" target="_blank" rel="noopener" title="${esc(address)}">${T('새 탭으로 열기')} ↗</a></div>`);
  $('nv-hint').classList.toggle('warn', pv.stretch);
  $('nv-hint').textContent = pv.stretch
    ? T('창 높이에 맞춘 부분이 있어 실제보다 길게 보일 수 있습니다. 높이를 창으로 바꾸면 실제처럼 보입니다.')
    : picking()
      ? T('고칠 곳을 누르면 메모가 됩니다. 작업은 멈추지 않습니다.')
      : T('눌러 볼 수 있는 실제 앱입니다.');
  layoutFrame();
  if (pv.stale) measure();
}
new ResizeObserver(() => layoutFrame()).observe($('well'));

// ---------------------------------------------------------------- agents on the page
//
// What is real and what is drawn. An agent has no mouse: it edits files. Claude Code's hooks
// tell the server which file each edit is in and where it begins, and the page says where the
// element from that line is. So where a pointer rests, the box around what it changes and the
// moment the box appears and flashes are real. The glide between two places and the way the
// box is dragged open are drawn here, so the eye can follow.

const ARROW = '<svg viewBox="0 0 17 20" aria-hidden="true"><path d="M1.5 1.5l13.5 8.2-6.3 1.3-3 5.900z"/></svg>';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** How long the Worker's pointer stays after its last edit. */
const WORKER_LINGER_MS = 20000;
const DRAG_MS = 460;
/** While a save is drawn, a new element comes every 45-140 ms: the pointer keeps up with it. */
const DRAW_DRAG_MS = 220;
const FLASH_MS = 1100;

/** What the page last said about where things are: { files, at, w, h }, in the page's own pixels. */
let seen = { files: {}, at: {}, marks: {}, unseen: new Set(), path: null, asked: new Set(), w: 0, h: 0 };
/** What the last question was about: the screen it was asked on, and which memos. */
let lookAsked = { path: null, keys: new Set() };
let lookId = 0;
let lookTimer = 0;
/** The drawn pointers, by agent number (0 is the Worker). */
const hands = new Map();
/** Agents that are at work but not on this screen: [{ n, group, path }]. */
let away = [];
/** What was last seen of each agent's edits, on this screen or not: n -> { edits, editing }. */
const editsSeen = new Map();
/** The agent last seen working on each file: whose pointer draws what that file's save adds. */
const fileHand = new Map();
/** An edit happened while the agent's piece was not on the page yet: when. Shown once it appears. */
const owed = new Map();
const OWED_MS = 8000;

/** Who is working where, from the state alone. */
function whereabouts() {
  const out = [];
  if (!state || state.finished || !buildStage()) return out;
  for (const a of state.agents) {
    if (!a.live) continue;
    const task = state.tasks.find((t) => t.status === 'working' && t.agent === a.n);
    const piece = state.pieces.find((p) => p.agent === a.n && (p.status === 'building' || p.status === 'polishing'));
    if (!task && !piece) continue;
    const file = a.file ?? task?.file ?? piece?.file ?? null;
    out.push({ n: a.n, file, line: a.file ? (a.line ?? null) : null, editing: a.editing, edits: a.edits, task, piece, name: task ? taskLabel(task) : (piece?.name ?? '') });
  }
  const w = state.workerEdit;
  if (w && (w.editing || serverNow() - Date.parse(w.at) < WORKER_LINGER_MS)) {
    out.push({ n: 0, file: w.file, line: w.line ?? null, editing: w.editing, edits: w.edits, task: null, piece: null, name: w.file.split('/').at(-1) });
  }
  return out;
}
const taskLabel = (task) => (task.kind === 'memo' ? T('메모 {n}', { n: memoNumbers().get(task.id) ?? '' }).trim() : task.kind === 'redo' ? T('결정 변경') : task.kind === 'sync' ? T('계약 변경') : T('점검'));
/** The screen a file belongs to, as the Worker registered it with the piece. */
const screenOfFile = (file) => state.pieces.findLast((p) => p.file === file)?.screen ?? null;

/** Ask the page where things are. Asked again whenever something may have moved, not on every frame. */
function lookSoon(delay = 120) {
  if (lookTimer) return;
  lookTimer = setTimeout(() => {
    lookTimer = 0;
    if (ui.tab !== 'app' || !appLive()) return;
    const targets = whereabouts()
      .filter((w) => w.file && w.line !== null)
      .map((w) => ({ key: String(w.n), file: w.file, line: w.line }));
    // And the elements my memos were left on.
    const marks = state.tasks
      .filter((t) => t.kind === 'memo' && t.anchor?.source && t.anchor.tag)
      .slice(-199)
      .map((t) => ({ key: t.id, source: t.anchor.source, tag: t.anchor.tag, text: t.anchor.text ?? '', nth: t.anchor.nth ?? 0 }));
    // And the one a memo is being written on now: agents keep changing the page while I type.
    if (pop?.anchor?.source) marks.unshift({ key: POP_KEY, source: pop.anchor.source, tag: pop.anchor.tag, text: pop.anchor.text ?? '', nth: pop.anchor.nth });
    lookAsked = { path: pv.path, keys: new Set(marks.map((m) => m.key)) };
    tellFrame({ type: 'look', id: ++lookId, targets, marks });
  }, delay);
}

function onLook(m) {
  if (m.id !== lookId) return;
  const box = (b) => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite);
  const pick = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([, b]) => box(b)).slice(0, 400));
  const unseen = new Set(Array.isArray(m.unseen) ? m.unseen.filter((k) => typeof k === 'string') : []);
  seen = { files: pick(m.files), at: pick(m.at), marks: pick(m.marks), unseen, path: lookAsked.path, asked: lookAsked.keys, w: Number(m.w) || 0, h: Number(m.h) || 0 };
  syncHands();
  syncPins();
  // What the mouse is on and what is being written on may have moved with the page.
  if ('hover' in m && picking()) {
    const el = pressedEl(m.hover);
    hov = el ? { box: el.box, label: el.label } : null;
    drawHover();
  }
  const moved = seen.marks[POP_KEY];
  if (pop?.box && moved && moved.some((v, i) => v !== pop.box[i])) {
    pop.box = moved;
    placePop();
  }
}

function hand(n) {
  let h = hands.get(n);
  if (h) return h;
  const make = (cls) => {
    const el = document.createElement('div');
    el.className = `${cls} a${n}${n > 10 ? ' twin' : ''}`;
    return el;
  };
  h = { n, cur: make('cur'), sel: make('sel'), reg: make('reg'), x: 0, y: 0, placed: false, phase: 'rest', t0: 0, spot: '', box: null, area: null, done: true, on: false, drawn: '' };
  h.cur.innerHTML = `${ARROW}<span class="lb"></span>`;
  h.lb = h.cur.querySelector('.lb');
  $('ov').append(h.reg, h.sel, h.cur);
  hands.set(n, h);
  return h;
}

/** Match the pointers to who is working where now. Called when the state or the page's answer changes. */
function syncHands() {
  const live = ui.tab === 'app' && appLive();
  const here = new Set();
  away = [];
  const now = performance.now();
  for (const w of live ? whereabouts() : []) {
    if (w.file) fileHand.set(w.file, w.n);
    const at = seen.at[String(w.n)] ?? null;
    const area = w.file ? (seen.files[w.file] ?? null) : null;
    const box = (w.line !== null && at) || area;
    const was = editsSeen.get(w.n);
    const edited = Boolean(was) && ((w.editing && !was.editing) || w.edits !== was.edits);
    editsSeen.set(w.n, { edits: w.edits, editing: w.editing });
    if (!box) {
      if (edited) owed.set(w.n, now);
      const screen = w.file ? screenOfFile(w.file) : null;
      const shown = screenNow()?.name ?? null;
      const path = screen && screen !== shown ? (pv.screens.find((s) => s.name === screen)?.path ?? null) : null;
      away.push({ n: w.n, group: !screen ? T('화면 밖') : screen === shown ? T('아직 화면에 없음') : T('{name} 화면', { name: screen }), path, name: w.name });
      continue;
    }
    here.add(w.n);
    const h = hand(w.n);
    // Drawing what it saved: the page leads the pointer, element by element.
    if (h.draw && now < h.draw.until) continue;
    const spot = `${w.file}:${w.line ?? ''}`;
    const fresh = !h.on;
    h.on = true;
    h.box = box;
    // The dashed line is the whole piece, shown when the pointer is on something smaller inside it.
    h.area = area && (area[2] !== box[2] || area[3] !== box[3]) ? area : null;
    // What it wrote while its piece was not on the page yet is shown as the piece appears.
    const late = fresh && now - (owed.get(w.n) ?? -OWED_MS) < OWED_MS;
    owed.delete(w.n);
    if (edited || late || (spot !== h.spot && !fresh)) {
      // A new edit: go there and drag the box open. If it already ended, the flash follows the drag.
      if (h.phase === 'rest' || h.phase === 'flash' || spot !== h.spot) {
        h.phase = 'go';
        h.t0 = now;
      }
    }
    h.done = !w.editing;
    h.spot = spot;
    h.sel.classList.toggle('mine', w.task?.kind === 'memo');
    setHtml(h.lb, `${w.n ? nn(w.n) : T('작업자')}${w.task ? `<em>${esc(w.name)}</em>` : ''}${!w.task && w.name && w.n ? `<span>${esc(w.name)}</span>` : ''}`);
  }
  for (const [n, h] of hands) {
    if (here.has(n)) continue;
    if (h.draw && now < h.draw.until) {
      here.add(n);
      continue;
    }
    h.on = false;
    h.placed = false;
    h.phase = 'rest';
    h.spot = '';
    for (const el of [h.cur, h.sel, h.reg]) el.classList.remove('on');
  }
  renderAway();
  drawMap();
  markHands();
  if (here.size > 0) startFrames();
  else drawEdges();
}

/**
 * The page is drawing what a save added, one element after another: the pointer of whoever
 * saved that file goes to each, and drags its box open there. It stays a moment after the
 * last, also when the agent has already finished its piece.
 */
function onDrawing(m) {
  const box = Array.isArray(m.box) && m.box.length === 4 && m.box.every(Number.isFinite) ? m.box : null;
  if (!box || typeof m.file !== 'string' || ui.tab !== 'app' || !appLive()) return;
  const working = whereabouts().find((w) => w.file === m.file);
  const n = working ? working.n : fileHand.get(m.file);
  if (n === undefined) return;
  const h = hand(n);
  const now = performance.now();
  const fresh = !h.on;
  h.on = true;
  h.box = box;
  h.area = null;
  h.spot = `${m.file}:draw`;
  h.phase = 'drag';
  h.t0 = now;
  h.done = m.done === true;
  h.draw = { until: now + (m.done ? 900 : 1600) };
  if (fresh || !h.lb.textContent) {
    const name = working?.name ?? pieceOfFile(m.file)?.name ?? '';
    setHtml(h.lb, `${n ? nn(n) : T('작업자')}${name && n ? `<span>${esc(name)}</span>` : ''}`);
  }
  clearTimeout(h.drawEnd);
  h.drawEnd = setTimeout(() => {
    h.draw = null;
    syncHands();
  }, (m.done ? 900 : 1600) + 30);
  startFrames();
}
const pieceOfFile = (file) => state.pieces.findLast((p) => p.file === file) ?? null;

let framing = 0;
function startFrames() {
  if (!framing) framing = requestAnimationFrame(frame);
}
let lastFrame = 0;
function frame(now) {
  framing = 0;
  const dt = Math.min(0.05, (now - lastFrame) / 1000) || 0.016;
  lastFrame = now;
  if (ui.tab !== 'app' || !appLive()) return;
  const z = pv.z;
  const still = calm.matches;
  const sheetW = $('page').clientWidth;
  let any = false;
  for (const h of hands.values()) {
    if (!h.on || !h.box) continue;
    any = true;
    const r = { x: h.box[0] * z, y: h.box[1] * z, w: Math.max(h.box[2] * z, 2), h: Math.max(h.box[3] * z, 2) };
    let prog = h.phase === 'rest' || h.phase === 'flash' ? 1 : 0;
    const dragMs = h.draw ? DRAW_DRAG_MS : DRAG_MS;
    if (h.phase === 'drag') prog = Math.min(1, (now - h.t0) / dragMs);
    // Where the pointer wants to be: along the lower part of the box, further right as the box is dragged open.
    // In a box as large as a whole screen it stays near the top left, where it can be seen.
    // A thing of a scroll story may reach past the page's sides, or stand off to one side
    // altogether (further along the story's way). What is seen of it is what is pointed at.
    const side = sheetW > 0 && r.x >= sheetW ? 1 : sheetW > 0 && r.x + r.w <= 0 ? -1 : 0;
    if (sheetW > 0 && !side) {
      const right = Math.min(r.x + r.w, sheetW);
      r.x = Math.max(r.x, 0);
      r.w = Math.max(right - r.x, 2);
    }
    let tx = r.x + Math.min(Math.max(r.w - 4, 4), Math.max(8, Math.min(r.w, 460) * (0.22 + 0.66 * prog)));
    let ty = r.y + (r.h > 150 ? 30 : Math.min(Math.max(r.h - 2, 2), Math.max(r.h * 0.62, r.h - 14)));
    // Off to one side: the pointer waits at that edge, those bound the same way one above
    // another, until the page comes to it.
    if (side) {
      tx = side > 0 ? sheetW - 14 : 6;
      for (const other of hands.values()) {
        if (other === h) break;
        if (other.on && other.side === side && Math.abs(other.ty - ty) < 24) ty = other.ty - 24;
      }
    } else {
      // Pieces that are still empty sit on one line: pointers bound for the same spot stand side by side.
      for (const other of hands.values()) {
        if (other === h) break;
        if (other.on && !other.side && Math.abs(other.ty - ty) < 18 && Math.abs(other.tx - tx) < 46) tx = other.tx + 46;
      }
    }
    h.side = side;
    h.tx = tx;
    h.ty = ty;
    if (!h.placed || still) {
      h.x = tx;
      h.y = ty;
      h.placed = true;
    } else {
      const f = 1 - Math.exp(-dt * (h.draw ? 22 : 12.5));
      h.x += (tx - h.x) * f;
      h.y += (ty - h.y) * f;
    }
    if (h.phase === 'go' && (still || Math.hypot(tx - h.x, ty - h.y) < 7 || now - h.t0 > 900)) {
      h.phase = 'drag';
      h.t0 = now;
    } else if (h.phase === 'drag' && (still || prog >= 1) && h.done) {
      h.phase = 'flash';
      h.t0 = now;
    } else if (h.phase === 'flash' && now - h.t0 > FLASH_MS) {
      h.phase = 'rest';
    }
    const drawn = `translate(${h.x.toFixed(1)}px,${h.y.toFixed(1)}px)`;
    if (drawn !== h.drawn) h.cur.style.transform = h.drawn = drawn;
    h.cur.classList.add('on');
    h.cur.classList.toggle('flip', h.x > sheetW - 70);
    const open = !side && (h.phase === 'drag' || h.phase === 'flash');
    h.sel.classList.toggle('on', open);
    h.sel.classList.toggle('fl', h.phase === 'flash');
    if (open) {
      const grow = h.phase === 'flash' || still ? 1 : Math.min(1, (now - h.t0) / (dragMs * 0.7));
      const s = h.sel.style;
      s.transform = `translate(${r.x.toFixed(1)}px,${r.y.toFixed(1)}px)`;
      s.width = `${(r.w * grow).toFixed(1)}px`;
      s.height = `${(r.h * Math.min(1, 0.35 + grow)).toFixed(1)}px`;
    }
    h.reg.classList.toggle('on', Boolean(h.area) && !side);
    if (h.area && !side) {
      const s = h.reg.style;
      const left = sheetW > 0 ? Math.max(h.area[0] * z, 0) : h.area[0] * z;
      const right = sheetW > 0 ? Math.min((h.area[0] + h.area[2]) * z, sheetW) : (h.area[0] + h.area[2]) * z;
      s.transform = `translate(${left.toFixed(1)}px,${(h.area[1] * z).toFixed(1)}px)`;
      s.width = `${Math.max(right - left, 0).toFixed(1)}px`;
      s.height = `${(h.area[3] * z).toFixed(1)}px`;
    }
  }
  drawDots();
  if (now - edgesAt > 200) {
    edgesAt = now;
    drawEdges();
  }
  if (any) startFrames();
}

let edgesAt = 0;
/** Pointers that are on this screen but above or below what the cell shows. */
function drawEdges() {
  const well = $('well');
  const top = well.scrollTop - $('sheet').offsetTop;
  const bottom = top + well.clientHeight;
  const up = [];
  const down = [];
  if (ui.tab === 'app' && appLive()) {
    for (const h of hands.values()) {
      if (!h.on || !h.placed) continue;
      if (h.y < top - 2) up.push(h.n);
      else if (h.y > bottom - 12) down.push(h.n);
    }
  }
  const chips = (list, arrow) =>
    list
      .sort((a, b) => a - b)
      .map((n) => `<button type="button" class="eg a${n}${n > 10 ? ' twin' : ''}" data-hand="${n}" title="${T('{who}이 일하는 곳으로', { who: agentName(n) })}">${n ? nn(n) : T('작업자')} ${arrow}</button>`)
      .join('');
  setHtml($('edge-up'), chips(up, '↑'));
  setHtml($('edge-down'), chips(down, '↓'));
}

/**
 * In place of a blank page: the app threw while drawing. While agents are at work that is
 * most often a file between two of its edits, and the next save brings the app back.
 */
function drawBroke() {
  const on = Boolean(pv.broken) && ui.tab === 'app' && appLive();
  const words = !on
    ? ''
    : // An error that stayed long enough to become a check is not somebody's half-done edit.
      state.tasks.some((t) => t.kind === 'check' && t.status !== 'done')
      ? T('앱이 그려지지 않습니다 · 점검이 이 오류를 에이전트에게 맡겼습니다')
      : whereabouts().length
        ? T('에이전트가 파일을 고치는 중이라 앱이 잠깐 멈췄습니다 · 다음 저장에서 돌아옵니다')
        : T('앱이 그려지지 않습니다 · 오류가 남아 있으면 점검이 에이전트에게 맡깁니다');
  setHtml($('broke'), on ? `<span class="eg why" title="${esc(pv.broken.message)}">${words}</span>` : '');
}

/** Agents at work somewhere this screen does not show: listed beside the app, by where they are. */
function renderAway() {
  const groups = new Map();
  for (const a of away) {
    if (!groups.has(a.group)) groups.set(a.group, { path: a.path, list: [] });
    groups.get(a.group).list.push(a);
  }
  const marks = (list) => list.map((a) => (a.n ? `<i class="an a${a.n}${a.n > 10 ? ' twin' : ''}" title="${esc(a.name)}">${nn(a.n)}</i>` : `<i class="an a0">${T('작업자')}</i>`)).join('');
  setHtml(
    $('away'),
    [...groups]
      .map(([group, g]) =>
        g.path
          ? `<button type="button" class="aw" data-tab="app" data-path="${esc(g.path)}" title="${esc(T('{name}으로 가기', { name: group }))}"><span>${esc(group)}</span>${marks(g.list)}</button>`
          : `<div class="aw"><span>${esc(group)}</span>${marks(g.list)}</div>`,
      )
      .join(''),
  );
  $('away').hidden = groups.size === 0;
}

// ---- the whole page, small

let mapScale = 0;
/** Pieces as boxes: finished ones light, the ones in hand in their agent's colour. Redrawn when the page answers. */
function drawMap() {
  const mini = $('mini');
  const live = ui.tab === 'app' && appLive();
  const z = pv.z;
  const W = $('page').clientWidth;
  const H = $('page').clientHeight;
  const files = live ? Object.entries(seen.files).filter(([file]) => state.pieces.some((p) => p.file === file)) : [];
  $('mini-g').hidden = !live || !W || !H || files.length === 0;
  if ($('mini-g').hidden) return;
  const s = (mapScale = Math.min(110 / W, 132 / H));
  mini.style.width = `${Math.round(W * s)}px`;
  mini.style.height = `${Math.round(H * s)}px`;
  // Large boxes first, so a piece inside another (a screen inside its frame) is drawn on top of it.
  files.sort((a, b) => b[1][2] * b[1][3] - a[1][2] * a[1][3]);
  const want = new Set(files.map(([file]) => file));
  for (const el of [...mini.querySelectorAll('.mp')]) if (!want.has(el.dataset.file)) el.remove();
  for (const [file, b] of files) {
    let el = mini.querySelector(`.mp[data-file="${CSS.escape(file)}"]`);
    if (!el) {
      el = document.createElement('div');
      el.dataset.file = file;
    }
    mini.insertBefore(el, $('mini-vp'));
    const piece = state.pieces.findLast((p) => p.file === file);
    const busy = piece && (piece.status === 'building' || piece.status === 'polishing') ? piece.agent : (state.tasks.find((t) => t.status === 'working' && t.file === file && (t.agent ?? 0) > 0)?.agent ?? 0);
    el.className = `mp${busy ? ` on a${busy}` : piece?.status === 'done' ? ' fin' : ''}`;
    // What stands off to one side of the page (further along a scroll story's way) is not on this map.
    el.hidden = b[0] * z >= W || (b[0] + b[2]) * z <= 0;
    el.style.transform = `translate(${(b[0] * z * s).toFixed(1)}px,${(b[1] * z * s).toFixed(1)}px)`;
    el.style.width = `${Math.max(2, b[2] * z * s).toFixed(1)}px`;
    el.style.height = `${Math.max(2, b[3] * z * s - 1).toFixed(1)}px`;
  }
  drawView();
  drawDots();
}
/** The part of the page that is in view now. */
function drawView() {
  if (!mapScale || $('mini-g').hidden) return;
  const well = $('well');
  const top = Math.max(0, well.scrollTop - $('sheet').offsetTop);
  const H = $('page').clientHeight;
  const vp = $('mini-vp').style;
  vp.transform = `translateY(${(top * mapScale).toFixed(1)}px)`;
  vp.height = `${(Math.max(8, Math.min(H - top, well.clientHeight - Math.max(0, $('sheet').offsetTop - well.scrollTop))) * mapScale).toFixed(1)}px`;
}
function drawDots() {
  if (!mapScale || $('mini-g').hidden) return;
  const mini = $('mini');
  for (const h of hands.values()) {
    h.dot ??= mini.appendChild(Object.assign(document.createElement('div'), { className: 'md' }));
    const hidden = !h.on || !h.placed;
    if (h.dot.hidden !== hidden) h.dot.hidden = hidden;
    const at = hidden ? '' : `translate(${(h.x * mapScale).toFixed(1)}px,${(h.y * mapScale).toFixed(1)}px)`;
    if (at && at !== h.dotAt) h.dot.style.transform = h.dotAt = at;
  }
}
function mapGo(event) {
  const box = $('mini').getBoundingClientRect();
  if (!mapScale || !box.height) return;
  const y = (event.clientY - box.top) / mapScale;
  $('well').scrollTop = Math.max(0, y + $('sheet').offsetTop - $('well').clientHeight / 2);
}
$('mini').addEventListener('pointerdown', (event) => {
  $('mini').setPointerCapture(event.pointerId);
  mapGo(event);
});
$('mini').addEventListener('pointermove', (event) => {
  if ($('mini').hasPointerCapture(event.pointerId)) mapGo(event);
});
$('well').addEventListener(
  'scroll',
  () => {
    placeWindow();
    drawView();
    drawEdges();
    if (pv.measureLater && !windowed() && !measureShows()) measure();
  },
  { passive: true },
);

/** The pointer of the agent whose row is under the mouse stands out, with what it is working on. */
function markHands() {
  const hot = ui.hot === null || ui.hot === undefined ? null : Number(ui.hot);
  const any = hot !== null && hands.get(hot)?.on;
  $('ov').classList.toggle('dim', Boolean(any));
  for (const h of hands.values()) for (const el of [h.cur, h.sel, h.reg]) el.classList.toggle('hi', any && h.n === hot);
}

/** Bring an agent's pointer into view. False when it has none on this screen. */
function showHandOf(n) {
  const gone = away.find((a) => a.n === n);
  if (gone?.path) {
    goScreen(gone.path);
    return true;
  }
  const h = hands.get(n);
  if (!h?.on || !h.box) return false;
  const well = $('well');
  well.scrollTop = Math.max(0, h.box[1] * pv.z + $('sheet').offsetTop - well.clientHeight / 3);
  return true;
}

// ---------------------------------------------------------------- the record
//
// Who built what, what I asked for and what came of it, what was decided. The server puts it
// together from the activity log, so it reads the same for a project opened again later.

function loadRecord() {
  const rec = ui.record;
  if (rec.loading) return;
  rec.loading = true;
  rec.asked = state?.updatedAt ?? '';
  fetch('/api/record', { headers: { 'x-mx-token': token } })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then(
      (body) => {
        rec.data = body.record ?? null;
        rec.failed = false;
      },
      () => {
        rec.failed = true;
      },
    )
    .finally(() => {
      rec.loading = false;
      rec.at = performance.now();
      if (ui.tab === 'record') render();
    });
}

/** Keep the record fresh while it is being looked at, without asking on every change. */
function refreshRecord() {
  const rec = ui.record;
  if (ui.tab !== 'record' || rec.loading || rec.asked === state.updatedAt) return;
  const wait = Math.max(0, 2500 - (performance.now() - rec.at));
  if (rec.timer) return;
  rec.timer = setTimeout(() => {
    rec.timer = 0;
    if (ui.tab === 'record') loadRecord();
  }, rec.data ? wait : 0);
}

function recordSheet() {
  const r = ui.record.data;
  if (!r) {
    return `<div class="doc"><section class="sec"><h3>${T('기록')}</h3><div><p class="writing">${ui.record.failed ? T('기록을 읽지 못했습니다. 다시 연결되면 보입니다') : T('기록을 읽는 중')}</p></div></section></div>`;
  }
  const hm = (iso) => {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const sec = (ms) => dur(ms / 1000);
  const where = state.finished ? T('완료|상태') : r.builtAt ? T('다 만들었고, 메모를 받는 중') : T('만드는 중 · 지금까지의 기록');
  const n = r.totals;
  const figures = [
    [T('일한 시간'), sec(r.workMs)],
    [T('에이전트'), T('{n}명', { n: n.agents })],
    [T('만든 조각'), T('{n}개', { n: n.pieces })],
    [T('편집'), T('{n}번', { n: n.edits })],
    [T('내 메모'), T('{n}개', { n: n.memos })],
    [T('결정'), n.changed ? `${T('{n}건', { n: n.decisions })} · ${T('바꾼 것 {n}', { n: n.changed })}` : T('{n}건', { n: n.decisions })],
    [T('점검'), T('{n}건', { n: n.checks })],
  ];
  const head = `<header class="rec-h"><p class="rec-s">${where}</p><p class="rec-q">${esc(r.request)}</p><dl class="rec-n">${figures.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></header>`;

  const who = (p) => {
    if (!p.builtBy) return `<span class="rec-d">${T('아직')}</span>`;
    const more = p.polishedBy.filter((x) => x !== p.builtBy);
    return av(p.builtBy) + (more.length ? `<span class="rec-d">${T('다듬음')}</span>${more.map(av).join('')}` : p.polishedBy.length ? `<span class="rec-d">${T('다듬음')}</span>` : '');
  };
  const built = r.screens
    .map(
      (s) =>
        `<section class="sec"><h3>${esc(s.name)}<small>${T('조각 {n}개', { n: s.pieces.length })}</small></h3><ul class="rec-l">${s.pieces
          .map(
            (p) =>
              `<li><span class="rec-a">${who(p)}</span><span class="rec-b"><b>${esc(p.name)}</b><span class="rec-d">${STAGE_NAMES[p.stage] ?? ''} · ${esc(p.file)}</span>${p.summary ? `<span class="rec-x">${esc(p.summary)}</span>` : ''}</span><span class="rec-c">${p.ms ? sec(p.ms) : ''}${p.edits ? ` · ${T('편집 {n}', { n: p.edits })}` : ''}</span></li>`,
          )
          .join('')}</ul></section>`,
    )
    .join('');

  const result = (t) =>
    t.status === 'done'
      ? t.agent === null
        ? `<span class="rec-d">${T('다음 저장에서 사라짐')}</span>`
        : `${av(t.agent)}<span class="rec-d">${t.tookMs === null ? '' : T('{t} 만에', { t: sec(t.tookMs) })}</span>`
      : `<span class="rec-d">${t.status === 'working' ? T('고치는 중') : T('기다리는 중')}</span>`;
  const memos = r.memos.length
    ? `<section class="sec"><h3>${T('내 메모')}<small>${T('{n}개', { n: r.memos.length })}</small></h3><ul class="rec-l">${r.memos
        .map(
          (t) =>
            `<li><span class="rec-a"><span class="no${t.status === 'done' ? ' done' : ''}">${t.n}</span></span><span class="rec-b"><b>${esc(t.text)}</b>${t.where ? `<span class="rec-d">${esc(t.where)}</span>` : ''}${t.summary ? `<span class="rec-x">${esc(t.summary)}</span>` : ''}</span><span class="rec-c">${result(t)}</span></li>`,
        )
        .join('')}</ul></section>`
    : '';
  const decided = (d) => {
    if (d.changedFrom) return `${T('내가 바꿈')} · ${T('대리인은 “{choice}”', { choice: esc(d.changedFrom) })}`;
    if (d.decidedBy === 'user') return T('내가 정함');
    const sure = d.confidence === null ? '' : ` · ${T('확신 {pct}%', { pct: Math.round(d.confidence * 100) })}`;
    return `${T('대리인')}${sure}${d.unsure ? ` · ${T('확신 낮음')}` : ''}`;
  };
  const decisions = r.decisions.length
    ? `<section class="sec"><h3>${T('결정')}<small>${T('{n}건', { n: r.decisions.length })}</small></h3><ul class="rec-l">${r.decisions
        .map((d) => `<li><span class="rec-a">${d.askedBy ? av(d.askedBy) : `<span class="rec-d">${T('작업자')}</span>`}</span><span class="rec-b"><b>${esc(d.question)}</b><span class="rec-x">${d.chosen === null ? T('아직 정해지지 않음') : esc(d.chosen)}</span></span><span class="rec-c"><span class="rec-d">${decided(d)}</span></span></li>`)
        .join('')}</ul></section>`
    : '';
  const checks = r.checks.length
    ? `<section class="sec"><h3>${T('점검')}<small>${T('앱이 알린 오류 {n}건', { n: r.checks.length })}</small></h3><ul class="rec-l">${r.checks
        .map(
          (t) =>
            `<li><span class="rec-a"><span class="no ck${t.status === 'done' ? ' done' : ''}">!</span></span><span class="rec-b"><b${isSaid(t.text) ? '' : ' class="mono"'}>${esc(said(t.text))}</b><span class="rec-d">${sourceWord(t.source)}${t.file ? ` · ${esc(t.file)}` : ''}</span>${t.summary ? `<span class="rec-x">${esc(t.summary)}</span>` : ''}</span><span class="rec-c">${result(t)}</span></li>`,
        )
        .join('')}</ul></section>`
    : '';
  const agents = r.agents.length
    ? `<section class="sec"><h3>${T('에이전트')}<small>${T('{n}명', { n: r.agents.length })}</small></h3><ul class="rec-l">${r.agents
        .map(
          (a) =>
            `<li><span class="rec-a">${av(a.n)}</span><span class="rec-b"><span class="rec-x">${T('만든 조각 {n}', { n: a.built })}${a.polished ? ` · ${T('다듬은 조각 {n}', { n: a.polished })}` : ''}${a.tasks ? ` · ${T('메모·점검 {n}', { n: a.tasks })}` : ''} · ${T('편집 {n}번', { n: a.edits })}</span></span><span class="rec-c">${sec(a.ms)}</span></li>`,
        )
        .join('')}${r.worker.edits || r.worker.tasks ? `<li><span class="rec-a"><span class="rec-d">${T('작업자')}</span></span><span class="rec-b"><span class="rec-x">${T('공용 파일과 화면 뼈대')} · ${T('편집 {n}번', { n: r.worker.edits })}${r.worker.tasks ? ` · ${T('메모 {n}', { n: r.worker.tasks })}` : ''}</span></span><span class="rec-c"></span></li>` : ''}</ul></section>`
    : '';
  const marks = [[T('시작'), r.startedAt], ...r.stages.map((s) => [s.stage === 'done' ? T('다 만듦') : T('{stage} 시작', { stage: STAGE_NAMES[s.stage] ?? s.stage }), s.at]), ...(r.finishedAt ? [[T('완료|상태'), r.finishedAt]] : [])];
  const times = `<section class="sec"><h3>${T('시간')}</h3><div><p class="rec-t">${marks.map(([k, at]) => `<span><b>${hm(at)}</b> ${k}</span>`).join('')}</p>${r.idleMs ? `<p class="rec-d">${T('2분 넘게 아무 일도 없던 시간({t})은 일한 시간에서 뺐습니다.', { t: sec(r.idleMs) })}</p>` : ''}</div></section>`;
  return `<div class="doc rec">${head}${built}${memos}${decisions}${checks}${agents}${times}</div>`;
}

// ---------------------------------------------------------------- my memos on the page
//
// In memo mode a press in the app is a memo. The page says which element was pressed; its
// name, the box to write in and the numbers that stay on the page are drawn here, over the
// frame. A memo keeps where its element came from (file and lines) and what it was (tag,
// words), so the number finds the element again after the files change.

const KIND = {
  button: T('버튼'), link: T('링크'), heading: T('제목'), image: T('그림'), field: T('입력 칸'), choice: T('선택 칸'), text: T('글'), list: T('목록'), item: T('항목'),
  nav: T('메뉴'), header: T('머리글'), footer: T('바닥글'), form: T('입력 양식'), table: T('표'), row: T('줄'), cell: T('칸'), area: T('영역'),
  object: T('3D 물체'),
};
const QUICK = [T('더 크게'), T('더 작게'), T('더 진하게'), T('둥글게'), T('빼기')];
/** For a thing of a 3D scene: what one asks of an object, not of a box on a page. */
const QUICK_3D = [T('더 크게'), T('더 작게'), T('더 밝게'), T('천천히'), T('빼기')];
/** The element a memo is being written on, among the ones the page is asked about. No task has this id. */
const POP_KEY = '~pop';
/** A finished memo's number turns into a check, then steps back. */
const PIN_FADE_MS = 6000;
/** How long an element must be missing before the memo says so: the page is redrawn in steps. */
const LOST_MS = 1500;

/** What the mouse is on in memo mode: { box, label }. */
let hov = null;
/** The memo being written: { anchor, form, mark, pin, x, y, sending }. x and y are the page's own pixels. */
let pop = null;
/** Each memo's number on the page: id -> { el, x, y, done, missing }. */
const pins = new Map();
/** Memos whose element is no longer on its screen. */
const lost = new Set();
let wantMemo = null;
let pinTimer = 0;

const picking = () => Boolean(state) && ui.tab === 'app' && appLive() && pv.press === 'memo' && connected && !state.finished;

/** Tell the page whether a press is a memo or the app's own. */
function tellPick() {
  const on = picking();
  // What is being written is put away when I leave the app or memo mode. A dropped connection
  // or a restarting app is no reason to lose the words.
  if (pop && (ui.tab !== 'app' || pv.press !== 'memo' || state?.finished || !pv.frame)) closePop();
  // While the app is being used, the numbers on it let presses through to what is under them.
  $('mk').classList.toggle('use', !on);
  if (pv.pickSent === on) return;
  pv.pickSent = on;
  tellFrame({ type: 'pick', on });
  if (!on) {
    hov = null;
    drawHover();
  }
}

/** What the page said about an element, checked, with the name the user sees. */
function pressedEl(el) {
  if (!el || typeof el !== 'object') return null;
  const box = el.box;
  if (typeof el.source !== 'string' || !/^.{1,380}:\d{1,7}:\d{1,7}$/.test(el.source) || typeof el.tag !== 'string') return null;
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite)) return null;
  const file = el.source.replace(/:\d+:\d+$/, '');
  const text = typeof el.text === 'string' ? el.text.slice(0, 60) : '';
  const short = text.length > 16 ? `${text.slice(0, 15).trimEnd()}…` : text;
  // An element with no words is called by its kind and the piece it belongs to: "그림 · 오시는 길".
  const piece = state.pieces.findLast((p) => p.file === file);
  const label = `${Object.hasOwn(KIND, el.as) ? KIND[el.as] : KIND.area}${short ? ` · ${short}` : piece ? ` · ${piece.name}` : ''}`;
  const part = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5);
  const nth = Number.isInteger(el.nth) && el.nth >= 0 ? el.nth : 0;
  return { source: el.source, tag: el.tag, text, box, label, nth, of: Number.isInteger(el.of) && el.of > nth ? el.of : nth + 1, rx: part(el.rx), ry: part(el.ry) };
}

const boxed = (el, box) => {
  const z = pv.z;
  el.style.transform = `translate(${(box[0] * z).toFixed(1)}px,${(box[1] * z).toFixed(1)}px)`;
  el.style.width = `${Math.max(2, box[2] * z).toFixed(1)}px`;
  el.style.height = `${Math.max(2, box[3] * z).toFixed(1)}px`;
};

function drawHover() {
  const mk = $('mk');
  let el = mk.querySelector('.hov');
  // What is being written on is already marked and named: no second outline on it.
  if (!hov || !picking() || (pop?.box && pop.box.every((v, i) => v === hov.box[i]))) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.className = 'hov';
    el.innerHTML = '<span class="hov-l"></span>';
    mk.prepend(el);
  }
  boxed(el, hov.box);
  el.classList.toggle('low', hov.box[1] * pv.z < 17);
  // Something as large as the page itself (the sky of a drawn picture) is outlined, not tinted.
  const sheet = $('page');
  el.classList.toggle('all', hov.box[2] * pv.z >= sheet.clientWidth * 0.8 && hov.box[3] * pv.z >= Math.min(sheet.clientHeight, $('well').clientHeight) * 0.6);
  el.firstChild.textContent = hov.label;
}

/**
 * Where a memo's number sits: where the press was. On something small (a button, a word) it
 * sits on the corner instead, so it does not cover what the memo is about.
 */
function pinSpot(box, rel) {
  const z = pv.z;
  if (box[2] * z < 240 && box[3] * z < 72) return { x: (box[0] + box[2]) * z + 5, y: box[1] * z, small: true };
  return { x: (box[0] + rel.x * box[2]) * z, y: (box[1] + rel.y * box[3]) * z, small: false };
}

/** The page was pressed in memo mode: mark what was pressed and ask what to change. */
function openPop(m) {
  if (!picking()) return;
  if (pop) {
    // Words already written are not thrown away by a press elsewhere: the box says it is still here.
    const input = pop.form.querySelector('textarea');
    if (pop.sending || input.value.trim()) {
      input.focus({ preventScroll: true });
      pop.form.classList.remove('nudge');
      void pop.form.offsetWidth;
      pop.form.classList.add('nudge');
      return;
    }
  }
  const el = pressedEl(m.el);
  const screen = screenNow();
  const anchor = el
    ? {
        source: el.source,
        tag: el.tag,
        ...(el.text ? { text: el.text } : {}),
        nth: el.nth,
        // One of several that the same lines drew (a list): how many there were.
        ...(el.of > 1 ? { of: el.of } : {}),
        label: el.label,
        relative: { x: el.rx, y: el.ry },
        viewport: { w: Number(m.w) || 0, h: Number(m.h) || 0 },
        ...(screen ? { screen: screen.name } : {}),
      }
    : screen
      ? { label: T('{name} 화면', { name: screen.name }), screen: screen.name }
      : null;
  closePop();
  const number = state.tasks.filter(ownMemo).length + 1;
  const mk = $('mk');
  const form = document.createElement('form');
  form.className = 'pop';
  form.setAttribute('aria-label', T('메모 남기기'));
  // "On <label>" reads before the label in some languages and after it in others.
  const on = T('{name}에 메모').split('{name}');
  form.innerHTML = `<div class="pop-h"><i>${number}</i>${on[0] ? `<span class="pre">${on[0]}</span>` : ''}<b>${esc(anchor?.label ?? T('전체'))}</b><span>${on[1]}</span><button type="button" data-pop="close">${T('닫기')}</button></div>
    <textarea aria-label="${T('메모')}" placeholder="${T('무엇을 어떻게 바꿀까요')}"></textarea>
    <div class="quick" role="group" aria-label="${T('빠른 답')}">${(String(anchor?.tag ?? '').startsWith('three-') ? QUICK_3D : QUICK).map((q) => `<button type="button" data-quick="${q}">${q}</button>`).join('')}</div>
    <div class="pop-f"><span>${T('Enter로 남기기 · 작업은 멈추지 않습니다')}</span><button type="submit">${T('남기기')}</button></div>`;
  const mark = el ? Object.assign(document.createElement('div'), { className: 'pick' }) : null;
  const pin = Object.assign(document.createElement('div'), { className: 'pin new', textContent: String(number) });
  if (mark) mk.append(mark);
  mk.append(pin, form);
  pop = { anchor, form, mark, pin, box: el?.box ?? null, rel: el ? { x: el.rx, y: el.ry } : null, x: Number(m.x) || 0, y: Number(m.y) || 0, sending: false };
  placePop();

  const input = form.querySelector('textarea');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    sendPop(input.value);
  });
  input.addEventListener('keydown', (event) => {
    // Enter while a syllable is still being put together (Korean, Japanese, Chinese input) is not "send".
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      sendPop(input.value);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      closePop();
      backToPage();
    }
  });
  form.addEventListener('click', (event) => {
    const b = event.target.closest('button');
    if (b?.dataset.pop === 'close') closePop();
    // A quick answer is the words themselves, sent as the memo. How to do it is the agent's to work out.
    else if (b?.dataset.quick) sendPop(input.value.trim() ? `${input.value.trim()}, ${b.dataset.quick}` : b.dataset.quick);
  });
  input.focus({ preventScroll: true });
}

/** Put the box beside what was pressed, inside what the cell shows. */
function placePop() {
  if (!pop) return;
  const z = pv.z;
  const spot = pop.box ? pinSpot(pop.box, pop.rel) : { x: pop.x * z, y: pop.y * z, small: false };
  if (pop.mark && pop.box) boxed(pop.mark, pop.box);
  pop.pin.style.transform = `translate(${spot.x.toFixed(1)}px,${spot.y.toFixed(1)}px)`;
  const well = $('well');
  const sheet = $('sheet');
  const visibleBottom = well.scrollTop - sheet.offsetTop + well.clientHeight;
  const height = pop.form.offsetHeight;
  // Under what was pressed, so the box does not cover it: what is being written about stays in sight.
  // Something tall (a whole section) would push it out of view, so there it sits beside the press.
  // Above when there is no room below.
  const clear = pop.box !== null && pop.box[3] * z < 260;
  const left = spot.small ? pop.box[0] * z : spot.x - 24;
  const under = clear ? (pop.box[1] + pop.box[3]) * z + 8 : spot.y + 14;
  const over = (clear ? pop.box[1] * z - 10 : spot.y - 16) - height;
  pop.form.style.left = `${Math.round(Math.max(8, Math.min(left, sheet.clientWidth - 328)))}px`;
  pop.form.style.top = `${Math.round(under + height > visibleBottom - 8 ? Math.max(8, over) : under)}px`;
  drawHover();
}

/** After the box is put away the keys are the page's again (scrolling). No ring is drawn for that: nobody moved there. */
function backToPage() {
  const well = $('well');
  well.classList.add('quiet');
  well.addEventListener('blur', () => well.classList.remove('quiet'), { once: true });
  well.focus({ preventScroll: true });
}

function closePop(sent = false) {
  if (!pop) return;
  pop.form.remove();
  pop.mark?.remove();
  // Once sent, the number stays where it is until the memo's own number takes its place.
  const ghost = pop.pin;
  if (sent) {
    ghost.classList.add('ghost');
    setTimeout(() => ghost.remove(), 2000);
  } else ghost.remove();
  pop = null;
  drawHover();
}

function sendPop(raw) {
  const text = raw.trim();
  if (!pop || pop.sending) return;
  if (!text) return void pop.form.querySelector('textarea').focus();
  const mine = pop;
  mine.sending = true;
  mine.form.classList.add('busy');
  act(
    post('/api/memos', { text, anchor: mine.anchor }).then(
      () => {
        if (pop !== mine) return;
        closePop(true);
        backToPage();
      },
      (err) => {
        // The words stay in the box rather than be lost.
        mine.sending = false;
        mine.form.classList.remove('busy');
        throw err;
      },
    ),
  );
}
// A press elsewhere puts an empty box away. One with words in it stays.
document.addEventListener('mousedown', (event) => {
  if (pop && !pop.sending && !pop.form.contains(event.target) && !pop.form.querySelector('textarea').value.trim()) closePop();
});

/** Match the numbers on the page to the memos and to where the page says their elements are now. */
function syncPins() {
  if (!state) return;
  const mk = $('mk');
  const live = ui.tab === 'app' && appLive();
  const numbers = memoNumbers();
  const z = pv.z;
  const now = serverNow();
  const tick = performance.now();
  const shown = screenNow()?.name ?? null;
  const want = new Set();
  let changed = false;
  let again = 0;
  for (const t of state.tasks) {
    if (t.kind !== 'memo' || !t.anchor?.source || !t.anchor.tag) continue;
    let p = pins.get(t.id);
    if (!p) pins.set(t.id, (p = { el: null, x: 0, y: 0, done: false, missing: 0 }));
    const box = live ? (seen.marks[t.id] ?? null) : null;
    // Only the screen the memo was left on can say that its element is gone.
    const asked = live && !pv.broken && seen.asked.has(t.id) && seen.path === pv.path && (!pv.registry || !t.anchor.screen || t.anchor.screen === shown);
    if (box || (asked && seen.unseen.has(t.id))) {
      p.missing = 0;
      if (lost.delete(t.id)) changed = true;
    } else if (asked) {
      p.missing ||= tick;
      if (tick - p.missing >= LOST_MS) {
        if (!lost.has(t.id)) changed = true;
        lost.add(t.id);
      } else again = Math.max(again, LOST_MS - (tick - p.missing) + 80);
    }
    if (!box) continue;
    want.add(t.id);
    if (!p.el) {
      p.el = document.createElement('button');
      p.el.type = 'button';
      p.el.dataset.pin = t.id;
      mk.append(p.el);
      // The number written while the box was open has done its work.
      mk.querySelector('.pin.ghost')?.remove();
    }
    const spot = pinSpot(box, t.anchor.relative ?? { x: 0.5, y: 0.5 });
    p.x = spot.x;
    p.y = spot.y;
    p.done = t.status === 'done';
    const since = p.done ? now - Date.parse(t.doneAt) : 0;
    if (p.done && since < PIN_FADE_MS) again = Math.max(again, PIN_FADE_MS - since + 50);
    p.el.className = `pin${p.done ? ' done' : ''}${p.done && since >= PIN_FADE_MS ? ' faded' : ''}${ui.hotMemo === t.id ? ' show' : ''}`;
    p.el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
    // On a thing that stands off to one side of the page (further along a scroll story's way), there is nowhere to put it.
    const sheetW = $('page').clientWidth;
    p.el.hidden = sheetW > 0 && (box[0] * z >= sheetW || (box[0] + box[2]) * z <= 0);
    const face = p.done ? 'done' : String(numbers.get(t.id));
    if (p.el.dataset.face !== face) {
      p.el.dataset.face = face;
      p.el.innerHTML = p.done ? CHECK : face;
    }
    const tip = `${T('메모 {n}', { n: numbers.get(t.id) })} · ${t.text}`;
    if (p.el.title !== tip) {
      p.el.title = tip;
      p.el.setAttribute('aria-label', tip);
    }
  }
  for (const [id, p] of pins) {
    if (want.has(id)) continue;
    p.el?.remove();
    p.el = null;
    if (!state.tasks.some((t) => t.id === id)) pins.delete(id);
  }
  if (wantMemo && want.has(wantMemo)) {
    const p = pins.get(wantMemo);
    const well = $('well');
    well.scrollTop = Math.max(0, p.y + $('sheet').offsetTop - well.clientHeight / 3);
    wantMemo = null;
  }
  if (again && !pinTimer) {
    pinTimer = setTimeout(() => {
      pinTimer = 0;
      lookSoon();
      syncPins();
    }, again);
  }
  drawMemoDots();
  if (changed) renderMine(numbers);
}

/** Open memos on the map, in my colour. */
function drawMemoDots() {
  const mini = $('mini');
  const keep = new Set();
  if (mapScale && !$('mini-g').hidden) {
    for (const [id, p] of pins) {
      if (!p.el || p.done) continue;
      keep.add(id);
      let dot = mini.querySelector(`.md.me[data-memo="${CSS.escape(id)}"]`);
      if (!dot) {
        dot = Object.assign(document.createElement('div'), { className: 'md me' });
        dot.dataset.memo = id;
        mini.append(dot);
      }
      dot.style.transform = `translate(${(p.x * mapScale).toFixed(1)}px,${(p.y * mapScale).toFixed(1)}px)`;
    }
  }
  for (const dot of [...mini.querySelectorAll('.md.me')]) if (!keep.has(dot.dataset.memo)) dot.remove();
}

/** Go to where a memo was left: its screen, then its number. */
function showMemo(id) {
  const t = state.tasks.find((x) => x.id === id);
  if (!t?.anchor?.source) return;
  if (ui.tab !== 'app') {
    ui.tab = 'app';
    ui.tabChosen = true;
  }
  const path = t.anchor.screen ? (pv.screens.find((s) => s.name === t.anchor.screen)?.path ?? null) : null;
  wantMemo = id;
  setTimeout(() => {
    if (wantMemo === id) wantMemo = null;
  }, 4000);
  if (path && path !== pv.path) goScreen(path);
  render();
}
/** The memo under the mouse in the list shows its number on the page, and the other way round. */
function hotMemo(id) {
  if (ui.hotMemo === id) return;
  ui.hotMemo = id;
  for (const [key, p] of pins) p.el?.classList.toggle('show', key === id);
}
$('memos').addEventListener('mouseover', (event) => hotMemo(event.target.closest('[data-memo]')?.dataset.memo ?? null));
$('memos').addEventListener('mouseleave', () => hotMemo(null));
$('memos').addEventListener('focusin', (event) => hotMemo(event.target.closest('[data-memo]')?.dataset.memo ?? null));
$('memos').addEventListener('focusout', () => hotMemo(null));

// ---------------------------------------------------------------- actions

function fail(err) {
  const box = $('error');
  box.textContent = err.message;
  box.hidden = false;
}
const act = (promise) => promise.then(() => ($('error').hidden = true), fail);
const setCount = (delta) => act(post('/api/settings', { agents: state.settings.agents + delta }));

translatePage();
{
  const pick = $('lang');
  for (const code of LANGS) pick.append(new Option(LANG_NAMES[code], code, false, code === lang));
  pick.addEventListener('change', () => setLang(pick.value));
}
$('dec').addEventListener('click', () => setCount(-1));
$('inc').addEventListener('click', () => setCount(1));
$('pause').addEventListener('click', () => act(post('/api/pause', { on: !state.paused })));
$('low').addEventListener('click', () => act(post('/api/settings', { stopOnLowConfidence: !state.settings.stopOnLowConfidence })));
$('finish').addEventListener('click', () => {
  if (!confirm(T('완료할까요? 에이전트는 하던 조각까지만 끝내고 멈춥니다.'))) return;
  ui.wantRecord = true;
  act(post('/api/finish'));
});
$('tl-toggle').addEventListener('click', () => {
  const min = $('app').classList.toggle('tl-min');
  $('tl-toggle').setAttribute('aria-expanded', String(!min));
  $('tl-toggle').setAttribute('aria-label', min ? T('타임라인 펴기') : T('타임라인 접기'));
  render();
});

$('composer').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = $('whole');
  const text = input.value.trim();
  if (!text) return input.focus();
  const target = ui.target;
  input.value = '';
  ui.target = null;
  render();
  act(
    post('/api/memos', { text, anchor: target }).catch((err) => {
      // Give the words and the place back rather than lose them, unless the user has moved on.
      if (!input.value) input.value = text;
      ui.target ??= target;
      render();
      throw err;
    }),
  );
});

document.addEventListener('input', (event) => {
  const el = event.target;
  if (el instanceof HTMLTextAreaElement && el.dataset.bfStep) (ui.brief[el.dataset.bfStep] ??= {})[el.dataset.bfQ] = el.value;
});
document.addEventListener('click', (event) => {
  const el = event.target.closest('button');
  if (!el || !state) return;
  const d = el.dataset;
  if (d.tab) {
    ui.tab = d.tab;
    ui.tabChosen = true;
    // The app went somewhere it cannot be heard from (a link to another site): bring it back.
    if (d.tab === 'app' && pv.frame && !pv.hello && pv.left) pv.frame.src = `${pv.origin}/${(d.path ?? pv.path) !== '/' ? `#${d.path ?? pv.path}` : ''}`;
    else if (d.path) goScreen(d.path);
    render();
  } else if (d.press) {
    pv.press = d.press === 'use' ? 'use' : 'memo';
    render();
  } else if (d.showMemo) {
    showMemo(d.showMemo);
  } else if (d.pin) {
    // The number on the page leads to its memo in the list.
    ui.litMemo = d.pin;
    render();
    $('memos').querySelector(`[data-memo="${CSS.escape(d.pin)}"]`)?.scrollIntoView({ block: 'nearest' });
    setTimeout(() => {
      if (ui.litMemo === d.pin) ui.litMemo = null;
      render();
    }, 1600);
  } else if (d.tall) {
    pv.tall = d.tall === 'window' ? 'window' : 'page';
    pv.tallChosen = true;
    pv.height = 0;
    pv.stale = true;
    $('well').scrollTop = 0;
    renderApp();
  } else if (d.scale || d.width) {
    if (d.scale) pv.scale = d.scale;
    if (d.width && d.width !== pv.width) {
      pv.width = d.width;
      pv.height = 0;
      pv.stale = true;
    }
    renderApp();
  } else if (el.id === 'retry') {
    act(post('/api/preview/retry'));
  } else if (d.board) {
    ui.boardStage = d.board;
    ui.boardStageChosen = true;
    render();
  } else if (d.win) {
    ui.window = d.win === 'all' ? 'all' : Number(d.win);
    render();
  } else if (d.pan) {
    if (d.pan === 'now') panTo(null);
    else if (ui.tl) panTo((ui.tlAt ?? ui.tl.nowSec) + (d.pan === 'back' ? -0.5 : 0.5) * ui.tl.span);
  } else if (d.req) {
    toggleRequest(d.req);
  } else if (d.replay) {
    act(post('/api/backend/replay', { id: d.replay }));
  } else if (d.reqMemo) {
    const q = (preview?.requests ?? []).find((r) => r.id === d.reqMemo);
    const full = ui.api.detail[d.reqMemo];
    if (!q) return;
    ui.target = {
      label: `${q.method} ${q.path.split('?')[0]} · ${q.status}`,
      request: { method: q.method, path: q.path, status: q.status, ...(q.error ? { error: q.error.message } : {}), ...(full?.sent ? { sent: full.sent } : {}), ...(full?.got ? { got: full.got } : {}) },
    };
    render();
    $('whole').focus();
  } else if (el.id === 'api-reset') {
    if (!confirm(T('앱의 데이터를 비울까요? 저장된 것이 지워지고 처음의 예시 데이터로 돌아갑니다.'))) return;
    act(post('/api/backend/reset'));
  } else if (d.memoPiece || d.memoLabel) {
    ui.target = d.memoPiece ? { piece: d.memoPiece } : { label: d.memoLabel, ...(d.memoScreen ? { screen: d.memoScreen } : {}) };
    render();
    $('whole').focus();
  } else if (el.id === 'untarget') {
    ui.target = null;
    render();
    $('whole').focus();
  } else if (d.decision) {
    if (el.getAttribute('aria-pressed') !== 'true' || state.decisions.find((x) => x.id === d.decision)?.decidedBy !== 'user') {
      act(post(`/api/decisions/${d.decision}/choose`, { choice: d.choice }));
    }
  } else if (el.id === 'dmore') {
    ui.allDecisions = !ui.allDecisions;
    render();
  } else if (d.planning) {
    act(post('/api/settings', { planning: d.planning }));
  } else if (d.bfOpt !== undefined) {
    (ui.brief[d.bfStep] ??= {})[d.bfQ] = d.bfOpt;
    render();
    fillBrief();
  } else if (d.bfSend) {
    const step = (state.brief ?? []).find((x) => x.id === d.bfSend);
    const draft = ui.brief[d.bfSend] ?? {};
    const answers = {};
    for (const q of step?.questions ?? []) if ((draft[q.id] ?? '').trim()) answers[q.id] = draft[q.id].trim();
    act(post('/api/brief', { step: d.bfSend, answers, note: draft.note ?? '', approve: d.bfApprove === '1' }).then(() => { delete ui.brief[d.bfSend]; }));
  } else if (d.q) {
    ui.answers[d.q] = d.v;
    render();
  } else if (d.count) {
    setCount(Number(d.count));
  } else if (el.id === 'go') {
    act(post('/api/profile', ui.answers));
  } else if (el.id === 'skip') {
    act(post('/api/profile', { pace: 'auto', mood: 'auto', scope: 'auto' }));
  } else if (d.hand) {
    showHandOf(Number(d.hand));
  } else if (el.classList.contains('ag')) {
    showWorkOf(Number(d.a));
  } else if (el.id === 'copy') {
    navigator.clipboard?.writeText(COMMAND).then(() => {
      ui.copied = Date.now();
      render();
    }, () => {});
  }
});

// Tabs follow the arrow keys, as tabs do.
$('tabs').addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const tabs = [...$('tabs').querySelectorAll('button:not(:disabled)')];
  const next = tabs[(tabs.indexOf(document.activeElement) + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
  if (!next) return;
  event.preventDefault();
  next.focus();
  next.click();
});

/**
 * Pressing an agent's row shows what it holds. While the app is on screen: where its pointer
 * is, on this screen or another. Otherwise its piece on the board, or the plan for the Worker.
 */
function showWorkOf(n) {
  if (ui.tab === 'app' && appLive() && showHandOf(n)) return;
  const task = state.tasks.find((t) => t.status === 'working' && t.agent === n);
  const piece = (task?.piece && pieceById(task.piece)) || state.pieces.find((p) => p.agent === n && (p.status === 'building' || p.status === 'polishing'));
  if (n > 0 && !piece) return;
  ui.tab = piece ? 'pieces' : 'plan';
  ui.tabChosen = true;
  if (piece) Object.assign(ui, { boardStage: piece.stage, boardStageChosen: true });
  render();
  if (piece) document.querySelector(`.pr[data-piece="${CSS.escape(piece.id)}"]`)?.scrollIntoView({ block: 'nearest' });
}

// A row of the list, its row of the timeline and its piece on the board answer together.
function setHot(event) {
  const row = event.type === 'mouseleave' || event.type === 'focusout' ? null : event.target.closest('[data-a]');
  const hot = row ? row.dataset.a : null;
  if (hot === ui.hot) return;
  ui.hot = hot;
  markHot();
}
for (const type of ['mouseover', 'mouseleave', 'focusin', 'focusout']) $('tl-scroll').addEventListener(type, setHot);

// Going back through the timeline: drag it, scroll it sideways, or use the arrows above it.
/** Show the timeline with `at` where "now" would stand; null follows now again. */
function panTo(at) {
  const tl = ui.tl;
  if (!state || !tl || ui.window === 'all') return;
  ui.tlAt = at === null ? null : Math.max(Math.min(tl.span * NOW_AT, tl.nowSec), Math.min(tl.nowSec, at));
  if (ui.tlAt !== null && ui.tlAt >= tl.nowSec - 0.5) ui.tlAt = null;
  renderTimeline(memoNumbers());
}
{
  const body = $('tl-body');
  let drag = null;
  body.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !body.classList.contains('can-pan') || !ui.tl) return;
    drag = { x: event.clientX, at: ui.tlAt ?? ui.tl.nowSec, pps: ui.tl.pps, moved: false };
  });
  body.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 4) return;
    if (!drag.moved) {
      drag.moved = true;
      body.setPointerCapture(event.pointerId);
      body.classList.add('panning');
    }
    panTo(drag.at - dx / drag.pps);
  });
  const done = () => {
    drag = null;
    body.classList.remove('panning');
  };
  body.addEventListener('pointerup', done);
  body.addEventListener('pointercancel', done);
  body.addEventListener(
    'wheel',
    (event) => {
      // Sideways only (or with Shift): the ordinary wheel still scrolls the rows.
      const dx = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.shiftKey ? event.deltaY : 0;
      if (!dx || !body.classList.contains('can-pan') || !ui.tl) return;
      event.preventDefault();
      panTo((ui.tlAt ?? ui.tl.nowSec) + dx / ui.tl.pps);
    },
    { passive: false },
  );
}

addEventListener('resize', () => state && render());
// The clock, the timeline and "32초째" move with time, not only with server events.
setInterval(() => {
  if (!state) return;
  const numbers = memoNumbers();
  renderTimeline(numbers);
  if (state.tasks.some((t) => t.status === 'working' && t.kind === 'memo')) renderMine(numbers);
  if (ui.tab === 'app' && busyPreview()) renderApp();
  // Pictures and fonts arrive late and move things: ask again now and then while someone is at work.
  if (ui.tab === 'app' && appLive() && whereabouts().length > 0) lookSoon();
  // The Worker's pointer leaves a while after its last edit.
  else if (hands.get(0)?.on) syncHands();
}, 1000);

connect();
