import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript served to the browser
import { SAID, known } from '../ui/said.js';
// @ts-expect-error plain JavaScript served to the browser
import { STRINGS, wordsFor } from '../ui/strings.js';

const ui = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
const read = (name: string) => fs.readFileSync(path.join(ui, name), 'utf8');
const hangul = /[\uac00-\ud7a3]/;
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const table = STRINGS as Record<string, { en: string; en1?: string; ja: string; zh: string }>;
const words = wordsFor as (key: string, lang: string, vars?: Record<string, unknown>) => string;
/** The server's sentences the page knows: [as the server writes it, its key, whether 0.4.0 wrote it in Korean]. */
const said = SAID as [string, string, boolean?][];
const find = known as (text: unknown) => { key: string; vars: Record<string, string> } | null;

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
    const keys = [...new Set([...keysInScript(script), ...keysInMarkup(markup), ...said.map(([, key]) => key)])];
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

  it('says one of a thing as one in English: "1 piece", not "1 pieces"', () => {
    // A count written before a plural, with a word or two between: "{n} pieces", "{n} reference sites",
    // "{n} other decisions made", "the {n} pieces that use it".
    const plural = /\{n\}(?: [a-z]+){0,2} [a-z]+s\b/;
    const counted = Object.entries(table).filter(([, row]) => plural.test(row.en));
    expect(counted.length).toBeGreaterThan(8);
    expect(counted.filter(([, row]) => !row.en1).map(([key]) => key)).toEqual([]);
    for (const [key, row] of Object.entries(table)) {
      if (row.en1 === undefined) continue;
      expect(row.en1, key).toBeTruthy();
      expect(row.en1, key).not.toBe(row.en);
      expect(hangul.test(row.en1), key).toBe(false);
      expect(plural.test(row.en1), `still plural: ${key}`).toBe(false);
      // "one piece" may be said without the number, but with no blank the key does not have.
      expect(holes(row.en1).filter((name) => !holes(key).includes(name)), key).toEqual([]);
    }
    const key = '조각 {n}개';
    expect(words(key, 'en', { n: 1 })).toBe('{n} piece');
    expect(words(key, 'en', { n: '1' })).toBe('{n} piece');
    for (const n of [0, 2, 11, 21]) expect(words(key, 'en', { n }), String(n)).toBe('{n} pieces');
    expect(words(key, 'en')).toBe('{n} pieces');
    // A number that is not a count leaves the words alone: "Memo 1".
    expect(words('메모 {n}', 'en', { n: 1 })).toBe('Memo {n}');
    // Only English counts this way.
    expect(words(key, 'ja', { n: 1 })).toBe(table[key]!.ja);
    expect(words(key, 'zh', { n: 1 })).toBe(table[key]!.zh);
    expect(words(key, 'ko', { n: 1 })).toBe(key);
    expect(words('에이전트|열', 'ko')).toBe('에이전트');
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

describe("what the server says, in the page's language", () => {
  const server = path.join(ui, '..');
  const written = [...fs.readdirSync(path.join(server, 'src')).map((name) => path.join(server, 'src', name)), path.join(server, 'preview', 'runner.mjs')]
    .filter((file) => /\.(ts|mjs)$/.test(file))
    .map((file) => fs.readFileSync(file, 'utf8'))
    .join('\n');
  const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /** Something to stand in each blank, as the server would put it there. */
  const sample: Record<string, string> = { call: 'GET /api/reviews/:id', files: 'src/api/contract.ts, backend/schema.sql', names: 'Booking, listBookings', min: '1', max: '20', version: '20.11.1' };
  const fill = (form: string) => form.replace(/\{(\w+)\}/g, (_, name: string) => sample[name]!);
  const blanks = (form: string) => Object.fromEntries(holes(form).map((name) => [name!, sample[name!]]));

  it('writes its sentences in English, none of them in Korean', () => {
    const left = written
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line) && hangul.test(line.replace(/\/\/.*$/, '')))
      // An example inside a description an agent reads, not a sentence of the server's.
      .filter((line) => !line.includes(".describe('"));
    expect(left).toEqual([]);
  });

  it('knows only sentences the server writes, word for word', () => {
    expect(said.length).toBeGreaterThan(15);
    for (const [english] of said) {
      // In the source a blank is one ${…} of a template string.
      const inSource = new RegExp(english.split(/\{\w+\}/).map(literal).join('\\$\\{[^}]+\\}'));
      expect(inSource.test(written), english).toBe(true);
    }
  });

  it('shows English as the server wrote it', () => {
    for (const [english, key] of said) expect(table[key]?.en, key).toBe(english);
  });

  it('finds a sentence by its English and, where 0.4.0 wrote it in Korean, by that Korean', () => {
    for (const [english, key, onceInKorean] of said) {
      for (const name of holes(key)) expect(sample[name!], `a sample for {${name}}`).toBeTruthy();
      expect(holes(english), english).toEqual(holes(key));
      expect(find(fill(english)), english).toEqual({ key, vars: blanks(english) });
      // Any other Korean is somebody's own words, such as an error the app being built wrote for its users.
      expect(find(fill(key)), key).toEqual(onceInKorean ? { key, vars: blanks(key) } : null);
    }
    expect(said.filter(([, , onceInKorean]) => onceInKorean).map(([english]) => english.replace(/^\{call\}: /, '').slice(0, 24))).toEqual(['the plan has this API, b', 'a screen called an API t', 'Match what the Worker ch']);
  });

  it('leaves anything else as it is', () => {
    for (const text of ["src/App.tsx(3,7): error TS2304: Cannot find name 'Hero'.", 'Error: main broke (GET /api/bookings/:id)', 'The memo is empty', '', null, undefined, 7]) expect(find(text), String(text)).toBeNull();
  });
});
