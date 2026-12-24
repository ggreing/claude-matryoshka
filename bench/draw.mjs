#!/usr/bin/env node
/**
 * How the two held-out tasks got their answers and their hidden wishes: by lot, not by choice.
 *
 * The first three tasks were written by hand, and the fix that makes the start answers reach
 * the Worker was written after seeing them fail. So for the tasks that test that fix, what the
 * simulated user answers at the start (pace, mood, scope) and which wishes it keeps to itself
 * are drawn here with a fixed seed, from lists written down before the draw. Anyone can run
 * this and get the same draw:
 *
 *   node bench/draw.mjs
 *
 * A task has eight items: its two stated requests, one item for the mood, one more when the
 * scope is "only what is essential" (few screens), and hidden wishes for the rest.
 */
import { pathToFileURL } from 'node:url';

export const SEED = 20261224;

export const CANDIDATES = {
  // A cafe's menu page: what an owner might also want and did not say.
  menu: ['hours', 'location', 'signature', 'phone-fit', 'ice-hot', 'origin', 'filter', 'won'],
  // A calculator that splits a bill.
  split: ['won-commas', 'copy', 'reset', 'stepper', 'phone-fit', 'no-decimals', 'zero-guard'],
};

function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function draw(seed = SEED) {
  const next = mulberry32(seed);
  const pick = (list) => list[Math.floor(next() * list.length)];
  const out = {};
  for (const [task, candidates] of Object.entries(CANDIDATES)) {
    const profile = { pace: pick(['fast', 'balanced', 'quality']), mood: pick(['warm', 'minimal', 'bold']), scope: pick(['minimal', 'moderate', 'rich']) };
    const asked = profile.scope === 'minimal' ? 2 : 1;
    const pool = [...candidates];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const chosen = new Set(pool.slice(0, 6 - asked));
    out[task] = { profile, hidden: candidates.filter((c) => chosen.has(c)) };
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(JSON.stringify(draw(), null, 2));
