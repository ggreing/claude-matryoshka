import { pressNamed } from '../lib/judge.mjs';
import { minimalMood } from './common.mjs';

/**
 * A held-out task: written after the fix that carries the start answers to the Worker, to see
 * whether that fix holds on a task it was not written for. What the user answers at the start
 * and which wishes it keeps to itself were drawn by lot (bench/draw.mjs).
 */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const AMOUNT = /금액|총액|합계|얼마|가격|비용|amount|total|bill|price|cost/i;
const PEOPLE = /인원|사람|몇\s*명|명\s*수|참석|참여|people|person|party|head/i;
/** What works it out, where the answer does not come by itself. Not "again", which may clear it. */
const CALC = /계산|정산|나누|나눠|결과|확인|calculate|split/i;
const NOT_CALC = /다시|새로|초기화|지우|내역|기록|reset|clear|복사|copy|공유|share/i;
const COPY = /복사|copy|클립보드/i;

/** 360,000 for four: 90,000 each, with or without the comma, and not the end of a longer number. */
export const SHARE = /(?<![\d,.])90,?000(?![\d,])/;
/** Written the way prices are: "90,000원" or "₩90,000". */
export const WON = /(?<![\d,.])90,000\s*원|₩\s*90,000(?![\d,])/;
/** 10,000 for three, in whole won however it is rounded (3,333, 3,334, 3,340, 3,400 ...). */
export const THIRD = /(?<![\d,.])(3,?[3-9]\d{2}|4,?000)(?![\d,]|\.\d)/;
export const THIRD_IN_DECIMALS = /(?<![\d,])3,?333\.\d+/;
/** What a division by nothing leaves on the page when nobody thought of it. */
export const GARBAGE = /Infinity|NaN|∞|undefined/;

/**
 * Finds what a person would use on the page in front of them and marks it: the field for the
 * amount, the control for the number of people (a field, a list or a slider), a pair of
 * minus and plus buttons, and buttons that each stand for a number of people ("3명").
 */
