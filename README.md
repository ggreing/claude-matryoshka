# Matryoshka

A plugin for Claude Code for building an app **without waiting for it**.

With plain Claude Code you describe an app, then wait until the build is finished before you can see it or say what you want changed. Matryoshka turns that wait into something you take part in:

- **Several agents build at the same time.** The main session splits each screen into pieces, and as many agents as you choose (10 by default, 1 to 20) build them in parallel, one file each.
- **You watch it happen.** A workspace in your browser shows the app itself as it is built, updating as each file is saved, with a pointer for every agent on the element it is changing. Beside it: every piece, every agent, and a timeline of what each agent did and when.
- **A memo is a task.** Press the thing you want changed in the live app, write what you want (or pick a quick answer such as "bigger"), and carry on watching. Its number stays on that element. The agent building that file gets it within seconds, or the first agent to finish picks it up. Nothing stops.
- **Decisions do not stop the work either.** When an agent reaches a choice that is yours to make, a small "proxy" model answers in your place. If the proxy was unsure, its choice is applied anyway and put in front of you. Change it, and only that part is rebuilt.

![The workspace while ten agents build a screen](docs/screenshots/workspace.png)

*The real workspace, driven by the real server with ten scripted stand-in agents. Not a recording of a live Claude Code session.*

> **Status: milestones 1, 2 and 4 (an app server) are built. Run in live Claude Code sessions at small scale only: three agents, a two-screen app (six times with its own server, the last with the agent count at ten).**
> The server, the hooks, the workspace, the live preview, the agents' pointers on it, memos left by pressing it, errors that become tasks and the record of a finished project are built and tested against a simulated session (190 tests: ten agents driven over MCP, the workspace driven in a real browser, and a real app installed with npm and served by Vite into it). In eight live sessions with three agents the whole loop held: agents built in parallel in the background, each one's pointer followed its edits on the page, a memo reached the agent building that piece within seconds, the proxy answered the decisions, and a memo left after everything was built brought an agent back. In the eighth, a file broken on purpose became a task nine seconds later and an agent put it right.
> Two recordings of real sessions, sped up: the workspace, with all three memos left by pressing an element of the app, in [docs/demo/live-session.mp4](docs/demo/live-session.mp4) (only the orange dot playing the user and the caption bar were drawn in afterwards), and what the server received meanwhile, call by call, in [docs/demo/server-requests.mp4](docs/demo/server-requests.mp4) (a drawing made from that session's request trace, beside the recording of its workspace).
> What has **not** been run: ten agents working at once (with ten set, a two-screen app split into eight and nine pieces, so at most nine worked together), an interactive session with its permission prompts, and anything but Linux. See [Known limits](#known-limits), and [docs/CHECKLIST.md](docs/CHECKLIST.md) (in Korean) for how to check it yourself.
> When the plan needs one, the app gets a server of its own: Hono and Node's built-in SQLite, running beside the app on your computer only, with its API and every request the app sends shown in the workspace, where a request can take a memo like an element. In one live session (three agents, a booking site whose owner sees the bookings from another computer, 4.5 minutes, 1.08 USD reported) the Worker wrote the shared server files first, an agent built the route in one edit, a booking made in the app was kept by the server, a memo left on that request was handled in six seconds, and an error thrown into the route on purpose came back as a check and was fixed in nine: [docs/demo/live-server.mp4](docs/demo/live-server.mp4). In a second (1.28 USD), a memo that changed what a booking holds went to the Worker, who changed the shared types and table, and the route and the list that use them were told to follow on their own. A call to an address the plan never had did not become a check for the Worker in that session or the next (1.51 USD): first the request was not passed on, then the workspace's own notes, written inside the project folder, counted as edits. With both fixed, the third (1.31 USD) showed it: the check reached the Worker eight seconds after the call. That session also showed a memo marked done whose input field was never added, because the Worker had no way to give the screens their part of it; the Worker can now hand each screen file its part, which is tested but not yet seen in a live session: in the fourth (1.48 USD) the agent changed the form and the list itself before passing on the contract, and the note could be typed in, was kept by the server and showed in the list ([docs/demo/live-memo-contract.mp4](docs/demo/live-memo-contract.mp4)). In the fifth (1.71 USD, ten agents set, eight and nine at work at once), the agent passed the memo on whole, and the Worker, after changing the table and the contract, handed the form, the list and the confirmation their parts, which three agents finished in eight to eleven seconds: [docs/demo/live-ten-agents.mp4](docs/demo/live-ten-agents.mp4). A scripted walk-through is in [docs/demo/app-server.mp4](docs/demo/app-server.mp4) ([docs/PLANNING.md](docs/PLANNING.md), section 19).
> The mock-up the workspace was designed from: [docs/prototype/workspace-v4.mp4](docs/prototype/workspace-v4.mp4) (scripted, not a recording of the product).
> No benchmark has been run, so this README makes no claims about quality or speed. The harness for a first, small one is in [bench/](bench/README.md) (in Korean). It has been checked without a session, including its checklist against the apps earlier sessions built, but not run.

## How it works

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

The pieces that make "no waiting" work:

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
7. **The server runs the app, not the agents.** When design begins, the server copies a pinned template (React, Vite, Tailwind) into the empty folder, installs it, and runs its dev server. Agents only write files, so there are no ten installs and no ten dev servers, and no shell for an agent to ask permission for. The Worker is kept off the shell as well: while it runs the build, a hook turns its shell commands back to the file tools, because a permission prompt would stop the build in a terminal nobody is watching. The app stays a plain Vite project: what the workspace needs from the page (a small script, and a `data-mx` attribute on each element saying where it came from) is added from outside by the dev server the workspace starts. Nothing of it is written into your files, and `npm run dev` serves the app without it.
8. **An error that stays becomes a task.** The dev server reports every file it fails to build, and the page reports errors thrown while it runs. A half-finished file is broken for a few seconds as a matter of course, so an error is only watched at first. It becomes a task when it has stood for six seconds and no agent holds that file, and it goes to the agent that built the file or to the first one free. It is dropped if the next save makes it go away. At most three tries per error, six per file, five open at once. Your memos always come first.
9. **The record is rebuilt from the log.** When you press finish, the workspace shows one page for the whole run: time worked, pieces and who built each, every memo with who fixed it, how long that took and what the agent said, every decision with who made it. Nothing is stored for it. It is put together from `activity.jsonl` each time it is opened, so it is the same after a restart.

The workspace is four cells. Top left: what is being made (the plan, the piece board, and the app itself with a tab per screen). Top right: what is waiting on you, with unsure decisions first, your memos under them, and under those the errors the app reported and who is fixing them. Bottom left: one row per agent, with a bar for each stretch of work, a tick for each edit, and a flag where you left a memo. Bottom right: what was said, including every question to the proxy and its answer.

The plan while the Worker writes it, with a memo on one of its lines, and twenty agents (agents 11 to 20 reuse the ten colours with a hollow mark):

![The plan tab during planning, with a memo being worked on](docs/screenshots/plan.png)
![Twenty agents: the timeline scrolled to agents 11 to 20](docs/screenshots/workspace-20.png)

These are also from the simulated session.

The app in the workspace: the real page at its full height, scaled to fit, at desktop or phone width. Until it is up, the same cell says what it is waiting for, and if it cannot come up, why:

![The app being built, shown in the workspace with a tab per screen](docs/screenshots/preview.png)
![The same app at phone width](docs/screenshots/preview-phone.png)
![What the cell says when the packages could not be installed](docs/screenshots/preview-failed.png)

Leaving a memo by pressing the app: the pressed element is outlined and numbered, the box opens under it, and afterwards each memo's number stays on its element (and on the map) until it is done:

![A link in the app was pressed: its outline, its number and the memo box](docs/screenshots/memo.png)
![Three memos, each with its number on the element it was left on](docs/screenshots/memo-pins.png)

An error that stayed: it is listed under the memos, and the Worker says in the conversation that an agent is being sent. Then the record tab part-way through a run:

![A build error listed under the memos as a check](docs/screenshots/check.png)
![The record tab: time worked, counts, and each piece with who built it](docs/screenshots/record.png)

In all of these the app is a small four-screen fixture served by the real dev server; the agents beside it are the scripted ones.

The full design, in Korean: [docs/PLANNING.md](docs/PLANNING.md). The look of the workspace: [docs/DESIGN.md](docs/DESIGN.md).

## Requirements

- A recent Claude Code, signed in with your own account (run with version 2.1.352; background subagents and hooks inside subagents are required)
- Node.js 20.19 or later (on Node 22: 22.12 or later), with npm. The preview's dev server (Vite 8) needs it. An app with a server needs Node 22.13 or later; on an older Node the app is built without one.
- A network connection the first time a project is built, to install the app's packages

Matryoshka runs inside your Claude Code session. It does not ask for, read, or store credentials, and it makes no model calls of its own. Its hooks talk only to its own server on 127.0.0.1: which file an agent edits and, to find the line, the first 200 characters of the text being replaced, which the server uses once and does not keep. Every model call is one your Claude Code session makes, so **agents use your plan's usage: ten agents use it roughly ten times as fast as one.** You choose the number and can change it while they work.

## Try it

Install the plugin once. Claude Code fetches it from npm (`claude-matryoshka`):

```bash
claude plugin marketplace add ggreing/claude-matryoshka
claude plugin install matryoshka@claude-matryoshka
```

(Inside Claude Code the same is `/plugin install matryoshka --marketplace ggreing/claude-matryoshka`.) Then, in an empty folder:

```bash
mkdir my-app && cd my-app
claude
```

Then, in Claude Code:

```
/matryoshka:start "a reservation site for a neighborhood bakery, keep it simple"
```

The workspace opens: as a window of its own if Chrome or Edge is installed, otherwise as a tab in your default browser. (`MATRYOSHKA_OPEN=tab` always opens a tab, `MATRYOSHKA_OPEN=none` opens nothing and the address is printed in Claude Code.) Two things keep the terminal quiet afterwards:

- Press **Shift+Tab** once to accept file edits without being asked (subagents inherit the mode).
- The first time a Matryoshka tool asks for permission, choose **always allow**.

Or put both in the project's `.claude/settings.json` yourself. The plugin never changes your permission settings. `WebFetch` and `WebSearch` in the list let agents open a website you give as a reference in a memo without asking first; leave them out to be asked.

```json
{
  "permissions": {
    "defaultMode": "acceptEdits",
    "allow": ["mcp__plugin_matryoshka_mx__*", "WebFetch", "WebSearch"]
  }
}
```

The workspace is currently in Korean.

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
| `template-backend/` | The server an app gets when its plan has an API: Hono routes under `backend/routes/`, a SQLite database rebuilt from `schema.sql` and `seed.ts` when the schema changes, local only |
| `server/src/preview.ts` | Copies the template, installs it, runs and stops the dev server, and reports why when it cannot |
| `server/preview/runner.mjs` | The separate process that runs the project's own Vite, marks each element with the file and lines it came from, adds the page's side of the conversation with the workspace, and reports failed builds, saves and errors on the page. It also runs the app's server, restarts it when its files change, and keeps each request the app sends to it |
| `server/src/open.ts` | Opens the workspace as an app window or a tab |
| `server/ui/` | The workspace (no build step, no dependencies) |
| `server/test/scenario.ts` | A scripted project with stand-in agents, for the browser checks and for looking at the workspace without Claude Code |
| `server/dist/index.mjs` | The bundled server, committed so the plugin runs without `npm install` |

Project state lives in `.matryoshka/` inside your project folder: `state.json` (including each agent's stretches of work, which the timeline draws), `activity.jsonl` (who did what, when; the record is built from it), `decisions.jsonl` (who decided what) and, when asked for, `trace.jsonl`.

## Development

```bash
npm install
npm run check   # type-check, tests, bundle
claude --plugin-dir /path/to/this/checkout   # use the checkout in place of the installed plugin
```

The npm package holds only what the plugin runs (`files` in `package.json`): the committed bundle, the hooks, skills and agents, the workspace, the preview runner and the two app templates. It has no dependencies.

The tests include an end-to-end run that drives the bundled server the way Claude Code does: MCP over stdio for the Worker, ten agents and the proxy, the hook script for what Claude Code would report, and the HTTP API for the user.

The preview has three files of tests. `preview.test.ts` plays npm and the dev server with two small scripts, so every way it can go (install fails, port taken, server dies, install cut short) is checked in a moment and offline. `preview-e2e.test.ts` runs the bundle from an empty folder to a served app with the real npm and the real Vite; it needs the network the first time and skips itself, after checking that the failure is reported as such, where npm cannot install.

`backend.test.ts` runs a small bakery app's real server (Hono, SQLite) through the runner: requests and their bodies, a failing route with its file and line, a server that cannot start, a request sent while it restarts, emptying the data and sending a request again.

Twenty-three more tests open the workspace in a real browser against the real server and press what a user would press: ten with ten and twenty scripted agents, thirteen with the preview (a small real app, edited on disk while the page is open, with edit events sent as the hooks would send them, pressed to leave memos whose numbers must then follow their elements, broken on purpose to see that an error that stays gets an agent and one that the next save removes does not, and the API tab of an app with a server). They need Playwright, which is not a dependency of this project, and are skipped where it is missing:

```bash
npm i --no-save playwright && npx playwright install chromium
MX_SHOTS=shots npx vitest run server/test/ui.test.ts server/test/preview-ui.test.ts   # MX_SHOTS keeps a picture of each state
```

Rebuild (`npm run build`) after changing anything under `server/src/`, since the plugin runs the bundle.

## Known limits

- **The app server has been run live once,** on an app with a single group of endpoints. In that run the owner's page was locked by a code kept in a file the browser loads, and the screen did not say it was only a test; the instructions now require that, but have not been run since. Added after that run, and so far tested with stand-in agents only: when the Worker changes a type, a client function or a table, each piece that uses it gets a task to follow the change; and an address the server does not answer becomes a check (for the route's agent when the plan has it, for the Worker when it does not). The server is for building on your computer, not for putting online: its login is pretend, and the project's `backend/README.md` says so.
- **Run live with three agents only.** Eight sessions of the same small request (a two-screen bakery site), headless (`claude -p`) on Linux, with a script pressing the workspace as the user. What they showed, what broke and what was changed is in [docs/PLANNING.md](docs/PLANNING.md), section 17. Still open: whether ten plugin-provided subagents start in the background at once and what that costs; how many permission prompts an interactive session shows; how many times in a row a stopping subagent can be told to continue (the agents never needed it); other kinds of requests; changing a decision, pausing and resuming in a live session.
- **What a run cost.** Each of those sessions took three to four minutes (the eighth seven and a half, most of the difference spent waiting, see the next point) and Claude Code reported 0.9 to 1.2 USD for it (the API-equivalent figure; on a subscription it is that much of your plan's usage). Ten agents on a larger app will cost several times that.
- **The Worker can let a request to start an agent pass.** In the eighth session the server asked the Worker to start an agent for an error, and the Worker went back to waiting without starting one. The error was fixed three and a half minutes after it appeared, 2.5 seconds of which were the fix. The server now asks again after 45 seconds instead of 120, ends the Worker's wait at that moment and says it more firmly. That change is covered by a test but has not been run live.
- **Checks see what breaks, not what is wrong.** A build error carries its file and line. An error thrown on the page carries the file when the browser gives one, and no line; one with no file is listed but forgotten at the next save of any file. Only errors on the screen the workspace is showing are seen. An app that runs but does the wrong thing is yours to notice. In a live session only a build error has been tried.
- **Waiting costs a little.** The Worker's wait returns every 100 seconds (Claude Code moves longer MCP calls to the background) and is called again, which is one small model turn each time: about 56k cached input tokens re-read, measured at 1 to 1.5% of a whole session per wait. After 3 idle minutes the Worker rests, which costs nothing: a background hook (`asyncRewake`) holds on to the workspace and wakes the session the moment you leave a memo. Waking was checked in an interactive session of Claude Code 2.1.353, also 11 minutes after it went idle; not yet in a full live run. In `claude -p` there is no session left to wake. A Claude Code too old to know `asyncRewake` would run the hook as an ordinary Stop hook, so the Worker's turn would not end until a memo comes (untested; Esc lets you type in the meantime).
- **A memo that needed no change still reads "고쳤습니다" (fixed).** The agent's summary under it says what it found; the status does not yet tell the two apart.
- **A pointer moves when an edit happens, not in between.** Claude Code's hooks run when a tool is called, so while an agent is writing its next change (tens of seconds) its pointer stands where it last edited. A piece written whole in one go is pointed at as a whole; single elements are pointed at when an agent changes lines of an existing file. A line outside the markup (imports, logic) points at the whole piece.
- **The app can go blank for a few seconds while it is being built.** An agent changes a file in several edits, and between two of them the code may not run. The workspace says so over the page, and the app comes back with the next save.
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
- Error messages from the server are in English; the workspace shows them after a Korean lead-in.

## License

MIT. See [LICENSE](LICENSE).
