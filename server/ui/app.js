// Matryoshka workspace. Shows the state the server sends and posts what the user does.
// No inline styles or scripts: the page is served with a strict content security policy.

const token = new URLSearchParams(location.search).get('t') ?? '';
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Replace an element's content only when it changed, so focus and hover survive frequent updates. */
const lastHtml = new WeakMap();
function setHtml(el, html) {
  if (lastHtml.get(el) === html) return;
  lastHtml.set(el, html);
  el.innerHTML = html;
}

const STAGE_NAMES = { planning: '기획', design: '디자인', develop: '개발' };
const QUESTIONS = [
  { key: 'pace', title: '무엇이 더 중요한가요?', options: [['fast', '빨리 완성'], ['balanced', '균형'], ['quality', '완성도']] },
  { key: 'mood', title: '어떤 분위기를 원하나요?', options: [['warm', '따뜻하고 친근'], ['minimal', '깔끔하고 미니멀'], ['bold', '선명하고 대담']] },
  { key: 'scope', title: '기능은 어느 쪽이 좋나요?', options: [['minimal', '꼭 필요한 것만'], ['moderate', '적당히'], ['rich', '풍부하게']] },
];
const SPAWN_GRACE_MS = 120000;
const FLASH_MS = 2500;

let state = null;
/** Server clock minus this browser's clock, so elapsed times do not depend on the user's clock. */
let skew = 0;
let connected = false;
let everConnected = false;
// Screen names are trimmed by the server, so a name with a leading space can never be a screen.
const PLAN = ' plan';
const ui = { tab: null, tabChosen: false, stage: null, stageChosen: false, target: null, startupSeen: false, allDecisions: false };

// ---------------------------------------------------------------- server

async function post(route, body) {
  const res = await fetch(route, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-mx-token': token },
    body: JSON.stringify(body ?? {}),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    throw new Error(detail.error || `요청이 실패했습니다 (${res.status}).`);
  }
  return res.json();
}

function connect() {
  const source = new EventSource(`/api/events?t=${encodeURIComponent(token)}`);
  source.addEventListener('state', (event) => {
    const data = JSON.parse(event.data);
    state = data.state;
    skew = Date.parse(data.now) - Date.now();
    connected = true;
    everConnected = true;
    render();
  });
  source.onerror = () => {
    connected = false;
    render();
  };
}

const serverNow = () => Date.now() + skew;

// ---------------------------------------------------------------- derived

function memoNumbers() {
  const map = new Map();
  let n = 0;
  for (const t of state.tasks) if (t.kind === 'memo') map.set(t.id, ++n);
  return map;
}

/** What one agent is doing now, in the words shown in the list. */
function agentLine(n) {
  const a = state.agents.find((x) => x.n === n);
  const numbers = memoNumbers();
  const task = state.tasks.find((t) => t.status === 'working' && t.agent === n);
  const piece = state.pieces.find((p) => p.agent === n && (p.status === 'building' || p.status === 'polishing'));
  // Only questions about what it holds now: one left behind by an agent that ended does not count.
  const pending = state.decisions.filter((d) => d.askedBy === n && d.status !== 'decided' && (d.piece ?? null) === (piece?.id ?? null));
  const asking = pending.length > 0;
  const askingSt = pending.some((d) => d.status === 'needs_user') ? '내 답을 기다리는 중' : '대리인에게 묻는 중';
  if (a?.live && task) {
    const name = task.kind === 'memo' ? `메모 ${numbers.get(task.id)}` : (task.anchor?.label ?? '결정 변경');
    return { work: name, st: task.kind === 'memo' ? '메모 고치는 중' : '다시 만드는 중', cls: 'user', say: a.say };
  }
  if (a?.live && piece) {
    const st = asking ? askingSt : piece.status === 'polishing' ? '다듬는 중' : '만드는 중';
    return { work: piece.name, st, cls: '', say: a.say };
  }
  if (a?.live) return { work: '', st: asking ? askingSt : '다음 일을 받는 중', cls: '', say: '' };
  if (a?.spawnedAt && serverNow() - Date.parse(a.spawnedAt) < SPAWN_GRACE_MS) return { work: '', st: '시작하는 중', cls: '', say: '' };
  return { work: '', st: '쉬는 중', cls: 'idle', say: '' };
}

const dot = (n) => `<i class="dot ag-${n}${n > 10 ? ' ring' : ''}" aria-hidden="true"></i>`;
const clock = (iso) => new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });

