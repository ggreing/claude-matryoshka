# A game

For an app whose plan has `game`. It adds to the design guide; what is said there about type, colour and words still holds for the game's menus and HUD. The game itself has rules of its own, below.

The app is one screen with a game on it: a canvas the page scales to fit, run by the game kit (`src/play/`, on the Phaser engine). A game is made of **stages** (title, play, perhaps a shop or a second level), and each stage is a list of **parts**: the level, the player, a kind of enemy, the pickups, the HUD. One part is one file and one agent's work. The parts never import each other: they meet in the `world` the kit gives them all.

Pictures are drawn in code and sounds are made in code, unless the user gave their own: sketches in `sketches/` become the game's pictures (see "Pictures from the user's sketches"), and files the user put in `public/` are used as they are. Nothing is loaded from another host. And the game is this app's own: do not rebuild an existing game, its characters, its levels or its look, however well known. A genre and its mechanics are free to use; a particular game is not.

## The game's direction

Write it before the tokens, in seven short parts. It goes at the top of the design stage's shared instructions.

- **Loop**: what the player does over and over, in one sentence, and why it is fun to do twice. ("Run right, time jumps over gaps, strike slimes before they reach you; a clean run is fast and unhurt.") If you cannot say it in one sentence, the game is two games.
- **Verbs**: the three to five things the player can do (run, jump, swing, dash), each with its key. Every verb must matter somewhere in the level.
- **Opposition**: what stands in the way, three kinds at least, each asking for a different verb (a pit asks for a jump, a slime for a swing, a bat for timing).
- **Stakes and end**: what is lost on a mistake (a life, time, the combo), how the game is won, how it is lost. A game that cannot be lost is a toy; one that cannot be won is a treadmill. Unless the request is for exactly that.
- **Look**: the world in one line (dusk over pine hills, a neon grid, a paper cut-out), four to six colours with their hexes, and how things are drawn (rounded and soft, hard pixels, flat with one shadow). Everything is drawn in that one hand.
- **Size and view**: the picture's size (960 by 540 unless the game is tall), the tile size, from the side or from above, and how hard things fall.
- **Feel**: which effects carry the game: see the next section. Name the heaviest moment (a blow landing, a line clearing) and what happens on it.

## Nothing in a game happens silently

This is what separates a game from a diagram of one, and it is what gets left out. **Every event answers the player in at least three ways: something seen on the thing, something seen on the screen, something heard.** The kit's `feel` does each in one line, so there is no reason to skip any.

| When | On the thing | On the screen | Heard |
| --- | --- | --- | --- |
| The player jumps | `squash(0.8, 1.2)`, dust at the feet | | `sfx.jump` |
| The player lands | `squash(1.22, 0.8)`, dust | a small `shake` after a long fall | `sfx.land` |
| The player strikes | `slash` arc, a small lunge forward | | `sfx.swing` |
| A blow lands | `hit`: white flash, thrown back, `ring` | `stop` (hit-stop), `shake`, `pop` of the number | `sfx.hit` |
| An enemy is beaten | `beat`: bursts and is gone | `shake`, `pop('+50')`, `punch` for a big one | `sfx.hit` |
| The player is hurt | `hit` (knockback), `blink` while safe | `shake(0.7)`, `flash` red, the heart in the HUD reacts | `sfx.hurt` |
| Something is picked up | `burst` in its colour, `ring` for a rare one | the number in the HUD jumps | `sfx.coin`, `sfx.gem` |
| The level is won or lost | | `punch`, bursts, the banner springs in | `sfx.win`, `sfx.lose` |

`Runner` does the first two rows by itself. The rest is each part's job, and a part that changes a number or removes a thing without them is not finished.

Three more things that are always wanted:

