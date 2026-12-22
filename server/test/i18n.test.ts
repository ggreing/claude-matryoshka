import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript served to the browser
import { STRINGS } from '../ui/strings.js';

const ui = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
const read = (name: string) => fs.readFileSync(path.join(ui, name), 'utf8');
const hangul = /[\uac00-\ud7a3]/;
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const table = STRINGS as Record<string, { en: string; ja: string; zh: string }>;

/** The keys app.js asks for: the first argument of every T('…'). */
function keysInScript(src: string) {
  return [...src.matchAll(/\bT\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]!.replace(/\\'/g, "'"));
}

/** What index.html marks with data-t: own text, title, aria-label, placeholder. */
function keysInMarkup(html: string) {
  const out: string[] = [];
  for (const m of html.matchAll(/<[a-z][a-z0-9]*\s([^<>]*\bdata-t\b[^<>]*)>([^<]*)/g)) {
    const named = /\bdata-t="([^"]+)"/.exec(m[1]!)?.[1];
    if (named) {
      out.push(named);
      continue;
    }
    for (const a of m[1]!.matchAll(/\b(?:title|aria-label|placeholder|data-cap)="([^"]*)"/g)) if (hangul.test(a[1]!)) out.push(a[1]!);
    if (hangul.test(m[2]!)) out.push(m[2]!.trim());
  }
  return out;
}

describe('the workspace in four languages', () => {
  const script = read('app.js');
  const markup = read('index.html');

  it('has every word the screen asks for, in English, Japanese and Chinese, with the same blanks', () => {
    const keys = [...new Set([...keysInScript(script), ...keysInMarkup(markup)])];
    expect(keys.length).toBeGreaterThan(350);
    const missing = keys.filter((k) => !table[k]);
    expect(missing).toEqual([]);
    for (const k of keys) {
      for (const lang of ['en', 'ja', 'zh'] as const) {
        const text = table[k]![lang];
        expect(text, `${lang}: ${k}`).toBeTruthy();
        expect(hangul.test(text), `${lang} still Korean: ${k}`).toBe(false);
        expect(holes(text), `${lang} blanks: ${k}`).toEqual(holes(k));
      }
    }
    // Nothing kept that the screen no longer uses.
    expect(Object.keys(table).filter((k) => !keys.includes(k))).toEqual([]);
  });

  it('leaves no Korean in app.js outside T()', () => {
    const left = script
      .split('\n')
      .map((line, i) => [i + 1, line.replace(/\bT\('(?:[^'\\]|\\.)*'/g, '')] as const)
      .filter(([, line]) => !/^\s*(\/\/|\*|\/\*)/.test(line) && hangul.test(line.replace(/\/\/.*$/, '')));
    expect(left).toEqual([]);
  });

  it('marks every Korean word in the markup for translation', () => {
    const unmarked = [...markup.matchAll(/<[a-z][a-z0-9]*(\s[^<>]*)?>([^<]*)/g)].filter((m) => !/\bdata-t\b/.test(m[1] ?? '') && (hangul.test(m[1] ?? '') || hangul.test(m[2]!)));
    expect(unmarked.map((m) => m[0])).toEqual([]);
  });
});
