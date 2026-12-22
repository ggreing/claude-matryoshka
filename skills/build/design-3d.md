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
import { Backdrop, CameraPath, Dust, Lighting, Pool, Stage } from '../three';

export function Home() {
  return (
    <main>
      <Stage background="#05080d" haze={[9, 26]}>
        <Backdrop top="#0a1422" bottom="#030508" band="#3f76b8" />
        <Lighting />
        <CameraPath stops={VIEWS} />
        <Cluster />
        <Halo />
        <Pool />
        <Dust />
      </Stage>
      <TopMenu />
      <Opening />
      <HowItWorks />
      <Pricing />
    </main>
  );
}
```

- **One Stage in the app.** A second canvas halves the frame rate.
- **Each thing of the scene is a piece**: `src/scene/<Thing>.tsx`, one agent each. Split the subject from what surrounds it, and a large subject into parts that can be made apart (the crystals, the base they stand on, the rings behind). Three to six scene pieces is usual. Their placeholder is an empty group with a name: `export function Cluster() { return <group name="Ice cluster" />; }`.
- **The chapters are pieces as before**, in `src/components/`. Each chapter is one window tall (`min-h-[100svh]`): this is the one place the rule against sizing to the window does not hold, and say so in the shared instructions. Their number sets the camera's stops: with three chapters the stops are at 0, 0.5 and 1.
- **The menu's links go to chapters of the same page**: give each chapter an `id` and link to it (`<a href="#pricing">`). With `html { scroll-behavior: smooth; }` in `src/index.css` the camera travels there.
- **Nothing that lies over the scene has a background.** Not `<main>`, not a chapter, not `#root`: a background anywhere above the canvas hides the scene. The colour of the page is the Stage's `background`; set `body`'s background to the same in `src/index.css`.
- **The one exception is a fixed top bar**: the chapters scroll under it, and their words would run through its links. Give it a fade from the page's colour to nothing (`bg-gradient-to-b from-[the background] to-transparent`), tall enough to carry its links, and keep each chapter's first line clear of it with padding at the top.
- **Words sit on a calm part of the picture.** On a wide window each chapter's text keeps to the side the subject is not. On a phone there is no side: the camera keeps the subject in the upper half, and each chapter's words sit in the lower half on a fade from the page's colour (`max-md:bg-gradient-to-t from-[the background] via-[the background]/80 to-transparent`), the second exception to the rule above. Say so in the chapters' briefs.
- **Say in each scene piece's brief** where the thing stands (the ground is `y = 0`, the subject stands at the origin, one unit is about a metre), how large it is, its material, how it moves, and what it does when the page scrolls or the mouse comes near. The agent cannot see the other pieces.
- `src/three/` is the kit and only you may edit it. If the direction needs a material or a part the kit lacks, add it there before `add_pieces`, and name it in the shared instructions.

Write the stops yourself, and look at them: after the pieces are in, the camera's views are the composition. A stop that points at nothing, or lets the subject leave the picture, is yours to correct.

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
- motion: `useSpin`, `useFloat`, `damp`, `ease`, `calm()`
- the scroll: `scroll.now` (0 at the top of the page, 1 at the bottom) and `within(from, to)` (0 to 1 across one stretch of it), read inside `useFrame`

**Form.** Build a thing from several simple forms rather than one primitive: a bare sphere, cube or torus knot reads as a demo. Vary size, lean and turn with `rand` so that nothing repeats exactly, and keep one clear silhouette: seen as a black shape against the background, it should still be recognisable. Hard-edged forms (`flatShading`, low detail) take this light better than smooth ones.

**Material.** The one the brief names, from the kit, with the direction's colours. `Ice` and `Glass` show what is behind them, so they need something behind them, and they are the costliest thing in the scene: a dozen large pieces at most. `Glow` is for thin things (a line, a ring, an edge), never a large face: its `strength` above 1 is what makes the Stage's bloom catch it.

**Names.** Give the outer group and each separate thing a `name` in the app's language ("얼음 결정", "Ring 2"). The user points at things in the scene to leave memos, and the name is what they are shown.

**Motion.** Slow and continuous: a turn of the whole thing once or twice a minute, a float of a few centimetres. Move things in `useFrame` through a ref; never call a state setter there. Use `damp` so that motion is the same at any frame rate, and skip idle motion when `calm()` is true.

**The scroll.** At least one thing in your piece answers it, in the way the brief says: opens, turns, rises, lights up. `within(0.3, 0.6)` gives how far through that chapter the reader is.

**The mouse.** Where the brief asks for it, a thing answers the pointer with `onPointerOver`, `onPointerOut` and `onClick` on its mesh: it lifts, turns toward the reader, brightens. Keep what it should become in a ref and move toward it with `damp` in `useFrame`. A thing that can be pressed sets `document.body.style.cursor = 'pointer'` while the pointer is on it and puts it back after.

**Cost.** The page has to stay smooth on a laptop without a graphics card of its own.

- Make every geometry in `useMemo`, never in the body of the component or in `useFrame`. Create no object inside `useFrame` (`new Vector3()` there, sixty times a second, is what makes a scene stutter).
- More than about thirty copies of one form: one `<instancedMesh>`, not thirty meshes.
- No shadows (`castShadow`), no extra lights, no render targets, no effects of your own: the Stage's light and effects are the scene's.
- Points in the hundreds, triangles in the tens of thousands for the whole piece.

**Stay in place.** The brief says where your thing stands and how large it is. Do not move the camera, the fog or the background, and keep within your bounds: the pieces around yours were told theirs.

## A polish pass on a piece of the scene

Look at the thing as the camera does, at each stop.

1. Is its outline clear against what is behind it at every stop? If it melts into the background, it needs the rim light to catch an edge: turn a face toward it, or sharpen the form.
2. Does anything repeat exactly (same size, same angle, even spacing)? Break it with `rand`.
3. Is anything brighter than it should be? White faces that burn out, a glow wider than the thing it comes from: lower the `strength` or the size.
4. Does the motion ever jump, at the top of the page, at the bottom, or when the scroll reverses? Clamp and ease it.
5. Is every geometry memoised, and is `useFrame` free of `new`?
6. Does each thing have a name the user would recognise?

For a chapter of the page: read it at phone width too. Words that lie over a bright or busy part of the scene need the fade behind them.

## Do not

- load a model, a texture, an environment map or a font from another host
- add a second canvas, a camera, lights, shadows or post-processing in a piece
- use `Math.random()`, or set state inside `useFrame`
- put a background on anything that lies over the scene
- leave a bare primitive as the subject
- copy the scene, the name or the look of an existing site
