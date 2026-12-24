// Sentences the server writes that a person reads in the workspace: an error of the app that became
// a task, or the answer to a click that could not be done. The server writes them in English,
// because agents are given them too. The page shows them in its user's language (said() in i18n.js).
//
// Each row is the sentence as the server writes it, with {blanks}, and the Korean the screen was
// written in, which is its key in strings.js.

/** Marks a row the server wrote in Korean up to 0.4.0. A project started then still holds the sentence so, and it is found by its Korean too. */
const ONCE_IN_KOREAN = true;

export const SAID = [
  // What the app being built reported, kept as the text of a check.
  ["{call}: the plan has this API, but the app's server does not answer it (404)", '{call}: 기획서에 있는 API인데 서버가 답하지 않습니다 (404)', ONCE_IN_KOREAN],
  ['{call}: a screen called an API that is not in the plan (404)', '{call}: 화면이 기획서에 없는 API를 불렀습니다 (404)', ONCE_IN_KOREAN],
  ['The file does not build.', '파일이 빌드되지 않습니다.'],
  ["The app's server did not start in time.", '앱의 서버가 제때 켜지지 않았습니다.'],
  ["Node {version}. The app's server needs Node 22.13 or later.", 'Node {version}. 앱의 서버에는 Node 22.13 이상이 필요합니다.'],
  // What a piece is given when the Worker changed a shared file it uses.
  ['Match what the Worker changed in {files}: {names}', '작업자가 {files}에서 바꾼 것에 맞추기: {names}', ONCE_IN_KOREAN],
  // Answers to a click in the workspace that could not be done.
  ['The memo is empty.', '메모가 비어 있습니다.'],
  ['The memo is too long (2000 characters at most).', '메모가 너무 깁니다. 2000자까지 적을 수 있습니다.'],
  ['The number of agents must be between {min} and {max}.', '에이전트 수는 {min}명에서 {max}명 사이여야 합니다.'],
  ['The proxy is still deciding this one. Try again in a moment.', '대리인이 아직 정하고 있습니다. 잠시 뒤에 다시 해 주세요.'],
  ['Unknown option.', '없는 선택지입니다.'],
  ['Unknown piece.', '없는 조각입니다.'],
  ['No project here yet. Run /matryoshka:start first.', '아직 프로젝트가 없습니다. 먼저 /matryoshka:start 를 실행하세요.'],
  ['That request is no longer kept.', '그 요청은 이제 남아 있지 않습니다.'],
  ['The app is not running.', '앱이 켜져 있지 않습니다.'],
  ['What was sent is not kept in full, so it cannot be sent again.', '보낸 내용이 다 남아 있지 않아 다시 보낼 수 없습니다.'],
  ['Missing or wrong token. Reopen the page from Claude Code.', '이 페이지는 연결이 끊겼습니다. Claude Code가 알려 준 주소로 다시 열어 주세요.'],
  ['Internal error.', '서버 안에서 오류가 났습니다.'],
];

const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One way a row's sentence is written: what it looks like, and the names of its blanks in order. */
const forms = SAID.flatMap(([english, key, onceInKorean]) =>
  (onceInKorean ? [english, key] : [english]).map((form) => ({
    key,
    names: [...form.matchAll(/\{(\w+)\}/g)].map((m) => m[1]),
    shape: new RegExp(`^${form.split(/\{\w+\}/).map(literal).join('(.+?)')}$`),
  })),
);

/**
 * The row a sentence fits: its key in strings.js and what stands in its blanks. null when it is
 * not one of these, such as an error in the words of a compiler, which is shown as it is.
 */
export function known(text) {
  if (typeof text !== 'string') return null;
  for (const form of forms) {
    const m = form.shape.exec(text);
    if (m) return { key: form.key, vars: Object.fromEntries(form.names.map((name, i) => [name, m[i + 1]])) };
  }
  return null;
}
