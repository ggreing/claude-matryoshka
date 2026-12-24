/**
 * Helpers that run inside the page of the app being judged. They are installed as an init
 * script, so they exist on every screen as `window.__bench`. They only read the page.
 *
 * Colours are read through a canvas so that every CSS colour syntax (Tailwind 4 writes
 * oklch) comes out as sRGB.
 */
export function installHelpers() {
  if (window.__bench) return;

  // The screens the template's router announces (template/src/router.tsx).
  window.addEventListener('mx:screens', (event) => {
    window.__mxScreens = event.detail?.screens ?? null;
  });

  let ctx = null;
  const rgba = (css) => {
    if (!css || css === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
    ctx ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000';
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return { r, g, b, a: a / 255 };
  };
  const hsl = ({ r, g, b, a }) => {
    const R = r / 255;
    const G = g / 255;
    const B = b / 255;
    const max = Math.max(R, G, B);
    const min = Math.min(R, G, B);
    const l = (max + min) / 2;
    const d = max - min;
    let h = 0;
    let s = 0;
    if (d > 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      if (max === R) h = 60 * (((G - B) / d) % 6);
      else if (max === G) h = 60 * ((B - R) / d + 2);
      else h = 60 * ((R - G) / d + 4);
    }
    if (h < 0) h += 360;
    return { h: Math.round(h), s: Math.round(s * 100) / 100, l: Math.round(l * 100) / 100, a, hex: `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}` };
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.05;
  };

  const painted = (el) => {
    const st = getComputedStyle(el);
    if (st.backgroundImage && st.backgroundImage.includes('gradient')) return { gradient: true, ...hsl(rgba(st.backgroundColor)) };
    const c = rgba(st.backgroundColor);
    return c.a > 0.5 ? { gradient: false, ...hsl(c) } : null;
  };

  /**
   * The colour seen behind the content at a point: the first painted background from the top.
   * Where nothing is painted the window shows the page's own ground, which CSS takes from the
   * root or, when the root has none, from the body, and spreads over the whole window: a body
   * that ends after a short list still colours the page below it.
   */
  const backgroundAt = (x, y) => {
    for (const el of document.elementsFromPoint(x, y)) {
      const c = painted(el);
      if (c) return c;
    }
    return painted(document.documentElement) ?? (document.body && painted(document.body)) ?? { gradient: false, ...hsl({ r: 255, g: 255, b: 255, a: 1 }) };
  };

  /**
   * A choice drawn as a card: a label around a radio button or a checkbox that is itself hidden
   * from sight ("sr-only"). A person sees and presses the card, so it counts as a button.
   */
  const choiceCards = () =>
    [...document.querySelectorAll('label')].filter((el) => {
      const input = el.querySelector('input[type=radio], input[type=checkbox]');
      return input && !visible(input) && visible(el);
    });

  const buttons = () =>
    [...[...document.querySelectorAll('button, a, input[type=submit], input[type=button], [role=button]')].filter(visible), ...choiceCards()]
      .map((el) => {
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const bg = rgba(st.backgroundColor);
        // A hairline counts: a button outlined at a tenth of the ink is still drawn as a button.
        const border = parseFloat(st.borderTopWidth) > 0 && rgba(st.borderTopColor).a > 0.05;
        return {
          text: (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 40),
          // What a screen reader says: a calendar's "23" is "December 23 (Wed)" here.
          // A card around a hidden radio button is named by the button inside ("December 24 (Thu)" on a card that shows "24").
          label: (el.getAttribute('aria-label') || (el.tagName === 'LABEL' && el.querySelector('input')?.getAttribute('aria-label')) || '').trim().slice(0, 60),
          tag: el.tagName.toLowerCase(),
          choice: el.tagName === 'LABEL',
          area: Math.round(r.width * r.height),
          bg: bg.a > 0.5 ? hsl(bg) : null,
          gradient: st.backgroundImage.includes('gradient'),
          border,
          radius: Math.min(parseFloat(st.borderTopLeftRadius) || 0, 999),
        };
      });

  window.__bench = {
    /** Backgrounds sampled on a 4x4 grid of the visible window. */
    backgrounds() {
      const out = [];
      // A 7 by 7 grid: fine enough to land on a header band, not only on the page around it.
      for (let i = 1; i <= 7; i++) for (let j = 1; j <= 7; j++) out.push(backgroundAt((innerWidth * i) / 8, (innerHeight * j) / 8));
      return out;
    },
    buttons,
    /** Buttons that look like buttons: painted or outlined. Links in running text are left out. */
    shapedButtons() {
      return buttons().filter((b) => !b.choice && (b.bg || b.border || b.gradient));
    },
    headings() {
      // Words only: a row of big stars or an emoji is not a heading.
      // A headline is not always an h1: a line set in a display size ("text-8xl", "text-[5rem]") is one to the eye.
      return [...document.querySelectorAll('h1, h2, [class*="text-4xl"], [class*="text-5xl"], [class*="text-6xl"], [class*="text-7xl"], [class*="text-8xl"], [class*="text-9xl"], [class*="text-["]')].filter((el) => visible(el) && /\p{L}/u.test(el.innerText)).map((el) => {
        const st = getComputedStyle(el);
        return { text: el.innerText.trim().slice(0, 40), size: parseFloat(st.fontSize), weight: Number(st.fontWeight) || 400 };
      });
    },
    text() {
      return document.body.innerText;
    },
    overflowX() {
      return Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth;
    },
    /** Inputs with what a person sees about them, so a check can tell a phone field from a name field. */
    fields() {
      return [...document.querySelectorAll('input, textarea, select')].filter(visible).map((el) => {
        const label = (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.innerText) || el.closest('label')?.innerText || el.getAttribute('aria-label') || '';
        // What a list offers says what it is for ("pick a date").
        const offers = el.tagName === 'SELECT' ? [...el.options].slice(0, 3).map((o) => o.text).join(' ') : '';
        return {
          tag: el.tagName.toLowerCase(),
          type: el.getAttribute('type') || (el.getAttribute('inputmode') === 'tel' ? 'tel' : ''),
          hint: `${label} ${el.getAttribute('placeholder') || ''} ${el.getAttribute('name') || ''} ${el.id || ''} ${offers}`.trim(),
        };
      });
    },
  };
}
