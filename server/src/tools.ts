import { ArtError, SKETCHES, comfyAddress, comfyUp, drawSketch, listSketches, makeArt, makeModel, readDrawn, readManifest, readModels, type MadeRecord, type MakeOptions } from './art.js';
import fs from 'node:fs';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { Project, ProjectError, referenceView, type NextWork } from './store.js';
import { gist, type Trace } from './trace.js';
import { MAX_AGENTS, MIN_BRIEF_STEPS, type Decision, type Piece, type Task } from './types.js';

export interface ToolContext {
  project: Project;
  /** Start the workspace UI if it is not running yet and return its address. */
  ensureUi(): Promise<string>;
  /** Open the address in the user's browser (best effort). */
  openBrowser(url: string): void;
  /** How many browser tabs are connected to the workspace UI right now. */
  uiClients(): Promise<number>;
  /**
   * Upper bound for one blocking call. Claude Code moves an MCP call in the main
   * conversation to the background after two minutes, so this stays below that.
   */
  maxWaitSec: number;
  /** With nothing to do for this long, the Worker stops waiting. */
  restAfterSec: number;
  /** Puts the app template in place (with the server's files when it has one) and starts installing and running it. Returns the files it added. */
  beginPreview?: (options: { backend: boolean; scene: boolean; story: boolean; game: boolean; game3d: boolean }) => string[];
  /** The plan became a 3D one after building began: put the scene's packages and starting files in place. Returns the files it added or changed. */
  addScene?: () => string[];
  /** The plan became a scroll story after building began: put the story kit in place. Returns the files it added. */
  addStory?: () => string[];
  /** The plan became a game after building began: put the game kit and its package in place. Returns the files it added or changed. */
  addGame?: () => string[];
  /** The plan became a 3D game after building began: put the 3D game kit and its package in place. Returns the files it added or changed. */
  addGame3d?: () => string[];
  /** The plan got an API after building began: put the server's starting files in place. Returns the files it added. */
  addBackend?: () => string[];
  /** The design guide (skills/build/design.md): all of it for the Worker, its building part for the agents. */
  designGuide?: () => string;
  /** The guide for an app with a 3D scene (skills/build/design-3d.md), given along with the design guide when the plan has one. */
  sceneGuide?: () => string;
  /** The guide for an app that is a scroll story (skills/build/design-story.md), given along with the design guide when the plan is one. */
  storyGuide?: () => string;
  /** The guide for an app that is a game (skills/build/design-game.md), given along with the design guide when the plan is one. */
  gameGuide?: () => string;
  /** The guide for an app that is a 3D game (skills/build/design-game3d.md), given along with the design guide when the plan is one. */
  game3dGuide?: () => string;
  /** Where each call is noted, with what it was given and the gist of what it answered. */
  trace?: Trace;
  now?: () => number;
}

/** What the Worker is told when the app's server files are put in place. The build skill says the rest. */
const BACKEND_NOTE =
  "The plan has an API, so the app's server is in place too: backend/main.ts (serves each backend/routes/<name>.ts at /api/<name>), backend/db.ts (SQLite in .data/app.db), backend/schema.sql, backend/seed.ts, and src/api/http.ts for the screens. " +
  'Before add_pieces, write the shared files yourself: src/api/contract.ts, src/api/client.ts, schema.sql, seed.ts, and one route file per group of the API answering 501 for now; put the SAY sentences of src/api/http.ts in the language of the app. Only you may edit src/api/ and backend/main.ts, db.ts, schema.sql, seed.ts. ' +
  "The dev server runs the app's server and starts it again when its files change: do not run it yourself.";

/** The part of the design guide an agent builds by: from "Building a piece" to the end. */
export function buildingPart(guide: string): string {
  const at = guide.indexOf('## Building a piece');
  return at < 0 ? guide : guide.slice(at);
}

/**
 * A kit is a ready frame for one kind of app: starting files, a guide of its own, and a folder only
 * the Worker may edit. Everything else is built on the plain template by the design guide alone.
 * All that the tools know of a kit is in this table. Its order is its precedence: a plan that asks
 * for both is built as the first.
 */
export interface Kit {
  id: 'game3d' | 'scene' | 'story' | 'game';
  /** Whether the plan asks for it. */
  asked: (plan: { scene3d?: boolean; story?: boolean; game?: boolean; game3d?: boolean }) => boolean;
  /** The key its guide is given under. */
  guideKey: 'design_guide_game3d' | 'design_guide_3d' | 'design_guide_story' | 'design_guide_game';
  /** Where an agent's part of the guide begins: from this heading to the end. */
  building: string;
  /** The folder whose files show the kit was put in place. */
  dir: string;
  /** What the Worker is told when its files are put in place. The guide says the rest. */
  note: string;
  /** Puts its files into an app that is already being built. Returns the files it added or changed. */
  add: (ctx: ToolContext) => string[];
  guide: (ctx: ToolContext) => string | undefined;
}

export const KITS: Kit[] = [
  {
    // First: a game in 3D is a game, whatever else the plan says of 3D.
    id: 'game3d',
    asked: (plan) => plan.game3d === true,
    guideKey: 'design_guide_game3d',
    building: '## Building a part of the game',
    dir: 'src/play3d/',
    note:
      'The plan is a 3D game, so its package (three) and the 3D game kit are in place: src/play3d/ (Game3D for the page, Part and Ctx, World with bodies, solids, the ground and groups, Store, Keys, Cam for the camera that follows, Mover and steer for movement, Plan for levels drawn as letters, box, ball, tube, pill, join, look, paint, sky and hills for things made in code, Hud for the words on the screen, sfx and tone for sound, and Feel for blows, sparks and the camera\'s shake). ' +
      'Only you may edit src/play3d/. The game is built from that kit, greybox first: read design_guide_game3d before the tokens.',
    add: (ctx) => ctx.addGame3d?.() ?? [],
    guide: (ctx) => ctx.game3dGuide?.(),
  },
  {
    id: 'scene',
    asked: (plan) => plan.scene3d === true,
    guideKey: 'design_guide_3d',
    building: '## Building a piece of the scene',
    dir: 'src/three/',
    note:
      'The plan has a 3D scene, so its packages (three, @react-three/fiber, @react-three/postprocessing, @react-three/rapier) and a scene kit are in place: src/three/ (Stage, CameraPath and Shots, scroll helpers, materials, parts, shapes, World, Solid and Shove for physics, Wet and Lamp, Surface, Prop and Sky (photographed surfaces, scanned things and real skies), and Chapter, Bar and Reveal for the page over the scene), with their files in public/models/, public/textures/ and public/sky/. ' +
      'Only you may edit src/three/. The scene is built from that kit: read design_guide_3d before the tokens.',
    add: (ctx) => ctx.addScene?.() ?? [],
    guide: (ctx) => ctx.sceneGuide?.(),
  },
  {
    id: 'story',
    asked: (plan) => plan.story === true,
    guideKey: 'design_guide_story',
    building: '## Building a piece of the story',
    dir: 'src/story/',
    note:
      'The plan is a scroll story, so the story kit is in place: src/story/ (Story, Spot and Follow for the drawn world, the scroll clock and motion helpers, drawing parts, and Chapter, Bar, Reveal and Way for the page over the picture), with two fonts of its own. It needs no packages. ' +
      'Only you may edit src/story/. The story is built from that kit: read design_guide_story before the tokens.',
    add: (ctx) => ctx.addStory?.() ?? [],
    guide: (ctx) => ctx.storyGuide?.(),
  },
  {
    id: 'game',
    asked: (plan) => plan.game === true,
    guideKey: 'design_guide_game',
    building: '## Building a part of the game',
    dir: 'src/play/',
    note:
      'The plan is a game, so the game engine (phaser) and the game kit are in place: src/play/ (Game for the page, Part and Ctx, World and Store for what the parts share, Keys, Grid and Rows for levels, sheet and anim for pictures drawn in code, sfx and tone for sound, and Feel, Runner and Walker for the camera, blows, knockback and movement). ' +
      'Only you may edit src/play/. The game is built from that kit: read design_guide_game before the tokens.',
    add: (ctx) => ctx.addGame?.() ?? [],
    guide: (ctx) => ctx.gameGuide?.(),
  },
];

