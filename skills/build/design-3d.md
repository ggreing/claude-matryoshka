# A 3D scene

For an app whose plan has `scene3d`. It adds to the design guide; everything there still holds for the page that lies over the scene.

The page is one fixed 3D canvas with the page's text scrolling over it. The scroll moves the camera through a few composed views. The scene is built by several agents at once, each making one thing of it in its own file, from a kit that is already in the project (`src/three/`). The kit carries what is hard to get right: the light, how the picture is developed, materials that look like ice, glass and metal, the camera's path. What the agents add is the subject.

Nothing is downloaded: no models, no textures, no HDR files, no fonts from another host. Every form is made in code. And the scene is this app's own: do not rebuild the scene of an existing site, however well known.

## The scene's direction

Write it before the tokens, in six lines. It goes at the top of the design stage's shared instructions, after the direction of the design guide.

- **Subject**: the one thing the page is about, as a physical object. One, and large: it fills a third to a half of the first view. ("A cluster of ice crystals growing from one point", "a brass orrery", "a stack of glass plates that opens like a book".) Take it from what the product is or does, not from what 3D sites usually show.
- **World**: where it stands, in three layers: something near the camera (dust, a few shards out of focus), the subject, and something far (a backdrop, a ring of light, a horizon).
- **Light**: which side the key comes from, the colour of the rim that draws the outline, how dark the dark is. Most of the picture is dark or most of it is light; a scene lit evenly from everywhere is flat.
- **Materials**: two, at most three. One that takes the light (ice, glass, polished metal), one quiet (matt), and light itself, used thinly.
- **Colour**: the background, one hue for the light, one accent used once. The page's tokens come from the same three.
- **Camera**: one view per chapter of the page, each written as a sentence ("opens low and to the left, the subject on the right two thirds"; "moves around to the right and up"; "ends above, looking down into it"). The text of each chapter sits on the side the subject is not.

## How the scene is split

The screen file (`src/screens/<Screen>.tsx`) is yours. It holds the one `Stage`, the `Lighting`, the `CameraPath` with its stops, the kit's ready parts (`Backdrop`, `Grid` or `Pool`, `Dust`) and the things of the scene, and after the Stage the page's chapters:

```tsx
import { useRef } from 'react';
import type { Group } from 'three';
import { Backdrop, CameraPath, Dust, Lighting, Pool, Shade, Stage, useSpin, useTurn, type Look } from '../three';

// One view per chapter, said by where the camera stands around the subject. The kit frames
// each for the window: beside the words on a wide one, above them on a phone.
const VIEWS: Look[] = [
  { at: 0,   angle: -18, lift: 14, side: 'right' },           // the opening: the words are on the left
  { at: 0.5, angle: 50,  lift: 26, fill: 0.9, side: 'left' }, // closer, from higher, the words on the right
  { at: 1,   angle: 150, lift: 10, side: 'right' },
];

/** The subject: one named group that holds its parts, turns slowly and can be dragged round. */
function Planetarium() {
  const ref = useRef<Group>(null);
  useSpin(ref, 0.6);
  const turn = useTurn(ref);
  return (
    <group ref={ref} name="Planetarium" {...turn}>
      <Plinth />
      <Gears />
      <Planets />
    </group>
  );
}

export function Home() {
  return (
    <main>
      <Stage background="#12100e" haze={[13, 34]}>
        <Backdrop top="#1d1813" bottom="#0a0908" band="#8a6232" />
        <Lighting warm="#ffd9a8" cool="#a8c4e0" />
        <CameraPath subject="Planetarium" stops={VIEWS} />
        <Planetarium />
        <FarRings />
        <Shade size={7} />
        <Pool color="#6b4a24" />
        <Dust />
      </Stage>
      <TopBar />
      <Opening />
      <HowItIsMade />
      <Ordering />
    </main>
  );
}
```

