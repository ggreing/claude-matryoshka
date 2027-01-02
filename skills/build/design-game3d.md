# A 3D game

For an app whose plan has `game3d`. It adds to the design guide; what is said there about type, colour and words still holds for the game's menus and HUD. The game itself has rules of its own, below.

The app is one screen with a game on it: a 3D world drawn by three.js (version 0.187, pinned; write for that version and no other), run by the 3D game kit (`src/play3d/`). A game is made of **stages** (title, play, perhaps a second level), and each stage is a list of **parts**: the sky, the level, the player, a kind of enemy, the pickups, the HUD. One part is one file and one agent's work. The parts never import each other: they meet in the `world` the kit gives them all.

Things are made in code from simple shapes, surfaces are painted in code, and sounds are made in code, unless the user gave their own files in `public/`. Nothing is loaded from another host. And the game is this app's own: do not rebuild an existing game, its characters, its levels or its look, however well known. A genre and its mechanics are free to use; a particular game is not.

## It is made the way 3D games are made: playable in grey before it is pretty

Studios that make 3D games do not start with art. They settle how the character moves and how the camera follows, build the level out of plain boxes, play it, change it until it is fun, and only then put the art and the light on top. Art made before the layout is proven is art made twice. This kit follows that order, and so do you:

| Step | What happens | Where |
| --- | --- | --- |
| 1. The three Cs | **Character, camera, controls**: how fast, how high, how the camera follows, which keys. Written as numbers in the agreement | you, before `add_pieces` of the design stage |
| 2. Greybox | The whole level in plain boxes of two or three flat colours, with every jump, gap, wall, enemy route and pickup in its place, playable from the title to the ending | the design stage's pieces |
| 3. Play it | Play the greybox from start to end. Fix what only playing shows: a jump that cannot be made, a stretch with nothing in it, a camera that loses the player. The user plays it too and leaves memos | you, before `set_stage` for develop |
| 4. Art pass | Every grey box gets its real shape, surface and colour; characters get their look. **The solid boxes do not move**: what was proven by playing stays as it was | the develop stage's pieces |
| 5. Light pass | The sky, the sun, lamps, haze: the mood, and the light that leads the eye to where the player should go next | one piece of the develop stage |
| 6. Feel and sound pass | Every event answers three ways (see below), the music of each place, the end of the run | the develop stage's pieces |
| 7. Play it again | From the title to every ending, more than once | you, before `done` |

So **the design stage is the greybox**, and **the develop stage is the art, the light, the feel and the rules that span parts**. Tell the user so when the design stage begins ("지금은 회색 상자 단계입니다. 모양보다 길과 조작을 봐 주세요"): a memo on the layout now costs a minute, and after the art pass it costs a rebuild.

The look is still decided in the design stage, on one small piece: the hero, one enemy and one corner of the world in their final look (studios call it the vertical slice), so that the user approves the look before it is spread over everything.

## The game's direction

Write it before the tokens, in eight short parts. It goes at the top of the design stage's shared instructions. In a deep plan it is taken from the approved steps, word for word where they have the words.

- **Loop**: what the player does over and over, in one sentence, and why it is fun to do twice.
- **The three Cs**: the character (size, speed in metres a second, jump height in metres, what else it can do), the camera (`chase` from behind or `above`, how far, how steep), the controls (each verb and its key). These are numbers, and they go in the agreement.
- **Verbs**: the three to five things the player can do, each with its key. Every verb must matter somewhere in the level.
- **Opposition**: what stands in the way, three kinds at least, each asking for a different verb.
- **Stakes and end**: what is lost on a mistake, how the game is won, how it is lost.
- **The level**: its places in order, what each teaches or tests, and the landmark the player walks towards (a tower, a light: in 3D the player must always see where to go).
- **Look**: the world in one line, four to six colours with their hexes, and the hand it is made in (low-poly with flat faces, soft and rounded, chunky pixels with `pixels={240}`). Everything is made in that one hand.
- **Feel**: the heaviest moment of the game and what happens on it.

## Nothing in a game happens silently

**Every event answers the player in at least three ways: something seen on the thing, something seen on the screen, something heard.** The kit's `feel` does each in one line.

