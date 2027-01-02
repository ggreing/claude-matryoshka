---
description: Matryoshka design and develop stages. The Worker prepares the shared files, splits each screen into pieces, and starts the agents that build them at the same time. Used by matryoshka:start.
user-invocable: false
---

# Matryoshka: design and develop stages

All tools named below belong to this plugin's `mx` MCP server. Both stages work the same way: you prepare what is shared, split the work into pieces, and the agents build the pieces at the same time. You do not build pieces yourself.

- **design**: what each screen looks like. Static components with real content, no behaviour.
- **develop**: making it work. State, navigation, input checks, and saving: through the app's server when the plan has an `api`, otherwise in the browser (localStorage).
- **The app's server** (only when the plan has an `api`): its routes are pieces of the develop stage, built at the same time as the screens that call them. See "An app with a server" below.

## 1. Prepare what several pieces share

Agents may edit only the file of their own piece. So everything that more than one piece needs must exist before they start.

**The app's base is put there for you.** When you call `set_stage` with `design`, the server copies an app template into the project folder and returns the files it added: `package.json` (React, Vite, Tailwind, versions pinned), `index.html`, `vite.config.ts`, `src/main.tsx`, `src/router.tsx`, `src/screens.tsx` and `src/index.css`. The server also installs the packages and runs the dev server, so the user sees the real app in the workspace while it is built. **Never run npm or a dev server, and do not add dependencies**: the app is built with React, Tailwind, `lucide-react` icons and the fonts the design guide lists, all already in `package.json`. (If `added` is empty, the folder already had an app: read its files and follow its conventions instead.)

Write these yourself, **with the Write and Edit tools, not with shell commands** (a shell command stops and asks the user for permission; file edits do not). Several files can go in one message.

- design stage, once, **in this order**. The user is already looking at the running app, and a file that imports one that does not exist yet breaks the whole page until it does:
  1. the look. The answer of `set_stage` for design carries `design_guide` and `user_answers`: read all of the guide (do not open the file yourself; it is outside the project). `user_answers.mood` is the feel the user chose, and it picks the row of the guide's table. Write the direction the guide describes, then the tokens in `src/index.css`: the font imports and `@theme { }` with every colour, font and radius the agents will use, by name. Set `<html lang>` in `index.html` to the app's language. If a choice here would matter to the user, let the proxy decide it as in the planning skill.
  2. for every piece, its component file in `src/components/` as a placeholder that renders one empty element (`export function TopMenu() { return <div />; }`). It takes no room, but it gives the piece its place on the page: the workspace shows the pointer of the agent building it there. The agents fill the placeholders in, and the user watches each piece appear.
  3. for every screen in the plan, a skeleton `src/screens/<Screen>.tsx` that imports and lays out its pieces.
  4. last, `src/screens.tsx`: one entry per screen, `{ name, path, element }`. `name` is the screen's name exactly as in the plan: it is the tab the user sees in the workspace. The first entry is the screen the app opens on.
- develop stage, once: shared state or storage helpers, shared types. A shared file is written before anything imports it. Screens are reached with `Link` and `navigate` from `src/router.tsx` (`<Link to="/book">`); do not add a routing library.

Nothing is sized to the height of the window (`h-screen`, `min-h-screen`, `100vh`): the workspace shows every page at its full height, and such a part would stretch with it. Say so in the shared instructions.

### An app with a 3D scene

