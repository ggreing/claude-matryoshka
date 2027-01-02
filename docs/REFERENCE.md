# Matryoshka reference

The long version of the [README](../README.md): how each part works, every setting, what is in the repository, how it is tested, and every known limit.

## How it works, in detail

```
You ── /matryoshka:start "a bakery reservation site"
         │
         ▼
Claude Code main session = the Worker          Your browser = the workspace
  writes the plan                                 the plan as it is written
  splits each screen into pieces  ─────────────▶  the piece board: who builds what
  starts agents 1..N in the background            the app itself, live, a tab per screen
                                                  a timeline row per agent
         │                                        your memos, and decisions the proxy was unsure about
         ▼                                                  │
Agents 1..N (subagents), one file each                      │ memo / changed decision
  loop: next_task → build → finish → next_task ◀────────────┘
  ask the proxy subagent when a choice is the user's
         │
         ▼
Matryoshka server (local, MCP + HTTP on 127.0.0.1)
  hands out work: waiting memos first, then pieces, then a polish pass
  knows which agent is editing which file, and at which line (reported by Claude Code hooks)
  refuses an edit to a file another agent is editing
  puts the app template in the folder, installs it, runs its dev server ──▶ the preview
```

### The plan comes first, and it is made with the user

Planning is the longest and the most important part of the work, and unless the user chooses otherwise it is done with them:

- The Worker writes the plan **one step at a time** with `plan_step`: a title, what it worked out (for the user to read and correct), and at least one question. The workspace's Plan tab shows the step with a place to answer, a place for a note, and two buttons: approve, or send the answers without approving. `wait_for_answers` blocks until the user does one of them.
- **At least ten steps**, following how such things are really made: purpose, audience, references, core idea, scope and length, structure, content, storyboard, rules and systems, look, sound and motion, data and limits, how it is built. The planning skill says what each means for a site, a game and a story told in time.
- **A step that needs more goes deeper**: steps `4-1`, `4-2`, … under step 4, each with its own questions. A step the user answered without approving is written again or deepened. There is no limit to how many.
- **The storyboard**: a step can carry `panels`, each one moment as the user meets it (`where`, `sees`, `does`, `feels`, `words`, `seconds`). A game's panels add up to its play time; a site has one for every section and every state.
- **The gate**: `set_stage` refuses to leave planning until there are ten top-level steps and every step, the ones under them included, is approved by the user. After that the plan is closed, and a change is a memo.
- **What was planned is what is built**: `add_pieces` takes the `panels` each piece builds and answers with the panels no piece builds yet; `next_task` gives the agent its panels word for word, and where a brief and a panel differ the panel wins.

The quick plan of earlier versions is still there: "The Worker alone" on the start sheet (or `MATRYOSHKA_PLANNING=quick` before starting Claude Code) has the Worker write a short plan by itself, with the proxy settling its decision points, and go on without waiting. A project begun before this stays on the quick plan.

The pieces that make "no waiting" work once the plan stands:

1. **One file, one piece.** The Worker splits along component files and writes the shared files itself first, so ten agents can edit at once without colliding. A hook refuses an edit to a file another agent holds.
2. **Agents pull their own work.** After each piece an agent asks the server for the next thing. Waiting memos come before waiting pieces, so a memo is picked up by whoever finishes first. A memo about a file that is still being built goes to the agent building it, and an agent that finds its memo needs such a file passes the memo on instead of closing it.
3. **The proxy judges blind, and never blocks.** It does not see what the asking agent would pick. Its self-reported confidence is not trusted alone: a choice counts as sure only if it clears a threshold for the decision's impact and, for anything that matters, agrees with the asker's hidden recommendation. Unsure choices are applied and shown, not held.

   | Impact | Confidence needed | If the proxy and the asker disagree |
   |---|---|---|
   | low | 0.60 | the proxy's choice stands, noted |
   | medium | 0.70 | applied, shown to you as unsure |
   | high | 0.85 | applied, shown to you as unsure |

