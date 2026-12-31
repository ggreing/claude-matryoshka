/** Shared types for the Matryoshka workspace engine. */

export type Stage = 'planning' | 'design' | 'develop';
export const STAGES: readonly Stage[] = ['planning', 'design', 'develop'];
/** Stages in which agents build pieces. Planning is written by the Worker alone. */
export type BuildStage = 'design' | 'develop';

/**
 * The order a film is made in, as a studio makes one. The Worker does the first four and the
 * last itself and records each; the five in between are built as pieces, each step's pieces
 * only after the step before it is finished.
 */
export const FILM_STEPS = ['story', 'storyboard', 'look', 'layout', 'set', 'people', 'effects', 'lighting', 'reflection', 'grade'] as const;
export type FilmStep = (typeof FILM_STEPS)[number];
export type FilmPieceStep = 'set' | 'people' | 'effects' | 'lighting' | 'reflection';
/** The build stage each step's pieces belong to. */
export const FILM_STAGE: Record<FilmPieceStep, BuildStage> = { set: 'design', people: 'design', effects: 'develop', lighting: 'develop', reflection: 'develop' };
export const isFilmPieceStep = (step: FilmStep): step is FilmPieceStep => step in FILM_STAGE;

export type Impact = 'low' | 'medium' | 'high';

/** Answers to the three preference questions. Work starts before they are answered. */
export interface Profile {
  /** Q1: what matters more. Shifts the confidence threshold and how much polishing is done. */
  pace: 'fast' | 'balanced' | 'quality' | 'auto';
  /** Q2: the mood of the design. */
  mood: 'warm' | 'minimal' | 'bold' | 'auto';
  /** Q3: how many features to include. */
  scope: 'minimal' | 'moderate' | 'rich' | 'auto';
}

export const MIN_AGENTS = 1;
export const MAX_AGENTS = 20;
export const DEFAULT_AGENTS = 10;

export interface Settings {
  /** How many agents work at once. The user can change it while work is going on. */
  agents: number;
  /** Off by default: an unsure decision is applied and shown, and nothing waits for the user. */
  stopOnLowConfidence: boolean;
}

export interface DecisionOption {
  key: string;
  label: string;
  tradeoff?: string;
}

/** What the Proxy (small model) answered for one decision. */
export interface ProxyAnswer {
  choice: string;
  /** Self-reported, 0..1. Not trusted on its own: see verdict.ts. */
  confidence: number;
  reason: string;
}

export type DecisionStatus = 'open' | 'decided' | 'needs_user';
export type DecidedBy = 'proxy' | 'user' | 'asker';
export type UnsureReason = 'low_confidence' | 'disagreement';

export type Flag =
  /** Proxy and the asker's hidden recommendation differed. */
  | 'disagreement'
  /** The Proxy was not sure. Its choice was applied anyway and is shown to the user. */
  | 'unsure'
  /** The user replaced a choice that had already been applied. */
  | 'user_changed'
  /** Over the per-call cap: the asker decided without the Proxy. */
  | 'over_cap';

