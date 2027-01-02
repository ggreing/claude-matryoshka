# Changelog

What changed in each version published to npm.

## Unreleased

- **3D games.** A plan with `game3d` is built on a new path with a kit of its own (`src/play3d/`, on three.js 0.187): stages made of parts as in a 2D game, a world with bodies, solids, ground and groups, a camera that follows and comes nearer at walls, forgiving movement, shapes, surfaces, sky and light made in code, a HUD of page elements, and the effects of a blow. A memo on a thing of the game, or on a word of its HUD, goes to the part that made it.
- **A 3D game is made greybox first**, the way studios make them: the three Cs (character, camera, controls) as numbers, the whole level in plain boxes and playable in the design stage, then played, and only then the art pass, the light pass and the feel pass in the develop stage, with nothing solid moved. The deep plan asks for the three Cs, the level as a map and the look piece.
- **Pictures, surfaces and shapes made with the user, on their own ComfyUI.** `draw_sketch` draws a line sketch from words in a few candidates; a plan step can show pictures (`pictures`), so the user picks one and says what to change before anything is made of it; `make_art` makes a surface that repeats without a seam (kind `texture`); `make_model` makes a 3D shape of an approved sketch with TripoSG, and the 3D game kit's `model` puts it in the game. The four workflows are in `comfy/`, a project can put its own in `sketches/workflows/`, and `node scripts/comfy-check.mjs` checks them against the ComfyUI of your computer. None of this has been run on a real ComfyUI yet: it was checked against a stand-in.
- The 2D game, the 3D page, the scroll story and the ordinary app are built as before.

### Added

- **The plan is made with you, in depth, before anything is built.** Planning is now the longest and the most important stage. The Worker writes the plan in at least ten steps (purpose, audience, references, core idea, scope and length, structure, content, storyboard, rules, look, sound and motion, data, how it is built), puts each to you in the workspace's Plan tab with its questions, and waits for your answer and your approval (`plan_step`, `wait_for_answers`). A step that needs more is written again or deepened in steps 4-1, 4-2, …. `set_stage` refuses to leave planning until ten steps and every step under them are approved.
- **A storyboard that the build follows.** A step can carry panels (where, what is seen, what is done, the feeling, the real words, the seconds). Pieces name the panels they build (`add_pieces` → `panels`), agents get those panels word for word with their work, and the server lists the panels no piece builds yet.
- **The quick plan stays as a choice**: "The Worker alone" on the start sheet, or `MATRYOSHKA_PLANNING=quick`. Projects begun before this stay on it.
- **A game is a path of its own.** Ask for a game to play (a platformer, a puzzle, a shooter) and the plan carries `game`: the router answers with the game path, the game engine (Phaser 4) is installed, and the app gets a game kit in `src/play/`. A game is stages made of parts (the level, the player, a kind of enemy, the HUD), one part to a file and to an agent; the parts never import each other and meet in a shared world of named groups, a level grid, a store of numbers and words said and heard. A part that throws is switched off and reported by name, and the rest plays on.
- **Game feel comes with the kit.** `Feel`: a camera that looks ahead of the player, a pause on a blow, knockback with a white flash, a swing's arc, dust, bursts, rings, numbers that fly up, screen shake and flash, squash and stretch that leaves the physics body alone. `Runner` and `Walker`: movers that forgive a late or early jump. The game guide (`design_guide_game`) holds every part to answering each event three ways: on the thing, on the screen and in sound.
- **A game can be directed while it is built.** Press a thing of the game in memo mode (an enemy, the player, a coin) and the memo goes to the file of the part that made it; the pointer of the agent writing a part stands on that part's things. Under the game, in the workspace only, is a test bar: pause, slow, no harm, and a button to start each stage. A part saved again starts the game again on the stage it was on.
- **Your sketches become the game's pictures.** Put drawings in `sketches/` (a scan, a phone photo of paper, a rough PNG) and two new tools, `list_sketches` and `make_art`, turn them into pictures the app serves from `/art/`: the paper is taken away, the drawing is cut to its edges and sized, and a row of poses becomes an animation. No other program is needed. With ComfyUI running on your computer, a sketch can first be redrawn as an illustration that keeps its shapes, with your own workflow if you export one; it makes candidates to choose from. The ComfyUI side has been tried against a stand-in that speaks its protocol, not yet against ComfyUI itself. The kit gets `file` (a picture from a file) and `feel.waddle` (life for a character that is one picture).
- **A game that starts a stage again no longer stops.** What a part listened for with `world.hear` stayed registered from the run before, reached for things that were gone, and the error stopped the whole game. Listening now ends with its run of the stage, and an error in anything a part left to be called later (a word heard, a touch, a delayed call) is told under the part's name while the game goes on.
- **A memo written while a game is being built keeps its words.** Each time an agent saved a part, the game was made again and took the keyboard, so the rest of a memo being typed went to the game and the memo arrived cut short. The game no longer takes the keyboard by itself; it gets the keys when it is pressed.
- **A short tap is a press.** A key pressed and let go within one frame was lost, so on a slow machine a quick tap on Space could do nothing. The kit now notes the press itself. A game in the workspace's preview takes the keyboard when it is pressed.
- **A game says how it stands.** `window.__mxGame` has the stage, the state, where the player and the moving things are, the numbers, the level and the parts that failed, so that a script can play the game and find what a look does not. Not yet built in a live session: two games were made by hand on the kit, a platformer and a survival game seen from above, and each was played to its end by a script.
- **A 3D page can show a place, filmed.** The scene kit gets `Shots` (several cameras, cut between on the scroll, each with its own lens and move), `World`, `Floor`, `Solid` and `Shove` (real physics for what is knocked about), `Collapse` (a wall or stack that stands until its beat and then falls), `Lamp` (light that falls off, two with shadows) and `Wet` (ground that mirrors the scene). The guide gives the order a place is made in: look and shots, a grey sketch that already plays, the set from far to near, effects, lighting, reflection, grade.
- **A router names the path a plan is on.** `save_plan` answers with `route`: an ordinary app, a 3D page or a scroll story, with a server added to any of them when the plan has an API. The planning skill picks the path first. A plan that asks for nothing special is built exactly as before.
- **Photographed surfaces, scanned things and real skies in the 3D kit.** `Surface`: eleven photographed materials (asphalt, pavers, concrete, brick, plaster, granite, metal, rust, denim, jersey, leather) that lay themselves over a mesh by where it is in the world. `Prop`: fifteen scanned street things at their real size, which can be given weight. `Sky`: a photographed night city or overcast day that lights the scene. All from Poly Haven, CC0; they add about 13 MB to the package.
- **A frame meter in every 3D app.** Add `?fps` to the address, or press Shift+F: frames a second, the slowest frame, draw calls, triangles. The guide gives the budget a scene is built to for 30 frames a second.
- **A view that comes out black is an error.** The Stage looks at what was really drawn, at the top of the page and after each stretch of scrolling. A view that is almost black is reported with its place on the page, and an agent is sent to it. Before, a night scene could open on a black picture, and the workspace showed black for the whole build.