4. **The Worker stays up.** Instead of ending its turn it waits on the server, so a memo left ten minutes later still finds someone to start an agent for it. A hook sends it back to waiting if it tries to end its turn before you press finish.
5. **A pointer is an edit, drawn.** An agent has no mouse: it edits files. A hook reports the file and where in it each edit begins; the dev server marks every element of the app with the file and lines it came from; the workspace puts the agent's pointer on the element from that line, drags a box open around it when the edit starts and flashes it when the edit ends. The place and the moment are real. Only the glide between two places is drawn. A save is drawn too: what it added appears an element at a time, in the order it is written, with its words typed out, and the pointer of whoever saved it goes from one element to the next. The app itself is untouched; only its showing is held back, for about two seconds a piece. Agents working on another screen, or on a file that draws nothing, are listed beside the app instead.
6. **A press is a memo on that element.** While the view is set to "memo" (the default), a press in the app does not reach the app. The page tells the workspace which element it was, by the same file-and-lines mark the pointers use, and the memo keeps that mark with the element's tag and first words. The agent is told which element the user pressed, and the memo's number finds the element again after the file changes: same file and tag, the same words if any still has them, otherwise the nearest lines. If it is gone, the memo says so. Set the view to "use" and the app is an app again.
7. **The server runs the app, not the agents.** When design begins, the server copies a pinned template (React, Vite, Tailwind) into the empty folder, installs it, and runs its dev server. The dev server has the template's packages ready from its start, so the first piece to import an icon does not make it load the page again. Agents only write files, so there are no ten installs and no ten dev servers, and no shell for an agent to ask permission for. The Worker is kept off the shell as well: while it runs the build, a hook turns its shell commands back to the file tools, because a permission prompt would stop the build in a terminal nobody is watching. The app stays a plain Vite project: what the workspace needs from the page (a small script, and a `data-mx` attribute on each element saying where it came from) is added from outside by the dev server the workspace starts. Nothing of it is written into your files, and `npm run dev` serves the app without it.
8. **An error that stays becomes a task.** The dev server reports every file it fails to build, and the page reports errors thrown while it runs. A half-finished file is broken for a few seconds as a matter of course, so an error is only watched at first. It becomes a task when it has stood for six seconds and no agent holds that file, and it goes to the agent that built the file or to the first one free. It is dropped if the next save makes it go away. At most three tries per error, six per file, five open at once. Your memos always come first.
9. **The record is rebuilt from the log.** When you press finish, the workspace shows one page for the whole run: time worked, pieces and who built each, every memo with who fixed it, how long that took and what the agent said, every decision with who made it. Nothing is stored for it. It is put together from `activity.jsonl` each time it is opened, so it is the same after a restart.

The workspace is four cells. Top left: what is being made (the plan, the piece board, and the app itself with a tab per screen). Top right: what is waiting on you, with unsure decisions first, your memos under them, and under those the errors the app reported and who is fixing them. Bottom left: one row per agent, with a bar for each stretch of work, a tick for each edit, and a flag where you left a memo. Bottom right: what was said, including every question to the proxy and its answer.

The plan while the Worker writes it, with a memo on one of its lines, and twenty agents (agents 11 to 20 reuse the ten colours with a hollow mark):

![The plan tab during planning, with a memo being worked on](screenshots/plan.png)
![Twenty agents: the timeline scrolled to agents 11 to 20](screenshots/workspace-20.png)

These are also from the simulated session.

The app in the workspace: the real page at its full height, scaled to fit, at desktop or phone width. Until it is up, the same cell says what it is waiting for, and if it cannot come up, why:

![The app being built, shown in the workspace with a tab per screen](screenshots/preview.png)
![The same app at phone width](screenshots/preview-phone.png)
![What the cell says when the packages could not be installed](screenshots/preview-failed.png)

Leaving a memo by pressing the app: the pressed element is outlined and numbered, the box opens under it, and afterwards each memo's number stays on its element (and on the map) until it is done:

![A link in the app was pressed: its outline, its number and the memo box](screenshots/memo.png)
![Three memos, each with its number on the element it was left on](screenshots/memo-pins.png)

An error that stayed: it is listed under the memos, and the Worker says in the conversation that an agent is being sent. Then the record tab part-way through a run:

![A build error listed under the memos as a check](screenshots/check.png)
![The record tab: time worked, counts, and each piece with who built it](screenshots/record.png)

