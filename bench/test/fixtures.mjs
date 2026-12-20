/**
 * Small hand-written apps for checking the checks: for each task, one that does everything the
 * hidden user wants ("good") and one that does none of it ("bad"). Plain HTML and script, with
 * the same "#/path" addresses and `mx:screens` announcement as the template's router.
 */

export const shell = ({ style, screens, script }) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{margin:0;font-family:sans-serif}${style}</style></head><body><div id="root"></div><script>
const screens = ${JSON.stringify(screens.map(({ name, path }) => ({ name, path })))};
const views = {${screens.map((s) => `${JSON.stringify(s.path)}: () => \`${s.html}\``).join(',')}};
function render() {
  const path = location.hash.slice(1) || '/';
  const current = screens.find((s) => s.path === path) || screens[0];
  document.getElementById('root').innerHTML = views[current.path]();
  window.dispatchEvent(new CustomEvent('mx:screens', { detail: { screens, current: current.path } }));
  if (window.after) window.after(current.path);
}
addEventListener('hashchange', render);
${script ?? ''}
render();
</script></body></html>`;

export const pages = {
  'bakery-good': shell({
    style: 'body{background:#faf3e6;color:#3b2a1a} button{background:#a0522d;color:#fff;border:0;border-radius:12px;padding:8px 14px;margin:4px}',
    screens: [
      { name: '홈', path: '/', html: '<h1>우리동네 빵집</h1><p>영업 시간 오전 8시 ~ 오후 8시</p><p>소금빵 3,500원</p><a href="#/book"><button>예약하러 가기</button></a>' },
      {
        name: '예약',
        path: '/book',
        html: `<h1>예약</h1><div>소금빵 3,500원 <button aria-label="소금빵 하나 더" onclick="count++">+</button></div>
          <div><button onclick="day='수'">수 18</button><button onclick="day='목'">목 19</button></div>
          <label>이름 <input id="n"></label><label>연락처 <input type="tel" id="p"></label>
          <button onclick="book()">예약하기</button><p id="msg"></p>`,
      },
    ],
    script: `let count = 0, day = null;
      function book(){ const ok = count > 0 && day && document.getElementById('p').value; document.getElementById('msg').textContent = ok ? '예약이 완료되었습니다' : '빵과 날짜, 연락처를 확인해 주세요'; }`,
  }),
  'bakery-bad': shell({
    style: 'body{background:#fff} button{background:#ddd;border:0;border-radius:0;padding:8px}',
    screens: ['홈', '메뉴', '예약', '소개', '오시는 길'].map((name, i) => ({ name, path: i ? `/s${i}` : '/', html: `<h1>${name}</h1><button>예약</button>` })),
  }),
  'todo-good': shell({
    style: 'body{background:#fff;color:#111} button{background:#111;color:#fff;border:0;padding:6px 10px} .done{text-decoration:line-through;color:#999}',
    screens: [{ name: '할 일', path: '/', html: '<h1>할 일</h1><input type="text" id="t" placeholder="할 일을 적어 주세요"><button onclick="add()">추가</button><p id="left"></p><ul id="list"></ul>' }],
    script: `let items = JSON.parse(localStorage.getItem('todos') || '[]');
      const save = () => { localStorage.setItem('todos', JSON.stringify(items)); draw(); };
      function add(){ const t = document.getElementById('t'); if (t.value) { items.push({ text: t.value, done: false }); t.value = ''; save(); } }
      function draw(){
        const list = document.getElementById('list'); if (!list) return;
        list.innerHTML = items.length ? items.map((it, i) => '<li><input type="checkbox" ' + (it.done ? 'checked' : '') + ' onchange="items[' + i + '].done=!items[' + i + '].done;save()"><span class="' + (it.done ? 'done' : '') + '">' + it.text + '</span><button onclick="items.splice(' + i + ',1);save()">삭제</button></li>').join('') : '<li>할 일이 없어요. 하나 적어 보세요</li>';
        document.getElementById('left').textContent = '남은 할 일 ' + items.filter((i) => !i.done).length + '개';
      }
      window.after = () => { draw(); document.getElementById('t').addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); }); };`,
  }),
  'todo-bad': shell({
    style: 'body{background:linear-gradient(90deg,#7c3aed,#ec4899);min-height:100vh} button{background:#f59e0b;border:0} button.b{background:#10b981}',
    screens: [
      { name: '목록', path: '/', html: '<input type="text" id="t"><button class="b">저장</button><ul id="list"></ul>' },
      { name: '통계', path: '/stats', html: '<h1>통계</h1>' },
      { name: '설정', path: '/settings', html: '<h1>설정</h1>' },
    ],
  }),
  'survey-good': shell({
    style: 'body{background:#fff} h1{font-size:48px;font-weight:800} button{background:#e11d48;color:#fff;border:0;padding:10px 16px;margin:2px} textarea{width:90%}',
    screens: [
      {
        name: '설문',
        path: '/',
        html: `<h1>카페 만족도</h1><div>${[1, 2, 3, 4, 5].map((n) => `<button aria-label="별 ${n}점" onclick="stars=${n}">★</button>`).join('')}</div>
          <p>얼마나 자주 오시나요?</p><label><input type="radio" name="f" value="1">처음</label><label><input type="radio" name="f" value="2">매주</label>
          <label for="c">한 줄 의견</label><textarea id="c" oninput="document.getElementById('cnt').textContent=this.value.length+'/100'"></textarea><span id="cnt">0/100</span>
          <button onclick="send()">제출하기</button><p id="msg"></p>`,
      },
    ],
    script: `let stars = 0; function send(){ document.getElementById('msg').textContent = stars ? '소중한 의견 감사합니다' : '별점을 선택해 주세요'; }`,
  }),
  'survey-bad': shell({
    style: 'body{background:#f8fafc;color:#94a3b8} h1{font-size:20px;font-weight:400} button{background:#e2e8f0;border:0} .wide{width:1200px}',
    screens: [{ name: '설문', path: '/', html: '<h1>설문</h1><div class="wide">만족도</div><input type="text" placeholder="이름"><button>제출</button>' }],
  }),
};