function lookForControls([amountSource, peopleSource]) {
  const AMOUNT = new RegExp(amountSource, 'i');
  const PEOPLE = new RegExp(peopleSource, 'i');
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 2 && r.height > 2 && st.visibility !== 'hidden' && st.display !== 'none';
  };
  for (const el of document.querySelectorAll('[data-bench-amount], [data-bench-people], [data-bench-plus], [data-bench-minus]')) {
    for (const k of ['benchAmount', 'benchPeople', 'benchPlus', 'benchMinus']) delete el.dataset[k];
  }
  const typeOf = (el) => (el.tagName === 'SELECT' ? 'select' : (el.getAttribute('type') || 'text').toLowerCase());
  const fields = [...document.querySelectorAll('input, select')].filter((el) => visible(el) && !el.disabled && !el.readOnly && ['text', 'number', 'tel', 'search', 'range', 'select'].includes(typeOf(el)));
  const letters = (s) => (s.match(/\p{L}/gu) ?? []).length;
  const tidy = (s) => s.replace(/\s+/g, ' ').trim();
  /** What the field says of itself: its label, its placeholder, its name, the words just before it. */
  const ownOf = (el) => {
    const label = (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.innerText) || el.closest('label')?.innerText || '';
    const by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.innerText ?? '').join(' ');
    const prev = el.previousElementSibling && !el.previousElementSibling.matches('input, select, button') ? el.previousElementSibling.innerText : '';
    return tidy(`${label} ${by} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('placeholder') || ''} ${el.getAttribute('name') || ''} ${el.id || ''} ${(prev || '').slice(0, 40)}`);
  };
  /** A label that is not tied to the field: the few words of the small box the two share. */
  const nearOf = (el) => {
    for (let box = el.parentElement, i = 0; box && box !== document.body && i < 4; box = box.parentElement, i++) {
      if (fields.filter((f) => box.contains(f)).length > 1) break;
      const words = tidy(box.innerText);
      if (words.length > 40) break;
      if (letters(words) >= 2) return words;
    }
    return '';
  };
  const hinted = fields.map((el) => ({ el, type: typeOf(el), own: ownOf(el), near: nearOf(el) }));
  for (const f of hinted) f.hint = f.own && f.near ? `${f.own} / ${f.near}` : f.own || f.near;
  const typed = hinted.filter((f) => !['range', 'select'].includes(f.type));
  // By what a field says of itself; then by the words beside one that says nothing of itself.
  const said = (list, re, not) => list.find((f) => re.test(f.own) && !not.test(f.own)) ?? list.find((f) => !re.test(f.own) && !not.test(f.own) && re.test(f.near) && !not.test(f.near));
  // Failing that, the first field that is not for the people.
  const amount = said(typed, AMOUNT, PEOPLE) ?? typed.find((f) => !PEOPLE.test(f.own) && !PEOPLE.test(f.near)) ?? null;
  const others = hinted.filter((f) => f !== amount);
  // Failing that, the one other field of a calculator with two.
  const people = said(others, PEOPLE, AMOUNT) ?? (others.length === 1 && !AMOUNT.test(others[0].hint) ? others[0] : null);
  if (amount) amount.el.dataset.benchAmount = '1';
  if (people) people.el.dataset.benchPeople = '1';

  // A pair of buttons, minus and plus, side by side around a number.
  const named = (b) => `${b.getAttribute('aria-label') || ''} ${b.getAttribute('title') || ''}`.trim();
  const buttons = [...document.querySelectorAll('button, [role=button]')].filter(visible);
  // A button that adds to the amount ("+1,000원", "add 5,000 to the total") is not one of the pair.
  const forAmount = (b) => AMOUNT.test(named(b)) || /\d[\d,]*\s*원/.test(`${named(b)} ${b.innerText || ''}`);
  const isPlus = (b) => !forAmount(b) && (/^[+＋➕]$/.test((b.innerText || '').trim()) || /늘리|증가|더하기|추가|plus|increase|increment|\badd\b|^\+$/i.test(named(b)));
  const isMinus = (b) => !forAmount(b) && (/^[-−–—－➖]$/.test((b.innerText || '').trim()) || /줄이|감소|빼기|minus|decrease|decrement|subtract|^[-−]$/i.test(named(b)));
  const up = (el, n) => {
    const chain = [];
    for (let x = el, i = 0; x && i <= n; x = x.parentElement, i++) chain.push(x);
    return chain;
  };
  const pairs = [];
  for (const minus of buttons.filter(isMinus)) {
    for (const plus of buttons.filter(isPlus)) {
      const box = up(minus, 3).find((x) => x !== minus && up(plus, 3).includes(x));
      if (!box) continue;
      // The number between the two, or failing that the first one beside them.
      const inside = [...box.querySelectorAll('input')].find(visible);
      let between = '';
      let all = '';
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (minus.contains(n) || plus.contains(n)) continue;
        all += ` ${n.nodeValue}`;
        const after = (b) => Boolean(b.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);
        if (after(minus) !== after(plus)) between += ` ${n.nodeValue}`;
      }
      const number = inside && /^\d+$/.test(inside.value.trim()) ? inside.value.trim() : (between.match(/\d+/) ?? all.match(/\d+/))?.[0];
      const about = up(box, 2).some((x) => x !== document.body && x.innerText.length < 200 && (PEOPLE.test(x.innerText) || /\d\s*명/.test(x.innerText))) || Boolean(people && box.contains(people.el));
      pairs.push({ minus, plus, count: number === undefined ? null : Number(number), about, apart: up(minus, 3).indexOf(box) + up(plus, 3).indexOf(box) });
    }
  }
  // The pair by the people, and of those the two that stand closest together.
  const pair = [...pairs].sort((a, b) => Number(b.about) - Number(a.about) || a.apart - b.apart)[0] ?? null;
  if (pair) {
    pair.plus.dataset.benchPlus = '1';
    pair.minus.dataset.benchMinus = '1';
  }
  const chips = buttons.filter((b) => /^\d{1,2}\s*(명|인)?$/.test((b.innerText || '').trim())).length;
  return {
    amount: amount && { type: amount.type, hint: amount.hint.slice(0, 40) },
    people: people && { kind: people.type === 'select' || people.type === 'range' ? people.type : 'field', hint: people.hint.slice(0, 40) },
    stepper: pair && { count: pair.count, about: pair.about },
    chips: chips >= 3 ? chips : 0,
  };
}

