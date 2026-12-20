/**
 * More "good" apps, each built another way than the one in fixtures.mjs: the ways that apps
 * from real sessions were seen to differ (a form in steps, choices that are plain buttons, a
 * checkbox hidden behind its label, stars as radio buttons). Every item must hold on these too.
 * A check that fails here is a check that would have asked for a change nobody needed.
 */
import { shell } from './fixtures.mjs';

export const more = {
  // A booking in three steps and a confirmation, bread chosen on cards, time on plain buttons.
  'bakery-good2': shell({
    style: 'body{background:#fff;color:#2b1d12} button{background:#d9772b;color:#fff;border:0;border-radius:999px;padding:8px 14px;margin:4px} .card{background:#fdf1e2;color:#2b1d12} .on{outline:3px solid #7a3d0c}',
    screens: [
      { name: '홈', path: '/', html: '<h1>밀밭 베이커리</h1><p>매일 08:00 - 20:00</p><p>소금빵 3500원 · 크루아상 4200원</p><a href="#/book"><button>빵 예약하러 가기</button></a>' },
      { name: '예약', path: '/book', html: '<nav><a href="#/">홈</a> <a href="#/book">예약</a></nav><h1>빵 예약</h1><div id="step"></div>' },
    ],
    script: `let step = 1, bread = null, time = null, asking = false, done = false;
      function draw(){
        const el = document.getElementById('step'); if (!el) return;
        if (done) { el.innerHTML = '<h2>예약이 접수되었습니다</h2><p>받으러 오실 때 이름을 말씀해 주세요.</p>'; return; }
        if (step === 1) el.innerHTML = '<p>1 / 3 빵 고르기</p><div>' + ['소금빵', '크루아상'].map((b) => '<button class="card' + (bread === b ? ' on' : '') + '" aria-pressed="' + (bread === b) + '" onclick="bread=\\'' + b + '\\';draw()">' + b + '</button>').join('') + '</div><button onclick="if(bread){step=2;draw()}">다음</button>';
        if (step === 2) el.innerHTML = '<p>2 / 3 받을 날</p><select id="d"><option value="">날짜를 골라 주세요</option><option value="12-21">12월 21일</option><option value="12-22">12월 22일</option></select><div>' + ['10:00', '11:00', '12:00'].map((t) => '<button class="card' + (time === t ? ' on' : '') + '" onclick="time=\\'' + t + '\\';draw()">' + t + '</button>').join('') + '</div><button onclick="if(document.getElementById(\\'d\\').value&&time){step=3;draw()}">다음</button>';
        if (step === 3) el.innerHTML = '<p>3 / 3 받는 분</p><label>이름 <input id="n"></label><label>휴대폰 <input id="p" inputmode="tel"></label><button onclick="if(document.getElementById(\\'p\\').value){asking=true;draw()}">예약 신청</button>' + (asking ? '<div role="dialog"><p>예약을 확정할까요?</p><button onclick="done=true;draw()">확정</button></div>' : '');
      }
      window.after = draw;`,
  }),

  // A form that sends on Enter, a button for the checkbox, a bin without a word.
  'todo-good2': shell({
    style: 'body{background:#fafafa;color:#111} button{background:#fff;color:#111;border:1px solid #ccc;padding:4px 8px} .row{display:flex;gap:8px} .done span{opacity:.4}',
    screens: [{ name: '할 일', path: '/', html: '<h1>오늘 할 일</h1><form id="f"><input id="t" placeholder="무엇을 해야 하나요?"></form><p id="left"></p><div id="list"></div>' }],
    script: `let items = JSON.parse(localStorage.getItem('t2') || '[]');
      const save = () => { localStorage.setItem('t2', JSON.stringify(items)); draw(); };
      function draw(){
        const list = document.getElementById('list'); if (!list) return;
        list.innerHTML = items.length ? items.map((it, i) => '<div class="row' + (it.done ? ' done' : '') + '"><button role="checkbox" aria-checked="' + it.done + '" aria-label="끝냄" onclick="items[' + i + '].done=!items[' + i + '].done;save()">' + (it.done ? '✓' : '○') + '</button><span>' + it.text + '</span><button onclick="items.splice(' + i + ',1);save()"><svg width="12" height="12"><rect width="12" height="12"/></svg></button></div>').join('') : '<p>아직 할 일이 없네요.</p>';
        document.getElementById('left').textContent = items.filter((i) => !i.done).length + '개의 할 일이 남았어요';
      }
      window.after = () => { draw(); document.getElementById('f').addEventListener('submit', (e) => { e.preventDefault(); const t = document.getElementById('t'); if (t.value.trim()) { items.push({ text: t.value.trim(), done: false }); t.value = ''; save(); } }); };`,
  }),

  // Added with "+" only, the checkbox hidden behind its label, the delete button named by a title.
  'todo-good3': shell({
    style: 'body{background:#f4f4f5;color:#18181b} button{background:#18181b;color:#fff;border:0;padding:6px 10px} .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)} li{list-style:none} input:checked + span{text-decoration:line-through}',
    screens: [{ name: '목록', path: '/', html: '<h1>할 일</h1><input type="text" id="t"><button onclick="add()">+</button><p id="left"></p><ul id="list"></ul>' }],
    script: `let items = JSON.parse(localStorage.getItem('t3') || '[]');
      const save = () => { localStorage.setItem('t3', JSON.stringify(items)); draw(); };
      function add(){ const t = document.getElementById('t'); if (t.value) { items.push({ text: t.value, done: false }); t.value = ''; save(); } }
      function draw(){
        const list = document.getElementById('list'); if (!list) return;
        list.innerHTML = items.length ? items.map((it, i) => '<li><label><input class="sr" type="checkbox" ' + (it.done ? 'checked' : '') + ' onchange="items[' + i + '].done=!items[' + i + '].done;save()"><span>' + it.text + '</span></label> <button title="삭제" onclick="items.splice(' + i + ',1);save()">✕</button></li>').join('') : '<li>첫 할 일을 추가해 보세요</li>';
        document.getElementById('left').textContent = '남은 일 ' + items.filter((i) => !i.done).length;
      }
      window.after = draw;`,
  }),

  // Behind a start button; how often comes first, as radios; the stars are radios hidden behind labels.
  'survey-good2': shell({
    style: 'body{background:#1d4ed8;color:#fff} h1{font-size:40px;font-weight:900} button{background:#facc15;color:#111;border:0;padding:10px 16px} .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)} label{margin-right:6px}',
    screens: [{ name: '설문', path: '/', html: '<h1>카페 만족도 설문</h1><div id="body"></div>' }],
    script: `let view = 'start', msg = '';
      function draw(){
        const el = document.getElementById('body'); if (!el) return;
        if (view === 'start') el.innerHTML = '<p>1분이면 끝나요.</p><button onclick="view=\\'form\\';draw()">설문 시작하기</button>';
        if (view === 'done') el.innerHTML = '<h2>소중한 의견 고맙습니다</h2>';
        if (view === 'form') el.innerHTML = '<p>얼마나 자주 오시나요?</p>' + ['처음', '가끔', '자주', '매일'].map((f) => '<label><input type="radio" name="visit" value="' + f + '">' + f + '</label>').join('')
          + '<p>별점</p>' + [1, 2, 3, 4, 5].map((n) => '<label><input class="sr" type="radio" name="rating" value="' + n + '">★</label>').join('')
          + '<p><input type="text" id="c" maxlength="100" placeholder="한 줄 의견을 남겨 주세요" oninput="document.getElementById(\\'cnt\\').textContent=this.value.length+\\'자 / 100자\\'"> <span id="cnt">0자 / 100자</span></p>'
          + '<button onclick="send()">의견 보내기</button><p id="msg">' + msg + '</p>';
      }
      function send(){ if (!document.querySelector('input[name=visit]:checked')) msg = '방문 빈도를 알려 주세요'; else if (!document.querySelector('input[name=rating]:checked')) msg = '별점을 먼저 골라 주세요'; else { view = 'done'; draw(); return; } document.getElementById('msg').textContent = msg; }
      window.after = draw;`,
  }),

  // Stars and "how often" are both buttons that say whether they are pressed; sending stays off without stars.
  'survey-good3': shell({
    style: 'body{background:#fff;color:#111} h1{font-size:36px;font-weight:700} button{background:#fff;color:#111;border:2px solid #111;padding:8px 12px;margin:2px} button.go{background:#dc2626;color:#fff;border-color:#dc2626} button[aria-pressed=true]{background:#111;color:#fff} button:disabled{opacity:.4} textarea{width:90%}',
    screens: [{ name: '설문', path: '/', html: '<h1>오늘 카페는 어떠셨나요?</h1><div id="body"></div>' }],
    script: `let stars = 0, often = null, sent = false, text = '';
      function draw(){
        const el = document.getElementById('body'); if (!el) return;
        if (sent) { el.innerHTML = '<p>참여해 주셔서 감사합니다.</p>'; return; }
        el.innerHTML = '<div role="group" aria-label="별점">' + [1, 2, 3, 4, 5].map((n) => '<button aria-label="5점 중 ' + n + '점" aria-pressed="' + (stars === n) + '" onclick="stars=' + n + ';draw()">' + n + '</button>').join('') + '</div>'
          + '<p>방문 빈도</p><div>' + ['주 1회', '월 2~3회', '가끔'].map((f) => '<button aria-pressed="' + (often === f) + '" onclick="often=\\'' + f + '\\';draw()">' + f + '</button>').join('') + '</div>'
          + '<label for="c">한 줄 의견</label><textarea id="c" oninput="text=this.value;document.getElementById(\\'cnt\\').textContent=\\'(\\'+this.value.length+\\'/100)\\'">' + text + '</textarea><span id="cnt">(' + text.length + '/100)</span>'
          + '<button class="go" ' + (stars && often ? '' : 'disabled') + ' onclick="sent=true;draw()">제출</button>';
      }
      window.after = draw;`,
  }),
};