In all of these the app is a small four-screen fixture served by the real dev server; the agents beside it are the scripted ones.

### An app with a 3D scene

When the request is for a 3D page, the plan carries `scene3d`, and from the design stage on the app has three.js, React Three Fiber and post-processing (pinned) and a scene kit in `src/three/`.

- **One thing of the scene is one piece**, in `src/scene/`, as one part of the page is one piece in `src/components/`. The screen file and the kit are the Worker's.
- **The kit composes the picture.** A camera stop says where the camera stands round the subject (`angle`, `lift`), which `side` of the window the subject is on and how much of it it fills. The kit measures the subject's group by its points and frames it for the window: beside the words on a wide one, above them on an upright one. The haze begins beyond the subject, and a chapter's words fade while the page travels to the next chapter.
- **The scene cannot be covered.** The canvas lies behind the page, so the Stage puts the page's colour on the root and clears the background of the body and of whatever it is inside.
- **Memos on things.** A press in the workspace casts a ray into the scene; the thing it meets is found in the source by the mark the dev server put on it, and the memo goes to the piece of that file. Things move, so a press at the place where the mouse came to rest takes the thing that was outlined there.
- **The workspace shows it as a window**, not as a whole page: scroll, and the camera travels. At phone width it is shown with a phone's proportions.
- Everything in the scene is written in code. No models or textures are downloaded.

### An app that is a game

When the request is for a game in 3D, the plan carries `game3d`, and from the design stage on the app has three.js installed and a 3D game kit in `src/play3d/`. Such a game is built in the order studios build them: the design stage is the greybox (the level in plain boxes, playable from the title to the ending, with one small piece in its final look), it is played, and the develop stage is the art pass, the light pass and the feel pass, in which nothing solid moves. The guide is `skills/build/design-game3d.md`.

When the request is for a game to play, the plan carries `game`, and from the design stage on the app has the game engine installed and a game kit in `src/play/`.

- **Stages and parts.** A game is `<Game stages={{ title: [...], play: [...] }} />`. A stage is a list of parts, and a part is one file with a name and `preload`, `create` and `update`: the level, the player, a kind of enemy, the HUD. One part is one agent's piece.
- **Parts do not import each other.** They meet in the `world`: named groups of things, the level's grid, the player, a store of numbers, and words said from one part and heard by another. What every part must agree on is in `src/game/rules.ts`, written by the Worker first.
- **A part that fails is switched off, not the game.** It is reported by its name, and the rest plays on.
- **The feel is in the kit.** A camera that looks ahead of the player, the pause on a blow, knockback, a swing's arc, dust, bursts, numbers that fly up, and a mover that forgives a late or early jump. The guide holds every part to answering each event three ways: on the thing, on the screen, and in sound.
- **A memo on a thing of the game finds its part.** The preview tells each part the file and lines it is written in, and the kit lays an unseen mark with that over everything the part adds to the scene. Pressing an enemy in memo mode leaves the memo on the file that makes that enemy, and the pointer of the agent writing a part stands on that part's things. Under the game, in the workspace only, is a test bar: pause, slow, no harm, and a button to start each stage.
- **The user's sketches become the pictures.** Drawings put in `sketches/` (PNG or JPEG: a scan, a photo of paper) are listed by `list_sketches` and made into pictures by `make_art`: the paper is taken away (also where a photo is darker on one side), the drawing is cut to its edges and sized, and a row of poses becomes the frames of an animation. They are written to `public/art/` with a record in `art.json`. Nothing but Node is needed. When ComfyUI runs on the same computer (`MATRYOSHKA_COMFY_URL`, by default `http://127.0.0.1:8188`), `make_art` can first have it redraw the sketch as an illustration: with the first checkpoint it has (`MATRYOSHKA_COMFY_MODEL` for another) and an image-to-image graph, or with a workflow of the user's own exported in API format to `sketches/workflow.json`, in which every LoadImage, `{prompt}`, `{negative}` and seed is filled in. It makes candidates; `pick` changes which is used.
- **The game says how it stands** in `window.__mxGame`: the stage, the state, where the player and the moving things are, the numbers, the level, and the parts that failed. A script can play the game from that.

### An app that is a scroll story

