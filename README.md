<p align="center"><img src=".claude-plugin/icon.png" width="104" alt="Matryoshka"></p>

<h1 align="center">Matryoshka</h1>

<p align="center"><b>Build an app with Claude Code without waiting for it.</b><br>
Several agents build at once, you watch the app take shape in your browser,<br>and anything you press in it becomes a task while the work goes on.</p>

<p align="center"><b>English</b> · <a href="README.ko.md">한국어</a> · <a href="README.ja.md">日本語</a> · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center">
<a href="https://www.npmjs.com/package/claude-matryoshka"><img src="https://img.shields.io/npm/v/claude-matryoshka?color=ff6b2c&label=npm" alt="npm"></a>
<img src="https://img.shields.io/badge/Claude%20Code-plugin-161615" alt="Claude Code plugin">
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-161615" alt="MIT"></a>
</p>

<p align="center"><img src="docs/assets/gif/build.en.gif" width="100%" alt="Six agents building one screen at once in the workspace, and a memo left on the heading done seconds later"></p>
<p align="center"><sub>A real Claude Code session with ten agents set, at its real speed: six pieces of one screen are built at the same time, and a memo left on the heading while they work is done four seconds later. Each save is drawn as it is written, and each agent's pointer goes to what it changed.</sub></p>

## Why

With plain Claude Code you describe an app, wait until the whole build is done, look at it, ask for changes, and wait again. Matryoshka turns the wait into the part where you steer: the app is on your screen from its first file, and a change you want is handed to an agent while the others keep building.

## What it does

