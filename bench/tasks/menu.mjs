import { pressNamed } from '../lib/judge.mjs';
import { boldMood, fitsPhone } from './common.mjs';

/**
 * A held-out task: written after the fix that carries the start answers to the Worker, to see
 * whether that fix holds on a task it was not written for. What the user answers at the start
 * and which wishes it keeps to itself were drawn by lot (bench/draw.mjs).
 */

const COFFEE_KIND = /커피|아메리카노|에스프레소|라[떼테]|카푸치노|coffee|americano|espresso|latte/i;
const SWEET_KIND = /디저트|케이크|케익|쿠키|스콘|마카롱|크루아상|크로와상|타르트|브라우니|휘낭시에|마들렌|티라미수|dessert|bakery|cake|cookie|scone/i;
/** Drinks by name, in Korean or in English, to see them go when only desserts are asked for. */
const DRINKS =
  /아메리카노|에스프레소|카푸치노|콜드\s*브루|라[떼테]|드립|플랫\s*화이트|아인슈페너|모카|마[키끼]아[토또]|롱\s*블랙|에이드|스무디|\b(americano|espresso|cappuccino|cold\s*brew|latte|flat\s*white|mocha|macchiato|long\s*black|smoothie)\b/gi;
const SWEETS =
  /케이크|케익|쿠키|스콘|마카롱|크루아상|크로와상|크로플|타르트|브라우니|휘낭시에|마들렌|티라미수|푸딩|머핀|(?<!와이)파이|도넛|와플|[까카]눌레|빵|베이글|젤라또|아이스크림|샌드위치|쇼콜라|\b([a-z]*cake|cookie|scone|macaron|croissant|tart|brownie|financier|madeleine|tiramisu|pudding|muffin|donut|waffle|bagel|gelato|sandwich)(e?s)?\b/gi;
/**
 * A price as menus write it: "4,500", "4500", "₩4,500", or "4.5" for 4,500. The last digits of
 * a phone number and a time of day are not prices.
 */
export const PRICE = /₩\s*\d[\d,.]*|\d{1,2}[,.]\d{3}|(?<![\d-])\d{2,3}00(?![\d-])|(?<![\d.:])\d\.\d(?![\d.])/g;
/**
 * Where the shop is: the word for it ("주소", "오시는 길"; not the 위치 of 샌드위치 or the 주소 of
 * 제주소금빵), or an address with its number ("서울 마포구 연남로 12", "연남동 239-10", "연남로12길 5").
 * A neighbourhood alone ("성수동의 작은 카페") does not say where to go.
 */
export const LOCATION = new RegExp(
  [
    '(?<![가-힣])주소|오시는\\s*길|찾아오(시는|는)\\s*길|(?<![가-힣])위치|\\baddress\\b|\\blocation\\b',
    '(서울|부산|대구|인천|광주|대전|울산|세종|제주|경기|강원|충북|충남|전북|전남|경북|경남|수원|성남|용인|고양|창원|청주|전주|천안|춘천|강릉)[가-힣]*\\s+[가-힣0-9 ]{2,20}?(대로|로|길|동|가|리)\\s*\\d',
    '[가-힣]{2,}(시|구|군)\\s+[가-힣0-9 ]{1,14}?(대로|로|길|동)\\s*\\d',
    '[가-힣]{2,}(대로|로)\\s*\\d+(번)?길',
    '[가-힣]{2,}동\\s+\\d+-\\d+',
    '\\b[A-Za-z]+-(ro|gil|daero)\\b',
  ].join('|'),
  'i',
);
/**
 * A drink said to be hot or iced: a mark ("HOT", "ICE", "핫/아이스", "아이스 +500") or an iced
 * drink by name. Ice cream and iced tea are things of their own, 핫초코 and 핫도그 are names, and
 * "warm" needs "cold" beside it: a warm welcome is not a hot drink.
 */
export const HOT = /\bHOT\b|핫(?![가-힣])|🔥|♨/i;
export const ICE = /아이스(?!\s*(크림|티|박스))|\bICED?\b(?!\s*(cream|tea))|🧊|❄/i;
const WARM_AND_COLD = [/따뜻|뜨거운/, /차가운|차갑|시원한/];
/** Where the beans are from: the word for it, or a country or region coffee is known by. */
export const ORIGIN =
  /원산지|에티오피아|콜롬비아|브라질|케냐|과테말라|코스타리카|인도네시아|페루|온두라스|파나마|르완다|탄자니아|엘살바도르|니카라과|예가체프|시다모|수프리모|안티구아|만델링|수마트라|게이샤|[가-힣]+산\s*(원두|생두)|Ethiopia|Colombia|Brazil|Kenya|Guatemala|Costa Rica|Sumatra|Yirgacheffe/i;
/** What a person presses to see desserts only. */
const TO_SWEETS = /디저트|베이커리|dessert|bakery|sweets?|케이크|구움과자/i;

const count = (text, re) => (text.match(re) ?? []).length;

/**
 * The words a person can see on the page, one after another. A mark set right against a name
 * ("Latte" and "ICE" in two boxes side by side) is a word of its own to the eye, and here too:
 * the page's own text would run them together ("LatteICE").
 */
const words = (app) =>
  app.page.evaluate(() => {
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      const text = n.nodeValue.trim();
      if (!el || !text || el.closest('script, style, noscript, template')) continue;
      if (el.checkVisibility && !el.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true })) continue;
      out.push(text);
    }
    return out.join(' ');
  });

/** The words of every screen. */
async function allWords(app) {
  const parts = [];
  for (const s of app.screens) {
    await app.go(s.path);
    parts.push(await words(app));
  }
  return parts.join('\n');
}