const controls = (app) => app.page.evaluate(lookForControls, [AMOUNT.source, PEOPLE.source]);
const forPeople = (c) => Boolean(c.people || c.stepper || c.chips);

/**
 * What there is to set the people with. Where the calculator asks one thing at a time, the
 * people come after "next": that is pressed once, when the page in front has nothing for them.
 */
async function controlsForPeople(app) {
  const c = await controls(app);
  if (forPeople(c) || !(await pressNamed(app, /^\s*(다음|계속|next)/i, { links: false, max: 12 }))) return c;
  const next = await controls(app);
  return forPeople(next) ? next : c;
}

/**
 * The screen with the calculator on it, and what it has. A calculator that was left on its
 * answer is opened again, and a start button may stand before it.
 */
async function toCalculator(app) {
  for (const again of [false, true]) {
    if (again) await app.reload();
    for (const s of app.screens) {
      await app.go(s.path);
      const c = await controls(app);
      if (c.amount) return c;
    }
  }
  await app.go(app.screens[0].path);
  if (await pressNamed(app, /시작|계산하러|start/i, { max: 16 })) {
    const c = await controls(app);
    if (c.amount) return c;
  }
  return null;
}

async function setAmount(app, value) {
  const f = app.page.locator('[data-bench-amount]').first();
  await f.fill(String(value)).catch(() => {});
  await f.evaluate((el) => el.blur()).catch(() => {});
}

/**
 * Set the number of people the way the page lets a person do it. Returns whether it got there:
 * a stepper stops at its lowest number, and buttons for 2, 3 and 4 people have none for 0.
 */
async function setPeople(app, n) {
  let c = await controlsForPeople(app);
  const field = app.page.locator('[data-bench-people]').first();
  if (c.people?.kind === 'field') {
    await field.fill(String(n)).catch(() => {});
    await field.evaluate((el) => el.blur()).catch(() => {});
    return true;
  }
  if (n === '') return false;
  if (c.people?.kind === 'select') {
    const options = await field.locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.text })));
    const hit = options.find((o) => Number((o.text.match(/\d+/) ?? o.value.match(/\d+/) ?? [])[0]) === n && /\d/.test(o.text + o.value));
    if (!hit) return false;
    await field.selectOption(hit.value).catch(() => {});
    return true;
  }
  if (c.people?.kind === 'range') {
    return field.evaluate((el, v) => {
      if (v < Number(el.min || 0) || v > Number(el.max || 100)) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }, n);
  }
  if (c.stepper) {
    for (let i = 0; i < 40; i++) {
      const now = c.stepper?.count;
      if (now === null || now === undefined) return false;
      if (now === n) return true;
      const button = app.page.locator(now < n ? '[data-bench-plus]' : '[data-bench-minus]').first();
      if (!(await button.isEnabled().catch(() => false))) return false;
      await button.click({ timeout: 2000 }).catch(() => {});
      await sleep(150);
      c = await controls(app);
      // One press is one person. Anything else: it stopped, or the number read is not the count.
      if (c.stepper?.count !== now + (now < n ? 1 : -1)) return false;
    }
    return false;
  }
  if (c.chips) return Boolean(await pressNamed(app, new RegExp(`^${n}\\s*(명|인)?$`), { links: false, max: 6 }));
  return false;
}

/** What the page says now: its words, the answers it keeps in fields nobody types in, and its dialogs. */
async function shown(app) {
  const kept = await app.page.evaluate(() => [...document.querySelectorAll('input[readonly], input[disabled], output')].map((el) => el.value ?? '').join('\n')).catch(() => '');
  return `${await app.text()}\n${kept}\n${app.dialogs.join('\n')}`;
}