export interface Decision {
  id: string;
  stage: Stage;
  /** The piece being built when the question came up, if any. Redo work is attached to it. */
  piece: string | null;
  /** 0 is the Worker, 1..N an agent. */
  askedBy: number;
  question: string;
  options: DecisionOption[];
  impact: Impact;
  /** Held by the server. Never sent to the Proxy. */
  recommendation: string;
  proxy: ProxyAnswer | null;
  status: DecisionStatus;
  chosen: string | null;
  decidedBy: DecidedBy | null;
  flags: Flag[];
  unsure: UnsureReason | null;
  /** The confidence threshold that applied when the Proxy answered. */
  threshold: number | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface Plan {
  summary: string;
  screens: string[];
  features: { label: string; status: 'must' | 'excluded' }[];
  /** How each requirement in the user's request is reflected in the plan. */
  checks: { quote: string; reflectedAs: string }[];
  /** What the app keeps on its server, in plain words ("예약: 이름, 날짜, 빵"). Empty: nothing, the app has no server. */
  data?: string[];
  /** The app's server API. Empty or missing: the app has no server. */
  api?: ApiRoute[];
  /** The app draws a 3D scene (three.js): its packages and the scene's starting files are put in place. */
  scene3d?: boolean;
  /** The 3D scene is a film: a story with people, shot by cameras. It is made in the order of FILM_STEPS. Only with scene3d. */
  film?: boolean;
  /** The app is a story told by the scroll: one drawn picture behind the page, whose camera the scroll moves. The story kit is put in place. */
  story?: boolean;
}

export interface ApiRoute {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Starts with /api/: "/api/bookings/:id". */
  path: string;
  /** What it does, in the user's language. */
  what: string;
  /** The screens that use it. */
  screens?: string[];
}

/**
 * The shared files of an app with a server: what the screens and the server agree on, and how
 * the server keeps its data. Only the Worker edits them, so one agent cannot change what all
 * the others build against.
 */
export const WORKER_FILES = [
  'src/api/contract.ts', 'src/api/client.ts', 'src/api/http.ts', 'backend/main.ts', 'backend/db.ts', 'backend/schema.sql', 'backend/seed.ts',
  // The kit every piece of a 3D scene is built from.
  'src/three/index.ts', 'src/three/Stage.tsx', 'src/three/scroll.tsx', 'src/three/materials.tsx', 'src/three/parts.tsx', 'src/three/shapes.ts', 'src/three/motion.ts', 'src/three/where.ts', 'src/three/page.tsx', 'src/three/page.css', 'src/three/people.tsx', 'src/three/assets.tsx', 'src/three/shots.tsx', 'src/three/world.tsx',
  // The kit every piece of a scroll story is built from.
  'src/story/index.ts', 'src/story/Story.tsx', 'src/story/clock.ts', 'src/story/view.ts', 'src/story/motion.ts', 'src/story/ink.tsx', 'src/story/page.tsx', 'src/story/story.css',
] as const;

export type PieceStatus = 'waiting' | 'building' | 'done' | 'polishing';

/** One unit of work the Worker split off. One file belongs to one piece per stage. */
export interface Piece {
  id: string;
  stage: BuildStage;
  /** The step of a film this piece belongs to. Absent in an app that is not a film. */
  step?: FilmPieceStep;
  screen: string;
  name: string;
  /** Path relative to the project folder, with forward slashes. */
  file: string;
  /** What to build, written by the Worker for the agent that takes it. */
  brief: string;
  status: PieceStatus;
  /** The agent building or polishing it now, or the one that built it. */
  agent: number | null;
  /** Finished polish passes. */
  polish: number;
  edits: number;
  lastEditAt: string | null;
  summary: string | null;
  createdAt: string;
  doneAt: string | null;
}

/**
 * Where a memo points: a piece, a whole screen, or one element the user pressed in the preview.
 * A position in pixels alone would point at something else once the layout changes, so an
 * element is kept by where it came from, with enough of what it was to find it again.
 */
export interface Anchor {
  piece?: string;
  /** `file:first:last`: the lines the pressed element came from, as the dev server marked it. */
  source?: string;
  /** The element's tag and the start of its words when the memo was left. */
  tag?: string;
  text?: string;
  /** Which one, when the same lines draw several (a list). */
  nth?: number;
  /** How many elements those lines drew when the memo was left, when more than one (a list). */
  of?: number;
  /** The screen the user was looking at when the memo is about a whole screen. */
  screen?: string;
  /** What the user sees it called: "버튼 · 예약하기". */
  label?: string;
  /** Where in the element the press was, 0 to 1: the memo's number is drawn there. */
  relative?: { x: number; y: number };
  viewport?: { w: number; h: number };
  /** A memo on a request to the app's server, left in the API tab. */
  request?: AnchorRequest;
}

export interface AnchorRequest {
  method: string;
  path: string;
  status: number;
  /** What the app's server said went wrong, and where. */
  error?: string;
  /** The start of what was sent and answered. */
  sent?: string;
  got?: string;
}

/** sync: the Worker changed a shared file of the app's server that the piece uses. */
export type TaskKind = 'memo' | 'redo' | 'check' | 'sync';
export type TaskStatus = 'waiting' | 'working' | 'done';

/** Extra work that is not a piece: a user memo, or redoing a part after a decision changed. */
export interface Task {
  id: string;
  kind: TaskKind;
  status: TaskStatus;
  text: string;
  anchor: Anchor | null;
  /** The file the task is about, when known. Decides who may take it. */
  file: string | null;
  piece: string | null;
  decision: string | null;
  /** Planning-stage work goes to the Worker, everything else to the agents. */
  for: 'worker' | 'agent';
  /** 0 is the Worker. */
  agent: number | null;
  /** 0..3: taken, read, changed, confirmed. */
  stepsDone: number;
  /** Left by an agent that handed the task over: what it found out. For the agent that takes it next. */
  note?: string | null;
  /** For a check: where the error came from, and the line when the dev server knew it. */
  check?: { source: ProblemSource; line: number | null };
  /** A memo the Worker handed on: the id of the user's memo this is the part of, for this file. */
  from?: string;
  /** A memo's reference sites, and the picture taken of each (an absolute path, or null when none could be taken). */
  refs?: { url: string; shot: string | null }[];
  /** The reference sites are still being pictured: the memo waits until they are. */
  capturing?: boolean;
  /** For a sync: the shared files that changed, and the names in them the piece's file uses. */
  sync?: { files: string[]; names: string[] };
  summary: string | null;
  createdAt: string;
  takenAt: string | null;
  doneAt: string | null;
}

/**
 * Where an error in the app being built was seen: the dev server failed to build a file, the
 * page threw while running, or the app's server failed (it did not start, or a request failed).
 */
export type ProblemSource = 'build' | 'runtime' | 'backend';

/**
 * An error the running app reported. Agents break files for a moment all the time (one edit of
 * two), so an error is only watched at first. It becomes a check task when it is still there
 * once nobody is working on that file.
 */
export interface Problem {
  key: string;
  source: ProblemSource;
  file: string | null;
  message: string;
  line: number | null;
  /** The screen the user was looking at, for an error the page reported. */
  screen: string | null;
  seenAt: string;
  /** The check task made for it, once there is one. */
  task: string | null;
}

export interface AgentState {
  n: number;
  /** Claude Code's id for the subagent, learned from the hook that sees its `join` call. */
  agentId: string | null;
  /** Running now. An agent with no work ends, and is started again when work arrives. */
  live: boolean;
  /** Set when the Worker was told to start this agent, until it joins. */
  spawnedAt: string | null;
  piece: string | null;
  /** The file it is editing or last edited in its current work, and whether the edit is still in progress. */
  file: string | null;
  editing: boolean;
  /**
   * The line in `file` where that edit begins, when the hook could tell (1 is the first line).
   * Null when a whole file is written, or the place could not be found. The pointer in the
   * preview goes to the element that came from this line.
   */
  line?: number | null;
  say: string;
  edits: number;
  /** Times in a row it was told to keep going instead of stopping. */
  continuations: number;
  lastSeenAt: string | null;
}

/** Where in a file an edit begins, as the hook saw it: the start of the text to find, and how far into it the change starts. */
export interface EditAt {
  find: string;
  offset: number;
}

export interface WorkerEdit {
  file: string;
  line: number | null;
  editing: boolean;
  /** Counts the Worker's finished edits, so the workspace can tell a new one from the last. */
  edits: number;
  at: string;
}

export type FeedKind =
  | 'request'
  | 'stage'
  | 'split'
  | 'film'
  | 'say'
  | 'ask'
  | 'memo'
  | 'task_taken'
  | 'task_passed'
  | 'task_done'
  | 'check'
  | 'sync'
  | 'changed'
  | 'confirmed'
  | 'count'
  | 'pause'
  | 'finished';

/** One line of the conversation list. The UI turns `kind` and `data` into words. */
export interface FeedItem {
  id: number;
  at: string;
  who: 'worker' | 'agent' | 'user';
  agent?: number;
  kind: FeedKind;
  data: Record<string, unknown>;
}

export type SpanKind = 'plan' | 'write' | 'polish' | TaskKind;

/**
 * One stretch of the timeline: one agent doing one kind of work on one thing.
 * Opened when the work is handed out, closed when it is finished or the agent is gone.
 */
export interface Span {
  /** 0 is the Worker. */
  agent: number;
  kind: SpanKind;
  /** The piece or task worked on. Null while the Worker writes the plan. */
  target: string | null;
  from: string;
  /** Null while the work is going on. */
  to: string | null;
  /** When each edit inside the span finished. For the Worker: when the plan was saved. */
  edits: string[];
}

/** A case where the user's pick differed from the Proxy's. Fed back to the Proxy later. */
export interface OverrideRecord {
  decisionId: string;
  question: string;
  proxyChoiceLabel: string;
  userChoiceLabel: string;
  at: string;
}

export interface ProjectState {
  version: 2;
  request: string;
  stage: 'start' | Stage | 'done';
  profile: Profile | null;
  settings: Settings;
  paused: boolean;
  /** The user pressed "finish": the Worker stops waiting for more work. */
  finished: boolean;
  /** The Worker stopped waiting after a long idle time. A terminal input wakes it. */
  resting: boolean;
  plan: Plan | null;
  /** Shared instructions per build stage (tokens, conventions), handed to every agent. */
  briefs: Partial<Record<BuildStage, string>>;
  pieces: Piece[];
  tasks: Task[];
  agents: AgentState[];
  /** The Worker's last edit while agents build (shared files, screen skeletons): where its pointer is. */
  workerEdit?: WorkerEdit | null;
  /** Claude Code ids of subagents whose number was taken over by a newer one. Their edits are refused. */
  retired: string[];
  decisions: Decision[];
  overrides: OverrideRecord[];
  feed: FeedItem[];
  feedSeq: number;
  /** Who did what, when: the rows of the timeline. Oldest first. */
  spans: Span[];
  /** The build stage whose completion the Worker has already been told about. */
  stageDoneTold: BuildStage | null;
  /** A film's steps that the Worker does itself, as it recorded them: the story, the storyboard, the look, the layout, the grade. */
  film?: { notes: Partial<Record<FilmStep, string>> };
  /** Errors of the app being watched (M2-5). Absent in projects from before. */
  problems?: Problem[];
  /** How many check tasks each error has had: an error that keeps coming back is not handed out for ever. */
  problemTries?: Record<string, number>;
  createdAt: string;
  updatedAt: string;
}