<table>
<tr>
<td width="33%" valign="top"><img src="docs/assets/icons/parallel.svg" width="36"><br><b>Many agents at once</b><br>The main session splits each screen into pieces, one file each, and 1 to 20 agents (10 by default) build them in parallel in the background.</td>
<td width="33%" valign="top"><img src="docs/assets/icons/live.svg" width="36"><br><b>The real app, live</b><br>The workspace shows your actual app as it is built, with every agent's pointer on the element it is changing and a timeline row per agent.</td>
<td width="33%" valign="top"><img src="docs/assets/icons/memo.svg" width="36"><br><b>Press it, and it is a task</b><br>Press any element and write what you want. The agent building that file gets it within seconds; nothing stops for it.</td>
</tr>
<tr>
<td valign="top"><img src="docs/assets/icons/proxy.svg" width="36"><br><b>Decisions never block</b><br>A small proxy model answers choices in your place. Unsure answers are applied anyway and shown to you; change one, and only that part is rebuilt.</td>
<td valign="top"><img src="docs/assets/icons/server.svg" width="36"><br><b>An app with a server</b><br>When the plan needs data, the app gets its own API (Hono and Node's SQLite) on your computer, and every request it sends is listed, ready for a memo.</td>
<td valign="top"><img src="docs/assets/icons/check.svg" width="36"><br><b>Errors become tasks</b><br>A build or page error that stays for six seconds goes to the agent who built that file. One that the next save clears is dropped.</td>
</tr>
<tr>
<td valign="top"><img src="docs/assets/icons/wake.svg" width="36"><br><b>Rests, then wakes</b><br>With nothing left to do, the main session rests and uses nothing. Leave a memo and it wakes up by itself within seconds.</td>
<td valign="top"><img src="docs/assets/icons/reference.svg" width="36"><br><b>Point at a website</b><br>Put a URL in a memo. The server photographs that page with your own Chrome or Edge, and the agent looks at it before changing anything.</td>
<td valign="top"><img src="docs/assets/icons/record.svg" width="36"><br><b>A record of the run</b><br>Press finish for one page with the time worked, who built each piece, every memo with who fixed it and how long it took, and every decision.</td>
</tr>
</table>

## How it works

<p align="center"><img src="docs/assets/how-it-works.en.svg" width="100%" alt="You start it; the Worker plans and splits the screens; agents build one file each; the workspace shows the app; memos go back to the agents"></p>

1. **`/matryoshka:start "…"`** starts with the plan, and the plan is made with you. Planning is the longest and the most important part of the work: the main session (the *Worker*) writes it in at least ten steps (purpose, audience, references, core idea, scope and length, structure, content, storyboard, rules, look, sound and motion, data, how it is built), asks you about each one in the workspace, and goes deeper in steps 4-1, 4-2, … where one pass is not enough. Nothing is built until you have approved every step. (Want a short plan written without you? Choose "The Worker alone" on the start sheet.)
2. **The storyboard is the contract.** Every moment of the thing is a panel: what is seen, what is done, the real words, how long it lasts. Each piece handed to an agent names the panels it builds, and the server says which panels no piece builds yet.
3. **The Worker splits each screen into pieces, one component file each,** writes the shared files itself, and starts agents in the background. A hook refuses an edit to a file another agent holds, so ten agents never collide.
4. **Agents pull their own work** from a local server: waiting memos first, then pieces, then a polish pass. When a choice is yours to make, they ask the proxy instead of you.
5. **The server runs your app** (a pinned React, Vite and Tailwind template) and the workspace shows it. Hooks report which file and line each agent edits, so its pointer lands on that element.
6. **You press, write, and keep watching.** The memo goes to the agent on that file, or to whoever is free first. Its number stays on the element until it is done.

The detailed version, with every rule: [docs/REFERENCE.md](docs/REFERENCE.md).

## See it work

Everything below is recorded from real Claude Code sessions. Only the orange dot that plays the user was drawn in.

### Leave a memo by pressing the app

<p align="center"><img src="docs/assets/gif/memo.en.gif" width="100%" alt="Pressing the heading of the app while it is built, writing a memo, and the heading getting bigger seconds later"></p>

The heading is pressed while the page is still being built, and the memo says "Make this text bigger, please". An agent took it 0.2 seconds later and was done at 4.3 seconds; the number on the heading turns into a tick. This is the same moment as in the recording at the top, closer up.

### The app gets its own server

<p align="center"><img src="docs/assets/gif/api.en.gif" width="100%" alt="A booking made in the app, its request in the API tab, a memo on that request, and the same request refused when sent again"></p>

A booking made in the app is saved by its server, and the request shows up in the API tab. A memo on that request ("If the same name and phone already booked that day, refuse it: answer 409") was done 12.4 seconds later, and sending the same request again returned 409. Sped up 2×. This recording, and the wake-up recording and the reference picture further down, are from a second session with the same request, so the app looks a little different from the one at the top.

### An interactive 3D page, on desktop and phone

<p align="center"><img src="docs/assets/gif/scene3d.gif" width="100%" alt="Ten agents building a 3D scene and the page over it, then a press on a thing in the scene becoming a memo"></p>

Ask for a 3D page and the plan gets a scene. The app is given three.js (through React Three Fiber) and a small scene kit, and the agents build the things of the scene, one file each, beside the parts of the page. Here ten agents built a desk planetarium under glass and the page over it. A press on the glass dome became a memo ("make this one amber, and glow brighter"), and the agent of that file finished it in 19 seconds. Sped up.

<table>
<tr>
<td width="24%" valign="top"><img src="docs/assets/gif/scene3d-phone.gif" width="100%" alt="The same 3D page on a phone, scrolled from top to bottom"></td>
<td valign="top"><img src="docs/assets/scene3d.jpg" width="100%" alt="The finished 3D page on a desktop: the planetarium on the right, the words on the left"><br><br>
<b>Left:</b> the same page on a phone. The camera frames the subject for whatever window there is: beside the words on a wide screen, above them on an upright one. A memo left in the workspace's phone view ("on a phone, make this button as wide as the screen") was done in 11 seconds.<br><br>
<b>Above:</b> the finished page, opened on its own. Everything in the scene is made in code: no models or textures are downloaded. The run took 7 min 23 s of work, 13 pieces and 3.43 USD of usage.</td>
</tr>
</table>

### A scroll story, on desktop and phone

<p align="center"><img src="docs/assets/gif/story.gif" width="100%" alt="Ten agents drawing the things of one long picture at once, then a press on the doll becoming a memo"></p>

Ask for a page whose animation follows the scroll and the plan becomes a story. The app is given a small story kit (plain React and SVG, nothing to install) that holds the camera and the clock, and the agents draw the things of the picture, one file each, beside the chapters of the page. The request here was a one-page site that introduces Matryoshka itself, told as a cartoon. Ten agents drew twelve things and seven parts of the page in 52 seconds, then set them in motion in 80 more. A press on the doll became a memo ("Give this one rosy cheeks and a bigger smile"). It came between the two stages, when no agent was at work, so it waited 19 seconds for one, and that agent was done 8 seconds later. Sped up 3.5×.

<table>
<tr>
<td width="24%" valign="top"><img src="docs/assets/gif/story-phone.gif" width="100%" alt="The same story at a phone's size, scrolled from top to bottom"></td>
<td valign="top"><img src="docs/assets/gif/story-site.gif" width="100%" alt="The finished page on a desktop, scrolled from its first chapter to its last: the doll travels through six scenes"><br><br>
<b>Left:</b> the same page at a phone's size. Each chapter names what must be in view, and the kit frames it for whatever window there is: on a phone the picture takes the top and the words sit under it.<br><br>
<b>Above:</b> the finished page, opened on its own and scrolled from top to bottom. Both recordings play at 2×. The scroll is the clock, so scrolling back runs the story backwards. Everything is drawn in code: no pictures are downloaded. The run took 5 min 48 s of work, 38 pieces and 4.64 USD of usage.</td>
</tr>
</table>

### Rests for free, wakes on a memo · Points at a website

<table>
<tr>
<td width="30%" valign="top"><img src="docs/assets/gif/wake.en.gif" width="100%" alt="A memo arrives while the Worker rests, the Worker is woken, and the memo is done"></td>
<td valign="top"><img src="docs/assets/reference.en.png" width="100%" alt="The nodejs.org page the server photographed, and the app's header changed to match it"><br><br>
<b>Left:</b> after everything was built the Worker went to rest and used nothing. A memo left then woke it (for a moment the memo reads "Waking the resting Worker"), and an agent had the memo 8.5 seconds after it was left (1.5×).<br><br>
<b>Above:</b> that memo said "Look at https://nodejs.org/en and make the header at the top a dark green band like that site". The server photographed the page with Chrome and passed the picture on. The site's own header is white, so the agent kept the dark green the memo asked for, marked the open page with the green of the site's main button, and set the menu beside the name as the site does. 20.8 seconds from memo to change, the wake-up included.</td>
</tr>
</table>

Longer recordings, start to finish, with captions in Korean: [docs/demo/](docs/demo/).

## Measured in live sessions

Thirty-seven live sessions so far, with a script playing the user: most of one small request (a two-screen bakery booking site, usually with its own server), four of a 3D page, two of a scroll story, and three of requests outside both kits (a small game, a sales dashboard, and the scroll story again with its kit turned off). These are what they measured. The comparison with plain Claude Code follows the table.

| | Result | Session |
|---|---|---|
| Agents working at the same moment (ten set) | up to **9** | 14th, 19th |
| A memo on a piece being built: taken / done | **1.9 s / 5.2 s** | 19th |
| A memo on an API request: fixed and checked | **6.8 s** | 15th |
| A memo naming a website: photographed and applied | **12.6 s** | 17th |
| From the develop stage starting to the first agent | 74 s → **28 s** after a fix | 15th → 16th |
| A memo while the Worker rests: woken in | **6.2 s, 8.2 s** | 17th, 19th |
| Permission prompts in the terminal during a build | 2 → **0** after a fix | 17th → 19th |
| Console errors in the workspace | **0** | 17th, 19th |
| Whole run, plan to finish | **5–6 min**, 1.5–1.6 USD of usage | 15th–17th, 19th |
| A memo on a thing in a 3D scene: done | **19 s** | 31st |
| A 3D page with ten agents, plan to finish | **7 min 23 s** of work, 13 pieces, 3.4 USD of usage | 31st |
| A memo on a drawn thing in a scroll story: done | **27 s**, 19 s of it waiting between two stages | 34th |
| A scroll story with ten agents, plan to finish | **5 min 48 s** of work, 38 pieces, 4.6 USD of usage | 34th |

**Against plain Claude Code: 11 change requests against 16 on two tasks it had not seen before, and 4 against 16 once the app was finished, for about four times the usage.** A simulated user with hidden preferences opens each app in a real browser and asks for a change for every item of a checklist that does not hold. The two tasks, a café menu and a calculator that splits a bill, were written after the last change to the product. Their start answers and hidden wishes were drawn by lot with a fixed seed, and the tasks and the code that judges them were committed before the first run. Each was built three times by plain Claude Code and three times by Matryoshka with ten agents (Sonnet), and every request was checked against the session's record before it was counted ([bench/](bench/README.md)).

| | Plain Claude Code | Matryoshka |
|---|---|---|
| **Two new tasks, six runs each** | | |
| Change requests until the user was satisfied | **16** | **11** |
| of them about the look the start questions ask for | 3 | 0 |
| of them made while it was being built | 0 | 7 |
| of them made after it was finished | 16 | 4 |
| First screen visible after | 0.7 min | 1.1 min |
| Whole run | 1.7 min | 3.1 min |
| Usage per run | 0.24 USD | 1.03 USD |
| **Three earlier tasks, nine runs each** | | |
| Change requests until the user was satisfied | 10 | 7 |
| of them made after it was finished | 10 | 1 |
| Usage per run | 0.53 USD | 1.27 USD |

What goes away is what the start questions cover. The user wanted a vivid and bold look. Plain Claude Code, which is not told, built all three menus on a cream background with no strong colour anywhere, and was asked to change it each time. Matryoshka asks before it builds and was not asked once. Wishes nobody could know beforehand, such as the shop's address or a button that copies the result, came up about as often on both sides, 13 and 11. For those, what changes is when. Plain Claude Code shows nothing until it is done, so all 16 requests came afterwards and cost another round. With Matryoshka the user spoke when the design was done, at 1.4 minutes, and 7 of the 11 changes were in the app when the build finished.

Read this as a direction, not as a rate: six and nine runs a side. On tasks this small plain Claude Code is faster as well as cheaper, done in 1.7 minutes against 3.1, and the simulated user answers at once, so a person's time to look and write is not in those minutes. Plain Claude Code is not given the answers to the start questions. One of the twelve new runs was spoiled by a mistake of the judge and is counted as the one request that was real; the bench notes say how that was checked. The earlier tasks are listed apart because the product was changed after seeing them. The first measurement there went the wrong way, 14 against 10: the start questions were asked, but their answers reached only the proxy and never the session that decides the plan and the look.

Automated tests: 257 (`npm run check`), including ten scripted agents driving the bundled server over MCP and the workspace in a real browser, plus 50 for the benchmark harness.

## Quick start

**Requirements:** a recent Claude Code signed in with your account (tested with 2.1.352, 2.1.353, 2.1.357 and 2.1.358), Node.js 20.19+ with npm (22.13+ for apps with a server), and a network connection the first time, to install the app's packages.

```bash
claude plugin marketplace add ggreing/claude-matryoshka
claude plugin install matryoshka@claude-matryoshka
```

To move to a newer version later, run these and restart Claude Code (what changed is in [CHANGELOG.md](CHANGELOG.md)):

```bash
claude plugin marketplace update claude-matryoshka
claude plugin update matryoshka@claude-matryoshka
```

Then, in an empty folder:

```bash
mkdir my-app && cd my-app && claude
```

```
/matryoshka:start "a reservation site for a neighborhood bakery, keep it simple"
```

The workspace opens as its own window if Chrome or Edge is installed, otherwise as a browser tab. It speaks your browser's language (English, Korean, Japanese or Simplified Chinese); switch it at the top right. To keep the terminal quiet while you watch the browser, allow file edits and Matryoshka's tools once, or put this in the project's `.claude/settings.json` (the plugin never changes your settings):

```json
{
  "permissions": {
    "defaultMode": "acceptEdits",
    "allow": ["mcp__plugin_matryoshka_mx__*", "WebFetch", "WebSearch"]
  }
}
```

`/matryoshka:start` with nothing after it picks up the project in the current folder where it left off.

### Settings

| Variable | What it does |
|---|---|
| `MATRYOSHKA_OPEN` | `tab` always opens a browser tab, `none` opens nothing and prints the address |
| `MATRYOSHKA_PREVIEW=off` | Copies, installs and runs nothing; you see the piece board only |
| `MATRYOSHKA_PREVIEW_PORT` | The port for your app's dev server |
| `MATRYOSHKA_PLANNING=quick` | New projects start with the short plan the Worker writes alone, instead of the plan made with you step by step |
| `MATRYOSHKA_REST_AFTER_SEC` | Idle seconds before the Worker rests (180) |
| `MATRYOSHKA_CAPTURE=off` | Takes no pictures of websites named in memos |
| `MATRYOSHKA_CAPTURE_BROWSER` | The browser to take them with |
| `MATRYOSHKA_CHECK_AFTER_MS` | How long an error must stand before it becomes a task (6000) |
| `MATRYOSHKA_TRACE=1` | Writes every call, hook and request to `.matryoshka/trace.jsonl` |

## Privacy and cost

Matryoshka runs inside your Claude Code session. It does not ask for, read or store credentials, and it makes no model calls of its own. Its hooks talk only to its own server on 127.0.0.1. Every model call is one your session makes, so **agents use your plan's usage: ten agents use it roughly ten times as fast as one.** You choose the number, and can change it while they work.

## Limits

- Tried live on small, similar requests only, and every measured run was on Linux.
- A pointer moves when an edit happens, not in between; an agent writing its next change stands still for a while.
- Checks catch what breaks, not what is wrong. An app that runs but does the wrong thing is yours to notice.
- The app's server is for building on your computer: its login is pretend, and it is not meant to go online.
- A 3D scene shows a thing or a place. It is made of shapes, materials and light written in code, with the photographed materials, scanned street things and skies that come with the kit. It has no people: a film with characters, and a photoreal look like a rendered film's, are outside what it makes (both were tried and did not hold up). It was recorded on a machine without a graphics card, so the build looks slower than it is.
- A scroll story is a picture drawn in code as SVG. It does not import images, and it has been built live from one request only, twice.
- A game is drawn in a simple hand: pictures made in code, or made of your own drawings in `sketches/` (optionally redrawn by ComfyUI on your computer, a connection tried only against a stand-in so far), and sounds made in code. It is two-dimensional, and it has not been built in a live session yet: so far one platformer was made by hand on the game kit and played to its end by a script.
- There are four kits: for a 3D scene, for a scroll story, for a game and for a 3D game. Everything else is built on the plain app template by the design guide alone, and the Plan tab says which of the five a plan is built as. A 3D game is built greybox first (plain boxes you can already play, then the art and the light); its kit has been tried with a hand-made game only, not yet in a live session. Outside the kits, one game and one dashboard have been built live, once each.

All of them, with the reasons: [docs/REFERENCE.md#known-limits](docs/REFERENCE.md#known-limits).

## Documents

| | |
|---|---|
| [docs/REFERENCE.md](docs/REFERENCE.md) | Every rule, setting, file and test, and every known limit |
| [docs/PLANNING.md](docs/PLANNING.md) | The full design and the log of every live session (Korean) |
| [docs/CHECKLIST.md](docs/CHECKLIST.md) | How to check it yourself, step by step (Korean) |
| [docs/DESIGN.md](docs/DESIGN.md) | The look of the workspace (Korean) |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version |

## Development

```bash
npm install
npm run check                                # type-check, bundle, tests
claude --plugin-dir /path/to/this/checkout   # use the checkout instead of the installed plugin
```

Rebuild (`npm run build`) after changing anything under `server/src/`; the plugin runs the committed bundle.

## Contributing

Bug reports, fixes, translations and ideas are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how to set the project up, what the checks are and what a pull request needs. To report a problem, [open an issue](https://github.com/ggreing/claude-matryoshka/issues/new/choose). For a first thing to work on, see the issues labelled [good first issue](https://github.com/ggreing/claude-matryoshka/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22good%20first%20issue%22).

## License

MIT. See [LICENSE](LICENSE).

The design guide the agents build by, [skills/build/design.md](skills/build/design.md), is adapted from [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The app template ships the Pretendard, Geist, Instrument, Newsreader, Space Grotesk and Noto Sans fonts, and the story kit the Bricolage Grotesque and Shantell Sans fonts (all SIL Open Font License 1.1), and Lucide icons (ISC). The 3D kit's photographed surfaces, scanned props and skies are from [Poly Haven](https://polyhaven.com) (CC0).

The server's bundle includes [pngjs](https://github.com/pngjs/pngjs) (MIT) and [jpeg-js](https://github.com/jpeg-js/jpeg-js) (BSD-3-Clause, with parts under Apache-2.0) to read and write the pictures made of sketches.