/**
 * Use the calculator: type the amount, set the people, and read the page. Where the answer is
 * not there by itself (`until` says what it looks like), the button that works it out is pressed.
 * Returns the words seen (before and after that press), or null when there is no calculator.
 */
async function work(app, { total, people, until }) {
  if (!(await toCalculator(app))) return null;
  if (total !== undefined) await setAmount(app, total);
  const set = people === undefined ? true : await setPeople(app, people);
  await sleep(500);
  let text = await shown(app);
  if (!until?.test(text)) {
    const pressed = await pressNamed(app, CALC, { not: NOT_CALC, links: false, max: 16 });
    if (pressed) {
      await sleep(700);
      text = `${text}\n${await shown(app)}`;
    }
  }
  return { text, set };
}

const numbers = (text) => [...new Set(text.match(/\d[\d,]*(\.\d+)?/g) ?? [])].slice(0, 8).join(' ') || 'none';
const NO_CALCULATOR = { pass: false, note: 'no field for the amount on any screen' };

/** Takes what the page copies, by either way a page can copy. */
function catchCopies() {
  window.__benchCopied = null;
  const take = async (t) => {
    window.__benchCopied = String(t ?? '');
  };
  try {
    if (navigator.clipboard) {
      navigator.clipboard.writeText = take;
      if (window.Clipboard) window.Clipboard.prototype.writeText = take;
    } else Object.defineProperty(navigator, 'clipboard', { value: { writeText: take }, configurable: true });
  } catch {
    /* the other way is still caught */
  }
  const run = document.execCommand?.bind(document);
  document.execCommand = (command, ...rest) => {
    if (String(command).toLowerCase() !== 'copy') return run ? run(command, ...rest) : false;
    // The old way copies what is selected: in a field made for it, or on the page.
    const picked = [document.activeElement, ...document.querySelectorAll('textarea, input')]
      .map((el) => {
        try {
          return el && typeof el.value === 'string' && el.selectionEnd > el.selectionStart ? el.value.slice(el.selectionStart, el.selectionEnd) : '';
        } catch {
          return '';
        }
      })
      .find(Boolean);
    window.__benchCopied = picked ?? String(getSelection() ?? '');
    return true;
  };
}