- **One Stage in the app.** A second canvas halves the frame rate.
- **Each thing of the scene is a piece**: `src/scene/<Thing>.tsx`, one agent each. Split the subject from what surrounds it, and a large subject into parts that can be made apart (the crystals, the base they stand on, the rings behind). Three to six scene pieces is usual. Their placeholder is an empty group with a name: `export function Cluster() { return <group name="Ice cluster" />; }`.
- **The chapters are pieces as before**, in `src/components/`, and each is built on the kit's `Chapter`: one window tall, its words in a column on the side the subject is not (`side="left"`, `"right"` or `"center"`: say which in the brief, from the camera's view at that stop). On a phone `Chapter` puts the words below the subject on a fade, by itself. Their number sets the camera's stops: with three chapters the stops are at 0, 0.5 and 1. The top bar is a piece too, built on the kit's `Bar`.
- **The camera is told where to stand, not where exactly.** Put the parts of the subject in one named group and give `CameraPath` that name (`subject="Planetarium"`): the kit measures the group and frames it for whatever window there is, so the subject is never small in a corner on a wide screen or cut off on a phone. Each stop says the `angle` round the subject (0 in front, 90 at its right, 180 behind), the `lift` (how far above level), the `side` of the window the subject stands on, and for a closer view a larger `fill`. A stop's `side` is the opposite of its chapter's `side`. Change the angle by 40 degrees or more between neighbours, and the lift too, so that scrolling is a walk round the thing and not a nudge. What is around the subject (far rings, a sky, a floor) stays outside the group.
- **The menu's links go to chapters of the same page**: give each chapter an `id` and link to it (`<a href="#pricing">`). With `html { scroll-behavior: smooth; }` in `src/index.css` the camera travels there.
- **Nothing that lies over the scene has a background.** Not `<main>`, not a chapter, not `#root`, not `body`: a background anywhere above the canvas hides the scene. The colour of the page is the Stage's `background`, and the Stage puts it on the page itself: write no `background` for `html` or `body` in `src/index.css`.
- **The fades are the kit's.** The top bar's fade and the fade under a chapter's words on a phone come with `Bar` and `Chapter`, in the Stage's `background` colour. Do not add others.
- **The subject can be held.** Its group turns slowly (`useSpin`) and can be dragged round by the reader (`useTurn`), as above: that, the camera on the scroll and things that answer the mouse are what make the page interactive rather than a film.
- **The words leave while the page travels.** `Chapter` fades its words out as its chapter leaves the window and the next one's in as it arrives, and the camera rests on a view and travels in between: in the middle of the way there is only the scene. Nothing to write for it; do not undo it with a chapter shorter than the window.
- **Say in each scene piece's brief** where the thing stands (the ground is `y = 0`, the subject stands at the origin, one unit is about a metre), how large it is, its material, how it moves, and what it does when the page scrolls or the mouse comes near. The agent cannot see the other pieces.
- `src/three/` is the kit and only you may edit it. If the direction needs a material or a part the kit lacks, add it there before `add_pieces`, and name it in the shared instructions.

Write the stops yourself, and look at them: after the pieces are in, the camera's views are the composition. A stop that points at nothing, or lets the subject leave the picture, is yours to correct.

## A filmed scene: people, cameras, weight, wet ground

When the request is a film, a short, a chase, a street, a crowd, anything with people in it or told in shots, the scene is not one subject on a plinth. It is a place, filmed. The kit has four more parts for that. Say in the direction which of them the scene uses, and write a seventh line, **Shots**: each shot as a sentence, with its lens.

