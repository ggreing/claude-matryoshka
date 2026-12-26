# A scroll story

For an app whose plan has `story`. It adds to the design guide; everything there still holds for the words of the page. The drawn world has rules of its own, below.

The page is one drawn picture that fills the window and stays put, with the page's words scrolling over it. The scroll is the story's clock: it moves the camera along a way, from one chapter's view to the next without a cut, and everything in the picture moves by it. Scroll back and it all runs backward; stop and it waits. The picture is drawn in code (SVG) by several agents at once, each making one thing of it in its own file, from a kit that is already in the project (`src/story/`). The kit carries what is hard to get right: the camera and how each view fits a wide window and a phone, the one loop everything moves from, the captions that come and go with the chapters. What the agents add is the world.

Nothing is downloaded: no images, no drawings from a library, no animation files, no fonts from another host. Every form is drawn in code. And the story is this app's own: do not redraw the characters, the scenes or the look of an existing site, film or comic, however well known.

## The story's direction

Write it before the tokens, in six short parts. It goes at the top of the design stage's shared instructions, after the direction of the design guide.

- **Way**: what travels, from where to where, and what the journey stands for. One traveller, one line. ("A parcel goes from the bench where it is packed to a door in town: how an order is handled." "A seed falls, roots and becomes a tree: how the savings plan grows.") Take it from what the product does. The reader should be able to say afterwards what happened.
- **Chapters**: four to six, each one sentence: what the camera rests on, and the one thing that happens there as it arrives (a door opens, a line is drawn, three more come out). Something must change in every chapter; a view where nothing happens is a slide.
- **Clock**: what the scroll stands for, told by the sky. Give each chapter a sky colour so that the whole page reads as time passing: dawn to night, spring to winter, the surface of the sea to its floor. Make the change large: the first sky and the last are as far apart as morning and night, and no two neighbours could be mistaken for each other. A dark sky is welcome at the end: lights come on against it, and the kit turns what is written on the sky to paper.
- **Hand**: how it is drawn, in one sentence that every agent can keep. The kit's hand is the default: one dark line of one weight around every near thing, flat colour inside, one darker shape for the side away from the light, printed dots for texture, large round forms, faces of two dots and a short curve.
- **Colour**: paper, ink, the traveller's own colour, which is used for nothing else in the picture, and three or four flat colours, each with a job ("blue: glass and water; yellow: light; green: whatever grows").
- **Layers**: what is far (hills, a skyline, clouds: pale, without the line), what the world stands on (the ground), and what is close to the lens (grass, a post, a lamp: it rushes past).

## How the story is split

The screen file (`src/screens/<Screen>.tsx`) is yours. It holds the story's table, the one `Story` with the world's things in their places, and after it the bar and the chapters:

```tsx
import { Dots, Follow, Ground, Spot, Story, type View } from '../story';
// ...and each thing from '../world/<Thing>', each chapter and the bar from '../components/<Name>'.

// One view per chapter: the middle of what must be seen, and how much of the way that is.
// `follow` is where the traveller stands in the view, from its `x`. `words` is where the
// chapter's words go; the picture takes the rest of the window.
const VIEWS: View[] = [
  { chapter: 'packed', x: 0,    wide: 700,  tall: 540, follow: -230, words: 'left',  sky: '#f6efe1', label: 'Packed' },
  { chapter: 'fields', x: 1850, wide: 1250, tall: 420, follow: -480, words: 'top',   sky: '#bfe3f2', label: 'Across the fields' },
  { chapter: 'bridge', x: 3640, wide: 640,  tall: 520, follow: 0,    words: 'right', sky: '#ffc98f', label: 'Over the river' },
  { chapter: 'town',   x: 5300, wide: 1320, tall: 420, follow: -500, words: 'top',   sky: '#f08a6b', label: 'Into town' },
  { chapter: 'door',   x: 7200, wide: 570,  tall: 540, follow: -180, words: 'left',  sky: '#2b3158', label: 'At the door' },
];

export function Home() {
  return (
    <main>
      <Story views={VIEWS} ink="#161615" paper="#fbf8f1" label="A parcel travels from a workshop, across fields and a river, to a door in town.">
        <Dots />
        <Spot x={1900} y={-470} depth={0.06}><Sun /></Spot>
        <Spot x={600} y={-400} depth={0.25}><Clouds /></Spot>
        <Spot x={3300} y={-430} depth={0.25}><Clouds seed={2} /></Spot>
        <Spot x={1400} depth={0.35} reach={1600}><Hills /></Spot>
        <Spot x={4700} depth={0.35} reach={1600}><Hills seed={2} /></Spot>
        <Ground />
        <Spot x={90}><Workshop /></Spot>
        <Spot x={1700}><Windmill /></Spot>
        <Spot x={2150} scale={0.8}><Windmill seed={2} /></Spot>
        <Spot x={3640}><Footbridge /></Spot>
        <Spot x={5400}><Houses /></Spot>
        <Spot x={7285}><Door /></Spot>
        <Follow wide={110} from={-230} until="door"><Parcel /></Follow>
        <Spot x={900} y={36} depth={1.5}><Grass /></Spot>
        <Spot x={2900} y={36} depth={1.5}><Grass seed={2} /></Spot>
      </Story>
      <TopBar />
      <Packed />
      <Fields />
      <Bridge />
      <Town />
      <AtTheDoor />
    </main>
  );
}
```