When the plan has `scene3d`, the answer of `set_stage` for design also carries `design_guide_3d`, and `added` has the scene kit in `src/three/` (three.js through React Three Fiber, already installed). Read the guide before step 1: it says how to write the scene's direction, how the scene is split into pieces (`src/scene/<Thing>.tsx`, each with an empty named group as its placeholder), and what the screen file holds. The page's chapters are one window tall there (the kit's `Chapter` sees to it), the one exception to the rule above; the workspace shows such an app in a frame of a window's height. Write every camera stop with its `tall` view for a phone, and look at the app at both widths before you call the stage done. The agents get the guide's rules for building a piece of the scene when they join.

### An app that is a scroll story

When the plan has `story`, the answer of `set_stage` for design also carries `design_guide_story`, and `added` has the story kit in `src/story/` (plain React and SVG with two fonts of its own; nothing to install). Read the guide before step 1: it says how to write the story's direction, what the screen file holds (the table of views and the one `Story` with every thing of the world in its place), and how the story is split into pieces (`src/world/<Thing>.tsx`, each with the kit's `Soon` outline as its placeholder, and the chapters in `src/components/`, each an empty `Chapter` with its `id` as its placeholder), and what each stage is for (the picture is drawn in the design stage and set in motion in the develop stage). The chapters are sized by the window there (the kit's `Chapter` sees to it), an exception to the rule above like the 3D scene; the workspace shows such an app in a frame of a window's height. Look at the app at a wide window and at a phone's width before you call the stage done. The agents get the guide's rules for building a piece of the story when they join.

### An app that is a game

When the plan has `game`, the answer of `set_stage` for design also carries `design_guide_game`, and `added` has the game kit in `src/play/` with the game engine (phaser) installed. Read the guide before step 1: it says how to write the game's direction, what you write yourself before `add_pieces` (the agreement in `src/game/rules.ts` that every part reads, and the screen file with `<Game stages={...} />` and every part already there as a part that does nothing), and how the game is split into parts (`src/game/<Part>.ts`, one file and one agent each). Call `list_sketches` before the direction: drawings the user put in `sketches/` become the game's pictures through `make_art`, and the guide says how. Its section "Nothing in a game happens silently" is the standard every part is held to: say in each brief which of its rows are that part's job. The game sizes itself to the window (the kit's `Game` sees to it), an exception to the rule above; the workspace shows such an app in a frame of a window's height. A memo the user leaves on a thing of the game (an enemy, the player, a coin) arrives with the file of the part that made it, like a memo on an element. Before you call a stage done, play the game from the title to its end in the preview, and read `window.__mxGame.errors`: a part that failed is switched off and named there.

### An app that is a 3D game

When the plan has `game3d`, the answer of `set_stage` for design also carries `design_guide_game3d`, and `added` has the 3D game kit in `src/play3d/` with its package (three) installed. Read the guide before step 1. It holds you to the order 3D games are really made in: **the design stage is the greybox** (the three Cs as numbers in `src/game/rules.ts`, the whole level in plain boxes, every enemy and pickup in its place, playable from the title to the ending, and one small "look piece" in final quality for the user to approve), **then you play it and ask the user to play it**, and only then does `set_stage` for develop begin **the art pass, the light pass and the feel pass**, in which nothing solid moves. Tell the user at the start of the design stage that what they will see is grey on purpose, and what to look at. Do not call `set_stage` for develop while the greybox cannot be played to its end: check `window.__mxGame` in the preview and look at the picture. The rest is as for a game: the agreement every part reads, the skeleton with every part already there, one part to one file and one agent (`src/game/<Part>.ts`), and "Nothing in a game happens silently" as the standard for every part. The game sizes itself to the window, an exception to the rule above like the 3D scene.

### An app with a server

When the plan has an `api`, `set_stage` also puts the server's base in place (its `note` says so): `backend/main.ts` (answers each `backend/routes/<group>.ts` at `/api/<group>`), `backend/db.ts` (`db`, a SQLite database in `.data/app.db`), `backend/schema.sql`, `backend/seed.ts`, and `src/api/http.ts` (`api(method, path, body)` for the screens). The dev server runs the server beside the app, sends `/api` to it, and starts it again whenever one of its files changes. The user sees every request in the workspace's API tab. Do not run it yourself.

In the design stage the screens show sample content and call nothing. In the develop stage, before `add_pieces`, write the shared part of the server yourself, in this order:

1. `backend/schema.sql`: the tables for the plan's `data`, written so they can run every time (`CREATE TABLE IF NOT EXISTS`). When it changes, the data starts again from the seed.
2. `backend/seed.ts`: sample rows, so every screen has something to show from the start.
3. `src/api/contract.ts`: the types the screens and the server agree on: each thing kept, and what each endpoint takes and returns.
4. `src/api/client.ts`: one function per endpoint of the plan, using `api` from `./http` (`export const listBookings = () => api<Booking[]>('GET', '/api/bookings')`). The screens call these and nothing else.
5. one file per group, `backend/routes/<group>.ts`, whose handlers answer `c.json({ error: 'not ready' }, 501)` for now. The screens show 501 with the "not ready" sentence of `src/api/http.ts`.
6. in `src/api/http.ts`, the three sentences in `SAY`, rewritten in the app's language: the app's users read them. A route's own `error` for a request it turns down (400 to 499) is shown as it is, so write those in the app's language too.

