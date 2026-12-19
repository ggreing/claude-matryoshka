import fs from 'node:fs';
import path from 'node:path';

/**
 * What the server was asked, line by line: every tool call from Claude Code, every hook
 * event, every request from the workspace page, every push to it. Off unless asked for
 * (MATRYOSHKA_TRACE=1): it is for looking at how the pieces talk to each other, and for
 * finding out why something did not arrive.
 *
 * It is written to `.matryoshka/trace.jsonl` in the project, next to the activity log, and
 * goes nowhere else. Long texts are cut short; the token is never written.
 */
export type Trace = (line: Record<string, unknown>) => void;

export const noTrace: Trace = () => {};

export function fileTrace(metaDir: string, now: () => number = Date.now): Trace {
  const file = path.join(metaDir, 'trace.jsonl');
  let failed = false;
  return (line) => {
    if (failed) return;
    try {
      fs.mkdirSync(metaDir, { recursive: true });
      fs.appendFileSync(file, `${JSON.stringify({ at: new Date(now()).toISOString(), ...line })}\n`);
    } catch (err) {
      // A trace that cannot be written must not take the server down with it.
      failed = true;
      console.error('[matryoshka] trace is off, it could not be written:', err);
    }
  };
}

const TEXT = 80;

/**
 * The gist of what was sent or answered: short texts, numbers, how many of a list. Enough
 * to follow what happened, without copying whole briefs and instructions into the trace.
 */
export function gist(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    // The address of the workspace carries the token: it is not written down.
    const text = value.replace(/([?&]t=)[0-9a-f]{16,}/g, '$1…');
    return text.length > TEXT ? `${text.slice(0, TEXT)}…` : text;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    if (value.length <= 20 && value.every((v) => typeof v === 'number' || (typeof v === 'string' && v.length <= 12))) return value;
    return `${value.length} items`;
  }
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (depth >= 1) return typeof o.id === 'string' ? { id: o.id } : '{…}';
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(o)) {
      // Said to the model, the same words every time: not what happened.
      if (key === 'instructions' || key === 'next' || key === 'shared_instructions' || key === 'brief') continue;
      const g = gist(v, depth + 1);
      if (g !== null) out[key] = g;
    }
    return out;
  }
  return null;
}