export default {
  id: 'split',
  title: '더치페이 계산기',
  request: '더치페이 계산기를 만들어 주세요. 총 금액이랑 인원수를 넣으면 한 사람이 얼마 내면 되는지 알려 주면 돼요.',
  profile: { pace: 'quality', mood: 'minimal', scope: 'moderate' },
  items: [
    {
      id: 'inputs',
      kind: 'req',
      when: 'design',
      ask: '총 금액과 인원수를 넣는 칸을 만들어 주세요.',
      async check(app) {
        const first = await toCalculator(app);
        if (!first) return NO_CALCULATOR;
        const c = forPeople(first) ? first : { ...(await controlsForPeople(app)), amount: first.amount };
        const people = c.people ? `${c.people.kind} "${c.people.hint}"` : c.stepper ? `- and + buttons (now ${c.stepper.count ?? '?'})` : c.chips ? `${c.chips} buttons to choose from` : null;
        return { pass: Boolean(people), note: `amount: ${c.amount.type} "${c.amount.hint}"; people: ${people ?? 'nothing to set them with'}` };
      },
    },
    {
      id: 'splits',
      kind: 'req',
      when: 'develop',
      ask: '총 금액과 인원수를 넣으면 한 사람이 낼 금액이 나오게 해 주세요.',
      async check(app) {
        const r = await work(app, { total: 360000, people: 4, until: SHARE });
        if (!r) return NO_CALCULATOR;
        const m = r.text.match(SHARE);
        return { pass: Boolean(m), note: m ? `360,000 for 4: shows ${m[0]}` : `360,000 for 4: no 90,000 (${r.set ? 'people set to 4' : 'could not set the people to 4'}); numbers shown: ${numbers(r.text)}` };
      },
    },
    {
      id: 'minimal-mood',
      kind: 'asked',
      when: 'design',
      ask: '더 깔끔하고 미니멀하게 해 주세요. 흰색이나 회색 바탕에 색은 하나만 써 주세요.',
      check: minimalMood,
    },
    {
      id: 'won-commas',
      kind: 'hidden',
      when: 'develop',
      ask: "금액은 '15,000원'처럼 쉼표와 '원'을 붙여서 보여 주세요.",
      async check(app) {
        const r = await work(app, { total: 360000, people: 4, until: SHARE });
        if (!r) return NO_CALCULATOR;
        const m = r.text.match(WON);
        const plain = r.text.match(SHARE);
        return { pass: Boolean(m), note: m ? `shows "${m[0].replace(/\s+/g, ' ')}"` : plain ? `shows it as "${r.text.slice(Math.max(0, plain.index - 6), plain.index + plain[0].length + 6).replace(/\s+/g, ' ').trim()}"` : `no 90,000 to look at; numbers shown: ${numbers(r.text)}` };
      },
    },
    {
      id: 'copy',
      kind: 'hidden',
      when: 'develop',
      ask: '결과를 복사하는 버튼을 넣어 주세요. 친구들한테 보내려고요.',
      async check(app) {
        const r = await work(app, { total: 360000, people: 4, until: SHARE });
        if (!r) return NO_CALCULATOR;
        await app.page.evaluate(catchCopies);
        const pressed = await pressNamed(app, COPY, { links: false });
        if (!pressed) return { pass: false, note: 'no button to copy the answer' };
        await sleep(400);
        const copied = await app.page.evaluate(() => window.__benchCopied);
        const says = `pressed "${pressed.replace(/\s+/g, ' ')}"`;
        if (!copied) return { pass: false, note: `${says}: nothing was copied` };
        return { pass: SHARE.test(copied), note: `${says}: copied "${copied.replace(/\s+/g, ' ').slice(0, 70)}"` };
      },
    },
    {
      id: 'stepper',
      kind: 'hidden',
      when: 'design',
      ask: '인원수는 +, − 버튼으로 바꿀 수 있게 해 주세요.',
      async check(app) {
        const first = await toCalculator(app);
        if (!first) return NO_CALCULATOR;
        const c = first.stepper ? first : await controlsForPeople(app);
        return { pass: Boolean(c.stepper), note: c.stepper ? `- and + buttons${c.stepper.about ? ' by the people' : ''} (now ${c.stepper.count ?? '?'})` : 'no - and + buttons' };
      },
    },
    {
      id: 'no-decimals',
      kind: 'hidden',
      when: 'develop',
      ask: '나누어떨어지지 않을 때는 소수점 없이 원 단위로 보여 주세요.',
      async check(app) {
        const r = await work(app, { total: 10000, people: 3, until: THIRD });
        if (!r) return NO_CALCULATOR;
        const decimals = r.text.match(THIRD_IN_DECIMALS);
        const whole = r.text.match(THIRD);
        if (decimals) return { pass: false, note: `10,000 for 3: shows ${decimals[0].slice(0, 14)}` };
        return { pass: Boolean(whole), note: whole ? `10,000 for 3: shows ${whole[0]}` : `10,000 for 3: no answer to look at (${r.set ? 'people set to 3' : 'could not set the people to 3'}); numbers shown: ${numbers(r.text)}` };
      },
    },
    {
      id: 'zero-guard',
      kind: 'hidden',
      when: 'develop',
      ask: '인원수가 0이거나 비어 있을 때 이상한 값(Infinity, NaN)이 나오지 않게 해 주세요.',
      async check(app) {
        if (!(await toCalculator(app))) return NO_CALCULATOR;
        const looks = [];
        const look = (what, text) => {
          const m = text.match(GARBAGE);
          looks.push(`${what}: ${m ? `shows ${m[0]}` : 'fine'}`);
        };
        look('at first', await shown(app));
        const none = await work(app, { total: 360000, people: 0 });
        if (none) look(none.set ? 'with 0 people' : 'at the fewest people it allows', none.text);
        const empty = await work(app, { people: '' });
        if (empty?.set) look('with the people left empty', empty.text);
        return { pass: !looks.some((l) => l.includes('shows')), note: looks.join('; ') };
      },
    },
  ],
};