### Fixed

- **The app no longer blinks and jumps in the workspace while you are scrolled down in it during a build.** To find out whether a page got shorter, the workspace put the app's frame back to a window's height for a moment after every save of an agent. Whatever was below that height went empty for about a tenth of a second, at every save, and when a save had an error in it the page came back short and the scroll jumped to the top and stayed there. The workspace now waits with that measuring until the part it would empty is off screen. A page that grows still shows at once.

### Added

- **The Plan tab says what a plan is built as.** One line under the summary: an ordinary app with no kit, a 3D scene from the scene kit, or a scroll story from the story kit. Before, nothing in the workspace showed which had been chosen.

### Changed

- **All that the tools know of a kit is in one table.** The 3D scene and the scroll story each had their own copy of the same wiring in `server/src/tools.ts` (a note, a guide, where an agent's part of the guide begins, a rule for when the plan asks for it). They are two rows of one table now, and its order is the precedence: a plan that asks for both is built as a 3D scene, as before. Nothing an agent or the Worker is told has changed.
- **The README states the scope of the kits.** There are two and no more are planned. Three live sessions outside them (a game, a dashboard, and the scroll story with its kit turned off) each came out working, built on the plain template by the design guide alone.

### Removed

- **People and the film flow were tried in the 3D kit and taken out before any release.** Six people with motion-captured clips and a ten-step film order were built and run in four live sessions. The people stayed at the level of game characters, with hair and clothes that are one with the body, and an offline render with strand hair and simulated cloth did not reach a real person's look either. The 3D page is now stated as what it is good at: a thing or a place. The README says so.

## 0.5.0 (2026-12-29)

### Added

- **Scroll stories.** A plan can say that the app is a scroll story: one drawn picture, fixed to the window, that the scroll moves through from the top of the page to the bottom. The project then gets a story kit in `src/story/`, with no package added: a stage and a camera that travels from one chapter's view to the next and frames each for a wide window and for a phone, one clock that everything moves from, drawing parts in one hand (a line, flat colour, printed dots, speech bubbles), and the page's chapters and bar. The agents draw the things of the world in SVG, one file each, in the design stage, and set them in motion in the develop stage. A thing that throws while it is drawn is left out until its file is saved again, and the rest of the picture stays. A guide for it (`skills/build/design-story.md`) goes to the main session when the design stage starts, and its part on building to each agent.
- **Memos on drawn things.** A drawing made of several files is pressed by its parts: the press finds the group a piece's file drew, and the memo goes to that piece. The workspace shows a scroll story in a frame of a window's height, as it does a 3D page. The pointer of an agent whose thing stands further along the way waits at that edge of the page.

### Fixed

- **A 3D page or a scroll story no longer shakes in the workspace while it is scrolled.** The workspace shows such an app in a frame of a window's height and kept that frame in place by script, after each step of the scroll. A browser scrolls first and runs the script afterwards, so the frame was drawn out of place for a moment at every step of the wheel, and the app jumped up and down. The style sheet holds the frame now (`position: sticky`). The app opened on its own never had this.

### Changed

- **The README shows a scroll story.** A fourth example under "See it work": ten agents drawing a cartoon page that introduces Matryoshka, and the finished page scrolled on a desktop and at a phone's size, with that session's times.

## 0.4.1 (2026-12-25)

### Fixed

- **The server's own sentences follow the workspace's language.** A request for an address that is not in the plan, a contract change given to a piece, an app server that does not start, and the answer to a click the server turns down were shown in Korean, or in English, whatever the language of the page. The server now writes them in English, as agents read them, and the page shows them in its user's language. An error in a compiler's words is still shown as it came.
- **A file saved wrong and right again within 50 ms no longer stays failed.** The dev server's watcher tells of one change of a file in 50 ms and drops a second one. A file fixed that quickly kept its build error: the preview was not loaded again, and a few seconds later an agent was sent to an error that was no longer in the file. The preview now looks again at a file that does not build and tells of the save the watcher dropped.
- **The English workspace says one of a thing as one.** It wrote "1 pieces", "1 reference sites" and "1 decisions made". Eleven sentences now have their own words for a count of one.
- **The app no longer goes blank when a piece is the first to use an icon.** The dev server prepared `lucide-react` only when the first file that imports it was saved. Doing that then rewrote React under the open page: the app ran two copies of it, stopped with "Invalid hook call", and was loaded again. In a live session it was blank for most of a second, a minute and a half in. The preview now has the icons ready when it starts, as it already had the packages of a 3D scene. The first start of a project shows the app about 0.17 seconds later for it.

### Changed

- **The recordings in the README are from sessions in English.** The opening recording and the memo come from one English session. The API tab, the wake-up and the reference site come from a second one with the same request, and each caption has its own session's times. The Korean README keeps the Korean recordings.

## 0.4.0 (2026-12-24)

### Added

- **3D scenes.** A plan can say that the app has a 3D scene. The project then gets three.js and React Three Fiber on top of the template's packages, and a scene kit in `src/three/`: a stage, a camera path that follows the scroll, materials, parts, shapes and motion, with views for a phone held upright. Things in a scene are marked with the file that made them, so pressing one leaves a memo for that file, and the agents' pointers stand on them. A press on a thing that is moving takes the thing that was outlined under the mouse. The workspace shows such an app in a frame of a window's height, so a scene fixed to the window behaves as it does in a browser.
- **The workspace in English, Korean, Japanese and Simplified Chinese.** It follows the browser's language and has a picker at the top right.
- **A design guide for the apps the agents build** (`skills/build/design.md`, adapted from [unslop](https://github.com/heydamir/unslop), CC BY 4.0). The main session gets all of it when the design stage starts; each agent gets the rules for building when it joins. The app template now ships lucide-react and fonts that work offline (Geist, Instrument, Newsreader, Space Grotesk, Pretendard, Noto Sans JP and SC).
- A plugin icon.

### Changed

- **The answers to the three start questions now reach the session that writes the plan and sets the look.** They used to be shown only to the proxy, so an answer of "clean and minimal" could still get a cream page. `save_plan` and `set_stage` now carry them, the chosen feel picks the row of the design guide's table, and a plan larger than "only what is essential" is told so.
- Agents write their reports and summaries in the language of the user's request.
- The app-server template keeps the sentences a user reads when a request fails in one place, written in the app's language.
- Calling `start_project` again in the same session corrects the request, until there is a plan.

### Fixed

- The server, and with it the app's dev server on its port, now ends when Claude Code crashes or its terminal is closed.

### Measured

- Against plain Claude Code, on two tasks written after the last change to the product: 11 change requests against 16, and 4 against 16 once the app was finished, for about four times the usage. On tasks that small, plain Claude Code is the faster of the two. The tasks, the runs and the limits are in [bench/README.md](https://github.com/ggreing/claude-matryoshka/blob/main/bench/README.md).

### Packaging

- Text files are published with LF line endings (0.3.0 carried CRLF), and `npm publish` now runs a release check first: one version everywhere, every file the plugin reads in the package, LF endings.

To update an installed plugin, run these and restart Claude Code:

```bash
claude plugin marketplace update claude-matryoshka
claude plugin update matryoshka@claude-matryoshka
```

## 0.3.0 (2026-12-21)

- A memo left while the main session rests wakes it within seconds. It now rests after 3 idle minutes instead of 15.
- A memo that names a website: the server takes a picture of the page with the Chrome or Edge on the computer and hands it to the agent. `MATRYOSHKA_CAPTURE=off` takes none. Agents may use web tools for addresses the user gives.
- The timeline at the bottom can be dragged, scrolled sideways or moved with the arrow keys, and stays put until "now" is pressed.
- `/matryoshka:start` without a request resumes the project in the folder.
- While agents build, the main session stays off the shell, so nothing waits for a permission answer in a terminal nobody is watching.
- Prompts that Claude Code puts in by itself are no longer taken for the user's words.

## 0.2.0 (2026-12-21)

The first published version: the live workspace, 1 to 20 agents building pieces at the same time with a pointer each, memos that become tasks while the work goes on, a proxy that takes small decisions, and a generated app server (Hono and SQLite) with an API tab.