| When | On the thing | On the screen | Heard |
| --- | --- | --- | --- |
| The player jumps | `squash(0.8, 1.22)`, `dust` at the feet | | `sfx.jump` |
| The player lands | `squash(1.22, 0.8)`, `dust` | a small `shake` after a long fall | `sfx.land` |
| The player strikes | `slash` draws the arc | | `sfx.swing` |
| A blow lands | `hit`: white flash, thrown back, a ring | `stop` (the world holds still), `shake`, `pop` of a number | `sfx.hit` |
| An enemy is beaten | `beat`: bursts and is gone | `shake`, `pop('+50')`, `punch` for a big one | `sfx.hit` |
| The player is hurt | `hit` (thrown back), `blink` while safe | `shake(0.7)`, `flash('#ff3b3b')`, the hearts in the HUD `bump` | `sfx.hurt` |
| Something is picked up | `burst` in its colour, `ring` for a rare one | `pop('+1')`, the number in the HUD `bump`s | `sfx.coin`, `sfx.gem` |
| The run is won or lost | | `punch`, `flash`, `hud.banner` | `sfx.win`, `sfx.lose` |

`Mover` does the first two rows by itself. The rest is each part's job, and a part that changes a number or removes a thing without them is not finished. In the greybox the things are grey, but the answers are already there: feel is part of how it plays.

Four more things that are always wanted in 3D:

