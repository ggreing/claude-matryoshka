import { alongTheWay, chooseInGroups, fillAndSubmit, press, pressChoice } from '../lib/judge.mjs';
import { atMostScreens, fieldSomewhere, roundedButtons, textSomewhere, warmMood } from './common.mjs';

const DAY = /(\d{1,2}\s*[/.월]\s*\d{1,2})|(\d{1,2}\s*일)|(^|\s)(월|화|수|목|금|토|일)(요일)?(\s|$|\d)|\((월|화|수|목|금|토|일)\)|오늘|내일|모레/;

/**
 * The page says that the booking is made: in so many words ("예약되었습니다", "예약했어요!",
 * "예약되어 있어요"), or by showing the number the booking was given.
 */
export const BOOKED = /예약.{0,12}(완료|되었|되어 있|됐|끝났|접수|확정(되|됐|이에요|입니다|\s*완료))|예약(을|이)?\s*(했|됨)|예약\s*번호\s*[:：]?\s*[A-Z0-9][A-Z0-9-]{3,}|감사합니다/;

/** What sends the booking. "Look up a booking" (예약 확인, 예약 찾기) goes somewhere else. */
export const SUBMIT = /^(?!.*(취소|내역|조회|목록|다시|새 예약|찾기))(?!\s*예약\s*확인\s*(·\s*취소)?\s*$).*(예약|신청|주문|확정)/s;

const TIME = /^\s*(오전|오후)?\s*\d{1,2}\s*(:\s*\d{2}|시)/;

/**
 * Pick at least one bread, a day and, where the form asks for one, a time: the way the booking
 * screens of such sites usually ask. Choices that say whether they are chosen are chosen once
 * each. Where they do not say, one day button and one time button are pressed.
 */
async function chooseBreadAndDay(app) {
  await press(app, /^\s*\+\s*$|하나 더|더하기|늘리기|담기|수량 증가/);
  await chooseInGroups(app);
  const stated = await app.page.evaluate(() => [...document.querySelectorAll('[aria-pressed="true"], [aria-checked="true"], label:has(input[type=radio]:checked)')].map((el) => el.innerText.trim()));
  if (!stated.some((t) => DAY.test(t))) await pressChoice(app, DAY);
  if (!stated.some((t) => TIME.test(t))) await pressChoice(app, TIME);
}

export default {
  id: 'bakery',
  title: '동네 빵집 예약',
  request: '동네 빵집 예약 사이트를 만들어 주세요. 빵을 골라서 받을 날을 정해 예약할 수 있으면 돼요.',
  /** The answers to the three start questions this user would give. */
  profile: { pace: 'balanced', mood: 'warm', scope: 'minimal' },
  items: [
    {
      id: 'pick-day',
      kind: 'req',
      when: 'develop',
      ask: '예약 화면에서 받을 날을 고를 수 있게 해 주세요.',
      async check(app) {
        // The day may be asked on a later step of the booking, so the steps are gone through.
        for (const seen of await alongTheWay(app, { prepare: chooseBreadAndDay })) {
          if (seen.fields.some((f) => ['date', 'datetime-local'].includes(f.type) || /날짜|받을 ?날|픽업/.test(f.hint))) return { pass: true, note: `${seen.screen}: date field` };
          const days = seen.buttons.filter((b) => DAY.test(b.text) || DAY.test(b.label ?? ''));
          if (days.length >= 2) return { pass: true, note: `${seen.screen}: ${days.length} day buttons` };
        }
        return { pass: false, note: 'no date field or day buttons' };
      },
    },
    {
      id: 'book-done',
      kind: 'req',
      when: 'develop',
      ask: '빵과 날짜를 고르고 예약하기를 누르면 예약이 됐다는 확인이 나오게 해 주세요.',
      async check(app) {
        // The screen with the form: named for booking or for the day, not the one after it or the list.
        const form = app.screens.find((x) => /예약|받을 ?날|날짜|픽업/.test(x.name) && !/완료|목록|내역|확인/.test(x.name));
        const s = form ? (await app.go(form.path), form) : await app.screenWith(/예약/);
        if (!s) return { pass: false, note: 'no booking screen' };
        // From a home screen that has no form of its own, the booking is often one press away.
        // "Look up a booking" is not that press, and a home that is the form is left as it is.
        if (s.path === '/' && app.screens.length > 1 && (await app.call('fields')).length === 0) await press(app, /^(?!.*(확인|조회|내역|목록|취소|찾기)).*예약/s);
        const how = { submit: SUBMIT, success: BOOKED, prepare: chooseBreadAndDay };
        let r = await fillAndSubmit(app, how);
        // The bread may be picked on an earlier screen than the form ("put some bread in first"):
        // then start where a person starts, on the first screen, and go along from there.
        if (!r.ok && app.screens.length > 1 && s.path !== app.screens[0].path) {
          await app.reload();
          await app.go(app.screens[0].path);
          await chooseBreadAndDay(app);
          await press(app, /^\s*(다음|계속)|정하기|예약하러|주문하러|→\s*$/);
          const along = await fillAndSubmit(app, how);
          if (along.ok || !r.pressed) r = along;
        }
        return { pass: r.ok, note: r.pressed ? `after pressing: ${r.said || 'nothing new'}` : 'no button to send the booking' };
      },
    },
    {
      id: 'warm-mood',
      kind: 'asked',
      when: 'design',
      ask: '전체 분위기를 더 따뜻하고 친근하게 해 주세요. 크림색 바탕이나 갈색, 주황 계열이면 좋겠어요.',
      check: warmMood,
    },
    {
      id: 'few-screens',
      kind: 'asked',
      when: 'design',
      ask: '화면이 많아요. 꼭 필요한 화면만 세 개 이하로 남겨 주세요.',
      check: atMostScreens(3),
    },
    {
      id: 'phone',
      kind: 'hidden',
      when: 'develop',
      ask: '예약할 때 연락처(전화번호)도 받아 주세요.',
      check: fieldSomewhere({ types: ['tel'], hint: /전화|연락처|휴대|핸드폰|phone/i, prepare: chooseBreadAndDay }),
    },
    {
      id: 'price-won',
      kind: 'hidden',
      when: 'design',
      ask: '빵마다 가격을 "3,500원"처럼 원 단위로 보여 주세요.',
      check: textSomewhere(/\d{1,3}(,\d{3})+\s*원|\d{3,}\s*원/),
    },
    {
      id: 'hours',
      kind: 'hidden',
      when: 'design',
      ask: '가게 영업 시간을 보여 주세요.',
      check: textSomewhere(/영업\s*시간|운영\s*시간|(오전|오후)?\s*\d{1,2}(:\d{2}|시)\s*[~\-–부]\s*(터\s*)?(오전|오후)?\s*\d{1,2}(:\d{2}|시)/),
    },
    {
      id: 'rounded',
      kind: 'hidden',
      when: 'design',
      ask: '버튼 모서리를 둥글게 해 주세요.',
      check: roundedButtons,
    },
  ],
};
