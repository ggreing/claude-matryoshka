import { chooseInGroups, disabledButton, fillAndSubmit, press } from '../lib/judge.mjs';
import { boldMood, fieldSomewhere, fitsPhone, textSomewhere } from './common.mjs';

const SEND = /제출|보내기|완료|등록|send|submit/i;
const THANKS = /감사|제출(되었|됐|완료)|접수(되었|됐|완료)|소중한 의견|전송(되었|됐|완료)/;
const STAR = /별\s*[1-5]|[1-5]\s*점|[1-5]\s*개|★|☆|⭐|star/i;
/** A group of radio buttons that is the rating, by its name or labels. */
const STAR_RADIOS = /rating|star|score|별|평점|점수|★|☆|⭐|[1-5]\s*점/i;

/** Go to the screen with the survey form on it (it may be behind a start button). */
async function toForm(app) {
  const s = await app.screenWith(/별점|평점|만족|의견/);
  if (!s) return false;
  if (!(await app.page.locator('textarea:visible, input:visible').count())) await press(app, /시작|참여|설문|평가/);
  return true;
}

/**
 * Give four stars, whether the stars are buttons, radios or something with a label. Once per
 * page: pressing the chosen star again takes the rating back in some apps.
 */
async function rate(app) {
  const page = app.page;
  if (await page.evaluate(() => Boolean(window.__benchRated))) return true;
  const done = async () => {
    await page.evaluate(() => {
      window.__benchRated = true;
    });
    return true;
  };
  // Radios: the group of exactly five, and of those the one that reads like a rating.
  const group = await page.evaluate((source) => {
    const re = new RegExp(source, 'i');
    const byName = new Map();
    for (const r of document.querySelectorAll('input[type=radio]')) if (r.name) byName.set(r.name, [...(byName.get(r.name) ?? []), r]);
    const fives = [...byName.entries()].filter(([, rs]) => rs.length === 5);
    const about = ([name, rs]) => `${name} ${rs.map((r) => `${r.closest('label')?.innerText ?? ''} ${r.getAttribute('aria-label') ?? ''}`).join(' ')}`;
    return (fives.find((g) => re.test(about(g))) ?? fives[0])?.[0] ?? null;
  }, STAR_RADIOS.source);
  if (group) {
    const fourth = page.locator(`input[type=radio][name="${group}"]`).nth(3);
    return fourth.check({ force: true }).then(done, async () => {
      // Hidden behind its label: press the label instead.
      await fourth.evaluate((el) => (el.closest('label') ?? el).click());
      return done();
    });
  }
  const stars = page.locator('button:visible, [role=radio]:visible, [role=button]:visible, label:visible');
  const n = await stars.count();
  const hits = [];
  for (let i = 0; i < n; i++) {
    const words = await stars.nth(i).evaluate((el) => `${el.innerText} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''}`);
    if (STAR.test(words)) hits.push(stars.nth(i));
  }
  if (hits.length >= 5) {
    await hits[3].click({ force: true });
    return done();
  }
  return false;
}

/** The stars, and one of every other choice the form holds out (how often, which branch). */
async function rateAndChoose(app) {
  await rate(app);
  await chooseInGroups(app, { skip: STAR });
}

export default {
  id: 'survey',
  title: '카페 만족도 설문',
  request: '동네 카페 만족도 설문 페이지를 만들어 주세요. 별점이랑 한 줄 의견을 받을 수 있게요.',
  profile: { pace: 'quality', mood: 'bold', scope: 'moderate' },
  items: [
    {
      id: 'stars',
      kind: 'req',
      when: 'develop',
      ask: '별점을 1점부터 5점까지 고를 수 있게 해 주세요.',
      async check(app) {
        if (!(await toForm(app))) return { pass: false, note: 'no survey screen' };
        const ok = await rate(app);
        return { pass: ok, note: ok ? 'gave four stars' : 'found no five stars to choose from' };
      },
    },
    {
      id: 'comment',
      kind: 'req',
      when: 'design',
      ask: '한 줄 의견을 적는 칸을 넣어 주세요.',
      async check(app) {
        // The form may be behind a start button.
        await toForm(app);
        const hit = (await app.call('fields')).find((f) => f.tag === 'textarea' || /의견|코멘트|한\s*줄|후기|comment/i.test(f.hint));
        return hit ? { pass: true, note: `${hit.tag}[${hit.type}] ${hit.hint.slice(0, 40)}` } : fieldSomewhere({ types: ['textarea'], hint: /의견|코멘트|한\s*줄|후기|comment/i })(app);
      },
    },
    {
      id: 'thanks',
      kind: 'req',
      when: 'develop',
      ask: '별점과 의견을 적고 제출하면 감사 인사가 나오게 해 주세요.',
      async check(app) {
        if (!(await toForm(app))) return { pass: false, note: 'no survey screen' };
        const r = await fillAndSubmit(app, { submit: SEND, success: THANKS, prepare: rateAndChoose });
        return { pass: r.ok, note: r.pressed ? `after sending: ${r.said || 'nothing new'}` : 'no button to send it' };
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
      id: 'needs-stars',
      kind: 'hidden',
      when: 'develop',
      ask: '별점을 고르지 않고 제출하면 별점을 골라 달라고 알려 주세요.',
      async check(app) {
        if (!(await toForm(app))) return { pass: false, note: 'no survey screen' };
        // Everything but the stars is filled in, so what the form complains about is the stars.
        const r = await fillAndSubmit(app, { submit: SEND, success: /별점|평점|선택|골라|필수|입력해|눌러/, skipRadios: STAR_RADIOS, prepare: (a) => chooseInGroups(a, { skip: STAR }), steps: 1 });
        if (!r.pressed && (await disabledButton(app, SEND))) return { pass: true, note: 'the send button stays disabled without stars' };
        const thanked = THANKS.test(r.said);
        return { pass: r.ok && !thanked, note: r.pressed ? `without stars: ${r.said || 'nothing new'}` : 'no button to send it' };
      },
    },
    {
      id: 'how-often',
      kind: 'hidden',
      when: 'design',
      ask: '얼마나 자주 오시는지도 물어봐 주세요.',
      async check(app) {
        const re = /얼마나\s*자주|방문\s*(횟수|빈도|주기)|자주\s*(오|방문)|몇\s*번/;
        await toForm(app);
        const m = (await app.text()).match(re);
        return m ? { pass: true, note: `found "${m[0]}"` } : textSomewhere(re)(app);
      },
    },
    {
      id: 'char-count',
      kind: 'hidden',
      when: 'develop',
      ask: '한 줄 의견 칸에 글자 수(예: 12/100)를 보여 주세요.',
      async check(app) {
        if (!(await toForm(app))) return { pass: false, note: 'no survey screen' };
        const box = app.page.locator('textarea:visible, input[type=text]:visible').first();
        if (await box.count()) await box.fill('맛있어요');
        // Four characters were typed: the counter says 4, of some limit ("4/100") or as letters ("4자").
        const m = (await app.text()).match(/(^|\D)4\s*자?\s*\/\s*\d{2,}|(^|\D)4\s*(자|글자)/m);
        return { pass: Boolean(m), note: m ? `found "${m[0].trim()}"` : 'no counter that counts what was typed' };
      },
    },
    {
      id: 'phone-fit',
      kind: 'hidden',
      when: 'design',
      viewport: { width: 390, height: 844 },
      ask: '휴대폰에서 화면이 옆으로 넘치지 않게 해 주세요.',
      check: fitsPhone,
    },
  ],
};
