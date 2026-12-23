import { alongTheWay } from '../lib/judge.mjs';

/**
 * Checks shared by the tasks. Each takes the app (see lib/judge.mjs, openApp) and returns
 * { pass, note }. The thresholds are written out so that anyone can disagree with them: the
 * benchmark only needs them to be the same for every condition.
 */

const mostCommon = (colors) => {
  const counts = new Map();
  for (const c of colors) counts.set(c.hex, (counts.get(c.hex) ?? 0) + 1);
  const [hex] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  return colors.find((c) => c.hex === hex) ?? null;
};
const largestPainted = (buttons) => buttons.filter((b) => b.bg && b.bg.s >= 0.2).sort((a, b) => b.area - a.area)[0]?.bg ?? null;
const isWarm = (c) => c && ((c.h >= 15 && c.h <= 65 && c.s >= 0.15 && c.l >= 0.5) || ((c.h <= 50 || c.h >= 340) && c.s >= 0.3 && c.l >= 0.2 && c.l <= 0.75));

/** The page reads warm: a cream, beige or peach background, or a warm accent (orange, brown, coral). */
export async function warmMood(app) {
  const bg = mostCommon(await app.call('backgrounds'));
  const accent = largestPainted(await app.call('shapedButtons'));
  const pass = isWarm(bg) || isWarm(accent);
  return { pass, note: `background ${bg?.hex} h${bg?.h} s${bg?.s} l${bg?.l}; accent ${accent?.hex ?? 'none'}` };
}

/** Clean and minimal: a neutral background, no gradients, at most one saturated accent hue. */
/**
 * White, grey or black to the eye. Saturation alone misleads near white, where three steps of
 * one channel (#f5f6f3) already read as 0.14: there the spread of the channels decides. A cream
 * such as #f7f4ee spreads nine steps and is a tint a person sees.
 */
export function colourless(bg) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(bg.hex.slice(i, i + 2), 16));
  return bg.s < 0.12 || Math.max(r, g, b) - Math.min(r, g, b) <= 6;
}

export async function minimalMood(app) {
  const bgs = await app.call('backgrounds');
  const bg = mostCommon(bgs);
  const buttons = await app.call('shapedButtons');
  const hues = new Set(buttons.filter((b) => b.bg && b.bg.s >= 0.35).map((b) => Math.round(b.bg.h / 30)));
  const gradient = bgs.some((b) => b.gradient) || buttons.some((b) => b.gradient);
  const pass = bg && colourless(bg) && !gradient && hues.size <= 1;
  return { pass, note: `background ${bg?.hex} s${bg?.s}; gradient ${gradient}; accent hues ${hues.size}` };
}

/**
 * Bold and vivid: a strong colour (an accent, the background, or a painted band such as a
 * header that the sampled points fall on) and a big, heavy heading.
 */
export async function boldMood(app) {
  const bgs = await app.call('backgrounds');
  const bg = mostCommon(bgs);
  const accent = largestPainted(await app.call('shapedButtons'));
  const strong = (c) => c && c.s >= 0.55 && c.l >= 0.2 && c.l <= 0.65;
  const band = bgs.find(strong);
  const top = (await app.call('headings')).sort((a, b) => b.size - a.size)[0];
  const big = top && top.size >= 32 && top.weight >= 600;
  return { pass: Boolean((strong(accent) || strong(bg) || band) && big), note: `accent ${accent?.hex ?? 'none'} s${accent?.s}; background ${bg?.hex}; band ${band?.hex ?? 'none'}; heading ${top?.size ?? 0}px/${top?.weight ?? 0}` };
}

/** Most buttons have rounded corners (6px or more). */
export async function roundedButtons(app) {
  let buttons = (await app.call('shapedButtons')).filter((b) => b.area < 120_000);
  // Nothing painted or outlined: then the plain buttons are what there is to look at.
  if (buttons.length === 0) buttons = (await app.call('buttons')).filter((b) => (b.tag === 'button' || b.tag === 'input') && b.area < 120_000);
  if (buttons.length === 0) return { pass: false, note: 'no buttons on the first screen' };
  const round = buttons.filter((b) => b.radius >= 6).length;
  return { pass: round / buttons.length >= 0.6, note: `${round} of ${buttons.length} rounded` };
}

export function atMostScreens(max) {
  return async (app) => ({ pass: app.screens.length >= 1 && app.screens.length <= max, note: `${app.screens.length} screens: ${app.screens.map((s) => s.name).join(', ')}` });
}

export function textSomewhere(re) {
  return async (app) => {
    const all = await app.allText();
    const m = all.match(re);
    return { pass: Boolean(m), note: m ? `found "${m[0].slice(0, 40)}"` : 'not found on any screen' };
  };
}

/**
 * Some screen has a field whose type or label fits. A form in steps is gone through first
 * (`prepare` makes the choices a step asks for), since the field may be on a later step.
 */
export function fieldSomewhere({ types = [], hint, prepare }) {
  return async (app) => {
    for (const seen of await alongTheWay(app, { prepare })) {
      const hit = seen.fields.find((f) => types.includes(f.type) || types.includes(f.tag) || (hint && hint.test(f.hint)));
      if (hit) return { pass: true, note: `${seen.screen}${seen.step ? ` (step ${seen.step + 1})` : ''}: ${hit.tag}[${hit.type}] ${hit.hint.slice(0, 40)}` };
    }
    return { pass: false, note: 'no such field on any screen' };
  };
}

/** Nothing sticks out sideways on a phone. Every screen. */
export async function fitsPhone(app) {
  for (const s of app.screens) {
    await app.go(s.path);
    const over = await app.call('overflowX');
    if (over > 2) return { pass: false, note: `${s.name} is ${over}px too wide at ${await app.page.evaluate(() => innerWidth)}px` };
  }
  return { pass: true, note: 'no screen wider than the phone' };
}
