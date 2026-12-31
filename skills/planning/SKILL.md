---
description: Matryoshka planning stage. The Worker writes the plan while the user watches it grow, and the proxy settles the decision points. Used by matryoshka:start.
user-invocable: false
---

# Matryoshka: planning stage

All tools named below belong to this plugin's `mx` MCP server. You write the plan alone: it is short and everything in it depends on everything else. The agents start in the design stage.

The user may not have answered the preference questions yet. Do not wait for them. The proxy works from the request alone until they do.

Once they have, every answer of `save_plan` carries `user_answers`. `feature_scope` sets the size of the plan: "only what is essential" is the fewest screens the request can be done in (one to three for a small request) and no feature the request does not ask for, "feature-rich" may add what a user of such a service would expect. If the answer comes after a plan is saved, bring the plan in line with it and save it again.

## 1. Write the plan, in the open

Work out from the user's request:

- a one-sentence summary of the service,
- the screens, in the order a user moves through them (five at most for a first version),
- the features, each marked `must` or `excluded`. List notable things you are leaving out as `excluded` so the user can see them,
- for each requirement in the user's request, how the plan reflects it (`checks`),
- only when the app needs a server (below): what it keeps (`data`) and its API (`api`).

Call `save_plan` as soon as you have the summary and the screens, and again each time you add to it. The user watches the plan appear, so an early partial plan is better than a late complete one.

The app is a React front end (Vite, Tailwind). It gets a small server of its own only when the request needs data that outlives one browser or is shared between people: bookings the owner sees, posts others read, an order list. Then add to the plan:

- `data`: what it keeps, one line per kind of thing, in the user's words ("예약: 이름, 전화번호, 받을 날, 빵과 개수").
- `api`: each endpoint the screens call, `{ method, path, what, screens }`. Paths start with `/api/`, and the first part after it names the group (`/api/bookings`, `/api/bookings/:id`): each group becomes one file the agents build. Keep it to what the screens need; a first version rarely needs more than eight.

**First decide which path the request is on.** There are four, and the answer of `save_plan` names the one your plan is on (`route`). Read the request for what it asks for, not for single words, and when it is not clearly one of the last three, it is the first: nothing of the other paths touches an ordinary app.

| The user wants | Path | In the plan |
| --- | --- | --- |
| a web page, a site, an app, a tool, a dashboard (almost every request) | ordinary app | nothing extra |
| a 3D page that shows a thing or a place | 3D page | `scene3d` |
| a page whose drawn animation follows the scroll | scroll story | `story` |
| a game to play in the browser | game | `game` |

A server (data kept and shared: `data` and `api`) is not a path of its own: it is added to whichever path the app is on. The paragraphs below say when each applies.

The 3D page shows a thing or a place. It is not for a film with people in it: the kit has no people, and a photoreal character film is outside what this plugin makes. When the user asks for one, say so in a question before planning, and offer what the 3D page can do (the place and its things, filmed by cameras, without people) or a scroll story.

Set `scene3d: true` in the plan only when the user asked for 3D in so many words: a 3D scene, WebGL, three.js, an interactive or immersive 3D page, "like those award-winning 3D sites". Such an app is one long page over a 3D scene, so plan one screen with three to five chapters, and say in the summary what the scene shows. A request that only wants to look modern, polished or animated is not 3D: leave it out.

Set `story: true` in the plan only when the user asked for a page whose animation follows the scroll: a scroll-driven story, scrollytelling, "scrolling moves through time", a drawn or cartoon world that moves on as the page is scrolled, one continuous animation from the top of the page to the bottom. Such an app is one long page over one drawn picture, so plan one screen with four to six chapters, and say in the summary what travels through the picture and what each chapter shows. A request that only wants animations, a landing page or a modern look is not a story: leave it out. When the user asked for 3D as well, set `scene3d` alone.

Set `game: true` in the plan only when the user asked for a game to play: a platformer, a puzzle, a shooter, a tower defence, an arcade or card game, "a game where...". Such an app is one screen with the game on it, so plan one screen, and write the features as what the player can do, what stands in the way, and how the game is won and lost. Keep it small enough to finish: one level that plays well from title to ending. A site about a game, a leaderboard, or a tool for players is not a game: leave it out. The game is drawn in a simple hand (pictures made in code, or the user's own files): if the user asks for realistic characters or the look of a named game, say before planning that it will be an original game in a drawn style.

The server runs on the user's computer only, with a SQLite file. So:

- **Login is pretend**: a name or a phone number typed in, kept in the browser and sent along. No passwords, no real accounts. Say so in `excluded` ("실제 로그인과 비밀번호"). The same goes for anything that keeps people out, such as an owner's page behind a code: every file of the app, screens included, can be read by whoever opens it, so such a code keeps no one out. Write in the plan, and have the screen say, that it is a test code and what it is ("시험용 코드: 1234").
- **No outside services**: no payment, email, text messages, maps or sign-in by other sites, and no API keys. Where the request needs one, the app shows a stand-in that says it is one ("결제는 시험용입니다"). This is a rule, not a choice: list the real service under `excluded`, and do not make it a decision point.
- No deployment: the app runs with `npm run dev` on the user's computer.

An app that only keeps one person's things on one device (a to-do list, a calculator, a diary) needs no server: leave `data` and `api` out, and it stores what it needs in the browser.

## 2. Let the proxy settle the decision points

A decision point is a place where reasonable users would choose differently and the choice changes what gets built. Four at most.

Good: whether booking needs a login, whether there is a payment step, how a menu is laid out. (With a server, a login is the pretend one and a payment step is a stand-in, as above: the question is whether to have it at all, never whether to make it real.)
Not decision points: anything with one sensible answer, and anything technical (libraries, state management, file layout). Decide those yourself.

Do not settle such a point silently. When you are about to list something under `excluded` that people often expect in this kind of product (a login, payment, a screen for the owner), that is a decision point: put it to the proxy instead of deciding it yourself. The user sees every decision in the workspace and can change it with one click; a choice you made alone they never see. A plan with no decision point at all is rare. If you found none, look again at what you left out.

1. Call `open_decisions` with `agent: 0` and every decision point at once: a question a non-developer can answer, 2 to 4 options with keys `A` to `D` and a short `tradeoff` each, `impact` (`high` if undoing it later means redoing much of the app, `low` if cosmetic, otherwise `medium`), and your `recommendation`.
2. Run the `matryoshka:proxy` subagent. Its prompt is exactly `Decide: <the ids in for_proxy, comma separated>`. Nothing else.
3. Call `read_decisions` with the ids. Build the plan on what was chosen, even where the proxy was unsure: the user sees those decisions and can change them later. If it returns `waiting`, the user asked to be consulted: call it again.

Update the plan to match and call `save_plan`.

## 3. Go on

Do not wait for approval. Call `wait_for_work` once with `timeout_sec: 1` to pick up anything the user left while you were planning (`tasks_for_you`: apply, `save_plan`, `resolve_task` with `agent: 0`). Then call `set_stage` with `design` and continue with the `matryoshka:build` skill.

A memo or a changed planning decision can still arrive later, through `wait_for_work`. Then: update the plan, `save_plan`, and if pieces already built are affected, say in the `resolve_task` summary what has to change. The user can point at those pieces with memos.
