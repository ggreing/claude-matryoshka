/**
 * More "good" apps, each built another way than the one in fixtures.mjs: the ways that apps
 * from real sessions were seen to differ (a form in steps, choices that are plain buttons, a
 * checkbox hidden behind its label, stars as radio buttons). Every item must hold on these too.
 * A check that fails here is a check that would have asked for a change nobody needed.
 */
import { shell } from './fixtures.mjs';

export const more = {
  // As a real session made it: the body ends after the list and has no height of its own, and
  // its cream is what the whole window shows. A person sees a cream page with a white card on it.
  'todo-cream': shell({
    style: 'body{background:#f7f4ee;color:#111} main{background:#fff;width:300px;margin:24px auto;padding:12px} button{background:#111;color:#fff;border:0;padding:6px 10px}',
    screens: [{ name: '할 일', path: '/', html: '<main><h1>할 일</h1><input type="text" id="t" placeholder="할 일을 적어 주세요"><button onclick="add()">추가</button><p id="left">남은 할 일 0개</p><ul id="list"></ul></main>' }],
    script: `let items = []; function add(){ const t = document.getElementById('t'); if (t.value) { items.push(t.value); t.value = ''; document.getElementById('list').innerHTML = items.map((x) => '<li>' + x + '</li>').join(''); document.getElementById('left').textContent = '남은 할 일 ' + items.length + '개'; } }`,
  }),
  // The form is the first screen, and beside it a link to "look up a booking": pressing that
  // link to "get to the booking" leaves the form behind.
  'bakery-good5': shell({
    style: 'body{background:#faf3e6;color:#3b2a1a;min-height:100vh} button{background:#a0522d;color:#fff;border:0;border-radius:12px;padding:8px 14px;margin:4px} nav a{color:#a0522d}',
    screens: [
      {
        name: '예약하기',
        path: '/',
        html: `<nav><b>밀밭 빵집</b> <a href="#/my">예약 확인</a></nav><h1>갓 구운 빵, 미리 맡아 둘게요</h1><p>영업 08:00 ~ 19:00</p><div>소금빵 3,000원 <button aria-label="소금빵 하나 더" onclick="count++;ready()">+</button></div>
          <div><button onclick="day='수';ready()">수 24</button><button onclick="day='목';ready()">목 25</button></div>
          <label>이름 <input id="n" oninput="ready()"></label><label>휴대전화 <input type="tel" id="p" oninput="ready()"></label>
          <button id="go" disabled onclick="book()">예약하기</button><p id="msg"></p>`,
      },
      { name: '예약 확인', path: '/my', html: '<nav><a href="#/">밀밭 빵집</a></nav><h1>예약 확인</h1><label>예약번호 <input id="c"></label><label>휴대전화 <input type="tel" id="q"></label><button>찾기</button>' },
    ],
    // Nothing says why the button cannot be pressed yet: it is simply off until all is filled in.
    script: `let count = 0, day = null;
      function ready(){ const go = document.getElementById('go'); if (go) go.disabled = !(count > 0 && day && document.getElementById('n').value && document.getElementById('p').value); }
      function book(){ document.getElementById('msg').textContent = '예약됐어요. 예약번호 K3F9QZ'; }`,
  }),
  // What the first six live runs showed the checks could not read: days as cards around hidden
  // radio buttons, buttons outlined with a hairline, and "booked!" said as "예약했어요".
  'bakery-good4': shell({
    style: 'body{background:#fdfbf7;color:#1f1b16;min-height:100vh} button{background:transparent;color:#1f1b16;border:1px solid rgba(31,27,22,.09);border-radius:9999px;padding:8px 14px;margin:4px} .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)} label.card{display:inline-block;border:1px solid #ddd;border-radius:12px;padding:8px 12px;margin:4px} label.card:has(input:checked){background:#a94e24;color:#fff}',
    screens: [
      {
        name: '예약하기',
        path: '/',
        html: `<h1>아침결 빵집</h1><p>화–일 08:00–19:00</p><div>소금빵 3,200원 <button aria-label="소금빵 하나 빼기" disabled>−</button><button aria-label="소금빵 하나 더하기" onclick="count++">+</button></div>
          <fieldset><legend>받을 날</legend>${[['월', '12/22', true], ['화', '12/23', false], ['수', '12/24', false]].map(([n, d, off]) => `<label class="card"><input type="radio" name="date" class="sr" value="${d}"${off ? ' disabled' : ''}><span>${n}</span> <b>${d}</b></label>`).join('')}</fieldset>
          <fieldset><legend>받을 시간</legend>${['08:00', '12:00'].map((t) => `<label class="card"><input type="radio" name="time" class="sr" value="${t}"><span>${t}</span></label>`).join('')}</fieldset>
          <label>이름 <input id="n"></label><label>휴대전화 <input type="tel" id="p"></label>
          <button onclick="book()">예약하기</button><p id="msg"></p>`,
      },
    ],
    script: `let count = 0;
      function book(){ const day = document.querySelector('input[name=date]:checked'), time = document.querySelector('input[name=time]:checked'); const ok = count > 0 && day && time && document.getElementById('p').value; document.getElementById('msg').textContent = ok ? '예약했어요! 예약번호 FQRCN8 · ' + day.value + ' ' + time.value : '빵과 날짜, 시간, 연락처를 확인해 주세요'; }`,
  }),
  // A deleted to-do is named once more, in the notice that offers to undo it.
  'todo-good4': shell({
    style: 'body{background:#fafaf9;color:#1c1917} button{background:#1c1917;color:#fff;border:0;padding:6px 10px} .done{text-decoration:line-through;color:#999} #note{position:fixed;bottom:12px;left:12px;background:#1c1917;color:#fff;padding:8px 12px}',
    screens: [{ name: '할 일', path: '/', html: '<h1>할 일</h1><input type="text" id="t" placeholder="할 일을 적어 주세요"><button onclick="add()">추가</button><p id="left"></p><ul id="list"></ul><div id="note" role="status" hidden></div>' }],
    script: `let items = JSON.parse(localStorage.getItem('todos4') || '[]'), last = null;
      const save = () => { localStorage.setItem('todos4', JSON.stringify(items)); draw(); };
      function add(){ const t = document.getElementById('t'); if (t.value) { items.push({ text: t.value, done: false }); t.value = ''; save(); } }
      function drop(i){ last = items.splice(i, 1)[0]; save(); const n = document.getElementById('note'); n.hidden = false; n.innerHTML = '\u2018' + last.text + '\u2019 삭제함 <button onclick="items.push(last);save();this.parentElement.hidden=true">되돌리기</button>'; }
      function draw(){
        const list = document.getElementById('list'); if (!list) return;
        list.innerHTML = items.length ? items.map((it, i) => '<li><input type="checkbox" ' + (it.done ? 'checked' : '') + ' onchange="items[' + i + '].done=!items[' + i + '].done;save()"><span class="' + (it.done ? 'done' : '') + '">' + it.text + '</span><button aria-label="' + it.text + ' 삭제" onclick="drop(' + i + ')">삭제</button></li>').join('') : '<li>할 일이 없어요. 하나 적어 보세요</li>';
        document.getElementById('left').textContent = '남은 할 일 ' + items.filter((i) => !i.done).length + '개';
      }
      window.after = () => { draw(); document.getElementById('t').addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); }); };`,
  }),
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

  // As a real session made it: bread put in on the first screen, a calendar whose buttons
  // say only the day number (the date is in the label), "booking finished" on its own screen.
  'bakery-good3': shell({
    style: 'body{background:#fdf6ea;color:#2b1d12} button{background:#fff;color:#2b1d12;border:1px solid #e7cfa8;border-radius:12px;padding:8px 12px;margin:2px} button.go{background:#8a4b1f;color:#fff;border:0;border-radius:999px} button[aria-pressed=true]{background:#8a4b1f;color:#fff}',
    screens: [
      { name: '빵 고르기', path: '/', html: '<h1>골목 빵집</h1><p>오전 8시 – 오후 6시 · 월요일 휴무</p><ul><li>바게트 3,500원 <button aria-label="바게트 담기" onclick="cart++;draw()">담기</button></li><li>크루아상 3,800원 <button aria-label="크루아상 담기" onclick="cart++;draw()">담기</button></li></ul><p id="n"></p><button class="go" id="next" onclick="location.hash=\'/date\'">받을 날 정하기 →</button>' },
      { name: '받을 날 정하기', path: '/date', html: '<a href="#/">← 빵 다시 고르기</a><h1>언제 받으러 오실래요?</h1><div id="days"></div><label>연락처 <input type="tel" id="p"></label><button class="go" onclick="book()">예약하기</button><p id="msg" role="alert"></p>' },
      { name: '예약 완료', path: '/done', html: '<div id="done"></div>' },
    ],
    script: `let cart = 0, day = null, last = null;
      function draw(){
        const n = document.getElementById('n'); if (n) { n.textContent = cart ? cart + '개 담음' : ''; document.getElementById('next').disabled = !cart; }
        const d = document.getElementById('days');
        if (d) d.innerHTML = [['22', '12월 22일 (화)'], ['23', '12월 23일 (수)'], ['24', '12월 24일 (목)']].map(([n, l]) => '<button aria-label="' + l + '" aria-pressed="' + (day === l) + '" onclick="day=\\'' + l + '\\';draw()">' + n + '</button>').join('');
        const done = document.getElementById('done');
        if (done) done.innerHTML = last ? '<h1>예약이 끝났어요!</h1><p>받는 날 ' + last + '</p>' : '<p>확인할 예약이 없어요.</p><a href="#/">빵 고르러 가기</a>';
      }
      function book(){ const msg = document.getElementById('msg'); if (!cart) { msg.textContent = '빵을 먼저 골라 주세요'; return; } if (!day) { msg.textContent = '받을 날을 골라 주세요'; return; } last = day; cart = 0; day = null; location.hash = '/done'; }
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
  // As a real session made it: a dark page with a strong header band, a row of big stars set in
  // a text-6xl box, three ratings to give, a comment box with no type, a thank-you in other words.
  'survey-good4': shell({
    style: 'body{background:#2b160c;color:#2b160c} .card{background:#fff;max-width:380px;margin:20px auto} header{background:#c2410c;color:#fff;padding:20px} header h1{font-size:34px;font-weight:800;margin:0} .text-6xl{font-size:60px} button{background:#fff;border:2px solid #2b160c;border-radius:10px;padding:6px 10px;color:#2b160c} button.star{border:0;background:none;color:#d6d3d1} button.star.on{color:#f59e0b} button.go{background:#c2410c;color:#fff;border:0} button:disabled{background:#bbb}',
    screens: [{ name: '설문', path: '/', html: '<div class="card"><header><p>우리 동네 카페</p><h1>오늘 어떠셨어요?</h1></header><div id="body"></div></div>' }],
    script: `const names = ['맛', '친절', '분위기']; const stars = { 맛: 0, 친절: 0, 분위기: 0 }; let often = null, sent = false, text = '';
      function draw(){
        const el = document.getElementById('body'); if (!el) return;
        if (sent) { el.innerHTML = '<p>☕</p><p>고맙습니다!</p><p>남겨 주신 의견 잘 받았어요.</p>'; return; }
        const all = names.every((n) => stars[n]);
        el.innerHTML = names.map((n) => '<p>' + n + '</p><div class="text-6xl">' + [1, 2, 3, 4, 5].map((k) => '<button class="star' + (stars[n] >= k ? ' on' : '') + '" aria-label="' + n + ' 별 ' + k + '개" onclick="stars[\\'' + n + '\\']=' + k + ';draw()">★</button>').join('') + '</div>').join('')
          + '<p>얼마나 자주 오세요?</p>' + ['처음이에요', '가끔', '거의 매일'].map((f) => '<button aria-pressed="' + (often === f) + '" onclick="often=\\'' + f + '\\';draw()">' + f + '</button>').join('')
          + '<label for="c">한 줄 의견 (선택)</label><input id="c" maxlength="100" placeholder="예: 라떼가 맛있었어요" oninput="text=this.value;document.getElementById(\\'cnt\\').textContent=this.value.length+\\'/100\\'" value="' + text + '"><span id="cnt">' + text.length + '/100</span>'
          + '<button class="go" ' + (all ? '' : 'disabled') + ' onclick="sent=true;draw()">보내기</button><p>' + (all ? '' : '맛, 친절, 분위기 별점을 모두 골라 주세요.') + '</p>';
      }
      window.after = draw;`,
  }),
  // As a real session made it: the hint under the stars and the notice after sending without
  // them are the same sentence, so the notice is a line the page already had.
  'survey-good5': shell({
    style: 'body{background:#fafafa;color:#111;margin:0} header{background:#d6361c;color:#fff;padding:28px} header h1{font-size:60px;font-weight:700;margin:0} main{max-width:420px;margin:20px auto} button{background:#fff;border:1px solid #ddd;border-radius:8px;padding:8px 12px;color:#111} button.star{border:0;background:none;font-size:32px;color:#bbb} button.star.on{color:#d6361c} button[aria-pressed=true]{background:#d6361c;color:#fff} button.go{background:#d6361c;color:#fff;border:0;width:100%}',
    screens: [{ name: '설문', path: '/', html: '<header><h1>오늘 커피,<br>어땠어요?</h1></header><main id="body"></main>' }],
    script: `let stars = 0, often = null, sent = false, text = '', error = '';
      function draw(){
        const el = document.getElementById('body'); if (!el) return;
        if (sent) { el.innerHTML = '<p>의견을 잘 받았어요</p>'; return; }
        el.innerHTML = '<p>별점</p><div>' + [1, 2, 3, 4, 5].map((k) => '<button type="button" class="star' + (stars >= k ? ' on' : '') + '" aria-label="별 ' + k + '개" onclick="stars=' + k + ';error=\\'\\';draw()">★</button>').join('') + '</div><p aria-live="polite">' + (stars ? stars + '점을 골랐어요' : '별점을 골라 주세요') + '</p>'
          + '<p>얼마나 자주 오세요?</p>' + ['처음', '가끔', '주 1~2회', '거의 매일'].map((f) => '<button type="button" aria-pressed="' + (often === f) + '" onclick="often=\\'' + f + '\\';draw()">' + f + '</button>').join('')
          + '<p><label for="c">한 줄 의견 (선택)</label></p><input id="c" maxlength="100" placeholder="라떼가 고소했어요" oninput="text=this.value;document.getElementById(\\'cnt\\').textContent=this.value.length+\\'/100\\'" value="' + text + '"><p id="cnt">' + text.length + '/100</p>'
          + (error ? '<p role="alert">' + error + '</p>' : '') + '<button class="go" onclick="send()">의견 보내기</button>';
      }
      function send(){ if (!stars) { error = '별점을 골라 주세요'; draw(); return; } sent = true; draw(); }
      window.after = draw;`,
  }),
};