/** The kit a plan is built with: one at most. */
export const kitOf = (plan: { scene3d?: boolean; story?: boolean; game?: boolean; game3d?: boolean } | null | undefined): Kit | undefined => (plan ? KITS.find((kit) => kit.asked(plan)) : undefined);

/**
 * The router: which of the paths a plan is built on. It is decided once, from the plan, before
 * anything is built, and every path-specific rule asks it. A plan that asks for nothing special
 * is an ordinary app, built exactly as before any kit existed; a server is added to any path
 * when the plan has an API.
 */
export type RouteKind = 'app' | 'scene' | 'story' | 'game' | 'game3d';
export interface Route {
  kind: RouteKind;
  /** The app has a server of its own (the plan has an API). */
  server: boolean;
  /** One sentence for the Worker. */
  says: string;
}
const ROUTE_SAYS: Record<RouteKind, string> = {
  app: 'An ordinary web app or page: built from the app template with the design guide, screen by screen. No kit.',
  scene: 'A 3D page: one long page over a 3D scene that shows a thing or a place, built from the scene kit with design_guide_3d.',
  story: 'A scroll story: one drawn world the scroll moves through, built from the story kit with design_guide_story.',
  game: 'A game played in the browser: stages made of parts (player, enemies, level, HUD, rules), built from the game kit with design_guide_game.',
  game3d: 'A 3D game played in the browser: stages made of parts in a 3D world with a camera that follows, built greybox first from the 3D game kit with design_guide_game3d.',
};
export function routeOf(plan: { scene3d?: boolean; story?: boolean; game?: boolean; game3d?: boolean; api?: unknown[] } | null | undefined): Route {
  const kit = kitOf(plan);
  const kind: RouteKind = kit?.id ?? 'app';
  const server = (plan?.api?.length ?? 0) > 0;
  return { kind, server, says: ROUTE_SAYS[kind] + (server ? ' It has a server of its own: its routes are pieces of the develop stage.' : '') };
}

/** The part of a kit's guide an agent builds by. */
export function kitBuildingPart(kit: Kit, guide: string): string {
  const at = guide.indexOf(kit.building);
  return at < 0 ? guide : guide.slice(at);
}

const agentNo = z.number().int().min(1).max(MAX_AGENTS).describe('Your agent number, as given in the message that started you.');
const timeoutSec = z.number().int().min(1).optional().describe('How long this call may block. Default and maximum: 100.');

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

const ANSWERS_NOTE =
  'user_answers is what the user chose at the start, and it is what they asked for. `mood` picks the row of the table in the design guide, and the look stays inside that row. `feature_scope` says how much to build.';
const NO_ANSWERS_NOTE =
  'The user has not answered the start questions yet. Go on from the request. The answers of save_plan and set_stage carry user_answers once they have.';

/** The user's answers for the Worker, with a word about the plan when it is larger than they asked for. */
function heardFor(project: Project, screens: number): Record<string, unknown> {
  const answers = project.answers();
  if (!answers) return { user_answers: null, user_answers_note: NO_ANSWERS_NOTE };
  const essential = project.snapshot().profile?.scope === 'minimal';
  return {
    user_answers: answers,
    user_answers_note:
      ANSWERS_NOTE +
      (essential && screens > 3
        ? ` The user asked for only what is essential, and the plan has ${screens} screens: keep the ones the request cannot be done without and fold the rest into them.`
        : ''),
  };
}