- **The camera leads.** `feel.follow(player, { ahead, facing })` puts the camera ahead of the player, in the direction faced, and eases there. A camera locked to the player's middle shows as much of where they have been as of where they are going. Set the camera's bounds to the level, and give the far background two or three layers that move slower than the ground.
- **Movement forgives.** `Runner` already lets a jump happen a moment after leaving a ledge, remembers one pressed a moment early, and cuts a jump short when the key is let go. Do not write your own mover for a platformer, and do not remove these. Seen from above, use `Walker`.
- **Many small blows are quiet ones.** In a game where dozens of things are struck every second (a horde, a bullet storm), a pause, a ring and a sound on every blow is noise, and the game stutters. Use `feel.hit(thing, { from, quiet: true })` there: the flash and the knockback only. Keep the pause, the shake and the loud sound for what matters: a big one falling, the player hurt, a level gained. Seen from above, `hit` throws a thing straight away from where the blow came from.
- **A mistake costs a moment, not the run.** After being hurt the player is thrown back, cannot be hurt again for a second or so (and blinks to show it), and comes back near where they fell, not at the start.

## Pictures from the user's sketches

Before the look is decided, call `list_sketches`. The user may have put drawings in `sketches/`: a scan, a photo of paper, a rough picture, each named after what it shows (`hero.png`, `slime.jpg`, `night-sky.png`). When there are some, **the sketches are the look**: the game is drawn in their hand, and the Look of the direction describes them (their line, their colours, how round or sharp they are) instead of inventing another.

- **Make a picture of each sketch the game needs** with `make_art`, before `add_pieces`: `kind` sprite for a thing or a character (its paper is taken away and it is cut to its edges), background for what fills the window, tile for what repeats. Give the size it will have in the game. A sketch that is a row of poses becomes an animation with `frames`. Put every name, file, frame size and frame count in the agreement (`rules.ts`); the result of `make_art` has the line the art part writes (`file(scene, 'slime', '/art/slime.png', { width, height })`).
- **With ComfyUI running on the user's computer** (`list_sketches` says so), a sketch can first be redrawn as an illustration that keeps its shapes: `with: 'comfy'` and a `prompt` that says what it is and the style. Use the same style words for every picture, or the game looks like several games. Ask the user once, before the first, whether they want their sketches as they are or redrawn; do not redraw unasked. It makes candidates: the first is used, and `pick` puts another in its place.
- **The user judges a picture where it is used.** Put it in the game; a memo on the thing ("the other one", "darker", "bigger head") comes to the art part, which calls `make_art` again with `pick`, another `prompt`, another `tolerance`, or another size.
- **What has no sketch is drawn in code, in the same hand**: the same line weight and colour of line, the same flatness, colours taken from the sketches. A code-drawn coin beside a felt-pen hero must look like the same pen drew it.
- **A character that is one picture has no walking frames.** Give it life in code: `feel.waddle(thing)` rocks it as it moves, `feel.squash` on a jump, a blow, a landing. Do not slide a still picture across the screen.
- If paper is left around a picture, or part of the drawing vanished with it, call `make_art` again with a higher or lower `tolerance`. Never edit the files in `public/art/` or `sketches/` yourself.

## How the game is split

You write the skeleton and the agreement; the agents write the parts.

**The agreement** is `src/game/rules.ts`, written by you before `add_pieces` and read by every part: the picture's size and the tile size; the letters of the level and which are solid; the names of the world's groups (`solids`, `foes`, `coins`); the keys of the store (`score`, `lives`); the words parts say to each other and what goes with them (`hurt` with where it came from, `swing` with the box it covers and who swung, `bounce` with a power, `ended` with `won` or `over`); the names of the textures and animations the art part makes, with their frame sizes. Put it whole into the shared instructions. A part that needs a word, a group or a picture that is not in the agreement asks for it in its report; it does not invent one.

**The skeleton** is the screen file (`src/screens/Play.tsx`) with `<Game stages={{ title: [...], play: [...] }} start="title" />`, every part imported from its own file, and each of those files already there as a part that does nothing (`export const Enemies: Part = { name: 'Enemies' };`). From then on the game runs, and fills in as the parts are saved.

