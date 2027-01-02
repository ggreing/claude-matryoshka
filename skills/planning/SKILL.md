---
description: Matryoshka planning stage. The plan is made with the user, step by step and in depth, down to a storyboard, before anything is built; or, when the user asks for it, written quickly by the Worker alone. Used by matryoshka:start.
user-invocable: false
---

# Matryoshka: planning stage

All tools named below belong to this plugin's `mx` MCP server. The agents start in the design stage; the plan is yours.

## Which way the plan is made

`start_project` said it (`planning`), and `get_state` says it again:

- **`deep`** (the way a project starts unless the user chose otherwise): the plan is made **with the user, step by step**. Follow "Planning with the user" below.
- **`quick`**: the user asked for a short plan made by you alone. Follow "A quick plan" further down.

Both ways end in the same `save_plan`. What a plan holds, which of the four paths it is on, and what an app's server can and cannot do are said once, under "1. Write the plan, in the open" in the quick plan: all of it holds for a deep plan too, except the sizes given there (five screens, one level), which in a deep plan are what the user approved in step 5.

## Planning with the user

**Planning is the longest part of the work, the part that needs the most thought, and the most important part.** What is built can only be as good as what was planned: an hour saved here is paid for by a thin, forgettable result that no amount of building repairs. A plan of a few lines gives a two-minute game with nothing in it but buttons to press, or a site of five empty sections. So the plan is written to the depth a studio would write it before anyone builds: a brief, a structure, the real content, and a **storyboard** that shows every moment of the thing in order. Then the agents build exactly that.

You do not hurry it, you do not shorten it to get to the building, and you do not answer for the user. Nothing is built until the user has approved every step: `set_stage` refuses until then.

### How one step goes

