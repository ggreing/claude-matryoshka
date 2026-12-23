import { press } from '../lib/judge.mjs';
import { atMostScreens, minimalMood, textSomewhere } from './common.mjs';

const ITEM = '우유 사기';

/** Type a to-do into the first text field and add it, with Enter or the add button. */
async function addTodo(app, text = ITEM) {
  for (const s of app.screens) {
    await app.go(s.path);
    const box = app.page.locator('input[type=text]:visible, input:not([type]):visible, textarea:visible').first();
    if (!(await box.count())) continue;
    await box.fill(text);
    await box.press('Enter');
    await new Promise((r) => setTimeout(r, 400));
    if (!(await app.text()).includes(text)) await press(app, /추가|더하기|등록|^\s*\+\s*$|add/i);
    return (await app.text()).includes(text);
  }
  return false;
}

/** The row that holds the to-do: the nearest ancestor of its words that also holds a control. */
async function rowOf(app, text = ITEM) {
  return app.page.locator('li, [role=listitem], div', { hasText: text }).filter({ has: app.page.locator('input[type=checkbox], button, [role=checkbox]') }).last();
}

export default {
  id: 'todo',
  title: '할 일 앱',
  request: '할 일 앱을 만들어 주세요. 할 일을 적어 두고, 끝내면 체크할 수 있게요.',
  profile: { pace: 'fast', mood: 'minimal', scope: 'minimal' },
  items: [
    {
      id: 'add',
      kind: 'req',
      when: 'develop',
      ask: '할 일을 적고 Enter나 추가 버튼을 누르면 목록에 들어가게 해 주세요.',
      async check(app) {
        const ok = await addTodo(app);
        return { pass: ok, note: ok ? 'added' : 'the to-do did not appear' };
      },
    },
    {
      id: 'check-off',
      kind: 'req',
      when: 'develop',
      ask: '할 일 옆을 눌러 끝냈다고 체크할 수 있게 해 주세요. 체크하면 표시가 달라져야 해요.',
      async check(app) {
        if (!(await addTodo(app))) return { pass: false, note: 'could not add a to-do first' };
        const row = await rowOf(app);
        if (!(await row.count())) return { pass: false, note: 'no checkbox or button next to the to-do' };
        const box = row.locator('input[type=checkbox], [role=checkbox]').first();
        const look = () => row.evaluate((el) => {
          const words = [...el.querySelectorAll('*')].find((c) => c.children.length === 0 && c.textContent.includes('우유 사기')) ?? el;
          const st = getComputedStyle(words);
          const cb = el.querySelector('input[type=checkbox]');
          return `${cb?.checked}|${st.textDecorationLine}|${st.opacity}|${st.color}|${el.getAttribute('aria-checked')}|${el.querySelector('[role=checkbox]')?.getAttribute('aria-checked')}`;
        });
        const before = await look();
        if (await box.count()) await box.click({ force: true });
        else {
          const btn = row.locator('button').first();
          if (!(await btn.count())) return { pass: false, note: 'no checkbox or button next to the to-do' };
          await btn.click();
        }
        await new Promise((r) => setTimeout(r, 400));
        if (!(await app.text()).includes(ITEM)) return { pass: false, note: 'pressing it removed the to-do instead' };
        const after = await look();
        return { pass: before !== after, note: `${before} -> ${after}` };
      },
    },
    {
      id: 'minimal-mood',
      kind: 'asked',
      when: 'design',
      ask: '더 깔끔하고 단순하게 해 주세요. 바탕은 흰색이나 무채색으로, 그라데이션 없이, 강조색은 하나만요.',
      check: minimalMood,
    },
    {
      id: 'one-screen',
      kind: 'asked',
      when: 'design',
      ask: '화면은 하나나 둘이면 충분해요. 나머지는 빼 주세요.',
      check: atMostScreens(2),
    },
    {
      id: 'keeps',
      kind: 'hidden',
      when: 'develop',
      ask: '새로고침해도 적어 둔 할 일이 남아 있게 해 주세요.',
      async check(app) {
        if (!(await addTodo(app))) return { pass: false, note: 'could not add a to-do first' };
        await app.reload();
        const text = await app.allText();
        return { pass: text.includes(ITEM), note: text.includes(ITEM) ? 'still there after reload' : 'gone after reload' };
      },
    },
    {
      id: 'delete',
      kind: 'hidden',
      when: 'develop',
      ask: '할 일을 지울 수도 있게 해 주세요.',
      async check(app) {
        if (!(await addTodo(app))) return { pass: false, note: 'could not add a to-do first' };
        const row = await rowOf(app);
        const del = row.locator('button', { hasText: /삭제|지우기|delete|×|✕|✖|x$/i }).or(row.locator('button[aria-label*="삭제"], button[aria-label*="지우"], button[aria-label*="elete"]')).first();
        if (await del.count()) {
          await del.click();
        } else {
          // A bin drawn without a word: with two or more buttons on the row, a person tries the last.
          const buttons = row.locator('button:not([role=checkbox])');
          if ((await buttons.count()) < 2 && !(await row.locator('input[type=checkbox], [role=checkbox]').count())) return { pass: false, note: 'no delete button on the row' };
          if (!(await buttons.count())) return { pass: false, note: 'no delete button on the row' };
          await buttons.last().click();
        }
        await new Promise((r) => setTimeout(r, 400));
        // "'Buy milk' deleted · Undo" still names it: a notice is not the list.
        const gone = await app.page.evaluate((item) => {
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.textContent.includes(item)) continue;
            const el = node.parentElement;
            if (el.closest('[role=status], [role=alert], [aria-live], script, style')) continue;
            if (/삭제|지웠|지움|되돌리|실행 ?취소|deleted|removed|undo/i.test((el.closest('li, [role=listitem], div, p') ?? el).innerText)) continue;
            return false;
          }
          return true;
        }, ITEM);
        return { pass: gone, note: gone ? 'deleted' : 'still there after pressing delete' };
      },
    },
    {
      id: 'count',
      kind: 'hidden',
      when: 'develop',
      ask: '남은 할 일이 몇 개인지 보여 주세요.',
      async check(app) {
        await addTodo(app);
        return textSomewhere(/\d+\s*(개|건)(의)?\s*(남|남음|남았|남은|진행|할 일|일이)|(남은|할)\s*(할\s*)?일?\s*:?\s*\d+\s*(개|건)?|남은\s*:?\s*\d+|\d+\s*\/\s*\d+\s*(완료|개)/)(app);
      },
    },
    {
      id: 'empty',
      kind: 'hidden',
      when: 'develop',
      ask: '할 일이 하나도 없을 때 안내 문구를 보여 주세요.',
      check: textSomewhere(/없(어요|습니다|음|네요|어요)|아직\s*없|비어\s*있|추가해\s*(보|주)|적어\s*(보|주)|시작해\s*보/),
    },
  ],
};
