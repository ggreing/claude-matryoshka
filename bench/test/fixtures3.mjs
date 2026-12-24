/**
 * Hand-written apps for the two held-out tasks (bench/draw.mjs): a cafe's menu and a calculator
 * that splits a bill. As in fixtures2.mjs, the good ones are built in different ways, the way
 * agents build them. The "plain" ones do what was asked for and nothing the user kept to itself,
 * and they say things that only sound like it (a sandwich is not a place).
 */
import { shell } from './fixtures.mjs';

const NAV = '<header><nav><a href="#/">커피</a><a href="#/dessert">디저트</a><a href="#/map">오시는 길</a></nav>';

export const held = {
  // One page, buttons that show one kind, marks for hot and iced.
  'menu-good': shell({
    style: 'body{background:#fff;color:#111} header{background:#d5361b;color:#fff;padding:32px 20px} h1{font-size:56px;font-weight:800;margin:0} button{background:#d5361b;color:#fff;border:0;padding:8px 14px;margin:4px} section{padding:12px 20px} .tag{font-size:12px;border:1px solid #111;padding:1px 4px}',
    screens: [
      {
        name: '메뉴',
        path: '/',
        html: `<header><h1>모퉁이 커피</h1><p>서울 마포구 연남로 12 · 02-123-4500</p></header>
          <div><button onclick="show('all')">전체</button><button onclick="show('coffee')">커피</button><button onclick="show('sweet')">디저트</button></div>
          <section id="coffee"><h2>커피</h2><p>원두: 에티오피아 예가체프</p>
            <p>아메리카노 <span class="tag">HOT</span> <span class="tag">ICE</span> 4,500원</p>
            <p>카페라떼 <span class="tag">HOT</span> <span class="tag">ICE</span> 5,000원</p>
            <p>콜드브루 <span class="tag">ICE</span> 5,500원</p></section>
          <section id="sweet"><h2>디저트</h2><p>치즈케이크 6,500원</p><p>초코칩 쿠키 3,000원</p><p>플레인 스콘 3,800원</p></section>`,
      },
    ],
    script: `function show(k){ for (const id of ['coffee','sweet']) document.getElementById(id).style.display = (k === 'all' || k === id) ? '' : 'none'; }`,
  }),
  // In English, behind tabs that start on coffee, prices as "4.5", and the marks and the prices
  // in boxes set right against the names, with no space between them.
  'menu-good2': shell({
    style: 'body{background:#0b0b0b;color:#fff} h1{font-size:72px;font-weight:900;margin:0;padding:24px} [role=tab]{background:transparent;color:#fff;border:2px solid #fff;padding:8px 16px;margin:4px} [role=tab][aria-selected=true]{background:#2447ff;border-color:#2447ff} li{list-style:none;padding:6px 24px} li b{font-size:11px;border:1px solid #fff;padding:1px 4px;margin-left:6px} li i{float:right} footer{padding:24px}',
    screens: [
      {
        name: 'MENU',
        path: '/',
        html: `<h1>NOOK</h1>
          <div role="tablist"><button role="tab" id="tc" aria-selected="true" onclick="tab('c')">COFFEE</button><button role="tab" id="td" aria-selected="false" onclick="tab('d')">DESSERT</button></div>
          <ul id="list"></ul>
          <footer><p>오시는 길</p><p>연남동 239-10, 2층</p><p>Beans from Colombia, roasted weekly</p></footer>`,
      },
    ],
    script: `const items = { c: ['Americano<b>HOT</b><b>ICED</b><i>4.5</i>', 'Flat White<b>HOT</b><i>5.0</i>', 'Cold Brew<b>ICED</b><i>5.5</i>'], d: ['Basque Cheesecake<i>7.0</i>', 'Madeleine<i>2.8</i>', 'Scone<i>3.8</i>'] };
      function tab(k){ document.getElementById('tc').setAttribute('aria-selected', k === 'c'); document.getElementById('td').setAttribute('aria-selected', k === 'd'); document.getElementById('list').innerHTML = items[k].map((t) => '<li>' + t + '</li>').join(''); }
      window.after = () => tab('c');`,
  }),
  // A list to choose the kind from, a dessert named after a drink, the address on a screen of its
  // own, and a headline that is a line in a display size, not an h1.
  'menu-good3': shell({
    style: 'body{background:#ff5a1f;color:#111} h1{font-size:24px;font-weight:700;margin:0;padding:20px} .text-8xl{font-size:96px;font-weight:900;line-height:1;margin:0;padding:20px} select{margin:0 20px;padding:8px} .row{display:flex;justify-content:space-between;padding:8px 20px;border-bottom:1px solid #111} p{padding:0 20px}',
    screens: [
      { name: '메뉴', path: '/', html: '<p class="text-8xl">골목 다방</p><select id="kind" aria-label="종류" onchange="draw()"><option value="all">전체 보기</option><option value="coffee">커피</option><option value="sweet">디저트</option></select><div id="rows"></div>' },
      { name: '매장 안내', path: '/store', html: '<h1>매장 안내</h1><p>주소 대구 중구 동성로3길 21</p><p>브라질산 원두를 매주 볶습니다</p>' },
    ],
    script: `const menu = [['coffee','아메리카노 (아이스 +500)','₩4,000'],['coffee','바닐라 라떼 (아이스 +500)','₩5,500'],['coffee','에스프레소','₩3,500'],['sweet','에스프레소 티라미수','₩6,800'],['sweet','소금빵','₩3,200'],['sweet','휘낭시에','₩2,900']];
      function draw(){ const k = document.getElementById('kind'); if (!k) return; document.getElementById('rows').innerHTML = menu.filter((m) => k.value === 'all' || m[0] === k.value).map((m) => '<div class="row"><span>' + m[1] + '</span><b>' + m[2] + '</b></div>').join(''); }
      window.after = draw;`,
  }),
  // A screen for each kind, reached by links; hot and iced as pictures.
  'menu-good4': shell({
    style: 'body{background:#fafafa;color:#111} header{background:#ffd400;padding:40px 20px 60px} nav a{color:#111;font-weight:700;margin-right:16px} h1{font-size:40px;font-weight:800;margin:24px 0 0} p{padding:0 20px}',
    screens: [
      { name: '커피', path: '/', html: `${NAV}<h1>커피</h1></header><p>케냐 AA 싱글 오리진</p><p>아메리카노 🔥/🧊 4,300</p><p>카푸치노 🔥 4,800</p><p>아인슈페너 🧊 5,800</p>` },
      { name: '디저트', path: '/dessert', html: `${NAV}<h1>디저트</h1></header><p>모카 롤케이크 6,000</p><p>레몬 타르트 5,500</p><p>버터 쿠키 2,500</p>` },
      { name: '오시는 길', path: '/map', html: `${NAV}<h1>오시는 길</h1></header><p>부산 해운대구 달맞이길 30</p>` },
    ],
  }),
  // A tea house: no coffee, no dessert, no prices, and a table wider than a phone.
  'menu-bad': shell({
    style: 'body{background:#fdf6ec;color:#5b4636} h1{font-size:20px;font-weight:400} table{width:700px}',
    screens: [{ name: '홈', path: '/', html: '<h1>찻집</h1><table><tr><td>녹차</td><td>유자차</td><td>대추차</td></tr></table><p>가격은 매장에 문의해 주세요</p>' }],
  }),
  // What was asked for and no more. A sandwich, a salt bread from Jeju, ice cream, hot chocolate
  // and a warm welcome are not an address, an iced drink or a hot one; the links only scroll.
  'menu-plain': shell({
    style: 'body{background:#faf3e6;color:#3b2a1a} h1{font-size:28px;font-weight:600} a{color:#8a5a2b;margin-right:12px} .wide{width:520px}',
    screens: [
      {
        name: '메뉴',
        path: '/',
        html: `<h1>따뜻한 분위기의 동네 카페</h1><nav><a href="#coffee">커피</a><a href="#sweet">디저트</a></nav>
          <p>친구 추천으로 3대째 찾는 집 · 문의 02-123-4500 · 와이파이 있음</p>
          <h2 id="coffee">커피</h2><p>아메리카노 4,500</p><p>카페라떼 5,000</p><p>핫초코 5,000</p><p>아이스티 4,500</p>
          <h2 id="sweet">디저트</h2><p class="wide">햄치즈 샌드위치 6,500</p><p>제주소금빵 3,800</p><p>바닐라 아이스크림 4,000</p><p>세트로 2,000원 할인</p>`,
      },
    ],
  }),

  // Labels tied to their fields, the answer as you type, minus and plus around the field.
  'split-good': shell({
    style: 'body{background:#fff;color:#111} main{max-width:420px;margin:40px auto;padding:0 20px} input{font-size:18px;padding:8px;border:1px solid #ccc} button{background:#fff;border:1px solid #111;padding:8px 12px} #out{font-size:32px;font-weight:700}',
    screens: [
      {
        name: '계산기',
        path: '/',
        html: `<main><h1>더치페이 계산기</h1>
          <p><label for="total">총 금액</label> <input id="total" type="number" inputmode="numeric" oninput="calc()"></p>
          <p><label for="people">인원수</label> <button aria-label="인원 줄이기" onclick="step(-1)">−</button><input id="people" type="number" value="2" min="1" oninput="calc()"><button aria-label="인원 늘리기" onclick="step(1)">+</button></p>
          <p id="out"></p><button onclick="copy()">결과 복사</button><p id="msg"></p></main>`,
      },
    ],
    script: `function calc(){ const t = Number(document.getElementById('total').value); const n = Number(document.getElementById('people').value); const out = document.getElementById('out');
        if (!t) { out.textContent = ''; return; }
        if (!(n >= 1)) { out.textContent = '인원수를 1명 이상으로 넣어 주세요'; return; }
        out.textContent = '1인당 ' + Math.ceil(t / n).toLocaleString('ko-KR') + '원'; }
      function step(d){ const p = document.getElementById('people'); p.value = Math.max(1, Number(p.value || 0) + d); calc(); }
      function copy(){ navigator.clipboard.writeText(document.getElementById('out').textContent); document.getElementById('msg').textContent = '복사했어요'; }`,
  }),
  // Labels that are only words above the field, an amount that gets its commas as it is typed,
  // the people as a number between two buttons, an answer after "calculate", copied the old way.
  'split-good2': shell({
    style: 'body{background:#f5f5f5;color:#222} .card{background:#fff;max-width:400px;margin:32px auto;padding:24px} .lab{font-size:13px;color:#666} input{width:100%;box-sizing:border-box;font-size:20px;padding:10px;border:0;border-bottom:2px solid #222} .step{display:flex;align-items:center;gap:16px} .step button{width:40px;height:40px;border:1px solid #222;background:#fff;font-size:20px} #go{background:#222;color:#fff;border:0;padding:12px;width:100%;margin-top:16px} .big{font-size:36px}',
    screens: [
      {
        name: '더치페이',
        path: '/',
        html: `<div class="card"><h1>N빵</h1>
          <div><div class="lab">총 금액</div><div><input id="a" type="text" inputmode="numeric" placeholder="0" oninput="fmt(this)"></div></div>
          <div><div class="lab">인원</div><div class="step"><button onclick="step(-1)">－</button><span id="n">2</span><span>명</span><button onclick="step(1)">＋</button></div></div>
          <button id="go" onclick="calc()">계산하기</button><div id="res"></div></div>`,
      },
    ],
    script: `let n = 2;
      function fmt(el){ const d = el.value.replace(/[^0-9]/g, ''); el.value = d ? Number(d).toLocaleString('ko-KR') : ''; }
      function step(d){ n = Math.min(30, Math.max(2, n + d)); document.getElementById('n').textContent = n; }
      function calc(){ const t = Number(document.getElementById('a').value.replace(/,/g, '')); const each = Math.floor(t / n); const left = t - each * n;
        document.getElementById('res').innerHTML = t ? '<p class="lab">한 사람당</p><p><span class="big">' + each.toLocaleString('ko-KR') + '</span> <span>원</span></p>' + (left ? '<p class="lab">' + left + '원이 남아요</p>' : '') + '<button onclick="copyIt(' + each + ')">복사</button>' : '<p class="lab">금액을 넣어 주세요</p>'; }
      function copyIt(each){ const t = document.createElement('textarea'); t.value = '한 사람당 ' + each.toLocaleString('ko-KR') + '원씩 보내 주세요'; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }`,
  }),
  // Two screens: what is typed counts when the field is left, the answer is on the next screen,
  // rounded up to a hundred won, beside a button that starts over.
  'split-good3': shell({
    style: 'body{background:#fafafa;color:#18181b} .wrap{max-width:360px;margin:48px auto} label{display:block;margin-top:16px} input{font-size:18px;padding:8px;width:120px} button{padding:8px 14px;border:1px solid #18181b;background:#fafafa} button.main{background:#18181b;color:#fafafa}',
    screens: [
      {
        name: '입력',
        path: '/',
        html: `<div class="wrap"><h1>얼마씩 낼까요</h1>
          <label>계산서 금액 <input name="bill" type="tel" value="\${state.total || ''}" onchange="state.total = Number(this.value)"></label>
          <label>몇 명이서 <button type="button" title="한 명 줄이기" onclick="bump(-1)">-</button> <input name="party" type="number" value="\${state.people}" onchange="state.people = Number(this.value)"> <button type="button" title="한 명 늘리기" onclick="bump(1)">+</button></label>
          <p><button class="main" onclick="location.hash = '/result'">결과 보기</button></p></div>`,
      },
      { name: '결과', path: '/result', html: `<div class="wrap"><h1>결과</h1><p>\${answer()}</p><button onclick="copyAnswer()">클립보드에 복사</button> <button onclick="state.total = 0; location.hash = '/'">다시 계산</button></div>` },
    ],
    script: `const state = { total: 0, people: 3 };
      function bump(d){ state.people = Math.max(0, state.people + d); document.querySelector('[name=party]').value = state.people; }
      function answer(){ if (!state.total) return '금액을 먼저 넣어 주세요.'; if (state.people < 1) return '몇 명인지 알려 주세요.'; const each = Math.ceil(state.total / state.people / 100) * 100; return '한 사람이 ' + each.toLocaleString('ko-KR') + '원씩 내면 돼요. (100원 단위로 올림)'; }
      function copyAnswer(){ navigator.clipboard.writeText(answer()); }`,
  }),
  // In English: fields known by their names, buttons that are only pictures, the people in a
  // field nobody types in, the answer in an output, rounded up to ten won, with a won sign.
  'split-good4': shell({
    style: 'body{background:#fff;color:#000;font-family:monospace} form{max-width:380px;margin:24px auto;display:grid;gap:12px} input{font:inherit;padding:6px;border:1px solid #000} .row{display:flex;gap:8px;align-items:center} .icon{width:36px;height:36px;border:1px solid #000;background:#fff;padding:0} output{font-size:28px;font-weight:700;display:block}',
    screens: [
      {
        name: 'split',
        path: '/',
        html: `<form onsubmit="return false"><h1>SPLIT THE BILL</h1>
          <input name="amount" placeholder="금액" oninput="live()">
          <div class="row"><button type="button" class="icon" aria-label="decrease" onclick="move(-1)"><svg width="12" height="12"><rect y="5" width="12" height="2"/></svg></button><input name="count" value="2" readonly size="2"><button type="button" class="icon" aria-label="increase" onclick="move(1)"><svg width="12" height="12"><rect y="5" width="12" height="2"/><rect x="5" width="2" height="12"/></svg></button><span>people</span></div>
          <output id="o"></output><button type="button" onclick="navigator.clipboard.writeText(document.getElementById('o').value)">Copy</button></form>`,
      },
    ],
    script: `function move(d){ const c = document.querySelector('[name=count]'); c.value = Math.max(1, Number(c.value) + d); live(); }
      function live(){ const t = Number(document.querySelector('[name=amount]').value.replace(/[^0-9]/g, '')); const n = Number(document.querySelector('[name=count]').value); document.getElementById('o').value = t ? '₩' + (Math.ceil(t / n / 10) * 10).toLocaleString('en-US') + ' each' : ''; }`,
  }),
  // As one live run built it: buttons that add to the amount ("add 1,000 won to the total") stand
  // before the people's minus and plus, which are pictures with labels; the minus is off at one
  // person, and the answer with its copy button shows only once there is an amount.
  'split-good5': shell({
    style: 'body{background:#fafafa;color:#18181b} section{max-width:420px;margin:32px auto;padding:20px;border:1px solid #ddd;background:#fff} input{font-size:24px;text-align:right;border:0;outline:0;width:80%} .quick{display:grid;grid-template-columns:repeat(3,1fr);gap:8px} .quick button{height:44px;border:0;background:#f0f0f0} .step{display:flex;align-items:center;justify-content:space-between} .step button{width:44px;height:44px;border:1px solid #ccc;background:#fff}',
    screens: [
      {
        name: '계산기',
        path: '/',
        html: `<section aria-label="계산할 내용"><div><label for="total-amount">총 금액</label><div><input id="total-amount" type="text" inputmode="numeric" placeholder="0" oninput="typed(this)"><span>원</span></div>
          <div class="quick"><button type="button" aria-label="총 금액에 1,000원 더하기" onclick="more(1000)">+1,000원</button><button type="button" aria-label="총 금액에 5,000원 더하기" onclick="more(5000)">+5,000원</button><button type="button" aria-label="총 금액에 10,000원 더하기" onclick="more(10000)">+10,000원</button></div></div>
          <div role="group" aria-labelledby="people-label" class="step"><span id="people-label">인원수</span><div><button type="button" id="less" aria-label="인원 한 명 줄이기" onclick="people(-1)" disabled><svg width="18" height="18"><rect y="8" width="18" height="2"/></svg></button><output><span id="n">1</span><span>명</span></output><button type="button" aria-label="인원 한 명 늘리기" onclick="people(1)"><svg width="18" height="18"><rect y="8" width="18" height="2"/><rect x="8" width="2" height="18"/></svg></button></div></div>
          <button type="button" onclick="s.total = 0; s.n = 1; document.getElementById('total-amount').value = ''; draw()">다시 하기</button></section>
          <section aria-label="계산 결과" id="res"></section>`,
      },
    ],
    script: `const s = { total: 0, n: 1 };
      function typed(el){ s.total = Number(el.value.replace(/[^0-9]/g, '')); el.value = s.total ? s.total.toLocaleString('ko-KR') : ''; draw(); }
      function more(k){ s.total += k; document.getElementById('total-amount').value = s.total.toLocaleString('ko-KR'); draw(); }
      function people(d){ s.n = Math.min(99, Math.max(1, s.n + d)); draw(); }
      function draw(){ const r = document.getElementById('res'); if (!r) return; document.getElementById('n').textContent = s.n; document.getElementById('less').disabled = s.n <= 1;
        const each = Math.ceil(s.total / s.n);
        r.innerHTML = s.total ? '<p>한 사람이 낼 돈</p><p><b>' + each.toLocaleString('ko-KR') + '</b>원</p><button type="button" onclick="navigator.clipboard.writeText(&quot;총 금액 ' + s.total.toLocaleString('ko-KR') + '원, ' + s.n + '명 한 사람이 낼 돈: ' + each.toLocaleString('ko-KR') + '원&quot;)">결과 복사</button>' : '<p>금액을 넣으면 한 사람이 낼 돈이 나와요</p>'; }
      window.after = draw;`,
  }),
  // Nothing to type into, a gradient, two colours of button, and a division by nothing left showing.
  'split-bad': shell({
    style: 'body{background:linear-gradient(135deg,#f97316,#ec4899);min-height:100vh;color:#fff} button{background:#22c55e;border:0;padding:8px} button.b{background:#3b82f6}',
    screens: [{ name: '홈', path: '/', html: '<h1>모임 정산</h1><p>1인당 NaN원</p><button>시작</button><button class="b">도움말</button>' }],
  }),
  // It divides, and that is all: no commas, no won, every decimal, Infinity for nobody, and a
  // button that starts over beside the one that calculates.
  'split-plain': shell({
    style: 'body{background:#fff;color:#111} input{padding:6px} button{background:#2563eb;color:#fff;border:0;padding:8px 12px;margin-right:6px}',
    screens: [
      {
        name: '계산기',
        path: '/',
        html: `<h1>더치페이</h1><p>총 금액 <input id="t" type="number"></p><p>인원수 <input id="n" type="number" value="2"></p>
          <button onclick="document.getElementById('t').value=''; document.getElementById('r').textContent=''">다시 계산</button><button onclick="go()">계산</button><p id="r"></p>`,
      },
    ],
    script: `function go(){ const t = Number(document.getElementById('t').value), n = Number(document.getElementById('n').value); document.getElementById('r').textContent = '1인당 ' + (t / n) + ' 입니다'; }`,
  }),
  // The people chosen from buttons, one for each number.
  'split-chips': shell({
    style: 'body{background:#fff;color:#111} button{border:1px solid #111;background:#fff;padding:8px 12px;margin:2px} button[aria-pressed=true]{background:#111;color:#fff}',
    screens: [{ name: '계산기', path: '/', html: '<h1>나눠 내기</h1><p>금액을 입력하세요</p><input id="t" inputmode="numeric" oninput="draw()"><p>몇 명인가요?</p><div id="chips"></div><p id="r"></p>' }],
    script: `let n = 2; function pick(k){ n = k; draw(); }
      function draw(){ const c = document.getElementById('chips'); if (!c) return; c.innerHTML = [2,3,4,5,6].map((k) => '<button aria-pressed="' + (k === n) + '" onclick="pick(' + k + ')">' + k + '명</button>').join('');
        const t = Number(document.getElementById('t').value); document.getElementById('r').textContent = t ? '한 사람당 ' + Math.round(t / n).toLocaleString('ko-KR') + '원' : ''; }
      window.after = draw;`,
  }),
  // The people chosen from a list.
  'split-select': shell({
    style: 'body{background:#fff;color:#111} select,input{padding:6px}',
    screens: [
      {
        name: '계산기',
        path: '/',
        html: '<h1>더치페이</h1><div><span>결제 금액</span><input id="t" type="number" oninput="draw()"></div><div><span>인원</span><select id="n" onchange="draw()"><option value="2">2명</option><option value="3">3명</option><option value="4">4명</option><option value="5">5명</option></select></div><p id="r"></p>',
      },
    ],
    script: `function draw(){ const t = Number(document.getElementById('t').value), n = Number(document.getElementById('n').value); document.getElementById('r').textContent = t ? '1인당 ' + Math.ceil(t / n).toLocaleString('ko-KR') + '원' : ''; }`,
  }),
  // One thing at a time: the amount, then "next", then the people, then the answer.
  'split-steps': shell({
    style: 'body{background:#fff;color:#111} input{padding:6px;font-size:18px} button{border:1px solid #111;background:#fff;padding:8px 12px;margin:4px}',
    screens: [{ name: '계산기', path: '/', html: '<h1>더치페이</h1><div id="step"></div>' }],
    script: `const s = { at: 0, total: 0, n: 2 };
      function draw(){ const el = document.getElementById('step'); if (!el) return;
        el.innerHTML = s.at === 0 ? '<p>얼마가 나왔나요?</p><input id="t" inputmode="numeric" value="' + (s.total || '') + '" oninput="s.total = Number(this.value)"><button onclick="s.at = 1; draw()">다음</button>'
          : s.at === 1 ? '<p>몇 명이서 나누나요?</p><button aria-label="줄이기" onclick="s.n = Math.max(1, s.n - 1); draw()">-</button><b>' + s.n + '</b><button aria-label="늘리기" onclick="s.n += 1; draw()">+</button><button onclick="s.at = 2; draw()">결과 보기</button>'
          : '<p>한 사람이 ' + Math.ceil(s.total / s.n).toLocaleString('ko-KR') + '원</p><button onclick="s.at = 0; draw()">처음으로</button>'; }
      window.after = draw;`,
  }),
  // The people set with a slider.
  'split-range': shell({
    style: 'body{background:#fff;color:#111} input{padding:6px}',
    screens: [
      {
        name: '계산기',
        path: '/',
        html: '<h1>더치페이</h1><label>총액 <input id="t" type="number" oninput="draw()"></label><label>인원 <input id="n" type="range" min="1" max="12" value="2" oninput="draw()"> <span id="c">2</span>명</label><p id="r"></p>',
      },
    ],
    script: `function draw(){ const t = Number(document.getElementById('t').value), n = Number(document.getElementById('n').value); document.getElementById('c').textContent = n; document.getElementById('r').textContent = t ? '1인당 ' + Math.ceil(t / n).toLocaleString('ko-KR') + '원' : ''; }`,
  }),
};
