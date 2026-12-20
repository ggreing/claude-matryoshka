/**
 * What changed in a shared file of the app's server (19.4): the names other files build on.
 * Pure functions over the text before and after an edit, so the store can tell which pieces
 * have to be brought in line with the change and which do not.
 */

/** The shared files whose changes reach other pieces: the types, the client functions, the tables. */
export const CONTRACT_FILES = ['src/api/contract.ts', 'src/api/client.ts', 'backend/schema.sql'] as const;

export function isContractFile(rel: string): boolean {
  return (CONTRACT_FILES as readonly string[]).includes(rel);
}

/**
 * Names whose definition changed or went away between `before` and `after`. A name that is new
 * is not a change for anyone: no file uses it yet. A file written for the first time changes nothing.
 */
export function changedNames(rel: string, before: string, after: string): string[] {
  if (!before.trim()) return [];
  const read = rel.endsWith('.sql') ? tables : declarations;
  const was = read(before);
  const now = read(after);
  const out: string[] = [];
  for (const [name, body] of was) if (now.get(name) !== body) out.push(name);
  return out;
}

/**
 * The changed names, with the client functions that take or give back one of them. A screen
 * that calls `createBooking` uses `NewBooking` without ever writing its name: it has to hear
 * of the change too.
 */
export function withCallers(names: string[], client: string): string[] {
  if (names.length === 0 || !client.trim()) return names;
  const out = [...names];
  for (const [name, body] of declarations(client)) if (!out.includes(name) && names.some((n) => mentions(body, n))) out.push(name);
  return out;
}

/**
 * Whether a file of the app uses `name`: as a word of its own in its code, not in a comment or
 * in the path of an import (`'../screens/Booking'` is no use of the type `Booking`).
 */
export function uses(text: string, name: string): boolean {
  const code = text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1')
    .replace(/\b(from|import)\s*(['"`])[^'"`\n]*\2/g, '$1');
  return mentions(code, name);
}

/** Whether `text` mentions `name` as a word of its own (not as part of a longer name). */
export function mentions(text: string, name: string): boolean {
  return new RegExp(`(^|[^A-Za-z0-9_$])${name.replace(/[$]/g, '\\$')}($|[^A-Za-z0-9_$])`).test(text);
}

const squeeze = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ').trim();

/** Top-level declarations of a TypeScript file: name → its text, comments and spacing left out. */
function declarations(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const head = /^(?:export\s+)?(?:declare\s+)?(?:async\s+)?(?:interface|type|const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/;
  let name: string | null = null;
  let body: string[] = [];
  const close = (): void => {
    if (name) out.set(name, squeeze(body.join('\n')));
  };
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const m = head.exec(line);
    if (m) {
      close();
      name = m[1]!;
      body = [line];
    } else if (/^(import|export)\b/.test(line)) {
      close();
      name = null;
      body = [];
    } else if (name) body.push(line);
  }
  close();
  return out;
}

/** The tables of a schema: name → its definition, comments and spacing left out. */
function tables(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const sql = text.replace(/--[^\n]*/g, '');
  const re = /create\s+table\s+(?:if\s+not\s+exists\s+)?["`]?([A-Za-z_][\w]*)["`]?\s*\(([\s\S]*?)\)\s*;/gi;
  for (let m = re.exec(sql); m; m = re.exec(sql)) out.set(m[1]!, squeeze(m[2]!).toLowerCase());
  return out;
}