- **The camera never loses the player.** `cam.chase(player)` follows from behind, swings round behind a player who walks off to the side, comes nearer when a wall is in between, and turns on Q, E and a drag. One part calls it (the player's) and no other part moves the camera.
- **Movement forgives.** `Mover` lets a jump happen a moment after walking off an edge, remembers one pressed a moment early, cuts a jump short when the key is let go, and steers by what the camera sees (up is away from the camera). Do not write your own.
- **The player can read depth.** Everything casts a shadow, and the shadow under a jumping character is how the player aims a landing: never turn shadows off. Make platforms wide (twice the character at least) and gaps clearly smaller than the jump.
- **A mistake costs a moment, not the run.** A fall puts the player back where they last stood (`world.hear('fell', ...)` and `world.place`), a blow throws them back and leaves them safe for a second.

## Pictures, surfaces and shapes made with the user

What the kit's shapes and grains cannot make is made with the user, a sketch first. Call `list_sketches` at the start of the design stage: it says what the user drew themselves (`sketches/`), what was made already, and whether ComfyUI is running on their computer. Without ComfyUI, everything is built of the kit's own shapes and grains, and that is a whole game.

With ComfyUI running, each thing goes through the same four steps, and the user decides at the second:

| Step | Tool | What comes of it |
|---|---|---|
| 1. A sketch | `draw_sketch` with words, or the user's own drawing | A line drawing of one thing in `sketches/`, in two or three candidates. |
| 2. The user looks | In a deep plan: `plan_step` with `pictures`, one per candidate, and a question (which, and what to change). Otherwise ask in your reply. | Their pick (`draw_sketch` with `pick`) or their change (`draw_sketch` with `from` and their words). Nothing is made of a sketch they have not approved. |
| 3. What is made of it | A surface: `make_art` with kind `texture` (from words with `comfy`, or from a photo or drawing of theirs). A shape: `make_model` from the approved sketch, with a few words. | `/art/<name>.png`, repeating without a seam; `/art/<name>.glb`, a shape without colours. |
| 4. Into the game | `skin('/art/cliff.png')` in place of a colour or a grain; `model('/art/golem.glb', { size, surface })` in place of a box. | The thing in the game, where a memo on it reaches the part that placed it. |

- **The greybox does not wait for any of this.** A thing that will be a model is a box of its final size in the greybox (`model` shows exactly that box until its file is there), and the box is what is solid. The shape arrives in the art pass and nothing moves.
- **A shape is for what boxes cannot say**: the hero, a creature, a statue, a gnarled tree. Walls, floors, platforms and anything the player stands on stay the kit's boxes and ground, with a `grain` or a `skin`.
- **A shape made of one sketch guesses the back.** Look at it in the game from all sides. When it is wrong, draw the sketch again plainer or from another side and make it `again`. Tell the user what you see; they may prefer the kit's shapes.
- `make_model` can take minutes and says when it is still being made: go on with other work and call it again with the same name.
- One set of style words for every surface (`"hand-painted, soft, muted colours"`), so that they look like one world.
- Never edit the files in `public/art/` or `sketches/` yourself. Tell each agent in its piece which file its part uses (`/art/golem.glb`) and the size of its box.

## How the game is split

You write the agreement and the skeleton; the agents write the parts.

**The agreement** is `src/game/rules.ts`, written by you before `add_pieces` and read by every part: the three Cs as numbers (speed, jump height, body size, the camera's distance and pitch); the palette; **the level as data** (each platform and wall as a place and a size, or a `Plan` of letters with what each letter is; where each enemy walks; where each pickup lies; where the run starts and ends); the names of the world's groups (`foes`, `seeds`); the keys of the store (`score`, `lives`); the words parts say to each other and what goes with them (`hurt` with where it came from, `struck` with the thing, `ended` with `won` or `over`). Put it whole into the shared instructions. Work the level out in numbers before anyone builds: every gap narrower than the jump's length, every step lower than the jump's height, every place reachable. A part that needs something that is not in the agreement asks for it in its report; it does not invent one.

**The skeleton** is the screen file (`src/screens/Play.tsx`) with `<Game3D stages={{ title: [...], play: [...] }} start="title" />`, every part imported from its own file, and each of those files already there as a part that does nothing (`export const Foes: Part = { name: 'Foes' };`). From then on the game runs, and fills in as the parts are saved.

**The order of a stage's parts is the order they run in**: the sky first (without it the stage is dark), then the level (it makes what is solid), moving platforms, the player (it sets `world.player` and the camera), then whatever needs the player (enemies, pickups), and the HUD last.

**The parts of the design stage (the greybox)**, one piece each: the sky in its plainest form; the level's solids from the agreement, in grey, with its landmark; each moving thing of the level; the player with `Mover` and the camera; each kind of enemy as a plain shape that already moves, hurts and can be beaten; the pickups and the goal; the HUD, the title and the end banners; and **the look piece** (`src/game/Look.ts`: the hero, one enemy and one corner in their final look, shown on a stage of its own, `look`, that the test bar opens).

**The parts of the develop stage**: the art pass (the same files, one piece each: the level's boxes become the place, the enemy becomes the creature, in the approved look, with nothing solid moved); the light pass (the sky part); the rules that span parts (scoring, the end of a run, a timer, the next level); more of the level when the plan has it; tuning.

`src/play3d/` is the kit and only you may edit it. If the game needs something the kit lacks, add it there before `add_pieces`, and name it in the shared instructions.

## What the kit cannot do

Say these to the user in the plan, as limits:

- **Solid things are boxes that stand along the world's axes.** A wall turned by 30 degrees is solid as the box around it. Slopes are made with `world.ground` (a height for every place: hills) or as low steps, which are walked up without a jump.
- **Characters are made of shapes** (boxes, balls, pills, tubes), moved in code: a walk is legs that swing, not a skinned model with bones. No photoreal people.
- No file models (glTF) unless the user put them in `public/`; no physics of tumbling crates; no multiplayer.

## Look at it being played

The game says how it stands in `window.__mxGame`: the stage, the state, where the player is and how fast, which way the camera looks, the numbers, where the things of every group are, every solid box, and the errors of parts that failed. A part that threw is switched off and listed there by name, and reported to you. **A 3D game that passes every check can still look wrong** (a thing under the floor, a black stage with no sky, a camera inside a wall): look at the preview itself after each wave of pieces, not only at the numbers.

## Directing the game from the workspace

- **A memo on a thing of the game goes to the part that made it.** Over every thing a part adds to the world, and over every word of the HUD, there is an unseen mark with that part's file and lines. So make each kind of thing in the part that owns it.
- **The pointer of the agent writing a part stands on that part's things**, for the same reason.
- **A test bar** under the game, in the workspace only: pause, slow, no harm, and a button to start each stage. Saving a part starts the game again on the stage it was on.

## Building a part of the game

Your piece is one part, in one file. It is an object with a name and up to two functions, and the stage calls them:

```ts
import * as THREE from 'three';
import { ball, join, put, steer, tube, type Part } from '../play3d';
import { C, ROUTES } from './rules';

export const Foes: Part = {
  name: 'Foes',
  create: ({ world, feel }) => {
    const foes = world.group('foes');
    for (const [a, b] of ROUTES) {
      const foe = foes.add(put(join(put(ball(0.5, C.foe, { flat: true, sides: 7 }), 0, 0.5, 0), put(tube(0, 0.14, 0.5, C.ink), 0, 1.1, 0)), ...a));
      foe.name = 'foe'; foe.userData = { a: new THREE.Vector3(...a), b: new THREE.Vector3(...b), to: 1, hp: 2 };
      world.body(foe, { radius: 0.5, height: 1 });
    }
    // Touching one hurts the player. The player's part decides what that means.
    world.touch(world.player!, 'foes', (foe) => world.say('hurt', { x: foe.position.x, z: foe.position.z }));
    // The player's part says which of them its strike reached.
    world.hear('struck', ((foe: THREE.Object3D) => {
      if (--foe.userData.hp > 0) { feel.hit(foe, { from: world.player! }); return; }
      feel.stop(80); feel.shake(0.4); feel.pop(foe.position, '+50'); feel.beat(foe, C.foe); world.store.add('score', 50);
    }) as never);
  },
  update: ({ world, feel }, dt) => {
    world.group('foes').each((foe) => {
      if (feel.reeling(foe)) return;
      const d = foe.userData as { a: THREE.Vector3; b: THREE.Vector3; to: number };
      if (steer(world, foe, d.to ? d.b : d.a, 2.2, dt) < 0.3) d.to = d.to ? 0 : 1;
    });
  },
};
```

What you are given, as `c` (take what you need: `({ scene, world, keys, cam, feel, hud, go })`):

- **Making things** (all from `../play3d`): `box(w, h, d, colour)`, `ball(r, colour)`, `tube(top, bottom, h, colour)` (a top of 0 is a cone), `pill(r, h, colour)`, `hoop`, `slab` (flat on the ground), each placed by its middle; `join(...)` makes several one thing; `put(thing, x, y, z, turn)` places it. A colour may carry a surface: `{ flat: true }` for faceted low-poly, `{ glow: '#ffd166' }` for what shines, `{ rough, metal, clear }`. `paint(w, h, (pen) => ...)` draws a picture in code for `look(colour, { map })`; `card` is a flat picture that faces the camera. `sky(scene, {...})` gives a stage its sky, sun with shadows, fill light and haze, and `lamp` a light at a place; `hills(size, height, colour)` is ground with a height everywhere. **Y is up, metres are the unit, and a character faces +z when its turn is 0.** Give each thing a `name`.
- **Ground, water and surfaces with relief** (also from `../play3d`). Nothing in the art pass is a flat plane of one colour.
  - `ground(shapers, { grain, bands, size, cells })` is ground with real relief, made of shapers applied in order: `{ kind: 'hills', rise, across }` (rolling ground), `{ kind: 'dent', x, z, radius, depth, rim }` (a crater, a pond's bed), `{ kind: 'mound', ... }`, `{ kind: 'level', x, z, radius, y }` (level ground where the game is played or a house stands), `{ kind: 'way', from, to, wide, y }` (a road, a river bed), `{ kind: 'ripples', height, every }` (dunes, furrows). It is coloured by height and steepness (`bands`: sand below, grass, stone above; steep faces are bare) and takes a `grain`. It returns `{ mesh, height }`: `scene.add(land.mesh); world.ground(land.height)`, and every body walks on exactly what is seen. Put a thing on it at `land.height(x, z)`. The shapers are the level's numbers: they belong in the agreement, and a memo ("a deeper pond", "a hill behind the shrine") is one shaper changed.
  - `water({ y, color, swell, every })` is a sheet of water whose surface swells and ripples. It is not solid: decide in the rules what wading into it means.
  - `lumpy(mesh, by, across)` gives any shape an uneven surface: a ball becomes a boulder, a tube a gnarled trunk, a box a worn block.
  - `model('/art/golem.glb', { size: [w, h, d], surface, turn })` is a thing whose shape comes from a file (made with `make_model`, or put in `public/` by the user). It is a plain box of `size` until the file has loaded and is fitted inside that box after, standing on its floor; a shape without colours takes `surface`. `world.solid(thing)` makes the box solid.
  - `grain(kind, { color, mark, depth, repeat })` is a surface with grain and relief that catches the light, in place of a plain colour, for `'stone' | 'grass' | 'sand' | 'earth' | 'wood' | 'brick' | 'metal' | 'cloth' | 'snow'`: `box(4, 1, 4, grain('brick', { repeat: [2, 1] }))`. `skin('/art/cliff.png', { depth, repeat })` is the same from a picture file of the app (one the user drew, or one made from a sketch): its light and dark are read as relief.
  - These cost pixels, not parts: on a weak machine the picture slows as it grows. Keep `cells` at 128 or less.
- `world`: what the parts share.
  - `world.solid(thing)` makes a thing solid (as the box around it; `{ moving: true }` for a platform a part moves, which then carries what stands on it); `world.wall(min, max)` is a solid nobody sees; `world.ground((x, z) => height)` is the floor.
  - `world.body(thing, { radius, height })` makes a thing fall, stand and stop at walls. Its position is at its feet. Set its speed (`world.bodyOf(thing).v`, metres a second) and the kit moves it; read `floor`, `wall`, `landed`. **Never set the position of a thing with a body**: `world.place(thing, x, y, z)`.
  - `world.group(name)`: `add`, `each`, `all`, `near(place, reach)`, `size`. `world.touch(a, 'group', fn, reach)` calls `fn` for each thing of the group that touches `a`. `world.remove(thing)` takes a thing out of the game.
  - `world.player` (set by the player's part), `world.store` (`get`, `set`, `add`, `on(key, fn)`), `world.say` and `world.hear`, `world.state` (`play` until the run ends), `world.ray` and `world.sees` (is the way between two places clear), and the word `fell` (said once with a thing that dropped below `world.pit`).
- `keys`: `keys.x` and `keys.y` (-1, 0, 1), `keys.down('jump')`, `keys.pressed('attack')` (once per press; ask once a frame). The names are `left right up down jump attack dash use start`. Never read a key code yourself.
- `cam`: `cam.chase(thing, { distance, pitch })`, `cam.above(thing)`, `cam.at(from, to)`; `cam.steer(keys.x, keys.y)` is the direction on the ground the keys mean.
- `feel`: the effects of the table above (their places are `THREE.Vector3`s: `thing.position`), `feel.float(thing)` for a pickup that hovers and turns, `feel.tween(ms, (t) => ...)` and `feel.after(ms, fn)` for anything timed (never `setTimeout`: it does not stop with the stage), and `feel.slash(by, 'group', { reach })`, which draws a strike and returns what it reached.
- `hud`: `hud.words('top-left', 'text')` returns what sets it anew, `hud.bar('top', {...})` what fills it, `hud.bump(el)`, `hud.banner(title, under)`. The places are `top-left top top-right left middle right bottom-left bottom bottom-right`.
- `Mover`, for the player's part: `new Mover(hero, world, keys, cam, feel, { speed, jump })` after `world.body(hero, ...)`, then `mover.update(dt, canSteer)` every frame; `mover.moving` and `mover.body.floor` say what to draw; `mover.launch(height)` for a spring.
- `go(stage)`: leave for another stage, or start this one again.

Rules that keep a part from breaking the others:

- **Own what the brief says you own, and nothing else.** To make something happen to another part's thing, `say` it; the part that owns the thing decides.
- **Read the agreement** (`rules.ts`) for every place, size, speed, group name, store key and word. Do not write a number or a name that is in it.
- **Set everything up in `create`**, which runs every time the stage starts: a variable at the top of the file that is set only once is stale on the second run.
- **In the art pass, what is solid stays where it is.** Dress a grey box as a rock by adding shapes around it or replacing the mesh with one of the same bounds; do not move, grow or turn what `world.solid` was given.
- **Respect `world.safe`**: the part that takes the player's life does nothing while it is true.
- **`dt` is seconds.** Move by `speed * dt`. `update` is not called while the world holds still on a blow, so there is nothing to check.
- **Use the kit's shapes and `look`**, which share their surfaces. A part that makes a new material or geometry every frame stops the game within a minute.
- **A few lights.** The sky's sun and fill light the world; add a `lamp` only where the look needs one, four in a stage at most.
- **No `Math.random()` for where things are**: a level is the same every run. Random is for sparks.
- Write for three.js 0.187 as the kit does (`import * as THREE from 'three'`), and add no other 3D package, loader or post-processing.

## A polish pass on a part of the game

Play the stretch of the game your part is in, and look at the picture, not only the numbers.

1. Go down the table of "Nothing in a game happens silently" for everything your part does. Add what is missing.
2. Does it still work the second time the stage starts? Start it again and look.
3. Is anything unfair: a thing that hurts with no way to see it coming, a body larger than what is seen? A near miss must be a miss.
4. Does your thing read at a glance from where the camera is: against the ground, in shadow, at a distance? Shape first, then colour, then a glow.
5. Is anything half in the floor, floating above it, or facing backwards?
6. Is anything still a plain box of one flat colour on flat ground? In the art pass the ground has relief (`ground`), large surfaces have a grain (`grain`, `skin`), and natural things are uneven (`lumpy`). What is solid stays where the greybox put it: only what is seen changes, and where the ground itself is reshaped, the place the game is played on is kept by a `level` or a `way`.
7. Is every number of yours that the agreement has taken from the agreement?

## Do not

- rebuild an existing game, or make its characters
- load a model, a picture, a sound or a font from another host
- import one part from another, or reach into another part's variables
- write your own movement in place of `Mover`, or move the camera from any part but the player's
- move, grow or turn a solid thing in the art pass
- set the position of a thing with a body directly, or use `setTimeout` and `setInterval`
- change a number, remove a thing or end the run without the effects of the table
- add a second `<Game3D>`, another canvas, or another 3D package
- turn shadows off, or leave a stage without a `sky`