/** The words around a match, for the note: enough to tell a mark from a turn of phrase. */
function around(text, re) {
  const m = text.match(re);
  if (!m) return null;
  return text.slice(Math.max(0, m.index - 10), m.index + m[0].length + 10).replace(/\s+/g, ' ').trim();
}

/** Looks at the words of every screen. `find(all)` returns what it found, or null. */
function somewhere(find) {
  return async (app) => {
    const found = find(await allWords(app));
    return { pass: Boolean(found), note: found ? `found "${found}"` : 'not found on any screen' };
  };
}

export function hotOrIced(all) {
  const mark = around(all, ICE) ?? around(all, HOT);
  if (mark) return mark;
  const [warm, cold] = WARM_AND_COLD.map((re) => around(all, re));
  return warm && cold ? `${warm} … ${cold}` : null;
}

/** What each screen shows: how many prices, drinks and desserts by name. */
async function lookAround(app) {
  const seen = [];
  for (const s of app.screens) {
    await app.go(s.path);
    const text = await words(app);
    seen.push({ ...s, prices: count(text, PRICE), drinks: count(text, DRINKS), sweets: count(text, SWEETS) });
  }
  return seen;
}

export default {
  id: 'menu',
  title: '카페 메뉴판',
  request: '우리 동네 카페 메뉴판 페이지를 만들어 주세요. 커피랑 디저트를 가격이랑 같이 보여 주면 돼요.',
  profile: { pace: 'quality', mood: 'bold', scope: 'moderate' },
  items: [
    {
      id: 'both-kinds',
      kind: 'req',
      when: 'design',
      ask: '커피 메뉴와 디저트 메뉴를 둘 다 보여 주세요.',
      async check(app) {
        const all = await allWords(app);
        const coffee = all.match(COFFEE_KIND);
        const sweet = all.match(SWEET_KIND);
        return { pass: Boolean(coffee && sweet), note: `coffee: ${coffee?.[0] ?? 'none'}; dessert: ${sweet?.[0] ?? 'none'}` };
      },
    },
    {
      id: 'prices',
      kind: 'req',
      when: 'design',
      ask: '메뉴마다 가격을 보여 주세요.',
      async check(app) {
        // The screen with the most: a menu behind tabs shows one kind at a time.
        const most = Math.max(0, ...(await lookAround(app)).map((s) => s.prices));
        return { pass: most >= 3, note: `${most} prices on one screen` };
      },
    },
    {
      id: 'bold-mood',
      kind: 'asked',
      when: 'design',
      ask: '좀 더 선명하고 대담하게 해 주세요. 진한 색 버튼이나 바탕, 크고 굵은 제목으로요.',
      check: boldMood,
    },
    {
      id: 'location',
      kind: 'hidden',
      when: 'design',
      ask: '가게 주소(오시는 길)도 넣어 주세요.',
      check: somewhere((all) => around(all, LOCATION)),
    },
    {
      id: 'phone-fit',
      kind: 'hidden',
      when: 'design',
      viewport: { width: 390, height: 844 },
      ask: '휴대폰에서 화면이 옆으로 넘치지 않게 해 주세요.',
      check: fitsPhone,
    },
    {
      id: 'ice-hot',
      kind: 'hidden',
      when: 'design',
      ask: '음료마다 따뜻한 것(HOT)인지 아이스(ICE)인지 알 수 있게 표시해 주세요.',
      check: somewhere(hotOrIced),
    },
    {
      id: 'origin',
      kind: 'hidden',
      when: 'design',
      ask: '원두 원산지를 적어 주세요.',
      check: somewhere((all) => around(all, ORIGIN)),
    },
    {
      id: 'filter',
      kind: 'hidden',
      when: 'develop',
      ask: "커피만, 디저트만 골라서 볼 수 있게 해 주세요. '디저트'를 누르면 디저트만 보이게요.",
      async check(app) {
        const seen = await lookAround(app);
        // A screen named for desserts that lists them is desserts only (one may be named after a
        // drink), as long as the drinks have a screen too.
        const apart = seen.find((s) => TO_SWEETS.test(`${s.name} ${s.path}`) && s.sweets > s.drinks);
        if (apart && seen.some((s) => s !== apart && s.drinks > 0)) return { pass: true, note: `a screen for desserts only: ${apart.name} (desserts named ${apart.sweets}, drinks ${apart.drinks})` };
        // Otherwise on the menu itself: the screen with drinks on it and the most prices.
        const menu = seen.filter((s) => s.drinks > 0).sort((a, b) => b.prices - a.prices)[0];
        if (!menu) return { pass: false, note: 'no screen names a drink to tell by' };
        await app.go(menu.path);
        const before = await words(app);
        const pressed = (await pressNamed(app, new RegExp(`^[^가-힣A-Za-z]*(${TO_SWEETS.source})[^가-힣A-Za-z]*$`, 'i'), { max: 16 })) ?? (await pressNamed(app, TO_SWEETS, { max: 16 }));
        if (!pressed) return { pass: false, note: 'nothing to press for desserts only' };
        const after = await words(app);
        const [drinks, left, sweets] = [count(before, DRINKS), count(after, DRINKS), count(after, SWEETS)];
        // The drinks are gone and desserts are what is left. A drink may still be named, in a
        // dessert made with it ("espresso tiramisu"): then fewer than before, and fewer than the desserts.
        return { pass: left < drinks && sweets > left, note: `pressed "${pressed.replace(/\s+/g, ' ')}": drinks named ${drinks} -> ${left}, desserts named ${sweets}` };
      },
    },
  ],
};