function elapsed() {
  const sec = Math.max(0, Math.floor((serverNow() - Date.parse(state.createdAt)) / 1000));
  const m = Math.floor(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분 ${String(sec % 60).padStart(2, '0')}초`;
}

// ---------------------------------------------------------------- render

function render() {
  const app = $('app');
  if (!state) {
    app.dataset.view = everConnected ? 'none' : 'loading';
    $('empty-text').textContent = everConnected
      ? '아직 프로젝트가 없습니다. Claude Code에서 /matryoshka:start "만들고 싶은 것"을 실행하세요.'
      : token
        ? '불러오는 중…'
        : '주소에 접근 정보가 없습니다. Claude Code가 알려 준 주소로 다시 열어 주세요.';
    return;
  }
  app.dataset.view = 'work';
  document.title = `${state.request.slice(0, 30)} · Matryoshka`;
  renderTop();
  renderRoster();
  renderFeed();
  renderCentre();
  renderMemos();
  renderDecisions();
  renderStartup();
}

function renderTop() {
  $('request').textContent = state.request;
  $('request').title = state.request;
  const count = state.settings.agents;
  $('count').textContent = String(count);
  $('count-minus').disabled = count <= 1;
  $('count-plus').disabled = count >= 20;

  const order = ['planning', 'design', 'develop'];
  const at = state.stage === 'done' ? 3 : Math.max(0, order.indexOf(state.stage));
  setHtml($('steps'), order
    .map((s, i) => {
      const cls = i < at ? 'past' : i === at ? 'now' : 'todo';
      const label = i < at ? `${STAGE_NAMES[s]} 끝남` : STAGE_NAMES[s];
      return `${i ? '<li class="bar" aria-hidden="true"></li>' : ''}<li class="${cls}"${i === at ? ' aria-current="step"' : ''}>${label}</li>`;
    })
    .join(''));

  const working = state.agents.some((a) => a.live);
  const status = $('status');
  let text;
  if (!connected) text = '연결 끊김';
  else if (state.finished) text = '완료';
  else if (state.paused) text = '잠시 멈춤';
  else if (state.resting) text = '쉬는 중';
  else if (state.stage === 'done' && !working && !state.tasks.some((t) => t.status !== 'done')) text = `다 만들었습니다 · ${elapsed()}`;
  else text = `작업 중 · ${elapsed()}`;
  status.textContent = text;
  status.classList.toggle('live', connected && text.startsWith('작업 중'));

  $('pause').textContent = state.paused ? '다시 시작' : '잠시 멈춤';
  $('pause').disabled = state.finished;
  $('finish').disabled = state.finished;

  const banner = $('banner');
  let message = '';
  if (!connected) message = '연결이 끊겼습니다. Claude Code를 닫았다면 같은 폴더에서 /matryoshka:start 를 다시 실행하세요.';
  else if (state.finished) message = '완료했습니다. 만든 것은 프로젝트 폴더에 있습니다. 더 고치려면 Claude Code에서 /matryoshka:start 를 다시 실행하세요.';
  else if (state.resting) message = '오래 아무 일이 없어 쉬고 있습니다. 이어서 하려면 Claude Code 창에 아무 말이나 입력하세요(예: 계속).';
  else if (state.paused) message = '잠시 멈췄습니다. 에이전트는 하던 조각까지만 끝내고 쉽니다. 메모는 계속 남길 수 있습니다.';
  banner.hidden = !message;
  banner.textContent = message;
}

function renderRoster() {
  const top = Math.max(state.settings.agents, ...state.agents.filter((a) => a.live).map((a) => a.n), 0);
  let busy = 0;
  const rows = [];
  for (let n = 1; n <= top; n++) {
    const line = agentLine(n);
    if (line.cls !== 'idle') busy += 1;
    rows.push(
      `<li class="${line.cls}"${line.say ? ` title="${esc(line.say)}"` : ''}>${dot(n)}<b>${n}</b><span class="work">${esc(line.work)}</span><span class="st">${line.st}</span></li>`,
    );
  }
  $('roster-h').textContent = `에이전트 ${state.settings.agents}명`;
  $('busy').textContent = busy ? `일하는 중 ${busy}명` : state.stage === 'planning' ? '디자인 단계부터 일합니다' : '모두 쉬는 중';
  setHtml($('roster'), rows.join(''));
}

function who(item) {
  if (item.who === 'user') return '<strong class="me">나</strong>';
  if (item.who === 'worker') return '<strong>작업자</strong>';
  return `<strong>${dot(item.agent)}에이전트 ${item.agent}</strong>`;
}

function decisionNest(d) {
  const label = (key) => esc(d.options.find((o) => o.key === key)?.label ?? key);
  let answer;
  if (d.status === 'open') answer = '<span class="small">대리인이 고르는 중…</span>';
  else if (!d.proxy) answer = `<span class="tag">${d.askedBy ? `에이전트 ${d.askedBy}` : '작업자'}의 결정</span> ${esc(d.chosen)} ${label(d.chosen)}`;
  else {
    const pct = Math.round(d.proxy.confidence * 100);
    const note =
      d.status === 'needs_user'
        ? ' · 확신이 낮아 답을 기다립니다'
        : d.flags.includes('unsure')
          ? ' · 확신이 낮지만 일단 진행'
          : d.flags.includes('disagreement')
            ? ' · 의견 갈림'
            : '';
    answer = `<span class="tag">대리인</span> ${esc(d.proxy.choice)} ${label(d.proxy.choice)} <span class="small num">· 확신 ${pct}%${note}</span><p class="small">${esc(d.proxy.reason)}</p>`;
    if (d.decidedBy === 'user' && d.chosen !== d.proxy.choice) answer += `<p><span class="tag">나</span> ${esc(d.chosen)} ${label(d.chosen)} <span class="small">· 내가 바꿈</span></p>`;
  }
  return `<div><p>${esc(d.question)}</p><div class="nest"><div>${answer}</div></div></div>`;
}

function feedBody(item) {
  const d = item.data;
  const numbers = memoNumbers();
  const task = d.task ? state.tasks.find((t) => t.id === d.task) : null;
  const memo = task?.kind === 'memo';
  const taskName = memo ? `메모 ${numbers.get(task.id)}번` : '';
  const decision = d.decision ? state.decisions.find((x) => x.id === d.decision) : null;
  switch (item.kind) {
    case 'request':
      return `<p>${esc(d.text)}</p>`;
    case 'stage':
      return `<p>${d.stage === 'done' ? '모든 조각을 다 만들었습니다. 메모는 계속 받을 수 있습니다.' : `${STAGE_NAMES[d.stage]} 단계를 시작합니다.`}${d.text ? ` ${esc(d.text)}` : ''}</p>`;
    case 'split':
      return `<p>‘${esc(d.screen)}’ 화면을 조각 ${d.pieces.length}개로 나눴습니다.${d.text ? ` ${esc(d.text)}` : ''}</p><p class="small">${d.pieces.map(esc).join(' · ')}</p>`;
    case 'say':
      return `<p>${esc(d.text)}</p>`;
    case 'ask':
      return `<p class="small">대리인에게 물었습니다</p>${d.decisions
        .map((id) => state.decisions.find((x) => x.id === id))
        .filter(Boolean)
        .map(decisionNest)
        .join('')}`;
    case 'memo':
      return `<p><span class="tag">${taskName}</span> ${esc(task?.text)}</p>${task?.anchor?.label ? `<p class="small">${esc(task.anchor.label)} 조각</p>` : ''}`;
    case 'task_taken':
      return `<p>${memo ? `${taskName}을 맡았습니다.` : '바뀐 결정에 맞춰 다시 만듭니다.'}</p>${!memo && task ? `<p class="small">${esc(task.text)}</p>` : ''}`;
    case 'task_done':
      return `<p>${memo ? `${taskName}을 반영했습니다.` : '바뀐 결정대로 다시 만들었습니다.'}</p>${task?.summary ? `<p class="small">${esc(task.summary)}</p>` : ''}`;
    case 'changed':
      return `<p>결정을 바꿨습니다: ${esc(decision?.question)}</p><p class="small">${esc(d.from)} → ${esc(d.to)}</p>`;
    case 'confirmed':
      return `<p>결정을 그대로 두기로 했습니다: ${esc(decision?.question)}</p>`;
    case 'count':
      return `<p>에이전트를 ${d.agents}명으로 바꿨습니다.</p>`;
    case 'pause':
      return `<p>${d.on ? '잠시 멈췄습니다.' : '다시 시작했습니다.'}</p>`;
    case 'finished':
      return '<p>완료를 눌렀습니다.</p>';
    default:
      return '';
  }
}

let lastFeedKey = '';
function renderFeed() {
  // Decisions inside a feed line change after the line is written, so the key covers them too.
  const key = `${state.feedSeq}:${state.decisions.map((d) => `${d.status}${d.chosen}`).join()}:${state.tasks.map((t) => t.status).join()}`;
  if (key === lastFeedKey) return;
  lastFeedKey = key;
  const wrap = $('feedwrap');
  const atBottom = wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight < 40;
  setHtml($('feed'), state.feed
    .map((item) => `<li><div class="who">${who(item)}<time datetime="${item.at}">${clock(item.at)}</time></div>${feedBody(item)}</li>`)
    .join(''));
  if (atBottom) wrap.scrollTop = wrap.scrollHeight;
}

function screens() {
  const names = [];
  for (const p of state.pieces) if (!names.includes(p.screen)) names.push(p.screen);
  return names;
}

function renderCentre() {
  const names = screens();
  const buildStage = state.stage === 'design' || state.stage === 'develop' ? state.stage : null;
  // Follow the work until the user picks a tab themselves.
  if (!ui.tabChosen || (ui.tab !== PLAN && !names.includes(ui.tab))) {
    const liveScreen = state.pieces.find((p) => p.status === 'building' || p.status === 'polishing')?.screen;
    ui.tab = names.length === 0 ? PLAN : (liveScreen ?? (names.includes(ui.tab) ? ui.tab : names[names.length - 1]));
  }
  const stagesHere = ui.tab === PLAN ? [] : ['design', 'develop'].filter((s) => state.pieces.some((p) => p.screen === ui.tab && p.stage === s));
  // Follow the stage being built until the user picks one themselves.
  if (!ui.stageChosen || !stagesHere.includes(ui.stage)) {
    ui.stageChosen = false;
    ui.stage = buildStage && stagesHere.includes(buildStage) ? buildStage : (stagesHere.at(-1) ?? null);
  }

  const tab = (id, label, note, live) =>
    `<button type="button" role="tab" data-tab="${esc(id)}" aria-selected="${ui.tab === id}">${esc(label)}${note ? ` <em class="${live ? 'live' : ''}">${note}</em>` : ''}</button>`;
  setHtml($('tabs'), tab(PLAN, '기획서', state.stage === 'planning' ? '쓰는 중' : '', state.stage === 'planning') +
    names
      .map((name) => {
        const mine = state.pieces.filter((p) => p.screen === name);
        const active = mine.some((p) => p.status === 'building' || p.status === 'polishing');
        const left = mine.filter((p) => p.status === 'waiting').length;
        return tab(name, name, active ? '만드는 중' : left ? '기다리는 중' : '끝남', active);
      })
      .join(''));
  setHtml($('seg'), stagesHere.length > 1
      ? stagesHere.map((s) => `<button type="button" data-stage="${s}" aria-pressed="${ui.stage === s}">${STAGE_NAMES[s]}</button>`).join('')
      : '');
  setHtml($('stage'), ui.tab === PLAN ? planSheet() : boardSheet(ui.tab, ui.stage));
}

function planSheet() {
  const plan = state.plan;
  if (!plan) return '<div class="sheet"><header><h3>기획서</h3></header><p class="wait">작업자가 기획서를 쓰고 있습니다. 쓰는 대로 여기에 나타납니다.</p></div>';
  const feat = plan.features
    .map((f) => `<li class="${f.status === 'excluded' ? 'out' : ''}"><span>${f.status === 'must' ? '넣습니다' : '이번에는 뺍니다'}</span><span>${esc(f.label)}</span></li>`)
    .join('');
  const checks = plan.checks.map((c) => `<div><dt>“${esc(c.quote)}”</dt><dd>${esc(c.reflectedAs)}</dd></div>`).join('');
  return `<div class="sheet"><header><h3>기획서</h3><span class="small">${state.stage === 'planning' ? '작업자가 쓰는 중' : '기획 끝남'}</span></header>
    <div class="plan">
      <p class="summary">${esc(plan.summary)}</p>
      ${plan.screens.length ? `<h4>화면 ${plan.screens.length}개</h4><ol class="flow">${plan.screens.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
      ${feat ? `<h4>기능</h4><ul class="feat">${feat}</ul>` : ''}
      ${checks ? `<h4>요청하신 내용이 들어갔는지</h4><dl class="checks">${checks}</dl>` : ''}
    </div></div>`;
}

function boardSheet(screen, stage) {
  const numbers = memoNumbers();
  const mine = state.pieces.filter((p) => p.screen === screen && p.stage === stage);
  const done = mine.filter((p) => p.status === 'done').length;
  const now = serverNow();
  const rows = mine
    .map((p) => {
      const active = p.status === 'building' || p.status === 'polishing';
      const agent = p.agent ? state.agents.find((a) => a.n === p.agent) : null;
      const editing = active && agent?.editing && agent.file === p.file;
      const flash = !editing && p.lastEditAt && now - Date.parse(p.lastEditAt) < FLASH_MS;
      const cls = [p.agent ? `ag-${p.agent}` : '', editing ? 'editing' : '', flash ? 'flash' : '', ui.target === p.id ? 'picked' : ''].join(' ');
      const by = p.agent ? `<span class="by">${dot(p.agent)}${p.agent}</span>` : '<span class="by none"><i class="dot" aria-hidden="true"></i>–</span>';
      const label = { waiting: '기다리는 중', building: '만드는 중', polishing: '다듬는 중', done: '끝남' }[p.status];
      const pins = state.tasks
        .filter((t) => t.kind === 'memo' && t.piece === p.id)
        .map((t) => `<span class="pin mini ${t.status === 'working' ? 'busy' : t.status === 'done' ? 'done' : ''}" title="메모 ${numbers.get(t.id)}">${numbers.get(t.id)}</span>`)
        .join('');
      const say = active && agent?.say ? `<p class="say">${esc(agent.say)}</p>` : !active && p.summary ? `<p class="say">${esc(p.summary)}</p>` : '';
      return `<li class="${cls}">
        ${by}
        <div><span class="pname">${esc(p.name)}</span>${pins ? `<span class="pins">${pins}</span>` : ''}<span class="pfile mono">${esc(p.file)}</span></div>
        <div class="pstate ${p.status}"><strong>${label}</strong><span class="num">${p.edits ? `수정 ${p.edits}번` : ''}</span></div>
        <button type="button" class="btn small" data-memo="${p.id}" aria-label="${esc(p.name)} 조각에 메모 남기기">메모</button>
        ${say}
      </li>`;
    })
    .join('');
  return `<div class="sheet"><header><h3>${esc(screen)}</h3><span class="small num">조각 ${mine.length}개 중 ${done}개 끝남 · ${STAGE_NAMES[stage] ?? ''}</span></header><ol class="pieces">${rows}</ol></div>`;
}

function renderMemos() {
  const numbers = memoNumbers();
  const memos = state.tasks.filter((t) => t.kind === 'memo');
  const open = memos.filter((t) => t.status !== 'done').length;
  $('memo-h').textContent = `내 메모 ${memos.length}개`;
  $('memo-sum').textContent = memos.length ? (open ? `${open}개 처리 중` : '모두 끝남') : '';
  setHtml($('queue'), memos.length
    ? memos
        .map((t) => {
          const n = numbers.get(t.id);
          const whoHas = t.agent === 0 ? '작업자' : `에이전트 ${t.agent}`;
          let line;
          let prog = '';
          if (t.status === 'waiting') {
            const owner = t.file ? state.pieces.find((p) => p.file === t.file && (p.status === 'building' || p.status === 'polishing'))?.agent : null;
            const fixer = t.file ? state.tasks.find((x) => x.status === 'working' && x.file === t.file && x.agent > 0)?.agent : null;
            const unbuilt = t.file ? state.pieces.some((p) => p.file === t.file && p.status === 'waiting' && p.stage === state.stage) : false;
            line = t.for === 'worker' ? '기다리는 중 · 작업자가 곧 봅니다'
              : owner ? `기다리는 중 · 그 조각을 만드는 에이전트 ${owner}에게 갑니다`
              : fixer ? `기다리는 중 · 같은 파일을 고치는 에이전트 ${fixer} 다음 차례입니다`
              : unbuilt ? '기다리는 중 · 그 조각을 만들 때 함께 반영합니다'
              : '기다리는 중 · 먼저 끝나는 에이전트가 맡습니다';
          } else if (t.status === 'working') {
            const step = ['읽는 중', '고치는 중', '확인하는 중'][t.stepsDone] ?? '확인하는 중';
            line = `${whoHas} · ${step}`;
            prog = `<div class="prog" role="img" aria-label="세 단계 중 ${t.stepsDone}단계">${[1, 2, 3].map((i) => `<span class="${i <= t.stepsDone ? 'on' : ''}"></span>`).join('')}</div>`;
          } else line = `끝남 · ${whoHas}`;
          return `<li><span class="pin ${t.status === 'working' ? 'busy' : t.status === 'done' ? 'done' : ''}">${n}</span>
            <div class="body"><p class="t">${esc(t.text)}</p>${t.anchor?.label ? `<p class="small">${esc(t.anchor.label)} 조각</p>` : ''}
            <p class="small">${line}</p>${prog}${t.status === 'done' && t.summary ? `<p class="small">${esc(t.summary)}</p>` : ''}</div></li>`;
        })
        .join('')
    : '<li class="none">아직 메모가 없습니다.</li>');

  const target = ui.target ? state.pieces.find((p) => p.id === ui.target) : null;
  if (!target) ui.target = null;
  $('target').hidden = !target;
  if (target) setHtml($('target'), `<span><b>${esc(target.name)}</b> 조각에 남깁니다</span><button type="button" id="untarget">지정 취소</button>`);
}

function decisionBlock(d) {
  const redo = state.tasks.find((t) => t.kind === 'redo' && t.decision === d.id && t.status !== 'done');
  const where = [d.askedBy ? `에이전트 ${d.askedBy}` : '작업자', state.pieces.find((p) => p.id === d.piece)?.name].filter(Boolean).join(' · ');
  const options = d.options
    .map((o) => {
      const chosen = d.chosen === o.key;
      const proxy = d.proxy?.choice === o.key;
      let note = '';
      if (chosen) note = d.decidedBy === 'user' ? '내가 고름' : d.flags.includes('unsure') ? '일단 진행 중' : '적용됨';
      else if (proxy) note = d.status === 'needs_user' ? '대리인의 의견' : '대리인이 골랐던 것';
      return `<button type="button" class="opt" data-decision="${d.id}" data-choice="${esc(o.key)}" aria-pressed="${chosen}"><span>${esc(o.key)} ${esc(o.label)}</span>${note ? `<small>${note}</small>` : ''}</button>`;
    })
    .join('');
  const proxyLine = d.proxy ? `대리인 확신 ${Math.round(d.proxy.confidence * 100)}% · ${esc(d.proxy.reason)}` : '';
  const redoLine = redo ? (redo.status === 'working' ? `바뀐 결정에 맞춰 다시 만드는 중 · ${redo.agent ? `에이전트 ${redo.agent}` : '작업자'}` : '바뀐 결정에 맞춰 다시 만들 차례를 기다리는 중') : '';
  return `<p class="q">${esc(d.question)}</p><p class="small">${esc(where)}</p>${proxyLine ? `<p class="small">${proxyLine}</p>` : ''}
    <div class="opts">${options}</div>${redoLine ? `<p class="small">${redoLine}</p>` : ''}`;
}

function renderDecisions() {
  const settled = state.decisions.filter((d) => d.status !== 'open');
  const unsure = settled.filter((d) => d.status === 'needs_user' || d.flags.includes('unsure'));
  // A decision the user changed stays in view until the part built on it has been redone.
  const redoing = settled.filter((d) => !unsure.includes(d) && state.tasks.some((t) => t.kind === 'redo' && t.decision === d.id && t.status !== 'done'));
  const rest = settled.filter((d) => !unsure.includes(d) && !redoing.includes(d));
  const waiting = unsure.some((d) => d.status === 'needs_user');
  let head;
  if (unsure.length) {
    head = `<h2>대리인이 확신하지 못한 결정 ${unsure.length}건</h2><p class="small">${waiting ? '답을 기다리는 결정이 있습니다. 다른 조각은 계속 만들고 있습니다.' : '일단 대리인의 선택으로 만들고 있습니다. 바꾸면 그 부분만 다시 만듭니다.'}</p>`;
  } else if (redoing.length) {
    head = `<h2>바꾼 결정 ${redoing.length}건</h2><p class="small">바꾼 결정에 맞춰 그 부분만 다시 만들고 있습니다.</p>`;
  } else {
    head = `<h2>결정</h2><p class="small">${settled.length ? '대리인이 확신하지 못한 결정은 없습니다.' : '아직 정한 것이 없습니다. 정할 것이 생기면 대리인이 대신 고릅니다.'}</p>`;
  }
  const others = rest.length
    ? `<details id="all-decisions"${ui.allDecisions ? ' open' : ''}><summary>다른 결정 ${rest.length}건 보기</summary>${rest.map(decisionBlock).join('')}</details>`
    : '';
  setHtml($('unsure'), `${head}${[...unsure, ...redoing].map(decisionBlock).join('')}${others}
    <label class="check"><input type="checkbox" id="stop-low"${state.settings.stopOnLowConfidence ? ' checked' : ''}> 확신이 낮으면 멈추고 묻기</label>`);
}

function renderStartup() {
  const dialog = $('startup');
  if (state.profile || ui.startupSeen || state.finished || dialog.open) return;
  ui.startupSeen = true;
  setHtml($('questions'), QUESTIONS.map(
    (q) => `<fieldset class="q"><legend><h3>${q.title}</h3></legend><div class="choices">${[...q.options, ['auto', '잘 모르겠어요(알아서)']]
      .map(([value, label]) => `<label><input type="radio" name="${q.key}" value="${value}"${value === 'auto' ? ' checked' : ''}><span>${label}</span></label>`)
      .join('')}</div></fieldset>`,
  ).join(''));
  dialog.showModal();
}

// ---------------------------------------------------------------- actions

function fail(err) {
  const box = $('error');
  box.textContent = err.message;
  box.hidden = false;
}
const act = (promise) => promise.then(() => ($('error').hidden = true), fail);

$('count-minus').addEventListener('click', () => act(post('/api/settings', { agents: state.settings.agents - 1 })));
$('count-plus').addEventListener('click', () => act(post('/api/settings', { agents: state.settings.agents + 1 })));
$('pause').addEventListener('click', () => act(post('/api/pause', { on: !state.paused })));
$('finish').addEventListener('click', () => {
  if (confirm('완료할까요? 에이전트는 하던 조각까지만 끝내고 멈춥니다.')) act(post('/api/finish'));
});

$('compose').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = $('memo');
  const text = input.value.trim();
  if (!text) return input.focus();
  const anchor = ui.target ? { piece: ui.target } : null;
  input.value = '';
  ui.target = null;
  render();
  act(
    post('/api/memos', { text, anchor }).catch((err) => {
      // Give the words back rather than lose them, unless the user has typed something new.
      if (!input.value) input.value = text;
      throw err;
    }),
  );
});