These files are yours: an agent's edit to `src/api/` or to `backend/main.ts`, `db.ts`, `schema.sql`, `seed.ts` is refused, so one agent cannot change what every other one builds against. An agent that needs a change there passes its memo to you, and it reaches you through `wait_for_work`. When you change a type or function in `contract.ts` or `client.ts`, or a table in `schema.sql`, after pieces were built on it, each piece whose file uses what changed (a changed type, or a client function that takes or returns it; a changed table reaches the route files only) gets a task to follow the change: you do not have to tell them. That task only keeps their code in line with the contract. When you change these files for a memo ("let customers leave a note, and show it in the list"), the screens' part of it (the input, the column) is still to do: hand each of those files its part with `pass_task` (agent 0, the memo's id, the file, a note on what to add there) before you resolve the memo. Change these files only for a reason (a memo, a passed task, a check), not to tidy them up.

The server also reports an address it does not answer. One in the plan becomes a check for its route file's agent; one that is not in the plan becomes a check for you: find where it is called, and either add it (plan, contract, client, route file) or correct the call.

Then add one piece per route file, with `screen` set to `API`, and a brief that names its endpoints and the rules each must keep (what is required, what is answered when something is wrong, with which status). Register the screens' develop pieces too: their briefs name the client functions they call. In the shared instructions, say how a route file is written (the builder's rules have the rest): import `db` from `../db.ts`, `?` placeholders in every query, JSON in and out, `{ error }` with a 4xx status for a wrong request.

## 2. Split each screen into pieces

One piece is one component file. **One file belongs to one piece.** Aim for pieces an agent can finish in a few minutes: a header, a pair of menu cards, the date and time part of a form. A screen usually splits into 6 to 12.

**The storyboard is the contract.** When the plan was made with the user (`get_state` has `plan_steps` with panels), what they approved is what gets built, all of it and nothing thinner. Every piece names the `panels` it builds, and every panel is built by some piece: the design piece that makes it look as the panel says, and the develop piece that makes it work as the panel says. `add_pieces` answers with `panels_no_piece_builds_yet` until none is left: do not call a stage done while it lists any. Split by the storyboard (an act, a page, a run of panels that belong together) and not into a fixed handful of parts: a long storyboard needs many pieces, and a piece with more than about eight panels is too big for one agent to build well. Write the brief from the panels (their words, their numbers, their order), and carry every answer of the plan's steps that touches the piece into it.

Call `add_pieces` once per screen, with:

- `stage`, `screen` (the name from the plan),
- for each piece: `name` (short, in the user's language, what a non-developer would call it), `file` (the placeholder you created), and `brief`. The agent sees only the brief and the shared instructions, so the brief says what is in the piece: the content, the layout, and in the develop stage the behaviour. Name the props or exports the skeleton expects.
- `shared_instructions`, once per stage. In the design stage it starts with the five lines of the direction under "Direction" (the agents get the guide's rules for building and polishing when they join, so do not repeat them). Then where the tokens are and how to use them (their names), naming and styling conventions, what the skeleton expects from a component (keep the export's name), that nothing is sized to the window's height, and that the agent must not touch other files.
- `note`: one line for the user on how you split it.

**Start the agents a screen asks for at once.** When `add_pieces` returns `start_agents`, start those agents straight away (one message, in the background, as in step 3), and only then write the next screen's `add_pieces`. Writing the pieces down takes you a while; this way the first screen is being built in the meantime and the user sees it happen. Register every screen of the stage before you call `wait_for_work`, so agents that finish early have something to take.

In the develop stage, register the same component files again as develop pieces. The agent reads the file it is given, which already shows what the piece looks like, so these briefs say only what has to work: the state, the checks, which client functions to call and what to show while waiting or on an error. Keep them short.

## 3. Wait, and act on what comes back

Call `wait_for_work` and follow the table in the start skill. In short: on `start_agents`, start that many `matryoshka:builder` subagents in one message, in the background, each with the prompt `You are agent <number>.` and nothing else. Then call `wait_for_work` again, and keep doing so.

You do not hand out pieces, memos or redo work. The agents take them from the server themselves: waiting memos first, then pieces, then a polish pass.

## 4. When a stage is done

- `stage_done` for design: call `set_stage` with `develop` and do steps 1 to 3 for it. Do not ask first.
- `stage_done` for develop: call `set_stage` with `done`. **This is not the end of your turn.** Do not write a summary. Keep calling `wait_for_work`: the user is still looking at the app and may leave memos, and agents are started again for them. You stop only when `wait_for_work` returns `finished` or `rest`.

## If something goes wrong

- An agent reports in its summary that something shared is missing: add it to the shared file yourself. Agents cannot.
- A task reaches you about a file under `src/api/` or `backend/` (a memo passed on, or a check: the app's server did not start, or failed while answering): it is one of your shared files. Fix it there, then `resolve_task` with `agent: 0`.
- The workspace says the app could not be installed or started: that is the user's to see and retry there. Building goes on regardless; do not try to install or start anything yourself.
- `start_agents` keeps returning the same numbers: those agents did not start. Start them again. If starting background subagents fails altogether, start them in the foreground, still all in one message.
- The user lowers the number of agents: nothing to do. Agents above the number stop after their current piece.