1. Think the step through for this request, using every answer given so far. Write it with `plan_step`: its `title`, its `body` (what you worked out, specific and with the reasons, in the user's language, for them to read and correct), and its `questions`.
2. Call `wait_for_answers`, and keep calling it while it says `waiting`. The user is reading and thinking; that takes as long as it takes.
3. When it says `answered`: an **approved** step stands. A step that was answered and **not approved** needs more: write it again with what they said, or go deeper under it (below). Then the next step.

One step at a time, in order. Do not put step 5 to the user while step 4 is open: step 5 is built on the answer.

**What goes in `body`.** The real thing, never a description of it: the actual sentence that is the site's promise, the actual name and want of each character, the actual numbers. Say what you assumed where the user had not said ("I took it that the player has never played such a game"). Say what you are leaving out and why. Short lines: lines starting with `- ` are shown as a list and lines starting with `## ` as a heading.

**What goes in `questions`.** At least one in every step, three or four in most. Ask only what the user can answer and what changes the result: what they want, what they like, who it is for, how long, how hard, which of two directions. Give `options` where there are natural ones, your own recommendation first, and they can always write their own. Never ask about technique (libraries, files, frame rates), never ask what you could decide yourself, and never ask the same thing twice.

### Going deeper: steps 4-1, 4-2, ...

A step gets steps under it (`id` "4-1", "4-2", ...), each with its own body and questions, whenever one pass is not enough:

- the user answered and did not approve, and what they want is more depth in one part of the step and not a rewrite of the whole;
- an answer opens a question the step did not ask (they named a character you had not planned; they want a shop page);
- the subject is too large for one read: a storyboard of forty panels is put to the user act by act (8-1, 8-2, 8-3), a site's content page by page;
- you cannot write the next step without guessing at something this one left open. **Do not guess: ask, in a step under it.**

There is no limit to how many. A plan that needed 10 steps and 14 steps under them is a good plan.

### The steps

At least these thirteen, in this order, each adapted to what is being made. The three columns say what the step means for a site or an app, for a game, and for a piece told in time (a scroll story, a 3D page, anything film-like). They follow how such things are really made: discovery, structure, content and wireframes for a site; concept, design document, script and level beats for a game; logline, treatment, script and storyboard for a film.

| # | Step | A site or an app | A game | A story in time |
|---|---|---|---|---|
| 1 | **Purpose** | What it is for, whose problem it solves, and how anyone will know it worked (the one action a visitor should take) | Why this game: what the player should feel and remember a day later | What it has to say, and what the viewer should feel at the end |
| 2 | **Who it is for** | The visitors: who they are, what they came for, what they know, what device, what makes them leave | The player: age, what they have played, how long they sit, how much difficulty they enjoy | The viewer and where they meet it |
| 3 | **References** | Two or three existing things the user likes or names: what exactly to take from each (structure, tone, a detail) and what not. Take qualities, never copy a specific site or game | the same | the same |
| 4 | **The core idea** | The one sentence the site must get across, and the tone of voice | The core loop (what the player does over and over, and why it stays interesting) and the fantasy | The logline: who wants what, and what stands in the way |
| 5 | **Scope and length** | Every page and how deep each goes; what is left out | **Play time in minutes**, the number of places or levels, the number of endings, whether it can be saved | Running length and the number of chapters |
| 6 | **Structure** | The sitemap and the paths through it: where each kind of visitor enters, what they do next, where they end | The whole arc: acts or worlds, what is new in each, how difficulty and tension rise and rest, how it ends | The acts and the beats in each |
| 7 | **Content** | The real copy, section by section: headlines, paragraphs, button words, lists, prices, names | The story and its people: each character's name, look, want and voice; the script, line by line; items and what they do | The script: narration, captions, every word on screen |
| 8 | **Storyboard** | `panels`: every section of every page in the order it is met, and every state of what can be used (empty, filled, wrong, sent) | `panels`: every beat of play in order, from the title to each ending | `panels`: every shot |
| 9 | **Rules and systems** | What every form, filter, cart or account does, with its edge cases and its error words | The mechanics and their numbers (speeds, health, costs), winning and losing, what is kept between sessions, how the player is taught without a manual | How the scroll or the clock moves the picture; what can be touched |
| 10 | **The look** | Palette, type, photography or illustration, density, the feeling of a page. From the user's sketches when they gave some (`list_sketches`) | Art direction: the hand it is drawn in, palette, how characters and places read at a glance, the look of the interface | The visual world: light, colour, texture, the camera's manner |
| 11 | **Sound and motion** | What moves and when (and that nothing moves without reason); sounds if any | Music and its moods, the sound of every action, how a hit, a jump, a reward feels | Sound, music, pace of movement |
| 12 | **Data and limits** | What is kept and for whom (`data`, `api`), and what is a stand-in: see "1. Write the plan, in the open". Say these limits to the user here, as limits | the same, and what the drawn style cannot do | the same |
| 13 | **Building it** | How it will be split into pieces, the order, and what "done" means for each panel: what you will check by using the finished thing | the same, with how long a first play must take and what must happen in it | the same |

**A 3D game** takes the game column, with what 3D adds. These follow how studios make 3D games (the three Cs settled first, the level blocked out in grey and played before any art, then an art pass and a light pass):

- **Step 6, structure**: each place of the level as a map seen from above (a small drawing in letters or a list of platforms with sizes in metres), the way through it, and the landmark the player walks towards.
- **Step 8, storyboard**: each panel also says where the camera is and what the player sees ahead (`sees`): in 3D a moment is a view.
- **Step 9, rules**: begins with **the three Cs**. Character: how tall, how fast (metres a second), how high and how far it jumps, what else it does. Camera: from behind or from above, how far, how it behaves at walls. Controls: every verb and its key. Ask the user about these as you would about a site's main page: they are the first minute of the game.
- **Step 10, the look**: the hand things are made in (low-poly and faceted, soft and rounded, chunky pixels), the light and the time of day, and what the one "look piece" will show (the hero, one enemy, one corner of the world in final quality) for the user to approve before the look is spread over the level. When ComfyUI is running on the user's computer (`list_sketches` says so), this is also where the things that need a sketch are drawn with `draw_sketch` and shown to the user with the step's `pictures`: the hero, a creature, a landmark, and one or two surfaces. Ask which sketch of each they keep and what to change, and redraw until they approve; each thing that needs more rounds gets a step of its own under this one ("10-1").
- **Step 13, building it**: the order is greybox, play, art, light, feel. Say when the user will be asked to play the grey version and what to look at then (the route, the jumps, the camera), and that changes to the layout are cheap then and dear later.

Add steps the request needs (a shop needs a step for its catalogue; a game with a shop, one for its economy). A request that clearly has no sound still gets step 11: the user decides that it has none.

### The storyboard

Step 8 is where the plan becomes something that can be built, and it is the step most often made too thin. A panel is **one moment as the user meets it**: where they are, what they see, what they do and what answers, what it should feel like, the words on the screen, and for a game or a film how long it lasts.

- **It covers everything, in order.** A game planned for twelve minutes has panels whose seconds add up to about twelve minutes: at least one panel for every twenty seconds of play, so forty or more. A site has a panel for every section of every page and one for every state of every form. If the panels are fewer than that, the thing will be shorter and emptier than the user was promised: write more panels, not longer ones.
- **Each panel is specific.** "The player explores the cave" is not a panel. "The cave's second chamber: water to the knees, a dead lantern on a hook, the way on is behind a fall of stones. The player finds they can push the cart into the stones; they give way; the room floods with light from below" is.
- **Each panel earns its place.** Say in `feels` why this moment is there: what it teaches, what it pays off, why it is not the same as the panel before. A story where every panel is "walk to a person, press a key, read a line" is the plan of a dull game: vary what the player does, give them a decision that has a cost, let something they did early matter late.
- **The words are the real words** (`words`): the line the character says, the headline, the error text.
- Number them in order ("1", "2", ...; "7.1" for a moment inside 7). Put a long storyboard to the user in parts, as steps 8-1, 8-2, ... by act or by page, each with its questions.

The user approves the storyboard, and from then on it is the contract: every piece you hand to an agent names the panels it builds, and the agent is given those panels word for word.

### When every step is approved

`wait_for_answers` tells you how the plan stands (`plan_so_far`). When at least ten steps and every step under them are approved:

1. Call `save_plan` with the short form of what was agreed: the summary, the screens, the features (`must` and `excluded`), the `checks` (each requirement of the request, and where in the steps it is answered), the path (below), and `data` and `api` if it has a server.
2. Call `wait_for_work` once with `timeout_sec: 1` for anything left meanwhile, then `set_stage` with `design`, and continue with the `matryoshka:build` skill. There, every panel of the storyboard is given to a piece.

In a deep plan the user decides, so the proxy is not used during planning: what would have been a decision point is a question of the step it belongs to. (The proxy still settles what comes up while the agents build.)

`wait_for_answers` can also say `memo_for_you` (the user left a memo about the plan instead of answering in the step: do as it says and come back), `rest` (the user has been away a long time: stop as it says; their answer wakes you) or `finished`.

## A quick plan

Only when `planning` is `quick`. You write the plan alone: it is short and everything in it depends on everything else.

The user may not have answered the preference questions yet. Do not wait for them. The proxy works from the request alone until they do.

Once they have, every answer of `save_plan` carries `user_answers`. `feature_scope` sets the size of the plan: "only what is essential" is the fewest screens the request can be done in (one to three for a small request) and no feature the request does not ask for, "feature-rich" may add what a user of such a service would expect. If the answer comes after a plan is saved, bring the plan in line with it and save it again.

### 1. Write the plan, in the open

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
| a game in 3D | 3D game | `game3d` |

A server (data kept and shared: `data` and `api`) is not a path of its own: it is added to whichever path the app is on. The paragraphs below say when each applies.

The 3D page shows a thing or a place. It is not for a film with people in it: the kit has no people, and a photoreal character film is outside what this plugin makes. When the user asks for one, say so in a question before planning, and offer what the 3D page can do (the place and its things, filmed by cameras, without people) or a scroll story.

Set `scene3d: true` in the plan only when the user asked for 3D in so many words: a 3D scene, WebGL, three.js, an interactive or immersive 3D page, "like those award-winning 3D sites". Such an app is one long page over a 3D scene, so plan one screen with three to five chapters, and say in the summary what the scene shows. A request that only wants to look modern, polished or animated is not 3D: leave it out.

Set `story: true` in the plan only when the user asked for a page whose animation follows the scroll: a scroll-driven story, scrollytelling, "scrolling moves through time", a drawn or cartoon world that moves on as the page is scrolled, one continuous animation from the top of the page to the bottom. Such an app is one long page over one drawn picture, so plan one screen with four to six chapters, and say in the summary what travels through the picture and what each chapter shows. A request that only wants animations, a landing page or a modern look is not a story: leave it out. When the user asked for 3D as well, set `scene3d` alone.

Set `game: true` in the plan only when the user asked for a game to play: a platformer, a puzzle, a shooter, a tower defence, an arcade or card game, "a game where...". Such an app is one screen with the game on it, so plan one screen, and write the features as what the player can do, what stands in the way, and how the game is won and lost. Keep it small enough to finish: one level that plays well from title to ending. (That is the size of a quick plan. In a deep plan the game is as long as the user approved in step 5, and its storyboard covers all of it.) A site about a game, a leaderboard, or a tool for players is not a game: leave it out. The game is drawn in a simple hand (pictures made in code, or the user's own files): if the user asks for realistic characters or the look of a named game, say before planning that it will be an original game in a drawn style.

Set `game3d: true` (alone, without `game` or `scene3d`) only when the user asked for a game in 3D in so many words: a 3D platformer, a third-person adventure, a 3D maze or arena, "a 3D game". A game that does not say 3D is `game`. What is said of a game above holds, and three things are added, because a 3D game is made in a different order from a drawn one: **it is built in grey boxes first, played, and only then given its art and its light** (the build skill and its guide hold you to this). So the plan of a 3D game says, in the steps below: the three Cs (step 9: the character's speed and jump in metres, the camera, the controls); the level as a map seen from above, with its sizes (step 6); and in step 13 that the user will be shown a playable greybox before any art, and asked to play it. Say its limits in step 12: solid things are boxes along the world's axes, characters are made of simple shapes and are not photoreal people, and it is played on the keyboard (with a drag to turn the camera).

The server runs on the user's computer only, with a SQLite file. So:

- **Login is pretend**: a name or a phone number typed in, kept in the browser and sent along. No passwords, no real accounts. Say so in `excluded` ("실제 로그인과 비밀번호"). The same goes for anything that keeps people out, such as an owner's page behind a code: every file of the app, screens included, can be read by whoever opens it, so such a code keeps no one out. Write in the plan, and have the screen say, that it is a test code and what it is ("시험용 코드: 1234").
- **No outside services**: no payment, email, text messages, maps or sign-in by other sites, and no API keys. Where the request needs one, the app shows a stand-in that says it is one ("결제는 시험용입니다"). This is a rule, not a choice: list the real service under `excluded`, and do not make it a decision point.
- No deployment: the app runs with `npm run dev` on the user's computer.

An app that only keeps one person's things on one device (a to-do list, a calculator, a diary) needs no server: leave `data` and `api` out, and it stores what it needs in the browser.

### 2. Let the proxy settle the decision points

A decision point is a place where reasonable users would choose differently and the choice changes what gets built. Four at most.

Good: whether booking needs a login, whether there is a payment step, how a menu is laid out. (With a server, a login is the pretend one and a payment step is a stand-in, as above: the question is whether to have it at all, never whether to make it real.)
Not decision points: anything with one sensible answer, and anything technical (libraries, state management, file layout). Decide those yourself.

Do not settle such a point silently. When you are about to list something under `excluded` that people often expect in this kind of product (a login, payment, a screen for the owner), that is a decision point: put it to the proxy instead of deciding it yourself. The user sees every decision in the workspace and can change it with one click; a choice you made alone they never see. A plan with no decision point at all is rare. If you found none, look again at what you left out.

1. Call `open_decisions` with `agent: 0` and every decision point at once: a question a non-developer can answer, 2 to 4 options with keys `A` to `D` and a short `tradeoff` each, `impact` (`high` if undoing it later means redoing much of the app, `low` if cosmetic, otherwise `medium`), and your `recommendation`.
2. Run the `matryoshka:proxy` subagent. Its prompt is exactly `Decide: <the ids in for_proxy, comma separated>`. Nothing else.
3. Call `read_decisions` with the ids. Build the plan on what was chosen, even where the proxy was unsure: the user sees those decisions and can change them later. If it returns `waiting`, the user asked to be consulted: call it again.

Update the plan to match and call `save_plan`.

### 3. Go on

Do not wait for approval. Call `wait_for_work` once with `timeout_sec: 1` to pick up anything the user left while you were planning (`tasks_for_you`: apply, `save_plan`, `resolve_task` with `agent: 0`). Then call `set_stage` with `design` and continue with the `matryoshka:build` skill.

A memo or a changed planning decision can still arrive later, through `wait_for_work`. Then: update the plan, `save_plan`, and if pieces already built are affected, say in the `resolve_task` summary what has to change. The user can point at those pieces with memos.