document.addEventListener('click', (event) => {
  const el = event.target.closest('button');
  if (!el) return;
  if (el.dataset.tab) {
    ui.tab = el.dataset.tab;
    ui.tabChosen = true;
    ui.stageChosen = false;
    render();
  } else if (el.dataset.stage) {
    ui.stage = el.dataset.stage;
    ui.stageChosen = true;
    render();
  } else if (el.dataset.memo) {
    ui.target = el.dataset.memo;
    render();
    $('memo').focus();
  } else if (el.id === 'untarget') {
    ui.target = null;
    render();
    $('memo').focus();
  } else if (el.dataset.decision) {
    act(post(`/api/decisions/${el.dataset.decision}/choose`, { choice: el.dataset.choice }));
  }
});

document.addEventListener('change', (event) => {
  if (event.target.id === 'stop-low') act(post('/api/settings', { stopOnLowConfidence: event.target.checked }));
});
document.addEventListener('toggle', (event) => {
  if (event.target.id === 'all-decisions') ui.allDecisions = event.target.open;
}, true);

function sendProfile(values) {
  $('startup').close();
  act(post('/api/profile', values));
}
$('startup-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(event.target);
  sendProfile({ pace: data.get('pace'), mood: data.get('mood'), scope: data.get('scope') });
});
$('skip').addEventListener('click', () => sendProfile({ pace: 'auto', mood: 'auto', scope: 'auto' }));
$('startup').addEventListener('cancel', () => sendProfile({ pace: 'auto', mood: 'auto', scope: 'auto' }));

// The clock and the "just edited" outlines change with time, not only with server events.
setInterval(() => {
  if (!state || !connected) return;
  renderTop();
  if (state.pieces.some((p) => p.lastEditAt && serverNow() - Date.parse(p.lastEditAt) < FLASH_MS + 1500)) renderCentre();
}, 1000);

connect();