function ok(value: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

/** Run a handler, turning request errors into tool errors the model can read and act on. */
async function run(fn: () => Promise<unknown> | unknown): Promise<ToolResult> {
  try {
    return ok(await fn());
  } catch (err) {
    if (err instanceof ProjectError) return { content: [{ type: 'text', text: err.message }], isError: true };
    throw err;
  }
}

/** What the asker is told about a decision. The proxy's reasoning stays in the UI. */
function forAsker(d: Decision) {
  return {
    id: d.id,
    question: d.question,
    status: d.status,
    chosen: d.chosen,
    chosen_label: d.options.find((o) => o.key === d.chosen)?.label ?? null,
    decided_by: d.decidedBy,
  };
}

function pieceView(p: Piece) {
  return { id: p.id, stage: p.stage, screen: p.screen, name: p.name, file: p.file, brief: p.brief, status: p.status, agent: p.agent, ...(p.panels?.length ? { panels: p.panels } : {}) };
}

/** The element the user pressed to leave a memo, for the agent that has to find it in the file. */
function pressed(t: Task): { tag: string | null; reads: string | null; first: number; last: number; nth: number; of: number } | null {
  const lines = t.anchor?.source ? /:(\d+):(\d+)$/.exec(t.anchor.source) : null;
  if (!lines) return null;
  return { tag: t.anchor?.tag ?? null, reads: t.anchor?.text ?? null, first: Number(lines[1]), last: Number(lines[2]), nth: t.anchor?.nth ?? 0, of: t.anchor?.of ?? 1 };
}

const CHECK_WHERE = {
  build: 'the dev server could not build the file',
  runtime: 'the page, while running',
  backend: "the app's server (it did not start, or failed while answering a request)",
} as const;

function taskView(t: Task) {
  const el = pressed(t);
  const refs = referenceView(t);
  return {
    id: t.id,
    kind: t.kind,
    text: t.text,
    file: t.file,
    piece: t.piece,
    where: t.anchor?.label ?? null,
    ...(el
      ? {
          element_the_user_pressed: {
            tag: el.tag,
            begins_with_the_words: el.reads,
            lines_when_the_memo_was_left: [el.first, el.last],
            ...(el.of > 1 ? { those_lines_drew: el.of, it_was_number: el.nth + 1 } : {}),
          },
        }
      : {}),
    ...(refs ? { reference_sites: refs } : {}),
    ...(t.check ? { error_seen: { where: CHECK_WHERE[t.check.source], line: t.check.line } } : {}),
    ...(t.anchor?.request
      ? {
          request_the_user_pointed_at: {
            request: `${t.anchor.request.method} ${t.anchor.request.path}`,
            answered: t.anchor.request.status,
            ...(t.anchor.request.error ? { server_error: t.anchor.request.error } : {}),
            ...(t.anchor.request.sent ? { sent: t.anchor.request.sent } : {}),
            ...(t.anchor.request.got ? { answer: t.anchor.request.got } : {}),
          },
        }
      : {}),
    ...(t.note ? { note_from_the_agent_that_passed_it_on: t.note } : {}),
  };
}

/** Agents sometimes guess the name of the id argument. Whichever name it came under, it must be there. */
function named(id: string | undefined, what: 'piece' | 'task'): string {
  if (!id) throw new ProjectError(`Pass the id of the ${what} as "id".`);
  return id;
}

/** What to do when the pressed element is one of several that the same lines draw. */
function several(el: { nth: number; of: number }): string {
  if (el.of < 2) return '';
  return `Those lines drew ${el.of} of them (a list) and the user pressed number ${el.nth + 1}. They share one piece of markup, so a memo about how it looks (size, colour, shape, spacing) is about all of them: change the shared markup, and do not single one out by its id or its place. Change only that one when the memo is about what that one says or holds. Say which you did in your summary. `;
}

/** One sentence that points the agent at the pressed element. Empty for a memo on a piece or a screen. */
function pressedWords(t: Task): string {
  const el = pressed(t);
  if (!el) return '';
  const what = el.tag ? `the <${el.tag}>` : 'the element';
  const lines = el.first === el.last ? `line ${el.first}` : `lines ${el.first} to ${el.last}`;
  return `The user pressed one element on the screen to leave it: ${what} that was at ${lines} when the memo was left (see element_the_user_pressed; the lines may have moved since). The memo is about that element, so change it and leave the rest of the file as it is unless the memo asks for more. ${several(el)}`;
}

function workView(work: NextWork) {
  switch (work.kind) {
    case 'piece':
      return {
        kind: 'piece',
        piece: pieceView(work.piece),
        shared_instructions: work.brief,
        instructions:
          (work.again ? 'You have not finished this piece yet. ' : '') +
          `Build this piece in ${work.piece.file} and nowhere else. When it is done call finish_piece with your agent number, id "${work.piece.id}" and a one-sentence summary, then next_task.`,
      };
    case 'polish':
      return {
        kind: 'polish',
        piece: pieceView(work.piece),
        shared_instructions: work.brief,
        instructions: `This piece is built. Read ${work.piece.file} and improve it once: go through "A polish pass" of the design guide you were given when you joined, then wording, accessibility and consistency with the shared instructions. Keep what works. Then call finish_piece with your agent number, id "${work.piece.id}" and a one-sentence summary, then next_task.`,
      };
    case 'task':
      return {
        kind: work.task.kind,
        task: taskView(work.task),
        piece: work.piece ? pieceView(work.piece) : null,
        ...(work.places.length > 0 ? { where_things_are: work.places } : {}),
        decision: work.decision ? forAsker(work.decision) : null,
        instructions:
          (work.again ? 'You have not finished this task yet. ' : '') +
          (work.task.kind === 'redo'
            ? 'The user changed this decision. Redo only the part that depended on it, to match the new choice. '
            : work.task.kind === 'sync'
              ? `The Worker changed ${work.task.sync?.files.join(' and ') ?? 'a shared file'}, and ${work.task.file ?? 'this file'} uses what changed: ${work.task.sync?.names.join(', ') ?? ''}. Read the shared file${(work.task.sync?.files.length ?? 1) > 1 ? 's' : ''} as they are now and bring this file in line with them: names, fields, arguments, what is returned. Change nothing else. `
              : work.task.kind === 'check'
              ? `The app being built reported this error and it did not go away: task.text is the error as ${work.task.check?.source === 'build' ? 'the dev server gave it (the file does not build)' : work.task.check?.source === 'backend' ? "the app's server gave it (you cannot run the server: read the file and the error, and fix the cause)" : 'the page threw it while running'}. Nobody asked for a change here: find the cause and fix it, and change nothing else. If the cause is in another file, fix it there, or call pass_task when another agent is editing that file. `
              : 'The user left this memo while watching the work. Apply it. ') +
          (work.task.file
            ? work.task.kind === 'check'
              ? `The error was reported for ${work.task.file}${work.task.check?.line ? `, line ${work.task.check.line}` : ''}: read that file first. `
              : `It is about ${work.task.file}: change that file. ${pressedWords(work.task)}`
            : `It names no file: where_things_are lists the parts ${work.task.anchor?.screen ? 'of the screen the user was looking at' : 'of the app'} and their files, so find the part it is about there and read that file yourself. Prefer one change in a shared file (tokens, global styles) over many small ones. If the change belongs in a file another agent is editing, your edit is refused: do not work around it and do not resolve the memo with nothing changed. Call pass_task with id "${work.task.id}" and that file, and the memo goes to that agent. `) +
          `Then call resolve_task with your number as agent, id "${work.task.id}" and a one-sentence summary of what changed, then next_task.`,
      };
    case 'none':
      return {
        kind: 'none',
        reason: work.reason,
        instructions: 'There is nothing for you now. Reply with one line and stop. You will be started again if work arrives.',
      };
  }
}

/** How long read_decisions waits for a proxy that was started in the background and has not answered yet. */
const PROXY_WAIT_MS = 45_000;

/** The same server, with every tool call noted in the trace when it returns. */
function traced(server: McpServer, trace: Trace, now: () => number): McpServer {
  return new Proxy(server, {
    get(target, prop, receiver) {
      if (prop !== 'registerTool') return Reflect.get(target, prop, receiver);
      return (name: string, config: unknown, handler: (...args: unknown[]) => Promise<ToolResult>) =>
        (target.registerTool as (...a: unknown[]) => unknown)(name, config, async (...args: unknown[]) => {
          const began = now();
          const given = args[0] !== null && typeof args[0] === 'object' ? (args[0] as Record<string, unknown>) : {};
          const note = (result: ToolResult | null, threw?: unknown): void => {
            let says: unknown = null;
            if (result) {
              const text = result.content[0]?.text ?? '';
              try {
                says = result.isError ? text.slice(0, 160) : gist(JSON.parse(text));
              } catch {
                says = text.slice(0, 160);
              }
            }
            trace({
              via: 'mcp',
              tool: name,
              agent: typeof given.agent === 'number' ? given.agent : null,
              ms: now() - began,
              ok: result !== null && !result.isError,
              given: gist(given),
              says: threw === undefined ? says : String(threw).slice(0, 160),
            });
          };
          try {
            const result = await handler(...args);
            note(result);
            return result;
          } catch (err) {
            note(null, err);
            throw err;
          }
        });
    },
  });
}

export function registerTools(plain: McpServer, ctx: ToolContext): void {
  const { project } = ctx;
  const now = ctx.now ?? Date.now;
  const server = ctx.trace ? traced(plain, ctx.trace, now) : plain;
  const waitMs = (sec: number | undefined) => Math.min(sec ?? ctx.maxWaitSec, ctx.maxWaitSec) * 1000;
  let idleSince: number | null = null;

  // ------------------------------------------------------------ the Worker

  server.registerTool(
    'start_project',
    {
      description:
        'WORKER. Start a Matryoshka project in the current folder (or resume the one already there) and open the workspace in the browser. Call this first.',
      inputSchema: { request: z.string().describe("What the user wants to build, copied exactly as they wrote it: same language, not translated or shortened.") },
    },
    ({ request }) =>
      run(async () => {
        const { resumed } = project.init(request);
        const url = await ctx.ensureUi();
        // On resume a tab is usually still open: do not pile up new ones.
        if ((await ctx.uiClients()) === 0) ctx.openBrowser(url);
        const s = project.snapshot();
        const deep = project.deep();
        return {
          resumed,
          workspace: url,
          stage: s.stage,
          request: s.request,
          agents: s.settings.agents,
          profile: s.profile,
          planning: deep ? 'deep' : 'quick',
          planning_says: deep
            ? `The plan is made step by step with the user: at least ${MIN_BRIEF_STEPS} steps, each written with plan_step, asked about and approved by them, before anything is built. It is the longest and the most important part of the work. Follow "Planning with the user" in the planning skill.`
            : 'The user chose a quick plan: write it alone and go on, as "A quick plan" in the planning skill says.',
          ...(deep && resumed ? { plan_steps: (s.brief ?? []).map((x) => ({ id: x.id, title: x.title, status: x.status })) } : {}),
        };
      }),
  );

  server.registerTool(
    'get_state',
    {
      description: 'WORKER. Read the project state: stage, preferences, plan, pieces, tasks, decisions. Use it to resume after an interruption.',
      inputSchema: {},
    },
    () =>
      run(async () => {
        const s = project.snapshot();
        return {
          request: s.request,
          stage: s.stage,
          profile: s.profile,
          agents: s.settings.agents,
          paused: s.paused,
          plan: s.plan,
          planning: project.deep() ? 'deep' : 'quick',
          plan_steps: s.brief ?? [],
          shared_instructions: s.briefs,
          pieces: s.pieces.map(pieceView),
          open_tasks: s.tasks.filter((t) => t.status !== 'done').map((t) => ({ ...taskView(t), status: t.status, for: t.for, agent: t.agent })),
          decisions: s.decisions.map(forAsker),
          workspace: await ctx.ensureUi(),
        };
      }),
  );

  server.registerTool(
    'save_plan',
    {
      description:
        'WORKER. Save the plan so the workspace can show it. Call it early with what you have and again as the plan grows: the user watches it being written.',
      inputSchema: {
        summary: z.string().describe('The service in one sentence.'),
        screens: z.array(z.string()).describe('Screen names, in the order a user moves through them.'),
        features: z.array(z.object({ label: z.string(), status: z.enum(['must', 'excluded']) })),
        checks: z
          .array(z.object({ quote: z.string(), reflectedAs: z.string() }))
          .describe("For each requirement in the user's request: the user's words, and how the plan reflects them."),
        data: z
          .array(z.string().max(200))
          .max(20)
          .optional()
          .describe('Only when the app must keep data on a server (see the planning skill): what it keeps, in plain words, one line per kind of thing ("예약: 이름, 날짜, 빵 종류").'),
        api: z
          .array(
            z.object({
              method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
              path: z.string().regex(/^\/api\/[A-Za-z0-9_-]+(\/[A-Za-z0-9_:.-]+)*$/, 'Starts with /api/, like /api/bookings/:id.'),
              what: z.string().max(200).describe("What it does, in the user's language."),
              screens: z.array(z.string()).optional().describe('The screens that use it.'),
            }),
          )
          .max(40)
          .optional()
          .describe('Only when the app has a server: each endpoint. Leave it out for an app that keeps everything in the browser.'),
        scene3d: z
          .boolean()
          .optional()
          .describe('true only when the user asked for 3D: a 3D scene, WebGL, an interactive or immersive 3D page (see the planning skill). Leave it out otherwise.'),
        story: z
          .boolean()
          .optional()
          .describe(
            'true only when the user asked for a page whose animation follows the scroll: a scroll-driven story, scrollytelling, a drawn or cartoon world that moves on as the page is scrolled (see the planning skill). Leave it out otherwise, and when scene3d is set.',
          ),
        game: z
          .boolean()
          .optional()
          .describe(
            'true only when the user asked for a game to play in the browser: a platformer, a puzzle, a shooter, a tower defence, an arcade game (see the planning skill). Leave it out otherwise: a site about a game is not a game.',
          ),
        game3d: z
          .boolean()
          .optional()
          .describe(
            'true only when the user asked for a game in 3D: a 3D platformer, a third-person adventure, a 3D arena or maze, "a 3D game" in so many words (see the planning skill). Set it alone, without game or scene3d. A game that does not say 3D is `game`.',
          ),
      },
    },
    (plan) =>
      run(() => {
        project.setPlan(plan);
        const stage = project.snapshot().stage;
        const heard = { ...heardFor(project, plan.screens.length), route: routeOf(plan) };
        if (!(stage === 'design' || stage === 'develop' || stage === 'done')) return { ok: true, ...heard };
        // The API, the 3D scene or the scroll story came after building began: their files are put in place now.
        const kit = kitOf(plan);
        const kitFiles = kit ? kit.add(ctx) : [];
        const backend = plan.api?.length && ctx.addBackend ? ctx.addBackend() : [];
        const added = [...kitFiles, ...backend];
        if (added.length === 0) return { ok: true, ...heard };
        const guide = kit && kitFiles.length > 0 ? kit.guide(ctx) : undefined;
        return {
          ok: true,
          ...heard,
          ...(kit && guide ? { [kit.guideKey]: guide } : {}),
          app: { added, note: [kit && kitFiles.length > 0 ? kit.note : '', backend.length > 0 ? BACKEND_NOTE : ''].filter(Boolean).join(' ') },
        };
      }),
  );

  server.registerTool(
    'plan_step',
    {
      description:
        `WORKER, planning stage, deep plan. Write one step of the plan down and put it to the user: what you worked out (the step's part of the planning document), what you ask them, and for a storyboard step its panels. The user reads it in the workspace, answers, and approves it or asks for more. Then call wait_for_answers. A step written again replaces the one before and is asked again. Number the steps "1", "2", ...; a step that needs more depth gets steps "4-1", "4-2" under it. Nothing is built until at least ${MIN_BRIEF_STEPS} steps, and every step under them, are approved.`,
      inputSchema: {
        id: z.string().describe('"1" to "99", or "4-1" for a step that goes deeper into step 4.'),
        title: z.string().max(80).describe("The step's name, in the user's language."),
        body: z.string().max(12000).describe("What you worked out in this step, written for the user to read and correct, in their language: specific, with the reasons. Plain text; short lines starting with \"- \" are shown as a list, lines starting with \"## \" as a heading."),
        questions: z
          .array(
            z.object({
              id: z.string().optional(),
              text: z.string().describe('One thing only the user can say: a question a non-developer can answer.'),
              options: z.array(z.string()).max(6).optional().describe('Ready answers to pick from, when there are natural ones. The user can always write their own.'),
            }),
          )
          .min(1)
          .max(8),
        panels: z
          .array(
            z.object({
              n: z.string().describe('"1", "2", ... in the order they are met; "3.1" for a moment inside panel 3.'),
              where: z.string().describe('The screen, the place or the chapter.'),
              sees: z.string().describe('What is on the screen: the layout, the things, the light.'),
              does: z.string().describe('What the user or the player does here, and what answers it.'),
              feels: z.string().optional().describe('What it should feel like, and why this moment is there.'),
              words: z.string().optional().describe('The words on it: the copy, the lines of talk, the caption. The real words, not a description of them.'),
              seconds: z.number().min(0).max(3600).optional().describe('How long it lasts, for a game or a film.'),
            }),
          )
          .max(80)
          .optional()
          .describe('The storyboard panels written in this step. Later the pieces name the panels they build.'),
        pictures: z
          .array(z.object({ file: z.string().describe('A picture of the project, as draw_sketch or make_art named it: "sketches/drawn/golem-2.png", "public/art/cliff.png".'), caption: z.string().max(200).optional().describe('What it is, so that the user can name it in their answer: "Golem, sketch 2".') }))
          .max(16)
          .optional()
          .describe('Pictures shown with the step, for the user to choose among and to say what to change: sketches that were drawn, pictures and surfaces made of them.'),
      },
    },
    (input) =>
      run(() => {
        const step = project.putBriefStep(input);
        const open = project.briefOpen();
        return {
          ok: true,
          step: { id: step.id, title: step.title, round: step.round, questions: step.questions.length, panels: step.panels.length, pictures: step.pictures?.length ?? 0 },
          plan_so_far: open,
          next: 'The user is reading it. Call wait_for_answers, and keep calling it until they answer: do not go on to the next step before this one is approved, and do not answer for them.',
        };
      }),
  );

  server.registerTool(
    'wait_for_answers',
    {
      description:
        'WORKER, planning stage, deep plan. Wait for what the user says about the steps you put to them. It blocks until they answer or approve a step, or until the time is up; call it again then. The user is thinking: planning takes as long as it takes.',
      inputSchema: { timeout_sec: timeoutSec },
    },
    ({ timeout_sec }, extra) =>
      run(async () => {
        // Being here is being at work: a rest ends, and the waker has someone to wake later.
        const mine = () => project.snapshot().tasks.some((t) => t.for === 'worker' && t.status === 'waiting');
        if (!project.briefHasNews() && !mine()) await project.waitFor(() => project.briefHasNews() || mine() || project.snapshot().finished, waitMs(timeout_sec), extra.signal);
        project.workerAtPlan();
        if (mine() && !project.briefHasNews()) {
          return { status: 'memo_for_you', instructions: 'The user left a memo about the plan while you waited. Call wait_for_work with timeout_sec 1, do what it gives you (a memo about the plan is usually a step to write again with plan_step), resolve it, then call wait_for_answers again.' };
        }
        const said = project.takeBriefNews();
        const open = project.briefOpen();
        if (said.length === 0) {
          if (project.snapshot().finished) return { status: 'finished', instructions: 'The user pressed finish. Tell them in one line that the plan is kept as far as it got, and stop.' };
          idleSince ??= now();
          if (now() - idleSince >= ctx.restAfterSec * 1000) {
            idleSince = null;
            project.rest();
            return { status: 'rest', instructions: 'The user has been away for a while. Stop here. Tell them in one line that the plan waits for their answer in the workspace, and that answering there (or typing anything here) continues it.' };
          }
          return {
            status: 'waiting',
            plan_so_far: open,
            instructions: 'The user has not answered yet. Call wait_for_answers again. Do not answer for them, do not start building, and do not end your turn: the plan is theirs to approve.',
          };
        }
        idleSince = null;
        return {
          status: 'answered',
          steps: said.map((x) => ({
            id: x.id,
            title: x.title,
            approved: x.status === 'approved',
            answers: x.questions.map((q) => ({ question: q.text, answer: q.answer ?? '(not answered: decide it the way that fits what they said elsewhere, and say in the next step what you assumed)' })),
            ...(x.note ? { the_user_wrote: x.note } : {}),
          })),
          plan_so_far: open,
          instructions:
            'For each step: approved means it stands, with its answers taken in; carry them into every later step and into save_plan. Not approved means the user wants more: write the step again with plan_step, or when the step itself is right but not deep enough, go deeper in steps under it ("4-1", "4-2"), each with its own questions. ' +
            `When at least ${MIN_BRIEF_STEPS} steps and every step under them are approved, save the plan and call set_stage with design.`,
        };
      }),
  );

  server.registerTool(
    'set_stage',
    {
      description: 'WORKER. Move to the next stage: planning, design, develop, then done. Stages do not wait for approval.',
      inputSchema: {
        stage: z.enum(['planning', 'design', 'develop', 'done']),
        note: z.string().max(200).optional().describe("One line for the conversation list, in the user's language."),
      },
    },
    ({ stage, note }) =>
      run(() => {
        project.setStage(stage, note);
        if (stage === 'done') {
          return {
            ok: true,
            next: 'Everything is built, and the user is still watching and can leave memos. Do not end your turn and do not write a closing summary: call wait_for_work, and keep calling it until it returns "finished" or "rest".',
          };
        }
        // The look is decided at the start of the design stage: the Worker gets the whole guide then.
        const guide = stage === 'design' ? ctx.designGuide?.() : undefined;
        const kit = kitOf(project.snapshot().plan);
        const kitGuide = stage === 'design' && kit ? kit.guide(ctx) : undefined;
        // The plan and the look are the user's answers put to work: the Worker is told them where it decides.
        const heard = stage === 'planning' || stage === 'design' ? heardFor(project, project.snapshot().plan?.screens.length ?? 0) : {};
        const withGuide = {
          ...heard,
          ...(guide ? { design_guide: guide } : {}),
          ...(kit && kitGuide ? { [kit.guideKey]: kitGuide } : {}),
        };
        if ((stage !== 'design' && stage !== 'develop') || !ctx.beginPreview) return { ok: true, ...withGuide };
        const backend = (project.snapshot().plan?.api?.length ?? 0) > 0;
        const added = ctx.beginPreview({ backend, scene: kit?.id === 'scene', story: kit?.id === 'story', game: kit?.id === 'game', game3d: kit?.id === 'game3d' });
        const withKit = kit !== undefined && added.some((f) => f.startsWith(kit.dir));
        const withServer = added.some((f) => f.startsWith('backend/'));
        // Asked for, and not there: a project whose packages do not include the server's, or a Node too old for it.
        const noServer = backend && !withServer && !fs.existsSync(path.join(project.dir, 'backend', 'main.ts'));
        return {
          ok: true,
          ...withGuide,
          app: {
            added,
            note:
              (added.length > 0
                ? 'The app template is now in the project folder (React, Vite, Tailwind). Build on these files. The server installs the packages and runs the dev server for the preview: do not run npm or a dev server, and do not add dependencies.'
                : 'Nothing was added: the project folder already has an app, which is used as it is. The server runs its dev server for the preview: do not run npm or a dev server.') +
              (withKit ? ` ${kit.note}` : '') +
              (withServer ? ` ${BACKEND_NOTE}` : '') +
              (noServer
                ? " The plan has an API, but no server was set up (this project's packages do not include the server's, or Node is older than 22.13): build the app without one, keeping its data in the browser (localStorage), and say so in the plan."
                : ''),
          },
        };
      }),
  );

  server.registerTool(
    'add_pieces',
    {
      description:
        'WORKER. Split one screen into pieces for the agents. One file belongs to one piece within a stage: split along component files. Create the files several pieces share (tokens, routing, the screen skeleton) yourself before calling this.',
      inputSchema: {
        stage: z.enum(['design', 'develop']),
        screen: z.string().describe("The screen's name, as in the plan."),
        pieces: z
          .array(
            z.object({
              name: z.string().describe("A short name a non-developer understands, in the user's language."),
              file: z.string().describe('The one file this piece owns, relative to the project folder.'),
              brief: z.string().describe('What to build in that file: content, layout, behaviour. The agent sees only this and the shared instructions.'),
              panels: z.array(z.string()).optional().describe('The storyboard panels this piece builds, by number ("3", "3.2"). The agent is given them word for word. With a deep plan, every panel belongs to some piece.'),
            }),
          )
          .min(1),
        shared_instructions: z
          .string()
          .optional()
          .describe('Handed to every agent of this stage: where the tokens are, naming and styling conventions, what not to touch. Replaces the earlier text for the stage.'),
        note: z.string().max(200).optional().describe("One line for the conversation list, in the user's language."),
      },
    },
    ({ stage, screen, pieces, shared_instructions, note }) =>
      run(() => {
        const created = project.addPieces(stage, screen, pieces, { shared: shared_instructions, note });
        const list = created.map((p) => ({ id: p.id, name: p.name, file: p.file }));
        // What was planned is what is built: the panels nobody builds yet are said each time.
        const built = new Set(project.snapshot().pieces.flatMap((p) => p.panels ?? []));
        const left = project.panels().map((p) => p.n).filter((n) => !built.has(n));
        const owed = left.length > 0 ? { panels_no_piece_builds_yet: left, panels_say: 'Every panel of the storyboard is built by some piece of the design or the develop stage. Give these to pieces before the stage is called done.' } : {};
        // The agents for this screen go now: they build it while the Worker writes the next one down.
        const spawn = project.spawnNow();
        if (!spawn) return { pieces: list, ...owed, next: 'Register the next screen of this stage with add_pieces, if there is one. When every screen is registered, call wait_for_work.' };
        return {
          pieces: list,
          ...owed,
          status: 'start_agents',
          agents: spawn.agents,
          next:
            'Start these agents now, before anything else: one matryoshka:builder subagent per number, all in a single message, in the background, each with the prompt exactly "You are agent <number>." and nothing else. ' +
            'They build this screen while you go on. Then register the next screen of this stage with add_pieces, if there is one. When every screen is registered, call wait_for_work.',
        };
      }),
  );

  server.registerTool(
    'wait_for_work',
    {
      description:
        'WORKER. Call this whenever you have nothing to do instead of ending your turn. It blocks until there is something for you: agents to start, a task for you, a finished stage, or the user pressing finish. On "waiting", call it again.',
      inputSchema: { timeout_sec: timeoutSec },
    },
    ({ timeout_sec }, extra) =>
      run(async () => {
        const shape = (work: NonNullable<ReturnType<Project['workerWork']>>) => {
          idleSince = null;
          switch (work.status) {
            case 'spawn':
              return {
                status: 'start_agents',
                agents: work.agents,
                instructions:
                  (work.again?.length
                    ? `You were asked to start agent ${work.again.join(', ')} before, and ${work.again.length > 1 ? 'they have' : 'it has'} not arrived: work is waiting for ${work.again.length > 1 ? 'them' : 'it'} and the user is watching. Do it now, before anything else. `
                    : '') +
                  'Start one matryoshka:builder subagent per number, all in a single message so they run at the same time, in the background. ' +
                  'The prompt of each is exactly "You are agent <number>." and nothing else. Only after that, call wait_for_work again.',
              };
            case 'tasks':
              return {
                status: 'tasks_for_you',
                tasks: work.tasks.map(taskView),
                instructions:
                  'These are yours to do: memos the user left about the plan, and changes to your shared files (src/api/, backend/main.ts, db.ts, schema.sql, seed.ts) that an agent passed on or a check found. Apply each one (to the plan: call save_plan; to a shared file: edit it), then call resolve_task with agent 0 for each, then wait_for_work again. A check saying a screen called an endpoint that is not in the plan: find where that address is called (src/api/client.ts, or a screen calling api() itself). If the app needs it, add it to the plan (api), contract.ts, client.ts and its route file; otherwise correct the call. The agents whose files use what you change in contract.ts or client.ts are given a task to follow it, but that only keeps their code in line with the contract. When the change is for a memo, what it asks of the screens (an input for the new field, showing it in the list) is not done by that: hand each of those files its part with pass_task (agent 0, the memo id, the file, a note on what to add) before you resolve the memo.',
              };
            case 'stage_done':
              return {
                status: 'stage_done',
                stage: work.stage,
                instructions:
                  work.stage === 'design'
                    ? 'Every design piece is built. Go on to the develop stage without asking: set_stage, then add_pieces for it.'
                    : 'Every piece is built. Call set_stage with "done", then keep calling wait_for_work: the user may still leave memos.',
              };
            case 'finished':
              return { status: 'finished', instructions: 'The user pressed finish. Tell them in two lines what was built and how to run it, then stop.' };
          }
        };

        let work = project.workerWork();
        if (work) return shape(work);
        // Wait for work. An agent that was asked for and has not come is asked for again when its
        // time is up, so the wait ends then too, not only when something changes.
        const until = now() + waitMs(timeout_sec);
        while (!extra.signal.aborted) {
          const left = until - now();
          if (left <= 0) break;
          const grace = project.spawnWaitMs();
          const found = await project.waitFor(() => project.workerHasWork(), grace === null ? left : Math.min(left, grace + 50), extra.signal);
          if (found || grace === null || project.workerHasWork()) break;
        }
        // A cancelled call has no one to deliver to: change nothing, so nothing is lost.
        if (extra.signal.aborted) return { status: 'waiting' };
        work = project.workerWork();
        if (work) return shape(work);
        // Woken from a rest by the user's word on a step of the plan: back to the planning.
        if (project.snapshot().stage === 'planning' && project.deep() && project.briefHasNews()) {
          idleSince = null;
          return { status: 'plan_answers', instructions: 'The user answered a step of the plan. Call wait_for_answers now and go on with the planning from there.' };
        }

        if (project.busy()) idleSince = null;
        else {
          idleSince ??= now();
          if (now() - idleSince >= ctx.restAfterSec * 1000) {
            idleSince = null;
            project.rest();
            return {
              status: 'rest',
              instructions:
                'Nothing has happened for a while. Stop here. Tell the user in one line that the workspace is resting and that a memo left in it wakes you again (typing anything here does too).',
            };
          }
        }
        return {
          status: 'waiting',
          instructions: 'Nothing yet. Call wait_for_work again now, without a timeout. Do not end your turn: the workspace is open and a memo can arrive at any moment.',
        };
      }),
  );

  // ------------------------------------------------------------ the agents

  server.registerTool(
    'join',
    {
      description: 'AGENT. Your first call: say which agent number you are.',
      inputSchema: { agent: agentNo },
    },
    ({ agent }) =>
      run(() => {
        const guide = ctx.designGuide?.();
        const kit = kitOf(project.snapshot().plan);
        const kitGuide = kit?.guide(ctx);
        return {
          ...project.join(agent),
          ...(guide ? { design_guide: buildingPart(guide) } : {}),
          ...(kit && kitGuide ? { [kit.guideKey]: kitBuildingPart(kit, kitGuide) } : {}),
          next: guide
            ? `Keep design_guide${kit && kitGuide ? ` and ${kit.guideKey}` : ''} in mind for every piece and polish pass, then call next_task.`
            : 'Call next_task.',
        };
      }),
  );

  server.registerTool(
    'next_task',
    {
      description: 'AGENT. Get your next work: a user memo, a piece to build, or a piece to polish. Call it after join and after finishing each thing.',
      inputSchema: { agent: agentNo },
    },
    ({ agent }) =>
      run(() => {
        const work = project.nextTask(agent);
        const view = workView(work);
        // The piece's part of the storyboard, word for word: what the user approved is what is built.
        const numbers = work.kind === 'piece' || work.kind === 'polish' ? (work.piece.panels ?? []) : [];
        if (numbers.length === 0) return view;
        return { ...view, storyboard: project.panels(numbers), storyboard_says: 'These panels are the part of the plan this piece builds, as the user approved them. Build what they say: what is seen, what is done, the words, the feeling and the length. Your brief says how; where the two differ, the panels win.' };
      }),
  );

  server.registerTool(
    'report',
    {
      description:
        'AGENT. Say in one short line what you are doing now, for the user watching. Call it when you start a piece and about every few edits. The result may carry a memo the user just left about your file.',
      inputSchema: { agent: agentNo, text: z.string().max(200).describe("In the user's language, in words a non-developer understands.") },
    },
    ({ agent, text }) =>
      run(() => {
        const memos = project.report(agent, text);
        return memos.length === 0
          ? { ok: true }
          : {
              ok: true,
              memos_for_you: memos.map(taskView),
              instructions: 'The user left these about the file you are working on. Apply them as part of your current work and call resolve_task for each.',
            };
      }),
  );

  server.registerTool(
    'finish_piece',
    {
      description: 'AGENT. Mark your piece as built (or polished).',
      inputSchema: {
        agent: agentNo,
        id: z.string().optional().describe('The id of the piece, as next_task gave it ("pc_001").'),
        piece_id: z.string().optional().describe('Another name for id.'),
        summary: z.string().max(300).default('').describe("One sentence on what is there now, in the user's language."),
      },
    },
    ({ agent, id, piece_id, summary }) =>
      run(() => (project.finishPiece(agent, named(id ?? piece_id, 'piece'), summary), { ok: true, next: 'Call next_task.' })),
  );

  server.registerTool(
    'resolve_task',
    {
      description: 'Mark a memo or redo task as applied. Agents pass their number, the Worker passes 0.',
      inputSchema: {
        agent: z.number().int().min(0).max(MAX_AGENTS),
        id: z.string().optional().describe('The id of the task, as it was given to you ("task_001").'),
        task_id: z.string().optional().describe('Another name for id.'),
        summary: z.string().max(300).default('').describe("One sentence on what changed, in the user's language. The user sees it next to their memo."),
      },
    },
    ({ agent, id, task_id, summary }) => run(() => (project.resolveTask(agent, named(id ?? task_id, 'task'), summary), { ok: true })),
  );

  server.registerTool(
    'pass_task',
    {
      description:
        'AGENT: hand a memo over when the change it asks for belongs in a file another agent is editing (your edit to that file was refused), or in a shared file of the server (it goes to the Worker). Never resolve a memo with nothing changed. ' +
        'WORKER (agent 0): after you changed the shared files a memo needed, hand each screen file its part of the memo (an input for the new field, showing it in a list): one call per file, with a note saying what to add there. Each becomes a memo for an agent. Then resolve the memo.',
      inputSchema: {
        agent: z.number().int().min(0).max(MAX_AGENTS).describe('Your agent number; the Worker passes 0.'),
        id: z.string().describe('The id of the task ("task_001").'),
        file: z.string().describe('The file the change belongs in, relative to the project folder.'),
        note: z.string().max(300).default('').describe('What you found out, for the agent that takes it: which element, what to change. One or two sentences.'),
      },
    },
    ({ agent, id, file, note }) =>
      run(() => {
        const { to, task } = project.passTask(agent, id, file, note);
        if (agent === 0) return { ok: true, task, next: 'Hand on the other screen files this memo needs, then call resolve_task with agent 0 and wait_for_work.' };
        return { ok: true, passed_to: to, next: 'Call next_task.' };
      }),
  );

  // ------------------------------------------------------------ decisions

  server.registerTool(
    'open_decisions',
    {
      description:
        'Register decision points where reasonable users would choose differently. Your recommendation is stored on the server and hidden from the proxy. Returns the ids to hand to the proxy subagent. Four at most per call: beyond that your recommendation is applied.',
      inputSchema: {
        agent: z.number().int().min(0).max(MAX_AGENTS).describe('Your agent number. The Worker passes 0.'),
        piece: z.string().optional().describe('The piece you are building, if any.'),
        decisions: z
          .array(
            z.object({
              question: z.string().describe('A question a non-developer can answer.'),
              options: z
                .array(z.object({ key: z.string().describe('A, B, C or D'), label: z.string(), tradeoff: z.string().optional() }))
                .min(2)
                .max(4),
              impact: z.enum(['low', 'medium', 'high']).describe('How costly a wrong choice would be to undo.'),
              recommendation: z.string().describe('The key of the option you would pick.'),
            }),
          )
          .min(1),
      },
    },
    ({ agent, piece, decisions }) =>
      run(() => {
        const created = project.openDecisions({ agent, piece: piece ?? null }, decisions);
        const forProxy = created.filter((d) => d.status === 'open').map((d) => d.id);
        return {
          for_proxy: forProxy,
          decided_without_proxy: created.filter((d) => d.status === 'decided').map(forAsker),
          next:
            forProxy.length > 0
              ? `Run the matryoshka:proxy subagent with the prompt "Decide: ${forProxy.join(', ')}" and nothing else, then call read_decisions.`
              : 'Nothing for the proxy. Go on.',
        };
      }),
  );

  server.registerTool(
    'read_decisions',
    {
      description:
        'After the proxy subagent has answered: read what was chosen and go on with it. You never wait for the user unless they asked to be stopped for unsure decisions, in which case status is "waiting": call it again.',
      inputSchema: { ids: z.array(z.string()).min(1), timeout_sec: timeoutSec },
    },
    ({ ids, timeout_sec }, extra) =>
      run(async () => {
        project.stillAsking(ids);
        // The proxy may have been started in the background and still be answering: give it a moment.
        const open = () => project.decisionsById(ids).filter((d) => d.status === 'open');
        if (open().length > 0) await project.waitFor(() => open().length === 0, Math.min(waitMs(timeout_sec), PROXY_WAIT_MS), extra.signal);
        const unanswered = open();
        if (unanswered.length > 0) {
          throw new ProjectError(
            `The proxy has not answered ${unanswered.map((d) => d.id).join(', ')} yet. If you have not run the proxy subagent with these ids, run it. If it is running, call read_decisions again.`,
          );
        }
        const settled = await project.waitFor(
          () => project.decisionsById(ids).every((d) => d.status === 'decided'),
          waitMs(timeout_sec),
          extra.signal,
        );
        return { status: settled ? 'settled' : 'waiting', decisions: project.decisionsById(ids).map(forAsker) };
      }),
  );

  server.registerTool(
    'get_decisions',
    {
      description: 'FOR THE PROXY SUBAGENT. Returns the decisions to make, with the user request, preferences and earlier decisions.',
      inputSchema: { ids: z.array(z.string()).min(1) },
    },
    ({ ids }) =>
      run(() => {
        project.stillAsking(ids);
        return project.proxyContext(ids);
      }),
  );

  server.registerTool(
    'submit_choices',
    {
      description: 'FOR THE PROXY SUBAGENT. Submit one choice per decision.',
      inputSchema: {
        choices: z
          .array(
            z.object({
              id: z.string(),
              choice: z.string().describe('The key of the chosen option.'),
              confidence: z.number().min(0).max(1).describe('How sure you are that the user would pick this, 0 to 1.'),
              reason: z.string().describe("One sentence, tied to the user's request or preferences."),
            }),
          )
          .min(1),
      },
    },
    ({ choices }) => run(() => project.submitChoices(choices)),
  );

  const art = async (fn: () => Promise<unknown> | unknown): Promise<ToolResult> => {
    try {
      return ok(await fn());
    } catch (err) {
      if (err instanceof ArtError) return { content: [{ type: 'text', text: err.message }], isError: true };
      throw err;
    }
  };
  /** How the app uses a picture that was made: the line for a game's art part, and for a page. */
  const useOf = (m: MadeRecord) => {
    const at = `/${m.file.replace(/^public\//, '')}`;
    return {
      in_a_game: m.frames > 1 || m.kind === 'sprite'
        ? `file(scene, '${m.name}', '${at}', { width: ${m.frameWidth}, height: ${m.frameHeight} })  // in the art part's preload; ${m.frames} frame${m.frames === 1 ? '' : 's'}`
        : `file(scene, '${m.name}', '${at}')  // in the art part's preload`,
      in_a_page: `<img src="${at}" width="${m.frameWidth}" height="${m.frameHeight}" alt="..." />`,
      ...(m.kind === 'texture' ? { in_a_3d_game: `skin('${at}', { repeat: [2, 2], depth: 1 })  // a surface, in place of a colour: box(4, 1, 4, skin('${at}'))` } : {}),
    };
  };

  server.registerTool(
    'list_sketches',
    {
      description:
        "Lists the drawings the user put in the project's sketches/ folder (PNG or JPEG: a scan, a photo of paper, a rough picture) and the pictures already made of each. Call it at the start of the design stage of a game, and whenever a memo speaks of a sketch or a drawing. Also says whether ComfyUI is running on this computer.",
      inputSchema: {},
    },
    () =>
      art(async () => {
        const sketches = listSketches(project.dir);
        const address = comfyAddress();
        const up = await comfyUp(address);
        return {
          folder: `${SKETCHES}/`,
          sketches,
          drawn_from_words: Object.values(readDrawn(project.dir)).map((d) => ({ name: d.name, file: d.file, prompt: d.prompt, candidates: d.candidates })),
          made: Object.values(readManifest(project.dir)).map((m) => ({ name: m.name, file: m.file, kind: m.kind, from: m.sketch, with: m.with, frames: m.frames, candidates: m.candidates?.length ?? 0 })),
          models: Object.values(readModels(project.dir)).map((m) => ({ name: m.name, file: m.file, from: m.from, still_being_made: m.file === null && m.id !== null })),
          comfyui: up
            ? `running at ${address}: draw_sketch draws a sketch from words, make_art redraws a sketch as an illustration or makes a surface with "comfy", and make_model makes a 3D shape of a picture`
            : 'not running on this computer: make_art uses the sketch itself, and draw_sketch and make_model cannot be used',
          next:
            sketches.length === 0
              ? up
                ? `There are no sketches yet. ComfyUI is running, so draw them with draw_sketch, put them to the user, and make the pictures of the ones they approve. (The user can also put their own drawings in ${SKETCHES}/ at any time.)`
                : `There are no sketches. Draw the pictures in code as the guide says. (The user can put drawings in ${SKETCHES}/ at any time, named after what they show: hero.png, slime.jpg, night-sky.png.)`
              : 'Call make_art for each sketch the app needs: the file name says what it shows. What has no sketch is drawn in code, in the same hand as the sketches.',
        };
      }),
  );

  server.registerTool(
    'make_art',
    {
      description:
        'Makes a picture the app can use out of one of the user\'s sketches, and writes it to public/art/<name>.png (served at /art/<name>.png). With "sketch" the drawing itself is used: its paper is taken away, it is cut to its edges and sized. With "comfy" the ComfyUI on the user\'s computer first redraws it as an illustration that keeps its shapes (list_sketches says whether it is running); it makes several candidates, the first becomes the picture, and `pick` puts another in its place. The result says how to use the picture. The user judges it where it is used: put it in the app, and a memo on it will say what to change.',
      inputSchema: {
        sketch: z.string().optional().describe('The file in sketches/, as list_sketches names it ("slime.jpg"). Left out only for a texture drawn by ComfyUI from the prompt alone.'),
        name: z.string().optional().describe('The name of the picture. Otherwise the sketch\'s.'),
        kind: z.enum(['sprite', 'background', 'tile', 'texture']).default('sprite').describe('sprite: a thing or a character, cut out of its paper. background: fills width by height. tile: exactly width by height, to be repeated. texture: a surface for a 3D thing (stone, bark, cloth), made to repeat without a seam (default 512 by 512).'),
        width: z.number().int().min(8).max(4096).optional().describe('sprite: the widest it may be (default 96). background: default 960. tile: default 64.'),
        height: z.number().int().min(8).max(4096).optional(),
        frames: z.number().int().min(1).max(32).optional().describe('sprite only: the sketch is a row of this many poses of equal width, left to right. Each becomes a frame of an animation.'),
        tolerance: z.number().int().min(5).max(120).optional().describe('How far from the paper\'s colour still counts as paper (default 42). Lower when parts of the drawing vanish, higher when paper is left.'),
        with: z.enum(['sketch', 'comfy']).default('sketch'),
        prompt: z.string().max(600).optional().describe('comfy only: what the illustration is and its style, the same style words for every picture of the app ("a small green slime, flat colours, thick dark outline, plain white background").'),
        freedom: z.number().min(0.2).max(0.9).optional().describe('comfy only: how far it may go from the sketch. 0.35 keeps it closely, 0.6 (default) redraws it, 0.8 keeps little.'),
        candidates: z.number().int().min(1).max(4).optional().describe('comfy only: how many to make (default 2).'),
        pick: z.number().int().min(1).max(4).optional().describe('Use this earlier candidate of the name as the picture. Nothing new is made.'),
      },
    },
    (input) =>
      art(async () => {
        const made = await makeArt(project.dir, { ...input, candidates: input.candidates ?? 2 } as MakeOptions, comfyAddress());
        return {
          ok: true,
          picture: { name: made.name, file: made.file, size: [made.width, made.height], frame: [made.frameWidth, made.frameHeight], frames: made.frames, from: made.sketch, with: made.with, ...(made.candidates ? { candidates: made.candidates } : {}) },
          use: useOf(made),
          note:
            made.frames === 1 && made.kind === 'sprite'
              ? 'One picture, so it has no walking frames: give it life in code (in a game, feel.waddle for a walk, feel.squash on a jump or a blow).'
              : undefined,
        };
      }),
  );

  server.registerTool(
    'draw_sketch',
    {
      description:
        'Has the ComfyUI on the user\'s computer draw a line sketch from words, before anything is made of it: the first step of a picture, a surface or a 3D shape the user did not draw themselves. It makes several candidates, writes the first to sketches/<name>.png and the rest beside it; `pick` puts another in its place, and `from` draws an existing sketch again, changed as the words say. Put the candidates to the user (in a deep plan: plan_step with `pictures`) and go on only with what they approve. The sketch is theirs from then on: they may draw over the file or put their own in its place. A sketch the user made is never drawn over.',
      inputSchema: {
        name: z.string().describe('What it shows, in letters and digits: "golem", "shrine-gate". It becomes sketches/<name>.png.'),
        prompt: z.string().max(600).optional().describe('What the sketch shows, one thing, and from where it is seen: "a stone golem with a lantern for a head, whole figure, seen from the front". Not the style: a sketch is always a line drawing on white.'),
        from: z.string().optional().describe('Draw this sketch of sketches/ again, changed as the prompt says ("the same golem with longer arms").'),
        candidates: z.number().int().min(1).max(4).optional().describe('How many to draw (default 3).'),
        pick: z.number().int().min(1).max(4).optional().describe('Use this earlier candidate as the sketch. Nothing new is drawn.'),
      },
    },
    (input) =>
      art(async () => {
        const drawn = await drawSketch(project.dir, input, comfyAddress());
        return {
          ok: true,
          sketch: drawn,
          next: 'Show the candidates to the user and ask which to keep and what to change: in a deep plan with plan_step and `pictures` (one entry per candidate, with a caption that numbers it), otherwise ask them in your reply. Then `pick` the one they chose, or draw again with `from` and their words. Only an approved sketch goes on to make_art or make_model.',
        };
      }),
  );

  server.registerTool(
    'make_model',
    {
      description:
        'Has the ComfyUI on the user\'s computer make a 3D shape of a sketch and a few words, and writes it to public/art/<name>.glb (served at /art/<name>.glb): for a thing of a 3D game or a 3D page that the kit\'s own shapes cannot make (a statue, a creature, a twisted tree). The sketch is one the user approved: a dark line drawing on white of one thing, whole. The shape has no colours: the kit gives it its surface. It can take minutes: when the answer says it is still being made, go on with other work and call again with the same name later. Needs the ComfyUI-TripoSG node pack in ComfyUI; the answer says so when it is missing.',
      inputSchema: {
        from: z.string().describe('The sketch it is made of: a file of sketches/ ("golem.png"). (The name of a picture make_art made is taken too, but a line sketch gives the better shape.)'),
        prompt: z.string().max(300).optional().describe('What the thing is, in a few words: "a stone golem with a lantern for a head". It settles what the lines leave open.'),
        name: z.string().optional().describe('The name of the shape. Otherwise the picture\'s.'),
        again: z.boolean().optional().describe('Make it anew although there is one of this name.'),
      },
    },
    (input) =>
      art(async () => {
        const made = await makeModel(project.dir, input, comfyAddress());
        if (!made.file) return { ok: true, still_being_made: true, model: { name: made.name, from: made.from, started: made.startedAt }, next: 'ComfyUI is still making it. Do other work and call make_model again with the same name in a minute: it waits for the same run and starts no other.' };
        const at = `/${made.file.replace(/^public\//, '')}`;
        return {
          ok: true,
          model: { name: made.name, file: made.file, from: made.from, bytes: made.bytes },
          use: {
            in_a_3d_game: `model('${at}', { size: [1.2, 2, 1.2], surface: grain('stone') })  // from '../play3d'. It is there at once as a plain box of that size, which is what is solid, and takes its shape when the file has loaded.`,
          },
          note: 'Look at it in the app before it is built on: a shape made of one picture guesses the back. When it is wrong, draw the sketch again from another side or with a plainer outline (draw_sketch with `from`) and make it `again`.',
        };
      }),
  );
}