- **One Story in the app**, and only drawn things inside it: `Dots`, `Ground`, `Spot` and `Follow`, in the order they are painted (the furthest first). The bar and the chapters come after it, never inside: an HTML element inside the drawing is not shown.
- **The world is laid out on one line.** `x` runs along the way, to the right; a thing is drawn around its own zero, the point on the ground it stands on, with up as negative `y`; a `Spot` puts that zero at its `x`. A thing may stand below the ground line (a positive `y`): a nearer row, a boat low in the water. A way that comes home ends at a second drawing of the place it left, further along the line, not by turning back. One unit is about a pixel when the camera is close. A figure is 120 to 200 units tall, a house 300 to 450, and the line is 6 thick. Put the chapters 1,400 to 1,900 units apart, from one view's `x` to the next, and put small things in the stretches between (trees, posts, a fence): the camera passes them on its way, and an empty stretch reads as a gap.
- **A view says what must be seen**, not where the camera is: `x` is the middle of it, `wide` its width and a fifth more, `tall` its height and a fifth more. What must be seen is the chapter's subject and the traveller beside it, taken together, and nothing more: what stands further off may be cut by the window's edge. So `x` is the middle of that pair, and need not be where a thing stands. The kit does the rest for whatever window there is. `words` says where the chapter's words go, and the picture takes what is left. Beside them (`'left'`, `'right'`) it has a little over half of the window's width and two thirds of its height: on a laptop a view 720 wide and 580 tall shows its things at about full size, and one 1,200 wide shows them at two thirds, small under an empty sky. With the words across the top (`'top'`) it has the whole width and the lower half of the height: a view 1,300 wide and 400 tall is at full size. With the words on one line at the foot (`'low'`) it has the whole window. Beside its words a view at full size shows about 600 units of sky above the ground; under words across the top it shows about 400, and the middle of that is behind the words, so what is in that sky stands to the sides. On a phone the picture is in the upper half and the words are below it; all of the view but its margin is shown, so a wide view is drawn small there, and `narrow` names a shorter stretch around the same middle for a wide view of which only a part matters.
- **A chapter is one and a half windows long**: that much scrolling takes the camera from its view to the next. `length` changes it: 2 for a chapter where more happens on the way, 1.2 for a short one.
- **Alternate close chapters and wide ones**, where the story gives the choice: the chapters are the story's, and none is added or dropped for the pattern. A close chapter is the traveller and one thing beside it, or the traveller alone doing something: 450 to 650 units from side to side before the margin, beside its words (alternate `'left'` and `'right'`). A wide chapter is a group or a stretch of the way, 1,000 to 1,400 units before the margin, and low, with its words across the top: it has the whole width, so its things are drawn as large as a close chapter's and no part of the window is left empty (`'low'` when it is tall as well). Do not put two wide ones or three close ones in a row. The camera then pulls back and comes in as it travels, and the page reads as a film and not as a strip sliding by. End close, on the thing the page asks the reader to do. A last view that takes in a whole way longer than about 6,000 units makes everything too small to read.
- **Each thing of the world is a piece**: `src/world/<Thing>.tsx`, one agent each. The traveller, the subject of each chapter, what stands between, the far layer, the sky's things (a sun or a moon, and clouds, birds or stars along the whole way: an empty sky reads as unfinished), the near layer: eight to fourteen world pieces is usual. A piece's placeholder is the kit's `Soon`, a dashed outline of the room the thing will take, so the picture is laid out from the first minute: `export function Workshop() { return <Soon name="Workshop" wide={520} tall={400} />; }`. A thing that stands in several places takes a `seed` and differs a little by it: write the prop into the placeholder (`export function Windmill(_: { seed?: number })`) and into the brief.
- **What travels is in a `Follow`.** It keeps its place in the picture while the camera goes, so it moves along the way as the page scrolls, and comes to rest when the reader stops. Say in each view where it stands: `follow: -230` puts it 230 units to the left of that view's `x` (a view that does not say puts it at the Follow's own `dx`, the middle by default). The traveller and the subject stand side by side with 40 to 80 units between them, not one on the other, unless it goes into it or over it (through a door, across a bridge). Give the `Follow` the traveller's width (`wide`): the kit keeps all of it inside the window, on a phone too. `from` and `to` are the ends of its way; `until` names the chapter where it arrives and stays. What it does on the way (hops, rolls, walks) is its piece's work. It is in every chapter's picture: what it opens, lifts or carries in one chapter it closes or puts down as the camera leaves, unless the story needs it kept. There is one traveller. What comes out of it, or goes a little way with it (three more parcels, a flock), is drawn by the traveller's piece or by the chapter's subject, and moves inside that thing's own room. A second `Follow` is for something that goes the whole way as well; it says `own` and its `dx`, and keeps that distance in every view.
- **The sky and the ground are the kit's.** `Dots` is the sky's printed texture and goes first. `Ground` is the band the world stands on, with its line and small marks that pass as the camera travels; it takes a `color` (the paper by default) and comes after the far things and before whatever stands on it.
- **Depth.** `depth` below 1 is far and passes slowly (0.06 for a sun, 0.2 to 0.4 for clouds and hills); above 1 is close to the lens and rushes past (1.3 to 1.6). Far things come before the `Ground`, near ones last. A far thing is in the middle of the picture when the camera is at its `x`, and it leaves slowly: at a depth of 0.06 it is still in the window when the camera is 5,000 units further on. So a sun or a moon stays in the picture nearly the whole way: give it the `x` of the chapter where it should stand in the middle of the sky, say in its brief between which chapters it is up, and its piece raises and sets it. Far things join up when they stand no further apart than their width divided by their depth: hills 1,800 wide at a depth of 0.35, every 5,000 units. A thing wider than about 2,000 units needs a larger `reach`, or its ends are cut as it leaves.
- **The chapters are pieces as before**, in `src/components/`, each built on the kit's `Chapter` with the `id` its view names. Their placeholder is the empty chapter, which already has its length, so the page is as long as it will be and the camera travels from the first minute: `export function Fields() { return <Chapter id="fields" />; }`. The order of the chapters on the page is the order of the story. The top bar is a piece too, built on the kit's `Bar`, with the kit's `Way` in it.
- **Links go to chapters**: `<a href="#door">`. The page then travels there, past everything on the way. Do not add `scroll-behavior` or a scroll library: the kit eases the picture itself.
- **The page's colour is the sky.** The `Story` paints it and blends it from one chapter's `sky` to the next. Write no `background` for `html`, `body` or `#root` in `src/index.css`, and wrap nothing that covers the window around the chapters: a background over the picture hides it. Only a caption's own panel has one.
- **Tokens.** The kit brings two faces of its own, already declared: `"Bricolage Grotesque"` (a display face with weights 200 to 800, and widths down to 75%: `font-stretch`) and `"Shantell Sans"` (hand-lettered, for words inside the drawing; the class `story-hand` sets it). Put Bricolage Grotesque first in `--font-display`, whichever row of the design guide's table the user's answer picks; the row still chooses the interface face, the tint of paper and ink, and the accent. Name every colour of the drawing in `@theme` (`--color-paper`, `--color-ink`, and the three or four flat colours by what they are for), and give the same paper and ink to the `Story`. In a drawing, write them as `fill="var(--color-leaf)"`.
- **Register the world first.** A story is one screen, so every piece of it would wait for one `add_pieces`. Call it twice for that screen instead: first with the things of the world, and start the agents it asks for at once; then with the bar and the chapters. The picture is being drawn while you write the second list. Both lists are in before you call `wait_for_work`.
- **Two stages, one picture.** In the design stage every thing is drawn whole and standing still, and every chapter gets its words: when that stage is done the page is a finished picture book that already travels with the scroll, because the camera is the kit's. In the develop stage the same files are registered again and the picture comes alive: those briefs say what each thing does by itself, what the traveller does on its way, and what happens at which chapter. A chapter's develop brief is its links and buttons.
- **Say in each world piece's design brief**: what it is and what it is for in the story; the room it has (so wide, so tall, standing on its zero); its colours by name; and which of its parts will move later, so that each is drawn as a group of its own. **In its develop brief**: what moves by itself, and what it does at which chapter, by the chapter's `id` ("as the camera arrives at `fields`, the flag runs up its pole; as it leaves, the door shuts"). List every chapter `id` with its `x` in the shared instructions of both stages. The agent cannot see the other pieces.
- `src/story/` is the kit and only you may edit it. If the direction needs a part the kit lacks, add it there before `add_pieces`, and name it in the shared instructions.