When the request is for a page whose animation follows the scroll, the plan carries `story`, and from the design stage on the app has a story kit in `src/story/`. It adds no package: the kit is plain React, SVG and CSS, with two fonts of its own. A plan that has `scene3d` as well is a 3D page, and gets that kit alone.

- **One picture, fixed to the window, behind the page.** The `Story` draws one SVG that fills the window. The page's chapters scroll over it, and the scroll is the clock: it takes the camera along a way, from one chapter's view to the next without a cut. Scrolled back, everything runs backward.
- **One thing of the world is one piece**, in `src/world/`, as one chapter of the page is one piece in `src/components/`. The screen file holds the table of views and the places of the things; it and the kit are the Worker's.
- **A view says what must be seen**, not where the camera is: the middle of it, how wide and how tall it is, and where the traveller stands in it. The kit frames it for the window: beside the chapter's words on a wide one, above them on a phone. What travels with the reader is kept inside the window, and on a phone the size of a chapter's heading is the kit's, so the words fit their panel. The sky's colour is blended from one chapter's to the next.
- **A placeholder has the thing's room.** Before a thing is drawn, its file holds the kit's `Soon`: a dashed outline of the room it will take, with its name. An empty `Chapter` already has its length. So the picture is laid out and the camera travels from the first minute.
- **Everything moves from one loop.** A thing reads the story's clock in `useTick` (`arrive`, `leave` and `near` for a chapter, `time` for what moves by itself, `usePlace` for its own place and speed) and puts its parts in a pose with `move`. Nothing in the drawing is animated by CSS, so nothing runs ahead of the scroll, and a reader who asked for less motion gets a still picture that still travels.
- **The picture is drawn in the design stage and set in motion in the develop stage.** The same files are registered for both.
- **Memos on drawn things.** A drawing is one SVG made of several files, so a press goes to the part that was pressed: the nearest group that a piece's file drew, by the mark the dev server put on it. A press on the empty sky or the ground is a memo for the Worker.
- **The workspace shows it as a window**, as it does a 3D page. The pointer of an agent whose thing stands further along the way waits at that edge of the page until the camera gets there, and a memo's number is hidden while its thing is out of the picture.
- **One thing's error stays its own.** A thing that throws while it is drawn, as when an agent is part-way through its file, is left out of the picture until the file is saved again. The rest stays, and the error still reaches the checks.
- Everything in the picture is drawn in code. No images, drawings or animation files are downloaded.

The full design, in Korean: [docs/PLANNING.md](PLANNING.md). The look of the workspace: [docs/DESIGN.md](DESIGN.md).

## Settings

When the design stage begins, the app appears in the workspace. The first time takes as long as `npm ci` takes on your connection. Set `MATRYOSHKA_PREVIEW=off` before starting Claude Code to keep the server from copying, installing or running anything (you then see the piece board only), and `MATRYOSHKA_PREVIEW_PORT` to choose the app's port.

A memo can point at a website ("https://nodejs.org/en 처럼 버튼을 바꿔 주세요"). The server first takes a picture of that page with the Chrome or Edge on your computer (headless, a fresh profile each time, at most 30 seconds), saves it in `.matryoshka/refs/`, and gives it to the agent with the memo, which looks at it before changing anything. `WebFetch` alone reads a page's words, not its look. `MATRYOSHKA_CAPTURE=off` takes no pictures; `MATRYOSHKA_CAPTURE_BROWSER` names another browser.

To see what the server is asked, set `MATRYOSHKA_TRACE=1`. It then writes one line to `.matryoshka/trace.jsonl` for every tool call from the Worker and the agents, every hook report from Claude Code, every request from the workspace, every state it pushes to the workspace and every build the dev server reports. Texts are cut to 80 characters, the instructions given to agents are left out, and the workspace's token is removed. `MATRYOSHKA_CHECK_AFTER_MS` changes how long an error must stand before it becomes a task (6000 by default).

## What is in the box

