// The workspace in four languages. The Korean text is the key: the screen was written in Korean
// first, so app.js still reads as before, and a string with no entry here shows in Korean.
// Placeholders are {name}; T('메모 {n}', { n: 3 }) is "Memo 3" in English. A key may carry a note
// after "|" when one Korean word needs another word elsewhere: '에이전트|열' is "에이전트" in Korean
// and a word short enough for a narrow column in the others.
import { known } from './said.js';
import { STRINGS } from './strings.js';

export const LANGS = ['en', 'ko', 'ja', 'zh'];
export const LANG_NAMES = { en: 'English', ko: '한국어', ja: '日本語', zh: '中文' };
const KEY = 'matryoshka.lang';

/**
 * The language to show: ?lang= in the address, then the one picked before, then the browser's
 * languages in order, then English.
 */
export function pickLang(param, stored, languages) {
  const match = (code) => {
    const c = String(code ?? '').toLowerCase();
    return LANGS.find((l) => c === l || c.startsWith(`${l}-`)) ?? null;
  };
  return match(param) ?? match(stored) ?? (languages ?? []).map(match).find(Boolean) ?? 'en';
}

function stored() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export const lang = pickLang(new URLSearchParams(location.search).get('lang'), stored(), navigator.languages?.length ? navigator.languages : [navigator.language]);
document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;

/** Picks another language and shows the page again in it. */
export function setLang(next) {
  if (!LANGS.includes(next) || next === lang) return;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Private windows may refuse storage; the address still carries the choice.
  }
  const url = new URL(location.href);
  url.searchParams.set('lang', next);
  location.replace(url);
}

export function T(key, vars) {
  const row = lang === 'ko' ? null : STRINGS[key];
  const text = row?.[lang] ?? key.split('|')[0];
  return vars ? text.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? String(vars[name]) : all)) : text;
}

/**
 * A sentence the server wrote, in the language of the page when it is one the page knows
 * (said.js). Anything else, such as an error in a compiler's words, comes back as it is.
 */
export function said(text) {
  const row = known(text);
  return row ? T(row.key, row.vars) : text;
}

/** Whether a text is one of the server's own sentences, which reads as prose, and not the words of a compiler. */
export const isSaid = (text) => known(text) !== null;

/**
 * Translates the fixed markup: elements marked data-t get their text, title, aria-label and
 * placeholder looked up by the Korean they were written with.
 */
export function translatePage(root = document) {
  if (lang === 'ko') return;
  for (const el of root.querySelectorAll('[data-t]')) {
    for (const attr of ['title', 'aria-label', 'placeholder', 'data-cap']) {
      const v = el.getAttribute(attr);
      if (v) el.setAttribute(attr, T(v));
    }
    // Only the element's own text nodes: icons and children marked on their own stay as they are.
    // data-t="key" names the key when the Korean word alone would be read another way.
    const named = el.getAttribute('data-t');
    for (const node of el.childNodes) {
      const text = node.nodeType === 3 ? node.textContent.trim() : '';
      if (text) node.textContent = node.textContent.replace(text, T(named || text));
    }
  }
}