The table is the composition, and you write it without seeing the page, so check it by its numbers before the pieces go out. For each view: where does the traveller stand (`x` + `follow`), where does the subject, and is `wide` the two together and a fifth more, with `x` in the middle of them? Is a close view beside its words and a wide one under them? Do close and wide alternate, and is the last one close? Does every stretch between two chapters hold something to pass, and does the sky hold something in every view? When a memo says a subject is cut off, small, or under its caption, the correction is in the table.

## Building a piece of the story

Your file exports one component that returns one group of drawn things. It is used inside the Story's drawing: it does not make an `<svg>` of its own.

```tsx
import { useRef } from 'react';
import { arrive, Bubble, move, Pop, Shadow, time, useTick, view } from '../story';

/** A windmill. Its sails turn in the wind, and with the page as it travels. */
export function Windmill({ seed = 0 }: { seed?: number }) {
  const sails = useRef<SVGGElement>(null);
  useTick(() => {
    move(sails.current, { rotate: seed * 40 + time.now * 22 + view.x * 0.18, origin: [0, -330] });
  });
  return (
    <g aria-label="Windmill">
      <Shadow wide={220} />
      <path className="ink" d="M-70 0L-44 -330H44L70 0Z" fill="var(--color-paper)" />
      <path d="M14 -330H44L70 0H34Z" fill="var(--color-ink)" opacity="0.13" />
      <path className="ink" d="M-22 0v-70a22 22 0 0 1 44 0v70" fill="var(--color-sky)" />
      <g ref={sails}>
        {[0, 90, 180, 270].map((turn) => (
          <path key={turn} className="ink" d="M-13 -340l-11 -190h48l-11 190Z" fill="var(--color-accent)" transform={`rotate(${turn} 0 -330)`} />
        ))}
        <circle className="ink" cx="0" cy="-330" r="15" fill="var(--color-ink)" />
      </g>
      <Pop when={() => arrive('fields', 0.6, 0.9)} origin={[52, -250]}>
        <Bubble x={52} y={-250} lines={['Windy', 'today!']} />
      </Pop>
    </g>
  );
}
```