**The order of a stage's parts is the order they run in**, and it matters: the art first (it makes the pictures in `preload`), then the background, the level (it makes the grid and the solids), the player (it needs the grid), then whatever needs the player (enemies, pickups), and the HUD last.

**The parts of the design stage**, one piece each: the art (every picture and animation, in one file, in one hand); the background; the level (the grid and its solids, laid out so that every verb is needed and the first screen teaches the first verb with nothing that can hurt); the player; each kind of enemy or a small family of them; the pickups and hazards; the HUD and the end banner; the title. Say in each brief what the part owns, which groups it fills, which words it says and hears, and the row of the table above that is its job.

**The parts of the develop stage**: the rules that span parts (scoring and combos, lives and the end of a run, a timer, the next level), more levels, tuning. With a server (`api` in the plan): the scores it keeps.

**Keep it small enough to finish.** One level that plays well from end to end, with a title and an ending, before a second level, a shop or a boss. Three kinds of opposition, not eight.

`src/play/` is the kit and only you may edit it. If the game needs something the kit lacks (a new mover, a new effect), add it there before `add_pieces`, and name it in the shared instructions.

## Look at it being played

After the parts are in, play the game from the title to the end, more than once, and correct what only playing shows: a jump that cannot be made, an enemy that cannot be avoided, a stretch with nothing in it, a first screen that kills. The game says how it stands in `window.__mxGame` (the stage, the state, where the player and the moving things are, the numbers, the level's rows, and the errors of parts that failed): a part that threw is switched off and listed there by name, and reported to you.

## Directing the game from the workspace

The user directs a game as it is built, and the kit makes three things work for that, with nothing for you to write:

- **A memo on a thing of the game goes to the part that made it.** Over every thing a part adds to the scene there is an unseen mark with that part's file and lines. The user presses a slime, writes "slower", and the memo arrives with `src/game/Slimes.ts`. So make each kind of thing in the part that owns it: a thing made in the wrong part takes its memos to the wrong file.
- **The pointer of the agent writing a part stands on that part's things**, for the same reason.
- **A test bar** under the game, in the workspace only: pause, slow, no harm, and a button to start each stage. Saving a part starts the game again on the stage it was on.

## Building a part of the game

Your piece is one part, in one file. It is an object with a name and up to three functions, and the stage calls them:

```ts
import type * as Phaser from 'phaser';
import { sfx, type Part } from '../play';
import { TILE } from './rules';

type Sprite = Phaser.Types.Physics.Arcade.SpriteWithDynamicBody;

export const Slimes: Part = {
  name: 'Slimes',
  create: ({ scene, world, feel }) => {
    const foes = world.group('foes', { allowGravity: false });
    world.grid!.each((letter, x, y) => {
      if (letter !== 's') return;
      const e = foes.create(x, y + 4, 'slime') as Sprite;
      e.play('hop'); e.setData('dir', -1).setData('hp', 2);
    });
    // Touching one hurts the player. The player's part decides what that means.
    scene.physics.add.overlap(world.player!, foes, (_p, o) => world.say('hurt', { x: (o as Sprite).x }));
    // The player's swing reaches some of them.
    world.hear('swing', ((area: Phaser.Geom.Rectangle, by: Sprite) => {
      for (const e of feel.struck<Sprite>(area, foes)) {
        const hp = (e.getData('hp') as number) - 1; e.setData('hp', hp);
        if (hp > 0) { feel.hit(e, { from: by }); continue; }
        feel.stop(70); feel.beat(e, 0x7bd389); feel.pop(e.x, e.y - 16, '+50'); feel.shake(0.35); sfx.hit(); world.store.add('score', 50);
      }
    }) as never);
  },
  update: ({ world, feel }, dt) => {
    if (feel.held) return;
    for (const o of world.group('foes').getChildren()) {
      const e = o as Sprite; if (!e.active || feel.reeling(e)) continue;
      let dir = e.getData('dir') as number;
      if (!world.grid!.canWalk(e.x, e.y, dir)) { dir = -dir; e.setData('dir', dir); }
      e.x += dir * 55 * dt; e.setFlipX(dir > 0);
    }
  },
};
```

What you are given, as `c` (take what you need: `({ scene, world, keys, feel, go })`):

- `scene`: the Phaser scene. Make things with `scene.add` and `scene.physics.add`, tween with `scene.tweens`, wait with `scene.time.delayedCall`.
- `world`: what the parts share. `world.group(name)` (things that move) and `world.fixed(name)` (things that stand still) give the same group to every part that asks by that name. `world.grid` is the level (`at`, `solid`, `cell`, `center`, `each`, `canWalk`). `world.player` is the player's sprite, set by the player's part. `world.store` holds the numbers (`get`, `set`, `add`, and `on(key, fn)` to hear a change). `world.say(word, ...)` and `world.hear(word, fn)` carry what happens between parts. `world.state` is `play` until the run ends: do nothing that changes the game when it is not.
- `keys`: `keys.x` and `keys.y` (-1, 0, 1), `keys.down('jump')`, `keys.pressed('attack')` (once per press; ask once a frame). The names are `left right up down jump attack dash start`; each is on the arrows and on WASD. Never read a key code yourself.
- `feel`: the effects of the table above, and `feel.place(thing, x, y)` to put a thing somewhere.
- `go(stage)`: leave for another stage, or start this one again.

Rules that keep a part from breaking the others:

- **Own what the brief says you own, and nothing else.** Do not create the player in the enemies' part, or change the score's meaning in the HUD. To make something happen to another part's thing, `say` it; the part that owns the thing decides.
- **Read the agreement** (`rules.ts`) for every size, letter, group name, store key, word and texture name. Do not write a number or a name that is in it.
- **Keep your state where the stage can start again.** Set everything up in `create`, which runs every time the stage starts; a variable at the top of the file that is set only once is stale on the second run.
- **Never set `x` and `y` on a thing with a body to move it somewhere else.** The body stays behind and the thing ends up inside the ground. Use `feel.place`.
- **Do not scale a thing with a body yourself.** Its body grows with it. `feel.squash` holds the body still.
- **Respect `world.safe`.** The part that takes the player's life does nothing while `world.safe` is true: the user's test bar sets it to look at the game without dying.
- **`dt` is seconds.** Move by `speed * dt`, never by a fixed step a frame.
- **Do nothing while `feel.held`** (the world is holding still on a blow) in your own movement code.
- **Draw with `sheet`**, in the look the direction names: gradients, round corners, a highlight and a shadow, an eye. A flat rectangle reads as a placeholder. Draw every frame of an animation with the same proportions, and give a walking or flying thing at least two frames.
- **No `Math.random()` for where things are in the level**: a level is the same every run unless the direction says otherwise. Random is for sparks.

## A polish pass on a part of the game

Play the stretch of the game your part is in.

1. Go down the table of "Nothing in a game happens silently" for everything your part does. Each event: on the thing, on the screen, heard. Add what is missing.
2. Does it still work the second time the stage starts (after a game over)? Start it again and look.
3. Is anything unfair: a thing that hurts with no way to see it coming, a hit box larger than its picture? Shrink the body of what hurts to the middle of its picture (`body.setSize`), so that a near miss is a miss.
4. Does your thing read at a glance against the background, and differ from the other kinds at a glance (shape first, then colour)?
5. Does it do anything while the run is over (`world.state` is not `play`) that it should not?
6. Is every number of your part's that the agreement has taken from the agreement?

## Do not

- rebuild an existing game, or draw its characters
- load a picture, a sound or a font from another host
- import one part from another, or reach into another part's variables
- write your own platformer movement in place of `Runner`, or remove its forgiveness
- move the camera from any part but the one the brief gives it to
- change a number, remove a thing or end the run without the effects of the table
- set `x`/`y` or the scale of a thing with a body directly
- add a second `<Game>` or another canvas
- make a game that needs the mouse and the keys at once unless the direction says so