- **People are the kit's people, never boxes.** `Person` is a real person: a face, photographed skin, hair, clothes with their cloth and seams, shoes, a skeleton that plays motion-captured clips, and a face that changes. Six come with the kit (`who`): `man` (a young man in a sweatshirt and jeans), `woman` (a young woman in casual clothes), `suit` (a middle-aged man in a dark suit), `worker` (a heavy-set man in overalls and boots), `office` (a middle-aged woman in a trouser suit), `elder` (an old man in a jacket). `Crowd` is many of them. A person made of cylinders and boxes reads as a toy: do not build one. A person is about 1.7 units tall, stands on `y = 0`, faces `+z`, and every clip plays in place, so walking somewhere is moving the group it is in. Things go in its hand or on its head (`hand`, `head`). The clips, by what they are for:
  - standing: `Idle_Loop`, `Idle_Talking_Loop`, `Idle_FoldArms_Loop`, `Idle_TalkingPhone_Loop`, `Idle_Torch_Loop` (holds a light up), `Idle_Lantern_Loop`, `Idle_Rail_Loop`, `Sitting_Idle_Loop`, `Driving_Loop`
  - moving: `Walk_Loop`, `Walk_Formal_Loop`, `Walk_Carry_Loop`, `Jog_Fwd_Loop`, `Sprint_Loop`, `Crouch_Fwd_Loop`, `Crouch_Idle_Loop`, `Push_Loop`, `Slide_Loop`, `Swim_Fwd_Loop`
  - once: `Roll`, `Jump_Start`, `Jump_Land`, `ClimbUp_1m`, `Interact`, `PickUp_Table`, `Fixing_Kneeling`, `Consume`, `OverhandThrow`, `Yes`, `Idle_No_Loop`, `LayToIdle` (gets up from the ground)
  - hurt: `Hit_Chest`, `Hit_Head`, `Hit_Knockback`, `Death01`
  - fighting: `Punch_Jab`, `Punch_Cross`, `Melee_Hook`, `Pistol_Idle_Loop`, `Pistol_Shoot`, `Pistol_Reload`, `Sword_Attack`, `Sword_Block`
  - the dead: `Zombie_Walk_Fwd_Loop`, `Zombie_Idle_Loop`, `Zombie_Scratch`

  The whole list is `CLIPS` in `src/three/people.tsx`.