**The two stages.** In the design stage, draw your thing whole and standing still: its form, its colours, its line, its shade. Put each part the brief says will move in a group of its own, with no `transform` attribute on that group. In the develop stage the file comes back with a brief that says what moves: add the one `useTick` then, and change the drawing only where the motion needs it. (The example above is a finished piece, after both.)

**What the kit gives** (import from `'../story'`; read `src/story/` for the exact options):

- the line: `className="ink"` (the drawing's line, 6 thick, round) and `className="ink-thin"` (for what is drawn inside a shape); `className="story-hand"` for words in the drawing
- drawing parts: `Shadow` (under whatever stands on the ground), `Halftone` (printed dots as a fill), `Bubble` (what someone says), `Burst` (something just happened here)
- parts that move by themselves: `Pop` (pops into place), `Draw` (a line that is drawn), `Bob` (keeps rising and falling a little)
- `useTick(fn)`: runs `fn` every frame while your thing is in the picture, from the story's one loop
- the story's clock, read inside `useTick`: `arrive(id)` goes 0 to 1 while the camera comes to that chapter and stays 1; `leave(id)` goes 0 to 1 while it goes on to the next; `near(id)` is 1 at the chapter and 0 halfway to its neighbours. `arrive('fields', 0.5, 1)` is the second half of that way
- `time.now` (seconds, for what moves by itself), `intro.now` (0 to 1 in the first second and a half, for what arrives when the page opens: the first chapter has no way to it), `view` (the camera: `view.x`, `view.speed`), `usePlace()` (where your own thing is: `x`, and `speed` for a thing in a `Follow`)
- `move(element, pose)`: puts an element in a pose (`x`, `y`, `rotate`, `scale`, `scaleX`, `scaleY`, `opacity`, and the `origin` it turns about)
- arithmetic: `ease`, `settle`, `overshoot`, `part`, `mix`, `hop`, `squash`, `sway`, and `rand(seed)`. Never `Math.random()`: the picture must be the same on every visit and every reload

**Form.** Build a thing from a few large, plain shapes: rectangles with round corners, circles, and paths of straight lines and simple curves. Every near shape has the line (`className="ink"`) and a flat fill; what is far has no line and paler colours. Give each thing one clear outline: filled in black it should still be recognisable. Draw it standing on its own zero: the ground is `y = 0`, up is negative, and the middle of its foot is `x = 0`. Stay inside the room the brief gives.

Work in whole numbers, large shapes first. Let shapes overlap instead of meeting edge to edge (a roof overhangs its walls, a head sits over its body): the order in the file is the order they are painted. Then add the three or four small things that say what it is (a chimney, a sign, a handle, a patch), and leave no large face empty: a wall gets a window or a row of planks in `ink-thin`, a side gets a patch of `Halftone`. Keep the corners' roundness the same across the thing.

**Light.** It comes from the upper left. On the side away from it, lay one darker shape over the fill: the ink colour at an opacity of 0.12 to 0.16, without a line, following the form. A short stroke of paper on the side toward the light is enough for a shine. No gradients, no blur, no filters, no drop shadows: they are what makes a drawing look generated, and they are slow.

**Faces and figures.** A face is two dots and a short curve, set a little below the middle; that is enough, and more is worse. Eyes blink by a squeeze (`scaleY`) for a tenth of a second every few seconds. A limb is a thick line with round ends, drawn twice: in ink, and thinner on top in its colour. Heads are large, hands and feet are plain.

**Motion.** Everything that moves in your piece is moved in one `useTick`, through refs, with `move`. Never set state there, and use no CSS animation, no transition and no `<animate>` in the drawing: they do not follow the scroll, and they run when the reader asked for stillness.

- What happens as the camera arrives is a function of `arrive` or `leave`, so it runs backward when the reader scrolls back: `move(door.current, { scaleX: 1 - 0.8 * ease(arrive('door', 0.5, 0.9)), origin: [-60, -90] })`.
- Several things that arrive do so one after another, each a little later: `arrive('team', 0.3 + i * 0.08, 0.6 + i * 0.08)`. Let them go a little past and settle (`overshoot`, or the kit's `Pop`).
- What moves by itself moves by `time.now`, a little: a bob of a few units, a lean of a degree or two, smoke that drifts. The kit holds `time` still for readers who asked for less motion.
- What travels moves by its own distance, so it steps by the way and not by the clock, and comes to rest when the reader stops: `const here = usePlace();` then `hop(here.x / 180)` is one hop every 180 units, and `Math.min(1, Math.abs(here.speed) / 260)` is how much it is going. Lean it into its speed, and squeeze it a little as it lands (`squash`).
- A part that turns about a joint takes that joint as its `origin`, as a point in the drawing's own numbers (`origin: [22, -118]`): a shoulder, a hinge, an axle.
- An element that `move` moves has no `transform` attribute of its own: put the group that places a thing (`<g transform="translate(120 -40)">`) around the group that moves (`<g ref={arm}>`).

The large things stand there from the start, so the camera finds them as it comes. What arrives with a chapter is the life on and around them: a flag goes up, a lamp comes on, a line is drawn, someone speaks.

**Names.** Give the outer group an `aria-label` in the app's language ("Windmill"), and each part a reader might point at one of its own (`<g aria-label="Sails">`). The user presses things in the picture to leave memos, and the name is what they are shown. Begin every `id` you write (a `Halftone`, a clip path) with the name of your piece: all the pieces share one drawing.

**Words in the drawing** (a sign, a number, a speech bubble) are part of the picture: `className="story-hand"`, few, and in the app's language. What the reader must read is in the chapters, not here.

**Cost.** The page has to stay smooth while it scrolls. Forty to a hundred shapes for a large thing, fewer for a small one; repeat with `map` and `rand` instead of writing each out. Make nothing new in `useTick` that could be made once.

**A chapter of the page.** When your piece is a chapter and not a thing of the world, build it on `Chapter`, with the `id` your brief names:

```tsx
import { Chapter, Reveal } from '../story';

export function Fields() {
  return (
    <Chapter id="fields">
      <Reveal><h2 className="font-display text-4xl font-extrabold leading-none tracking-tight">Across the fields</h2></Reveal>
      <Reveal delay={90}><p className="mt-3 text-lg">The sails turn faster the faster you go.</p></Reveal>
    </Chapter>
  );
}
```

`Chapter` gives the length of the page it takes, the panel its words stand on (paper, the drawing's line, a hard shadow), the side of the window, the phone layout, and it brings the words in as the camera comes to rest and takes them out as it goes on. Do not set a height, a width, a position or a background on it, and do not rebuild its layout with your own classes. Keep it short: a heading, two or three sentences, at most one button or one list of three. The opening chapter may take `plain`: its words are then written straight on the sky, large (`text-6xl` or more, heavy, tight), with nothing behind them. Words written on the sky take the colour `var(--story-over)`, ink by day and paper by night; `plain` and the `Bar` set it themselves.

The top bar is the kit's `Bar` with the name on the left and the kit's `Way` (a mark for each chapter, and a line that fills as the page goes) on the right:

```tsx
import { Bar, Way } from '../story';

export function TopBar() {
  return (
    <Bar>
      <a href="#packed" className="font-display text-xl font-extrabold tracking-tight">Parcel No. 7</a>
      <Way />
    </Bar>
  );
}
```

**Stay in place.** The brief says where your thing stands and how much room it has. Do not move the camera, the sky or the ground, and keep within your room: the pieces beside yours were told theirs.

## A polish pass on a piece of the story

Look at the thing as the reader does: as the camera arrives, while it rests, as it leaves, and coming back.

1. Is its outline clear against the sky and the things behind it? A fill close to the sky's colour needs the line, or another colour.
2. Does every near shape have the line, and is it the same weight everywhere? A shape drawn with its own `stroke-width` stands out as someone else's.
3. Is there a darker shape on the side away from the light, and does it follow the form?
4. Does anything repeat exactly (same size, same lean, even spacing)? Break it with `rand`.
5. Does something happen as the camera arrives, and does it run backward when the page is scrolled back? Is anything driven by a timer or a state that should go by `arrive`?
6. Does anything jump: at the top of the page, at the bottom, or when the scroll turns round? Clamp and ease it.
7. Does a part that turns do so about its joint, and does anything that moves carry a `transform` attribute it should not?
8. Does each thing have a name the user would recognise?

For a chapter of the page: read it at phone width too. Is it on `Chapter`, with nothing of its own fighting that layout? Is it short enough to fit its panel on a phone? Does each block arrive with `Reveal`, the later ones a little later?

## Do not

- load an image, a drawing, an animation or a font from another host
- make a second `Story`, an `<svg>` of your own, or put an HTML element inside the drawing
- use `Math.random()`, set state inside `useTick`, or animate the drawing with CSS or `<animate>`
- use gradients, blur, filters or drop shadows in the drawing
- put a background on anything that lies over the picture, or rebuild what `Chapter`, `Bar` and `Way` already do
- move things by the clock that should move by the scroll
- copy the characters, the scenes or the look of an existing site, film or comic
