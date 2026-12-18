---
description: Matryoshka planning stage. The Worker writes the plan while the user watches it grow, and the proxy settles the decision points. Used by matryoshka:start.
user-invocable: false
---

# Matryoshka: planning stage

All tools named below belong to this plugin's `mx` MCP server. You write the plan alone: it is short and everything in it depends on everything else. The agents start in the design stage.

The user may not have answered the preference questions yet. Do not wait for them. The proxy works from the request alone until they do.

## 1. Write the plan, in the open

Work out from the user's request:

- a one-sentence summary of the service,
- the screens, in the order a user moves through them (five at most for a first version),
- the features, each marked `must` or `excluded`. List notable things you are leaving out as `excluded` so the user can see them,
- for each requirement in the user's request, how the plan reflects it (`checks`).

Call `save_plan` as soon as you have the summary and the screens, and again each time you add to it. The user watches the plan appear, so an early partial plan is better than a late complete one.

The app will be a React front end (Vite, Tailwind) with no backend. Anything that needs a server (payments, accounts, shared data) is mocked or stored in the browser. Plan within that.

## 2. Let the proxy settle the decision points

A decision point is a place where reasonable users would choose differently and the choice changes what gets built. Four at most.

Good: whether booking needs a login, whether payment is included, how a menu is laid out.
Not decision points: anything with one sensible answer, and anything technical (libraries, state management, file layout). Decide those yourself.

Do not settle such a point silently. When you are about to list something under `excluded` that people often expect in this kind of product (a login, payment, a screen for the owner), that is a decision point: put it to the proxy instead of deciding it yourself. The user sees every decision in the workspace and can change it with one click; a choice you made alone they never see. A plan with no decision point at all is rare. If you found none, look again at what you left out.

1. Call `open_decisions` with `agent: 0` and every decision point at once: a question a non-developer can answer, 2 to 4 options with keys `A` to `D` and a short `tradeoff` each, `impact` (`high` if undoing it later means redoing much of the app, `low` if cosmetic, otherwise `medium`), and your `recommendation`.
2. Run the `matryoshka:proxy` subagent. Its prompt is exactly `Decide: <the ids in for_proxy, comma separated>`. Nothing else.
3. Call `read_decisions` with the ids. Build the plan on what was chosen, even where the proxy was unsure: the user sees those decisions and can change them later. If it returns `waiting`, the user asked to be consulted: call it again.

Update the plan to match and call `save_plan`.

## 3. Go on

Do not wait for approval. Call `wait_for_work` once with `timeout_sec: 1` to pick up anything the user left while you were planning (`tasks_for_you`: apply, `save_plan`, `resolve_task` with `agent: 0`). Then call `set_stage` with `design` and continue with the `matryoshka:build` skill.

A memo or a changed planning decision can still arrive later, through `wait_for_work`. Then: update the plan, `save_plan`, and if pieces already built are affected, say in the `resolve_task` summary what has to change. The user can point at those pieces with memos.