- **A face follows what happens.** `mood` is what the face shows (`calm`, `afraid`, `shocked`, `pain`, `angry`, `grim`, `relieved`, `panting`, `dead`), and like `clip` it takes a function: the lead's face changes with the story, beat by beat, never one face from first frame to last. `breath` (0 to 1, or a function) is how hard the person breathes: the chest and the open mouth move with it, 0.15 at rest, 0.6 while hiding, 1 after a sprint. The eyes blink by themselves. Give the film two or three close shots of the lead's face (lens 45 to 70, at eye height, a metre or so away) where the mood changes: that is where the story is told.
- **The state of a person.** `wet` (rain: darker and shinier), `dirt` (blood and grime), `wind` (the cloth ripples) and `dead` (grey skin, dark veins, drained clothes: 0.8 to 1 for the dead) are numbers from 0 to 1. `tint` lays a colour over the clothes, so two of the same person in a crowd differ. The cloth ripples in wind but does not fold or swing with the body: do not write a scene that depends on a coat flapping.
- **A lead does several things.** One clip from the first frame to the last is a statue that walks. Give the person the story's beats: `clip` takes a function, and the clip it returns is blended into. Three to six clips for a lead, chosen by the shot (`shot.index`), by how far the shot has run (`shot.t`) or by the page (`within(from, to)`).
- **A crowd is not copies.** Give `Crowd` three or more clips and two or more `moods`; it deals out the six people, tints, speeds and a different start in each clip. 16 people is the most a scene carries at 30 frames a second (a person is 34,000 triangles in eight meshes): one crowd of 12 and a lead, or two crowds of 7.
- **Several cameras, cut between.** `Shots` replaces `CameraPath`: a list of shots, each held for a stretch of the page with its own place, lens and move, and cut to on a frame. Vary them as a film does: a wide establishing shot from high (lens 24 to 30), a close one at eye height on a long lens (50 to 70), a low one looking up (lens 20 to 24, a little `roll`), a hand-held one (`shake` 0.4 to 0.7) when someone runs. Never two shots in a row from the same height and distance. Give each shot one move at most (a slow push in, a crane down, a pan with the walker), and let a third of them be locked off. Six to ten shots for a page of six chapters. A phone gets the same shots through a wider lens; give a shot a `tall` view only where that loses the subject.
- **Every shot is lit.** A night is not black: it is dark with light in it. Each shot needs its subject in a pool of light (a `Lamp` over it, a sign beside it, a torch on it) and something lit far off to give depth. The Stage checks what was really drawn: a view that comes out almost black is reported as an error with the place on the page, and an agent is sent to it. Give the opening shot the most light of all, because it is what the user watches while the scene is being built.
- **Light that falls and is mirrored.** `Lamp` is a cone of light that falls off with distance; two of a scene's lamps may cast shadows (`shadow`), no more. `Wet` laid over the ground mirrors the scene in it, sharp in the puddles and broken on the asphalt: with it a night street has twice the light for the same lamps. One `Wet` per scene. Signs and screens are flat faces of a `meshBasicMaterial` brighter than white (`color={[3, 0.5, 0.4]}`, `toneMapped={false}`): they glow, and they show in the wet ground.
- **Photographed surfaces, never flat colour.** Roads, pavements, walls, shutters and cloth take `Surface`: a photographed material with its relief and roughness (`asphalt`, `concrete-pavers`, `concrete-wall`, `red-brick`, `grey-plaster`, `granite-tile`, `metal-plate`, `rusty-metal`, `denim-fabric`, `cotton-jersey`, `brown-leather`). It lays itself over the mesh by where the mesh is in the world: give it `metres` (how much of the world one tile covers) and, in rain, `wet`. A large face in one flat colour (`Matt`) is what makes a scene look like an old game: keep `Matt` and `Metal` for small made things, painted or lit.
- **Scanned things before built ones.** `Prop` puts a scanned thing on its base at its real size: `barrel`, `concrete-road-barrier`, `metal-trash-can`, `trashbag`, `cardboard-box`, `plastic-crate`, `wooden-crate`, `fire-hydrant`, `street-lamp`, `utility-box`, `hand-truck`, `modular-street-seating`, `wetfloorsign`, `covered-car`, `signal-flashlight` (for a hand). Dress a street with twenty to forty of them, turned and spread with `rand`, before building anything by hand; with `solid` (inside a `World`) one can be knocked over. What is built in code (a bus, a car, a shopfront) is modelled in more than boxes, with bevelled edges and a `Surface` on its large faces, and is kept out of close shots.
- **A real sky lights it.** `Sky` is a photograph of a real place all around the scene: it lights every surface and is what wet and shiny things mirror. `night-city` for a night street (`light` 0.15 to 0.4: the scene's lamps do the rest), `overcast-day` for a grey day. One per scene, in the screen file.
- **Feet that do not slide.** Someone who walks or runs across the set gets `walk`: the person goes forward by its own steps, on the way it faces, so the standing foot stays where it is. To take the person along a path instead, read `stride` (metres the feet carried it this frame) and move it yourself. Never move a walking person at a speed of your own: the feet skate. A `Crowd`'s walkers are carried by their steps already; `drift` only says which way.
- **Breath that is heard.** `sound` (0 to 1) on a lead makes the breath audible, following `breath`; it starts with the visitor's first click, key or scroll. One or two people at most.
- **Things that come down.** `Collapse` is a wall, pillar, barricade or stack that stands until its beat and then falls by real physics: it is built of blocks (60 at most) that are held still and let go when `when` turns true. Give it the `Surface` of what it is made of, and a `push` in the direction it falls. Inside a `World`.
- **Weight.** `World` runs real physics for what is inside it: a `Floor`, `Solid` things that fall, roll and are knocked over (cones, bins, crates, a trolley, bottles), and `Shove` on whatever walks or drives through them. Use it for what the story knocks about, a dozen to forty things, not for the buildings. Each `Solid` is drawn around its own middle and given the box or ball it collides as.
- **The budget for 30 frames a second**, on a laptop's graphics card: 16 people, 60 solids, 2 shadow lamps, 1 `Wet`, 400 draw calls, 1.5 million triangles. Repeat a thing with an `instancedMesh`, never with a hundred meshes. Windows of a tower are one instanced mesh or one face with a pattern, not a mesh each. The frame meter says what the scene costs: add `?fps` to the app's address.

### The order a filmed scene is made in

When the plan has `film`, this order is not advice: the server keeps it. You record story, storyboard, look, layout and grade with `film_step`; `add_pieces` takes the step of its pieces and is refused before the layout is recorded; agents are given a step's pieces only when the step before it is built.

A studio does not build a film all at once. It goes through departments in a fixed order, each working on what the one before approved, and a scene made in that order holds together where one made all at once does not. Follow the same order. The first three steps are yours, before `add_pieces`; the rest are the order of the pieces and of the passes inside each piece.

1. **Story.** Write the film in beats, one or two sentences each: what happens, who it happens to, what changes. Six to ten beats. A beat with no change in it is cut.
2. **Storyboard.** Turn each beat into one to three shots, as a list: what is in the frame, from where, on which lens, whether the camera moves, what the lead does and what the face shows. This list becomes the `Shots` array and the leads' `clip`, `mood` and `breath` functions. It goes into the shared instructions whole: every agent reads it.
3. **Look.** The direction's lines: the time of day and weather, the `Sky`, where the key light comes from, the two or three surfaces most of the picture is made of, the one accent colour.
4. **Layout (the sketch of the set).** Before any piece is given out, write the screen file so that the film already plays as a sketch: the `Stage` and `Sky`, the ground with its `Surface`, one key `Lamp`, the `Shots`, the people as `Person` at their marks, and for every thing of the set a plain grey box of its size in its place (`<mesh position={...}><boxGeometry args={[w, h, d]} /><Surface of="concrete-wall" /></mesh>`, in the piece's placeholder file). Scroll through it: every shot must already show what it is about. The user watches from this moment on, so the app is never black, and the composition is settled before anyone details anything. A piece that later replaces its grey box keeps the box's place and size.
5. **The set, far to near** (pieces of the design stage). Backdrop and skyline first, then the buildings, then the street, then what stands on it. Each piece goes through its passes in this order, and its brief names them:
   - *modelling*: the form, with its real proportions and bevelled edges, never a bare box;
   - *surfacing*: a `Surface` on every large face (`metres` set so that a brick is brick-sized), `Matt` or `Metal` only for small painted and made things;
   - *detail*: what tells its story (signs, shutters, stains, a broken pane), and `Prop`s for what stands around it;
   - *its own light*: windows, signs and lamps that belong to it.
6. **The people** (one piece for each lead, one for each crowd), in this order:
   - *casting*: who it is (`who`), age and role from the story, and how the night has left them (`wet`, `dirt`, `dead`, a `tint` in a crowd);
   - *costume and props*: what is in the hand, on the head, on the back;
   - *blocking*: where the person stands and goes in each shot (the group that carries the `Person`);
   - *performance*: the `clip` for each beat, with blends between them, three to six for a lead;
   - *face and breath*: the `mood` and `breath` for each beat, changing where the story turns.
7. **Effects** (pieces of the develop stage): rain, smoke and dust; then what has weight (`World`, `Solid`, `Prop` with `solid`, `Shove` on whoever walks through); then what breaks: a `Collapse` for the wall, barricade or shop front the story brings down, let go at its beat.
8. **Lighting** (a piece of the develop stage, after the set is surfaced): shot by shot, a pool of light on each shot's subject, a rim from behind to cut the figure out of the dark, something lit far off, at most two `Lamp`s with `shadow`.
9. **Reflection**: one `Wet` over the ground, its `strength` and `puddles` set by looking at the shots it shows in; `wet` on the surfaces and the people the rain reaches.
10. **Grade**: the Stage's `exposure`, `bloom` and `haze`, set last, with the whole film playing. Then scroll through every shot once more and correct what the lens shows.

Later steps send work back to earlier ones (a light shows a surface that repeats; a shot shows a wall with no detail): that is the process working, not a failure. Send the piece back with a memo to its agent.

```tsx
<Stage background="#070a10" haze={[14, 70]} exposure={1.1} surround={0.25}>
  <Sky of="night-city" light={0.25} show={0.12} />
  <Lamp position={[-4, 7, 2]} power={900} shadow />
  <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[80, 60]} /><Surface of="asphalt" metres={3} wet={0.7} /></mesh>
  <Street />
  <Wet size={[80, 60]} strength={0.8} puddles={0.5} />
  <Horde />
  <Survivor />
  <World>
    <Floor />
    <Cones />
  </World>
  <Shots shots={SHOTS} />
</Stage>
```

## Building a piece of the scene

Your file exports one component that returns the things it adds to the scene. It is used inside the Stage; it does not make a canvas, lights, a camera or effects of its own.

```tsx
import { useMemo, useRef } from 'react';
import type { Group } from 'three';
import { Ice, rand, shard, useSpin } from '../three';

export function Cluster() {
  const ref = useRef<Group>(null);
  useSpin(ref, 1.2);
  const crystals = useMemo(() => Array.from({ length: 12 }, (_, i) => ({
    geometry: shard(1.1 + rand(i) * 2.7, 0.16 + rand(i + 9) * 0.24),
    rotation: [rand(i + 5) * 0.6, rand(i + 7) * 6, rand(i + 3) * 0.6] as [number, number, number],
  })), []);
  return (
    <group ref={ref} name="Ice cluster">
      {crystals.map((c, i) => (
        <mesh key={i} geometry={c.geometry} rotation={c.rotation} name={`Crystal ${i + 1}`}><Ice /></mesh>
      ))}
    </group>
  );
}
```

**What the kit gives** (import from `'../three'`; read `src/three/` for the exact options):

- materials, placed inside a mesh: `Ice`, `Glass`, `Metal`, `Matt`, `Glow`
- shapes: `shard(height, radius)`, `lump(radius, seed, rough)`, `slab(w, h, d, round)`, and every three.js geometry as a tag (`<torusGeometry args={[2, 0.01, 8, 200]} />`)
- placing: `rand(seed)`, `scatter(count, seed, size)`. Never `Math.random()`: the scene must be the same on every visit and every reload
- motion: `useSpin`, `useFloat`, `useTurn` (the reader drags it round), `damp`, `ease`, `calm()`
- the scroll: `scroll.now` (0 at the top of the page, 1 at the bottom) and `within(from, to)` (0 to 1 across one stretch of it), read inside `useFrame`
- the opening: `intro.now` goes from 0 to 1 in the first two seconds, for a thing that arrives (rises into place, grows, lights up) when the page opens
- the ground: `Shade` under a thing that stands on it, so it does not seem to hover
- for a chapter of the page: `Chapter`, `Bar`, `Reveal`

**Form.** Build a thing from several simple forms rather than one primitive: a bare sphere, cube or torus knot reads as a demo. Vary size, lean and turn with `rand` so that nothing repeats exactly, and keep one clear silhouette: seen as a black shape against the background, it should still be recognisable. Hard-edged forms (`flatShading`, low detail) take this light better than smooth ones.

**Material.** The one the brief names, from the kit, with the direction's colours. Worked metal (brass, steel, aluminium) takes `brushed={0.5}`: without the fine lines it reads as plastic. Vary `polish` between the parts of one thing, a little, as real parts differ. `Ice` and `Glass` show what is behind them, so they need something behind them, and they are the costliest thing in the scene: a dozen large pieces at most. `Glow` is for thin things (a line, a ring, an edge), never a large face: its `strength` above 1 is what makes the Stage's bloom catch it.

**Names.** Give the outer group and each separate thing a `name` in the app's language ("얼음 결정", "Ring 2"). The user points at things in the scene to leave memos, and the name is what they are shown.

**Motion.** Slow and continuous: a turn of the whole thing once or twice a minute, a float of a few centimetres. Move things in `useFrame` through a ref; never call a state setter there. Use `damp` so that motion is the same at any frame rate, and skip idle motion when `calm()` is true.

**The scroll.** At least one thing in your piece answers it, in the way the brief says: opens, turns, rises, lights up. `within(0.3, 0.6)` gives how far through that chapter the reader is.

**The mouse.** Where the brief asks for it, a thing answers the pointer with `onPointerOver`, `onPointerOut` and `onClick` on its mesh: it lifts, turns toward the reader, brightens. Keep what it should become in a ref and move toward it with `damp` in `useFrame`. A thing that can be pressed sets `document.body.style.cursor = 'pointer'` while the pointer is on it and puts it back after.

**Cost.** The page has to stay smooth on a laptop without a graphics card of its own.

- Make every geometry in `useMemo`, never in the body of the component or in `useFrame`. Create no object inside `useFrame` (`new Vector3()` there, sixty times a second, is what makes a scene stutter).
- More than about thirty copies of one form: one `<instancedMesh>`, not thirty meshes.
- No shadows (`castShadow`), no extra lights, no render targets, no effects of your own: the Stage's light and effects are the scene's.
- Points in the hundreds, triangles in the tens of thousands for the whole piece.

**A chapter of the page.** When your piece is a chapter and not a thing of the scene, build it on `Chapter` (and the top bar on `Bar`), with the `side` your brief names:

```tsx
import { Chapter, Reveal } from '../three';

export function HowItIsMade() {
  return (
    <Chapter id="making" side="right">
      <Reveal><h2 className="font-display text-4xl text-ink">Four stages, all at one bench</h2></Reveal>
      <Reveal delay={120}><p className="mt-4 text-ink-2">...</p></Reveal>
    </Chapter>
  );
}
```

`Chapter` gives the height, the column, the padding that clears the top bar, and the phone layout. Do not set a height, a background or a width on it, and do not rebuild its layout with your own classes. Keep a chapter short: a heading, two or three sentences, at most one list of four, one action. What does not fit in one window on a phone is too much for a page whose picture is the point.

**Stay in place.** The brief says where your thing stands and how large it is. Do not move the camera, the fog or the background, and keep within your bounds: the pieces around yours were told theirs.

**A person in your piece** is the kit's `Person`, moved by the group it stands in. Its clip can change with the story:

```tsx
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group } from 'three';
import { Person, scroll, shot } from '../three';

export function Survivor() {
  const ref = useRef<Group>(null);
  useFrame(() => { if (ref.current) ref.current.position.z = 6 - scroll.now * 5; });
  return (
    <group ref={ref} name="Survivor" position={[2, 0, 6]} rotation={[0, Math.PI, 0]}>
      <Person who="man" wet={0.5} mood={() => (shot.index < 2 ? 'grim' : 'afraid')} breath={() => (shot.index < 2 ? 0.4 : 1)} clip={() => (shot.index < 2 ? 'Crouch_Fwd_Loop' : shot.t < 0.5 ? 'Sprint_Loop' : 'Roll')} hand={<Torch />} />
    </group>
  );
}
```

Never build a person from boxes, cylinders or spheres. A group of people is `Crowd`, with three or more clips. A thing with weight is a `Solid` (drawn around its own middle, with the `box` or `ball` it collides as), and whatever walks through such things carries a `Shove`; the screen file puts them inside its `World`, or your piece brings its own `World` if the brief says so. A lamp is the kit's `Lamp`; the brief says whether it may cast a shadow.

## A polish pass on a piece of the scene

Look at the thing as the camera does, at each stop.

1. Is its outline clear against what is behind it at every stop? If it melts into the background, it needs the rim light to catch an edge: turn a face toward it, or sharpen the form.
2. Does anything repeat exactly (same size, same angle, even spacing)? Break it with `rand`.
3. Is anything brighter than it should be? White faces that burn out, a glow wider than the thing it comes from: lower the `strength` or the size.
4. Does the motion ever jump, at the top of the page, at the bottom, or when the scroll reverses? Clamp and ease it.
5. Is every geometry memoised, and is `useFrame` free of `new`?
6. Does each thing have a name the user would recognise?

For a chapter of the page: read it at phone width too. Is it on `Chapter`, with nothing of its own fighting that layout? Does it fit in one window on a phone? Does each block arrive with `Reveal`, the later ones a little later?

## Do not

- load a model, a texture, an environment map or a font from another host, or any model, texture or sky but the kit's own (`Person`, `Prop`, `Surface`, `Sky`)
- build a person out of primitives: people are `Person` and `Crowd`
- give a lead one clip, one face and one breath for the whole film
- leave a view of the camera almost black
- add a second canvas, a camera, lights, shadows or post-processing in a piece
- use `Math.random()`, or set state inside `useFrame`
- put a background on anything that lies over the scene, or rebuild what `Chapter` and `Bar` already do
- leave a bare primitive as the subject
- copy the scene, the name or the look of an existing site
