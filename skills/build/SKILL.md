---
description: Matryoshka design and develop stages. The Worker prepares the shared files, splits each screen into pieces, and starts the agents that build them at the same time. Used by matryoshka:start.
user-invocable: false
---

# Matryoshka: design and develop stages

All tools named below belong to this plugin's `mx` MCP server. Both stages work the same way: you prepare what is shared, split the work into pieces, and the agents build the pieces at the same time. You do not build pieces yourself.

- **design**: what each screen looks like. Static components with real content, no behaviour.
- **develop**: making it work. State, navigation, input checks, saving to localStorage or mocks.

## 1. Prepare what several pieces share

Agents may edit only the file of their own piece. So everything that more than one piece needs must exist before they start.

**The app's base is put there for you.** When you call `set_stage` with `design`, the server copies an app template into the project folder and returns the files it added: `package.json` (React, Vite, Tailwind, versions pinned), `index.html`, `vite.config.ts`, `src/main.tsx`, `src/router.tsx`, `src/screens.tsx` and `src/index.css`. The server also installs the packages and runs the dev server, so the user sees the real app in the workspace while it is built. **Never run npm or a dev server, and do not add dependencies**: the app is built with React and Tailwind alone. (If `added` is empty, the folder already had an app: read its files and follow its conventions instead.)

Write these yourself, **with the Write and Edit tools, not with shell commands** (a shell command stops and asks the user for permission; file edits do not). Several files can go in one message.

- design stage, once, **in this order**. The user is already looking at the running app, and a file that imports one that does not exist yet breaks the whole page until it does:
  1. the design tokens (colours, type, spacing) in `src/index.css`, inside `@theme { }`. Choose them from the plan and the user's mood preference. If a choice here would matter to the user, let the proxy decide it as in the planning skill.
  2. for every piece, its component file in `src/components/` as a placeholder that renders one empty element (`export function TopMenu() { return <div />; }`). It takes no room, but it gives the piece its place on the page: the workspace shows the pointer of the agent building it there. The agents fill the placeholders in, and the user watches each piece appear.
  3. for every screen in the plan, a skeleton `src/screens/<Screen>.tsx` that imports and lays out its pieces.
  4. last, `src/screens.tsx`: one entry per screen, `{ name, path, element }`. `name` is the screen's name exactly as in the plan: it is the tab the user sees in the workspace. The first entry is the screen the app opens on.
- develop stage, once: shared state or storage helpers, shared types. A shared file is written before anything imports it. Screens are reached with `Link` and `navigate` from `src/router.tsx` (`<Link to="/book">`); do not add a routing library.

Nothing is sized to the height of the window (`h-screen`, `min-h-screen`, `100vh`): the workspace shows every page at its full height, and such a part would stretch with it. Say so in the shared instructions.

## 2. Split each screen into pieces

One piece is one component file. **One file belongs to one piece.** Aim for pieces an agent can finish in a few minutes: a header, a pair of menu cards, the date and time part of a form. A screen usually splits into 6 to 12.

Call `add_pieces` once per screen, with:

- `stage`, `screen` (the name from the plan),
- for each piece: `name` (short, in the user's language, what a non-developer would call it), `file` (the placeholder you created), and `brief`. The agent sees only the brief and the shared instructions, so the brief says what is in the piece: the content, the layout, and in the develop stage the behaviour. Name the props or exports the skeleton expects.
- `shared_instructions`, once per stage: where the tokens are and how to use them, naming and styling conventions, what the skeleton expects from a component (keep the export's name), that nothing is sized to the window's height, and that the agent must not touch other files.
- `note`: one line for the user on how you split it.

Register every screen of the stage before you start waiting, so agents that finish early have something to take.

In the develop stage, register the same component files again as develop pieces, with briefs that say what has to work.

## 3. Wait, and act on what comes back

Call `wait_for_work` and follow the table in the start skill. In short: on `start_agents`, start that many `matryoshka:builder` subagents in one message, in the background, each with the prompt `You are agent <number>.` and nothing else. Then call `wait_for_work` again, and keep doing so.

You do not hand out pieces, memos or redo work. The agents take them from the server themselves: waiting memos first, then pieces, then a polish pass.

## 4. When a stage is done

- `stage_done` for design: call `set_stage` with `develop` and do steps 1 to 3 for it. Do not ask first.
- `stage_done` for develop: call `set_stage` with `done`. **This is not the end of your turn.** Do not write a summary. Keep calling `wait_for_work`: the user is still looking at the app and may leave memos, and agents are started again for them. You stop only when `wait_for_work` returns `finished` or `rest`.

## If something goes wrong

- An agent reports in its summary that something shared is missing: add it to the shared file yourself. Agents cannot.
- The workspace says the app could not be installed or started: that is the user's to see and retry there. Building goes on regardless; do not try to install or start anything yourself.
- `start_agents` keeps returning the same numbers: those agents did not start. Start them again. If starting background subagents fails altogether, start them in the foreground, still all in one message.
- The user lowers the number of agents: nothing to do. Agents above the number stop after their current piece.
