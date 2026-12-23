# Matryoshka design guide

How the app being built should look. The Worker reads all of it in the design stage, and the builders read "Building a piece" and "A polish pass" before their first piece.

Adapted from [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changed for Matryoshka: rewritten for building a new app from the start with several agents at once, for the fonts and icons the app template ships with, and for the three start questions.

## The aim

Apps built by a model fail in the same ways: every surface glows or carries a gradient, every label has an emoji, spacing is whatever was typed that minute, the copy shouts, and the screen could belong to any product. The aim is the opposite.

- **Quiet chrome.** Navigation, buttons, borders and text use one neutral ramp and one accent. Nothing glows.
- **One or two moments.** Each screen has one place that carries the color and the craft, taken from what the product shows: the photographs of a portfolio, the figure that matters on a dashboard, the bread on a bakery's order card. Everything around it stays calm, so it reads at once.
- **Only this product.** If you swapped the product's name for another one, the screen should stop making sense. The words, the moment and one small signature detail make sure of that.

## The direction (the Worker, before the tokens)

Write five short lines from the plan and the user's answers. Put them at the top of the design stage's `shared_instructions`, under the heading "Direction", so every agent builds toward the same thing.

- **Product.** What it does and for whom, in one plain sentence.
- **Character.** Two or three concrete words, like `calm, exact, a little warm` or `quick, technical, playful`. Not clean, modern, sleek, minimal or premium: they describe every template.
- **World.** The place or material the product belongs to. A portfolio lives near prints, paper and gallery walls, a bakery near flour, wood and morning light, a monitoring tool near instruments and night shifts. It chooses the accent, the moments and the signature, and the tint of the neutrals where the user's answer leaves that open.
- **Moments.** One or two places per screen where color and detail go, and what they are.
- **Signature.** One small detail only this product has, used the same way everywhere. A frame number under each photograph, a stamp on a confirmed order, keycaps in a developer tool. One, not five.

The user was asked what feel they want. Their answer is `user_answers.mood` in the answer of `set_stage`, and it is what they asked for: it picks the row below, and the direction is written inside that row. Where the world and the answer pull apart, the answer wins. A to-do list whose world is paper is still white or grey when the answer is "clean and minimal", and a café survey whose world is a quiet room still has one loud colour and a large headline when the answer is "vivid and bold". With no answer yet (`user_answers` is null), or "no preference", take the last row.

| Answer | Neutrals | Accent | Type |
| --- | --- | --- | --- |
| Warm and friendly | warm ramp | ember, amber, coral or terracotta, from the world | Instrument Sans, Instrument Serif or Newsreader for large headlines only |
| Clean and minimal | graphite ramp on a white or near-white ground: no tint a person would name (no cream, no sand) | one cool or ink accent, or the primary text color as the only fill | Geist, Geist Mono for figures and meta |
| Vivid and bold | graphite or ink ramp | one saturated accent that fills one large area of the first screen (a band, the hero) and the primary action | Space Grotesk for headlines, heavy and at the largest size of the scale: the headline is the loudest thing on the screen. Geist for the interface |
| Up to you | decide from the world | from the world | from the character |

A light theme is the default. Choose dark when the world asks for it (photography, night, music, tools used for hours).

## Tokens (the Worker, in `src/index.css`)

The template ships these fonts and `lucide-react` for icons. Nothing else is loaded, and nothing comes from another host.

| Import in `src/index.css` | Family name | Use |
| --- | --- | --- |
| `@import "@fontsource-variable/geist";` | `Geist Variable` | precise, technical, calm interface |
| `@import "@fontsource-variable/geist-mono";` | `Geist Mono Variable` | figures, meta, codes |
| `@import "@fontsource-variable/instrument-sans";` | `Instrument Sans Variable` | warm, human interface |
| `@import "@fontsource/instrument-serif";` | `Instrument Serif` | large headlines only, 400 |
| `@import "@fontsource-variable/newsreader";` | `Newsreader Variable` | editorial headlines and long text |
| `@import "@fontsource-variable/space-grotesk";` | `Space Grotesk Variable` | bold, playful headlines |
| `@font-face { font-family: Pretendard; src: url("./fonts/PretendardVariable.woff2") format("woff2-variations"); font-weight: 45 920; font-display: swap; }` | `Pretendard` | Korean (first in the stack for a Korean app) |
| `@import "@fontsource-variable/noto-sans-jp";` | `Noto Sans JP Variable` | Japanese |
| `@import "@fontsource-variable/noto-sans-sc";` | `Noto Sans SC Variable` | Simplified Chinese |

One family for the interface, at most one partner (a mono or a display face). In a Korean, Japanese or Chinese app the family drawn for the script comes first in `--font-sans`, and the Latin family after it. The display faces have Latin letters only, so put the script's family right after them in `--font-display`, or its letters fall back to a system font. Set `<html lang="…">` in `index.html` to the app's language (`ko`, `ja`, `zh-CN`, `en`).

Write every value the agents need into `@theme`, so that they use names, never raw values:

```css
@theme {
  --font-sans: "Pretendard", "Instrument Sans Variable", system-ui, sans-serif;
  --font-display: "Instrument Serif", "Pretendard", serif;
  --color-page: #f7f4ee;      /* page background */
  --color-card: #fdfbf7;      /* raised surface */
  --color-raised: #efe9df;    /* input, active row */
  --color-line: rgb(31 27 22 / 0.08);
  --color-ink: #1f1b16;       /* primary text */
  --color-ink-2: #5e554a;     /* secondary text */
  --color-ink-3: #7b7266;     /* meta, captions, icons */
  --color-accent: #b4532a;
  --color-on-accent: #ffffff;
  --radius-control: 8px;
  --radius-card: 14px;
}
```

### Neutral ramps

Surfaces, borders and text all come from one ramp. In apps and dashboards they stay neutral: the content carries the color. A background that reads as orange, brown, blue or green has gone too far.

| Role | Light graphite | Light warm | Light ink | Dark graphite | Dark warm | Dark ink |
| --- | --- | --- | --- | --- | --- | --- |
| Page | #fafafa | #f7f4ee | #f5f7fa | #141415 | #161513 | #0b0d14 |
| Card | #ffffff | #fdfbf7 | #ffffff | #19191b | #1c1a18 | #11141c |
| Raised | #f4f4f5 | #efe9df | #eceff4 | #232325 | #262421 | #1a1e28 |
| Primary text | #171717 | #1f1b16 | #111827 | #ededed | #efe9de | #eef0f5 |
| Secondary text | #525252 | #5e554a | #4b5565 | #a1a1a6 | #aaa398 | #a3a9b8 |
| Muted text, icons | #737373 | #7b7266 | #6b7487 | #85858b | #8a847a | #7a8296 |

Hairlines are the primary text color at 6 to 10% opacity. Positive and negative: #16a34a and #dc2626 on light, #4cc38a and #e5484d on dark, used only for meaning.

The accent covers a few percent of the screen: the primary action, the selection, one key figure. Text on it reaches 4.5:1. Never a violet to blue gradient, never a hue to hue gradient.

### Scales

- Spacing on a 4px grid: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128. Inside a control 4 to 12, between rows 2 to 8, between groups 12 to 24, between sections 32 to 64 (80 to 128 on a landing page).
- Type: meta 12/16, secondary 13 to 14/20, body 14 to 16/22 to 24, card figures 28 to 32, page titles 28 to 36, hero headlines 56 to 72 on desktop and 36 to 44 on a phone. Latin weights 400 and 500, 600 for rare emphasis. Korean, Japanese and Chinese headings may use 600 to 700, body line height 1.5 to 1.7.
- Radius: tags 4 to 6, controls 8 to 10, cards 12 to 16, panels 14 to 20. An inner radius is the outer one minus the padding between them, never under 4. Not everything is a pill.
- Depth on light: `0 1px 2px rgb(0 0 0 / 0.05)` for small things, `0 8px 24px rgb(0 0 0 / 0.06)` for floating ones. On dark: surface steps and hairlines, no shadows.
- Motion: one curve, `cubic-bezier(0.22, 1, 0.36, 1)`. 120 to 180ms for hover and press, 160 to 220ms for menus, 300 to 500ms for entrances. At most one entrance on load.

## Building a piece (every agent)

Use the tokens by name (`bg-page`, `text-ink-2`, `rounded-card`, `font-display`). A raw color or size in a component is a mistake, unless it is inside the moment.

- **Spacing.** Steps of the scale only, no `mt-[13px]`. Equal things have equal sizes: one row height in a list, one padding for sibling cards. Space inside a group is smaller than space between groups.
- **Color.** Surfaces and text from the ramp, the accent rarely. No gradients on surfaces, no gradient text, no glows or colored shadows, no blurred blobs behind content.
- **Icons.** `lucide-react` only (`import { Calendar } from 'lucide-react'`), 16 or 18px, `strokeWidth={1.5}`, in the color of the text next to them. No emoji anywhere in the interface: not as icons, not in labels, not as pictures.
- **Copy.** Say what the thing is or does, in the app's language, in plain words. Titles name the place (`예약`, `Work`, `2026년 12월`), not a greeting. No exclamation marks. Labels, buttons and titles end without a period; a full Korean sentence ending in 요 or 다, or a Japanese or Chinese sentence, keeps its period. No hype (supercharge, seamless, magic, 최고의, 혁신적인). Sample data looks real: plausible names, prices, dates, never `[X]` or `123,456`. Invent no customer counts, ratings or testimonials.
- **Type.** Hierarchy from size and color, not weight. Sentence case, no uppercase tracked labels. Numbers use `tabular-nums` and one format. No italic for emphasis. Tight tracking only on large display text.
- **Layout.** Long headlines align left; centered text only for one or two short lines. One primary action and at most one secondary one together. Vary the widths in a grid instead of a row of identical cards. On a phone everything stacks in reading order.
- **Details.** Hover and focus states exist and stay in the palette, with a visible focus ring. Counts and meta are quiet text, often mono, not glowing pills. Badges like `NEW` or `PRO` only when the product needs them, as quiet text.
- **Motion.** Transition colors, opacity and transform by name (`transition-colors`), never `transition-all`. No pulsing, floating, shimmering or scaling cards on hover.

### Pictures

- If the project has photographs in `public/photos/`, they are the user's: use them (`<img src="/photos/name.jpg">`), with `object-cover`, a fixed aspect ratio, `alt` text in the app's language, and no filter, overlay or rounded corners that fight the picture. A portfolio, a shop or a place lives on its pictures: give them room.
- Without photographs, never fake one with an emoji, a gradient blob or a stock icon. Build the object in code when it is simple and real (a ticket, a receipt, a card), or leave a quiet slot of the right aspect ratio in the raised color with a short caption of what goes there.
- Load nothing from another host.

## A polish pass (every agent)

Read the whole file, look for these signs, fix each one you find, and change nothing else.

- Gradients on surfaces or text, glows, colored shadows, blobs, neon borders.
- Emoji anywhere, or icons of mixed sizes and colors.
- Values off the spacing scale, unequal paddings or row heights between siblings.
- Weights of 700 and above in Latin headings, uppercase tracked labels, italic emphasis, mixed number formats.
- Exclamation marks, greeting headlines, hype words, trailing periods on labels, made-up proof.
- Every element a pill, radii that do not nest, more than one primary action together.
- `transition-all`, `animate-pulse`, hover scale on cards, anything that loops for no reason.
- A raw color or size where a token exists.

## Do not

- Do not trade one trend for another: no glass, grain, neon or bento grids in place of what you removed.
- Do not invent features, claims or data.
- Do not give every product the same look. The direction decides the tint, the type and the moment.
