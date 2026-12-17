# Matryoshka

A plugin for Claude Code for building an app **without waiting for it**.

With plain Claude Code you describe an app, then wait until the build is finished before you can see it or say what you want changed. Matryoshka turns that wait into something you take part in:

- **Several agents build at the same time.** The main session splits each screen into pieces, and as many agents as you choose (10 by default, 1 to 20) build them in parallel, one file each.
- **You watch it happen.** A workspace in your browser shows who is building what, live.
- **A memo is a task.** Point at a piece, write what you want changed, and carry on watching. The first agent to finish picks it up. Nothing stops.
- **Decisions do not stop the work either.** When an agent reaches a choice that is yours to make, a small "proxy" model answers in your place. If the proxy was unsure, its choice is applied anyway and put in front of you. Change it, and only that part is rebuilt.

![The workspace while ten agents build a screen](docs/screenshots/workspace.png)

*The real workspace, driven by the real server with ten stand-in agents. Not a recording of a live Claude Code session.*

> **Status: milestone 1 of 3, not yet run in a live Claude Code session.**
> The server, the hooks and the workspace are built and tested against a simulated session (88 tests, including ten agents driven over MCP). What has **not** been verified is the part only a real session can show: that Claude Code runs ten plugin-provided subagents in the background as documented, how much subscription usage that costs, and how the prompts behave. See [Known limits](#known-limits).
> The live preview with per-agent pointers is milestone 2. What it will look like: [docs/prototype/live-workspace-demo-v3.mp4](docs/prototype/live-workspace-demo-v3.mp4) (a scripted mock-up, not a recording of the product).
> No benchmark has been run, so this README makes no claims about quality or speed.

## How it works

```
You ── /matryoshka:start "a bakery reservation site"
         │
         ▼
Claude Code main session = the Worker          Your browser = the workspace
  writes the plan                                 the plan as it is written
  splits each screen into pieces  ─────────────▶  the piece board: who builds what
  starts agents 1..N in the background            your memos and their progress
         │                                        decisions the proxy was unsure about
         ▼                                                  │
Agents 1..N (subagents), one file each                      │ memo / changed decision
  loop: next_task → build → finish → next_task ◀────────────┘
  ask the proxy subagent when a choice is the user's
         │
         ▼
Matryoshka server (local, MCP + HTTP on 127.0.0.1)
  hands out work: waiting memos first, then pieces, then a polish pass
  knows which agent is editing which file (reported by Claude Code hooks)
  refuses an edit to a file another agent is editing
```

The pieces that make "no waiting" work:

1. **One file, one piece.** The Worker splits along component files and writes the shared files itself first, so ten agents can edit at once without colliding. A hook refuses an edit to a file another agent holds.
2. **Agents pull their own work.** After each piece an agent asks the server for the next thing. Waiting memos come before waiting pieces, so a memo is picked up by whoever finishes first. A memo about a file that is still being built goes to the agent building it.
3. **The proxy judges blind, and never blocks.** It does not see what the asking agent would pick. Its self-reported confidence is not trusted alone: a choice counts as sure only if it clears a threshold for the decision's impact and, for anything that matters, agrees with the asker's hidden recommendation. Unsure choices are applied and shown, not held.

   | Impact | Confidence needed | If the proxy and the asker disagree |
   |---|---|---|
   | low | 0.60 | the proxy's choice stands, noted |
   | medium | 0.70 | applied, shown to you as unsure |
   | high | 0.85 | applied, shown to you as unsure |

4. **The Worker stays up.** Instead of ending its turn it waits on the server, so a memo left ten minutes later still finds someone to start an agent for it.

A memo being worked on while the rest carry on, and a decision the user changed after the proxy made it (both from the simulated session, with stand-in agents):

![Two memos, one done and one in progress](docs/screenshots/memos.png)
![A decision changed by the user; only that part is rebuilt](docs/screenshots/decision.png)

The full design, in Korean: [docs/PLANNING.md](docs/PLANNING.md). The look of the workspace: [docs/DESIGN.md](docs/DESIGN.md).

## Requirements

- A recent Claude Code, signed in with your own account (written against the documentation as of version 2.1.351; background subagents and hooks inside subagents are required)
- Node.js 20 or later

Matryoshka runs inside your Claude Code session. It does not ask for, read, or store credentials, and it makes no model calls of its own. Every model call is one your Claude Code session makes, so **agents use your plan's usage: ten agents use it roughly ten times as fast as one.** You choose the number and can change it while they work.

## Try it

```bash
git clone https://github.com/ggreing/claude-matryoshka matryoshka
mkdir my-app && cd my-app
claude --plugin-dir ../matryoshka
```

Then, in Claude Code:

```
/matryoshka:start "a reservation site for a neighborhood bakery, keep it simple"
```

Your browser opens the workspace. Two things keep the terminal quiet afterwards:

- Press **Shift+Tab** once to accept file edits without being asked (subagents inherit the mode).
- The first time a Matryoshka tool asks for permission, choose **always allow**.

Or put both in the project's `.claude/settings.json` yourself. The plugin never changes your permission settings.

```json
{
  "permissions": {
    "defaultMode": "acceptEdits",
    "allow": ["mcp__plugin_matryoshka_mx__*"]
  }
}
```

The workspace is currently in Korean.

## What is in the box

| Path | What it is |
|---|---|
| `skills/start`, `skills/planning`, `skills/build` | The procedure the Worker follows |
| `agents/builder.md` | The agent that builds pieces (`model: sonnet`, runs in the background, no shell) |
| `agents/proxy.md` | The proxy (`model: haiku`, limited to two tools) |
| `hooks/mx-hook.mjs`, `hooks/hooks.json` | Reports edits to the server, refuses edits to another agent's file, delivers memos, keeps agents and the Worker going while work remains |
| `hooks/guard-write.mjs` | Keeps file writes inside the project folder |
| `server/src/store.ts` | Project state and every rule: who gets which work, who owns which file, what happens to a memo |
| `server/src/verdict.ts` | The verdict rules for the proxy's answers, as one pure function |
| `server/src/tools.ts`, `http.ts` | The MCP tools for the models, the HTTP API for the browser, the endpoint for the hooks |
| `server/ui/` | The workspace (no build step) |
| `server/dist/index.mjs` | The bundled server, committed so the plugin runs without `npm install` |

Project state lives in `.matryoshka/` inside your project folder: `state.json`, `activity.jsonl` (who did what, when) and `decisions.jsonl` (who decided what).

## Development

```bash
npm install
npm run check   # type-check, tests, bundle
```

The tests include an end-to-end run that drives the bundled server the way Claude Code does: MCP over stdio for the Worker, ten agents and the proxy, the hook script for what Claude Code would report, and the HTTP API for the user.

Rebuild (`npm run build`) after changing anything under `server/src/`, since the plugin runs the bundle.

## Known limits

- **Not yet run in a live Claude Code session.** The skills, the agent prompts and the hook wiring follow the Claude Code documentation, but the models' behaviour and the points the documentation leaves open are untested. The open points, to be checked first ([docs/PLANNING.md](docs/PLANNING.md), section 14): whether ten plugin-provided subagents really start in the background at once; whether context added by a hook inside a subagent reaches that subagent (memos also travel through tool results, which does not depend on this); how many times in a row a stopping subagent can be told to continue; how many permission prompts appear on first use; how much usage ten agents cost.
- **Waiting costs a little.** The Worker's wait returns every 100 seconds (Claude Code moves longer MCP calls to the background) and is called again, which is one small model turn each time. After 15 idle minutes the Worker rests, and typing anything in the terminal wakes it.
- **No live preview yet.** The workspace shows the piece board, not the app. Run the app yourself (`npm install && npm run dev` in the project folder) to see it. The preview, the per-agent pointers and click-to-memo are milestone 2.
- **A memo reaches a busy agent at its next report or edit, or when its piece ends,** not instantly.
- **Files shared by several pieces have no owner.** One file per piece keeps agents apart, but two agents each fixing a memo that is not tied to a piece could both edit a shared file (tokens, global styles) around the same time. The Worker writes shared files before the agents start, and agents are told to leave them alone unless a memo needs it.
- The pause button stops new work from being handed out. An agent in the middle of a piece finishes it.
- The server cannot tell callers apart: agents pass their own number, and nothing stops the Worker from calling `submit_choices` itself. The skills tell it not to.
- The write guard covers Claude Code's file-writing tools, not shell commands (the builder agent has no shell). It switches off when you press finish.
- The workspace has no automated tests of its own. It was checked by hand against a simulated run at three window sizes.