| Path | What it is |
|---|---|
| `skills/start`, `skills/planning`, `skills/build` | The procedure the Worker follows |
| `agents/builder.md` | The agent that builds pieces (`model: sonnet`, runs in the background, no shell) |
| `agents/proxy.md` | The proxy (`model: haiku`, limited to two tools) |
| `hooks/mx-hook.mjs`, `hooks/hooks.json` | Reports edits to the server, refuses edits to another agent's file, delivers memos, keeps agents and the Worker going while work remains, sends the Worker's shell commands back to the file tools while it builds |
| `hooks/guard-write.mjs` | Keeps file writes inside the project folder |
| `server/src/store.ts` | Project state and every rule: who gets which work, who owns which file, what happens to a memo |
| `server/src/verdict.ts` | The verdict rules for the proxy's answers, as one pure function |
| `server/src/tools.ts`, `http.ts` | The MCP tools for the models, the HTTP API for the browser, the endpoint for the hooks |
| `server/src/record.ts` | Builds the record of a run from the activity log |
| `server/src/trace.ts` | The request trace, off unless asked for |
| `template/` | The app every project starts from: React 19, Vite 8, Tailwind 4, TypeScript, every version pinned, with a small router and a list of screens |
| `template-3d/` | What an app gets when its plan has a 3D scene: three.js, React Three Fiber and post-processing pinned on top of the template's packages, and the scene kit in `src/three/` (stage, camera path, materials, parts, shapes, motion). |
| `template-story/` | What an app gets when its plan is a scroll story: the story kit in `src/story/` (the stage and the camera, the clock, the views, motion, drawing parts, the page's chapters and bar) and its two fonts. No packages. |
| `template-game3d/` | What an app gets when its plan is a 3D game: the app template's packages with three.js added, and the 3D game kit in `src/play3d/` (the game as an element of the page, parts and the world they share with bodies, solids and ground, keys, the camera, levels drawn as letters, shapes, surfaces, sky and light made in code, a HUD, sound, and the effects and the mover that give a game its feel). |
| `template-game/` | What an app gets when its plan is a game: the app template's packages with the game engine (Phaser) added, and the game kit in `src/play/` (the game as an element of the page, parts and the world they share, keys, level grids, pictures and sound made in code, and the effects and movers that give a game its feel). |
| `template-backend/` | The server an app gets when its plan has an API: Hono routes under `backend/routes/`, a SQLite database rebuilt from `schema.sql` and `seed.ts` when the schema changes, local only |
| `server/src/preview.ts` | Copies the template, installs it, runs and stops the dev server, and reports why when it cannot |
| `server/preview/runner.mjs` | The separate process that runs the project's own Vite, marks each element with the file and lines it came from, adds the page's side of the conversation with the workspace, and reports failed builds, saves and errors on the page. It also runs the app's server, restarts it when its files change, and keeps each request the app sends to it |
| `server/src/open.ts` | Opens the workspace as an app window or a tab |
| `server/ui/` | The workspace (no build step, no dependencies) |
| `server/test/scenario.ts` | A scripted project with stand-in agents, for the browser checks and for looking at the workspace without Claude Code |
| `server/dist/index.mjs` | The bundled server, committed so the plugin runs without `npm install` |
| `scripts/release-check.mjs` | What `npm publish` runs first: one version everywhere, every file the plugin reads in the package, LF line endings |
| `scripts/smoke.mjs` | A start of the plugin without the test runner (`npm run smoke`): the built server, the workspace, an app from the template, the hooks as Claude Code runs them, and a memo that wakes the Worker. It runs on the Node it is started with |
| `.github/workflows/check.yml` | What GitHub runs on every pull request and every push to `main`: install, the benchmark's own tests, `npm run check`, and that no file is left changed; and, in a job of its own on Node 20.19.0, `npm run smoke` |

Project state lives in `.matryoshka/` inside your project folder: `state.json` (including each agent's stretches of work, which the timeline draws), `activity.jsonl` (who did what, when; the record is built from it), `decisions.jsonl` (who decided what) and, when asked for, `trace.jsonl`.

## Development

How to report a bug or send a change, and what a change needs, is in [CONTRIBUTING.md](../CONTRIBUTING.md).

```bash
npm install
npm run check   # type-check, bundle, tests
npm run smoke   # a start of the plugin on the Node you have, in a few seconds
claude --plugin-dir /path/to/this/checkout   # use the checkout in place of the installed plugin
```

GitHub runs the same on every pull request and every push to `main` (`.github/workflows/check.yml`): on Node 22 with the tests that open the workspace in a real browser, and on Node 24 without, as on a fresh clone. The run fails as well when it leaves a file changed, so a bundle that was not built again from its source, or a lockfile out of step with `package.json`, does not go in unnoticed. The benchmark's own tests run before the browser is installed, because with one they also judge thirty-five small apps, which takes a long time.

A third job is for the oldest Node the plugin allows, 20.19.0. The tests cannot run there, because the test runner needs Node 22, so the job runs `scripts/smoke.mjs`: it starts the committed bundle, fetches the workspace and its files, has an app copied from the template, installed and served, runs the hook script as Claude Code does (a write outside the project is refused, an edit reaches the server), ends the Worker's turn, leaves a memo and waits for the waker to wake it, and sees the app go down with the server. It is one path through the plugin: a function Node 20 lacks on a line this path does not run goes unnoticed. A test (`release.test.ts`) keeps the job's Node the same as the lower bound in `engines`.

The npm package holds only what the plugin runs (`files` in `package.json`): the committed bundle, the hooks, skills and agents, the workspace, the preview runner and the three app templates. It has no dependencies.

The tests include an end-to-end run that drives the bundled server the way Claude Code does: MCP over stdio for the Worker, ten agents and the proxy, the hook script for what Claude Code would report, and the HTTP API for the user.

The preview has three files of tests. `preview.test.ts` plays npm and the dev server with two small scripts, so every way it can go (install fails, port taken, server dies, install cut short) is checked in a moment and offline. `preview-e2e.test.ts` runs the bundle from an empty folder to a served app with the real npm and the real Vite; it needs the network the first time and skips itself, after checking that the failure is reported as such, where npm cannot install.

`backend.test.ts` runs a small bakery app's real server (Hono, SQLite) through the runner: requests and their bodies, a failing route with its file and line, a server that cannot start, a request sent while it restarts, emptying the data and sending a request again.

Twenty-eight more tests open the workspace in a real browser against the real server and press what a user would press: thirteen with ten and twenty scripted agents, fifteen with the preview (a small real app, edited on disk while the page is open, with edit events sent as the hooks would send them, given its first icon to see that the page is not loaded again for it, pressed to leave memos whose numbers must then follow their elements, broken on purpose to see that an error that stays gets an agent and one that the next save removes does not, and the API tab of an app with a server). They need Playwright, which is not a dependency of this project, and are skipped where it is missing:

```bash
npm i --no-save playwright && npx playwright install chromium
MX_SHOTS=shots npx vitest run server/test/ui.test.ts server/test/preview-ui.test.ts   # MX_SHOTS keeps a picture of each state
```

Rebuild (`npm run build`) after changing anything under `server/src/`, since the plugin runs the bundle.

### Releasing a version

The version is written in `package.json`, `package-lock.json`, `.claude-plugin/plugin.json` and `server/src/index.ts`, and so in the bundle. What changed goes into [CHANGELOG.md](../CHANGELOG.md).

`npm publish` runs `scripts/release-check.mjs` first (`npm run release:check` runs it by hand). It needs Node alone, and stops the publish when the versions disagree, when the bundle was built from another version, when a file the plugin reads at run time is missing or left out of `files`, when the changelog has no entry for the version, or when a text file has Windows line endings (0.3.0 went out with those). `release.test.ts` runs the same check on the repository and on a copy with one thing wrong at a time.

If the upload itself answers `E404` (on the `PUT`), npm does not take you for an owner of the package: the login ran out, or it is another account. `npm login`, then publish again.

`.claude-plugin/marketplace.json` names the version on npm that an install fetches. It is moved to a new version only after that version is published; before that, installs would fail.

To try what `npm pack` made before publishing it, unpack it and point the bundle tests at it:

```bash
mkdir -p /tmp/pack && npm pack --pack-destination /tmp/pack && tar -xzf /tmp/pack/claude-matryoshka-*.tgz -C /tmp/pack
MX_BUNDLE=/tmp/pack/package/server/dist/index.mjs npx vitest run server/test/integration.test.ts server/test/scene.test.ts server/test/preview-e2e.test.ts server/test/shutdown.test.ts
```

## Known limits

- **The app server has been run live once,** on an app with a single group of endpoints. In that run the owner's page was locked by a code kept in a file the browser loads, and the screen did not say it was only a test; the instructions now require that, but have not been run since. Added after that run, and so far tested with stand-in agents only: when the Worker changes a type, a client function or a table, each piece that uses it gets a task to follow the change; and an address the server does not answer becomes a check (for the route's agent when the plan has it, for the Worker when it does not). The server is for building on your computer, not for putting online: its login is pretend, and the project's `backend/README.md` says so.
- **Run live thirty-seven times, all on small requests.** Most sessions built the same kind of app (a two-screen bakery booking site, most with its own server), five a photographer's portfolio site, four a 3D page, two a scroll story, and three a request outside both kits (a game, a dashboard, and the scroll story with its kit turned off). All ran on Linux, with a script pressing the workspace as the user. The first sixteen were headless (`claude -p`), the rest interactive in a terminal. With ten agents set on the two-screen app, at most nine worked at once, because it splits into eight or nine pieces. What each showed, what broke and what was changed is in [PLANNING.md](PLANNING.md), section 17 (in Korean). Still open: larger requests that keep ten agents busy, other kinds of apps, Windows and macOS, changing a decision and pausing in a live session.
- **What a run cost.** The recent sessions took about five minutes and Claude Code reported 1.5 to 1.8 USD each (the API-equivalent figure; on a subscription it is that much of your plan's usage). A larger app keeps more agents busy for longer and costs several times that.
- **A scroll story has been built live from one request, twice.** Both sessions built the same page, an introduction to Matryoshka in English, with ten agents; whether another subject comes out as well is not known. The page of the second session was left as the session made it, and has small flaws: a sign partly covered by the thing in front of it, install commands that wrap inside a word, and three small dolls half shown where one chapter stops. An agent does not see what it drew, so such things are the user's to see and to leave a memo on. The two sessions reported 4.25 and 4.64 USD of usage, more than the four 3D sessions (2.51 to 3.43). That one thing's error stays its own is tested with stand-in pieces only: no thing threw while it was drawn in the second session. On the recording machine, which has no graphics card, the finished page scrolled at about 51 frames a second at 1440×900 and 59 at a phone's size; it was not measured on a real computer.
- **A memo left between two stages waits for the next stage's agents.** In the 34th session a memo on a drawn thing arrived five seconds after the last piece of the design stage was done, when no agent was at work. An agent of the develop stage took it as its first job 18.7 seconds after it was left, and was done 8.4 seconds later.
- **The Worker can let a request to start an agent pass.** In the eighth session the server asked the Worker to start an agent for an error, and the Worker went back to waiting without starting one. The error was fixed three and a half minutes after it appeared, 2.5 seconds of which were the fix. The server now asks again after 45 seconds instead of 120, ends the Worker's wait at that moment and says it more firmly. That change is covered by a test but has not been run live.
- **Checks see what breaks, not what is wrong.** A build error carries its file and line. An error thrown on the page carries the file when the browser gives one, and no line; one with no file is listed but forgotten at the next save of any file. Only errors on the screen the workspace is showing are seen. An app that runs but does the wrong thing is yours to notice. In a live session only a build error has been tried.
- **Waiting costs a little.** The Worker's wait returns every 100 seconds (Claude Code moves longer MCP calls to the background) and is called again, which is one small model turn each time: about 56k cached input tokens re-read, measured at 1 to 1.5% of a whole session per wait. After 3 idle minutes the Worker rests, which costs nothing: a background hook (`asyncRewake`) holds on to the workspace and wakes the session the moment you leave a memo. Waking was checked in interactive sessions of Claude Code 2.1.353: 11 minutes after the session went idle, and in two full runs, where a memo woke the Worker in 6.2 and 8.2 seconds. In `claude -p` there is no session left to wake. A Claude Code too old to know `asyncRewake` would run the hook as an ordinary Stop hook, so the Worker's turn would not end until a memo comes (untested; Esc lets you type in the meantime).
- **A memo that needed no change still reads "고쳤습니다" (fixed).** The agent's summary under it says what it found; the status does not yet tell the two apart.
- **A pointer moves when an edit happens, not in between.** Claude Code's hooks run when a tool is called, so while an agent is writing its next change (tens of seconds) its pointer stands where it last edited. A piece written whole in one go is pointed at as a whole; single elements are pointed at when an agent changes lines of an existing file. A line outside the markup (imports, logic) points at the whole piece.
- **The app can go blank for a few seconds while it is being built.** An agent changes a file in several edits, and between two of them the code may not run. The workspace says so over the page, and the app comes back with the next save.
- **A package path the templates do not use is prepared when a piece first imports it.** The dev server has the templates' packages ready when it starts: the icons, and for a 3D scene three.js, React Three Fiber, the effects, and the three files under `three/examples/` that the kit uses. The first import of another path, a different file under `three/examples/` say, makes it prepare that one then, and it can load the app again, blank for a moment, as it did for the icons before they were added to that list.
- **Pointers need the template's toolchain.** Elements are marked with the parser that ships with the project's Vite 8. In another Vite project where it is missing, the app still shows and agents are listed beside it instead.
- **A memo's element is found again by a rule of thumb.** Same file and tag, then the same words, then the nearest lines (within twelve). If an agent rewrites both the words and the place, the number can end up on a neighbour of the same kind or the memo can read "위치 없음" (place gone) though the element is still there. The memo's words and the agent's summary are never lost.
- **An element drawn by a component belongs to the file that uses it only if the component hands its props on.** The template's `Link` does. For one that does not, a press lands in the component's own file and the memo goes there.
- **One of a list.** When the pressed element is one of several drawn by the same lines, the agent is told how many and which, and to change the shared markup when the memo is about looks. That instruction was added after the seventh live session, in which an agent singled out the pressed button by its id. In the eighth, a memo on the first of eight time buttons made the agent change the markup they share. The recording of the workspace is of the seventh and also predates two smaller changes (the memo box now opens under the pressed element, and no focus ring is left around the app afterwards).
- **Pressing with the keyboard reaches only what takes focus** (links, buttons, fields). For anything else use "memo on this screen" or the memo box.
- **The preview shows each page at its full height,** so the cell scrolls and the page does not. Anything sized to the window height (`h-screen`, `100vh`) stretches with it, and the workspace says so when it sees it; fixed elements sit at the top or bottom of the whole page. The template and the agents' instructions avoid both.
- **The server installs only what it chose.** It runs `npm ci --ignore-scripts` for the template's pinned packages. If you change the dependencies, it stops installing for you and says to run `npm install` yourself. A folder that already holds a project that is not a Vite app is left alone, with no preview.
- **Opening the workspace as an app window is untested on real machines.** Finding Chrome or Edge is tested; whether the window appears on your system is not. The preview was run on Linux only so far.
- On Windows, an install that is interrupted may leave an npm child process behind.
- **A memo reaches a busy agent at its next report or edit, or when its piece ends,** not instantly.
- **Files shared by several pieces have no owner.** One file per piece keeps agents apart, but two agents each fixing a memo that is not tied to a piece could both edit a shared file (tokens, global styles) around the same time. The Worker writes shared files before the agents start, and agents are told to leave them alone unless a memo needs it.
- The pause button stops new work from being handed out. An agent in the middle of a piece finishes it.
- The server cannot tell callers apart: agents pass their own number, and nothing stops the Worker from calling `submit_choices` itself. The skills tell it not to.
- The write guard covers Claude Code's file-writing tools, not shell commands (the builder agent has no shell). It switches off when you press finish.
- The workspace is tested against scripted agents that act every few seconds. With three real agents the timeline read well; how ten rows read at real speed (bar lengths, the five-minute window) is still to be seen.
- The timeline's axis is time since the project started. A project resumed after Claude Code was closed shows the closed time as an empty stretch. The record's "time worked" leaves out every gap of more than two minutes instead.
- **The record cannot be exported or replayed,** and after finish in a headless session (`claude -p`) the server ends with the session, so the workspace then shows its last state and says the session has ended.
- Agents rarely used the `report` tool in live sessions, so the conversation cell shows little from them beyond questions to the proxy and memos taken and done.
- The server writes its messages in English. The workspace shows those listed in `server/ui/said.js` in its own language, and any other, such as an error in a compiler's words, as it is.
