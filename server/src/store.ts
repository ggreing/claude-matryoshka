import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_AGENTS,
  MAX_AGENTS,
  MIN_AGENTS,
  MIN_BRIEF_STEPS,
  type AgentState,
  type BriefStep,
  type Panel,
  type Planning,
  type Anchor,
  type BuildStage,
  type Decision,
  type EditAt,
  type DecisionOption,
  type FeedItem,
  type FeedKind,
  type Impact,
  type Piece,
  type Plan,
  type Profile,
  type ProjectState,
  type ProxyAnswer,
  type Settings,
  type Span,
  type SpanKind,
  type Stage,
  type Task,
  type Problem,
  type ProblemSource,
  WORKER_FILES,
} from './types.js';
import type { ApiWord } from './preview.js';
import { type ActivityLine, buildRecord, type ProjectRecord } from './record.js';
import { CALL_CAP, judge, POLISH_PASSES } from './verdict.js';
import { changedNames, isContractFile, uses, withCallers } from './contract.js';

/** An error caused by a bad request (wrong id, wrong state), safe to show to the caller. */
/** How long an error must stand, with nobody on its file, before it becomes a check task. */
const CHECK_SETTLE_MS = 6000;
/** An error that keeps coming back after this many checks is left for the user to see. */
const CHECK_TRIES = 3;
/** And one file so many times, whatever its errors say: an error whose words change each time must not go on for ever. */
const CHECK_TRIES_FILE = 6;
const CHECKS_OPEN = 5;
const PROBLEMS_KEPT = 40;
const WORKER_FILE_SET: ReadonlySet<string> = new Set(WORKER_FILES);
/** A shared file of an app with a server, which only the Worker edits. */
export const isWorkerFile = (rel: string | null): boolean => rel !== null && WORKER_FILE_SET.has(rel);
/** The route file that answers a request: /api/bookings/3 is answered by backend/routes/bookings.ts. */
/** Web addresses the user gave in a memo, as references to look at (three at most). */
export function referenceSites(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"'()]+/g) ?? [];
  return [...new Set(found.map((u) => u.replace(/[.,;:!?。，]+$/, '')).filter((u) => u.length <= 300))].slice(0, 3);
}

/** What an agent is told to do with a memo's reference sites before it changes anything. */
export function referenceFirst(shots: string[]): string {
  return (
    (shots.length
      ? 'First look at each screenshot with the Read tool: it is a picture of the site as it looks (reading it is allowed, although it is under .matryoshka/). Take from it what the memo is about: layout, colours, fonts, spacing. For the wording, open the address with WebFetch, which returns the page as text, not its look. '
      : 'No picture of the site could be taken. Open each address with WebFetch and ask it for what the memo is about; it returns the page as text, not its look. ') +
    'WebFetch may be a deferred tool: then load it first with ToolSearch, query "select:WebFetch". ' +
    "Follow the site in this app's own content: copy no text, image or logo, and load nothing from the site. Say in your summary what you took from it, or that it could not be opened."
  );
}

/** The reference sites of a task, with the pictures there are, as the agents are told about them. */
export function referenceView(t: Task): { addresses: string[]; screenshots: string[]; do_this_first: string } | null {
  if (t.kind !== 'memo') return null;
  const addresses = t.refs ? t.refs.map((r) => r.url) : referenceSites(t.text);
  if (addresses.length === 0) return null;
  const screenshots = (t.refs ?? []).flatMap((r) => (r.shot ? [r.shot] : []));
  return { addresses, screenshots, do_this_first: referenceFirst(screenshots) };
}

export function routeFileFor(requestPath: string): string | null {
  const m = /^\/api\/([A-Za-z0-9_-]+)(?:[/?#]|$)/.exec(requestPath);
  return m ? `backend/routes/${m[1]}.ts` : null;
}

export class ProjectError extends Error {}

export interface DecisionInput {
  question: string;
  options: DecisionOption[];
  impact: Impact;
  recommendation: string;
}

export interface ChoiceInput {
  id: string;
  choice: string;
  confidence: number;
  reason: string;
}

/** Steps in reading order: 4, 4-1, 4-2, 5. */
const stepOrder = (id: string): number => { const [a, b] = id.split('-').map(Number); return (a ?? 0) * 100 + (b ?? 0); };

export interface PieceInput {
  name: string;
  file: string;
  brief: string;
  panels?: string[];
}

/** A picture of the project the workspace may show: under sketches/ or public/art/, and nowhere else. */
export const PICTURE = /^(?:sketches|public\/art)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:png|jpe?g)$/i;

export interface BriefStepInput {
  id: string;
  title: string;
  body: string;
  questions: { id?: string; text: string; options?: string[] }[];
  panels?: Panel[];
  pictures?: { file: string; caption?: string }[];
}

/** Where one part of the app lives: handed out with a memo that names no file, so nobody has to search. */
export interface Place {
  screen: string;
  name: string;
  file: string;
}

/** What `next_task` hands to an agent. */
export type NextWork =
  | { kind: 'task'; task: Task; piece: Piece | null; decision: Decision | null; again: boolean; places: Place[] }
  | { kind: 'piece'; piece: Piece; brief: string; again: boolean }
  | { kind: 'polish'; piece: Piece; brief: string }
  | { kind: 'none'; reason: 'no_work' | 'paused' | 'reduced' | 'finished' };

/** What `wait_for_work` hands to the Worker. */
export type WorkerWork =
  | { status: 'finished' }
  | { status: 'tasks'; tasks: Task[] }
  | { status: 'spawn'; agents: number[]; /** Those asked for before, that never came. */ again?: number[] }
  | { status: 'stage_done'; stage: BuildStage }
  | null;

const PROFILE_LABELS = {
  pace: { fast: 'finish quickly', balanced: 'balanced', quality: 'polish over speed', auto: 'no preference' },
  mood: { warm: 'warm and friendly', minimal: 'clean and minimal', bold: 'vivid and bold', auto: 'no preference' },
  scope: { minimal: 'only what is essential', moderate: 'a moderate set', rich: 'feature-rich', auto: 'no preference' },
} as const;

const FEED_LIMIT = 300;
/** How many parts are listed with a memo that names no file. */
const PLACES_LIMIT = 60;
/** Changes to the number of agents this close together show as one line. */
const COUNT_MERGE_MS = 5000;
/** Files larger than this are not searched for the line of an edit. */
const LINE_SEARCH_LIMIT = 1_000_000;
const SPAN_LIMIT = 3000;
const SPAN_EDIT_LIMIT = 400;
const RETIRED_LIMIT = 200;
/** A started agent that has not joined after this long is assumed not to be coming. */
const SPAWN_GRACE_MS = 45_000;
/**
 * An agent asked for that the Worker did not even start (its Agent tool call never came) is
 * asked for again this soon: the Worker let the request go by, and the work waits meanwhile.
 */
const LAUNCH_MS = 4_000;
/** An agent seen this recently with nothing in hand is about to ask for work. */
const ABOUT_TO_ASK_MS = 20_000;
/** Times in a row an agent is told to keep going before it is let go. */
const MAX_CONTINUATIONS = 3;

export interface ProjectOptions {
  now?: () => number;
  /** An agent silent for this long is treated as gone and its work is handed back. */
  staleMs?: number;
  /** How long an error of the app must stay before it becomes a check task. */
  settleMs?: number;
  /** How a new project's plan is made. The plugin starts its server with `deep`. */
  planning?: Planning;
}

/**
 * The state of one project, stored in `<project>/.matryoshka/`.
 *
 * All rules live here so that the MCP tools, the hook endpoint and the HTTP API stay thin,
 * and so the same engine can be driven without Claude Code (tests, evaluation scripts).
 */
export class Project extends EventEmitter {
  readonly dir: string;
  readonly metaDir: string;
  private state: ProjectState | null = null;
  /** The Worker was sent back to waiting by the Stop hook and has not called wait_for_work since. */
  private stopAsked = false;
  /** The Worker of this session has asked for work at least once: this session is running the project. */
  private attended = false;
  /**
   * The main conversation's turn has ended: its Stop was let through. Until the first Stop it
   * counts as working. Only then may the waker wake it, so a working Worker is never interrupted.
   */
  private turnEnded = false;
  /** The waker (`hooks/mx-wake.mjs`) that started last. An older one has nothing more to do. */
  private wakerId: string | null = null;
  /** The user left a memo while this server ran: they are using the workspace now. */
  private memoHeard = false;
  /** This session started or resumed the project (start_project). */
  private ranHere = false;
  /** The main conversation is answering something the user typed in the terminal, not running the build. */
  private userTurn = false;
  private readonly clock: () => number;
  private readonly staleMs: number;
  private readonly settleMs: number;
  private readonly planning: Planning;

  /** When each file was last edited, by anyone the hooks saw. Not kept across restarts. */
  private editedAt = new Map<string, number>();
  /** A shared file of the server as it was when the Worker began editing it. */
  private contractBefore = new Map<string, string>();
  private anyEditAt = 0;
  /** The Worker's Agent tool calls, as the hook saw them (not saved: a new server waits the full time). */
  private launchSeen = false;
  private launchedAt = new Map<number, number>();
  private anyLaunchAt = 0;

  constructor(dir: string, opts: ProjectOptions = {}) {
    super();
    this.setMaxListeners(0);
    this.dir = path.resolve(dir);
    this.metaDir = path.join(this.dir, '.matryoshka');
    this.clock = opts.now ?? Date.now;
    this.staleMs = opts.staleMs ?? 10 * 60_000;
    this.settleMs = opts.settleMs ?? CHECK_SETTLE_MS;
    this.planning = opts.planning ?? 'quick';
    const file = path.join(this.metaDir, 'state.json');
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { version?: number };
      if (parsed.version === 2) {
        this.state = parsed as ProjectState;
        // Nobody from an earlier session is still running.
        for (const a of this.state.agents) this.letGo(a);
        this.state.resting = false;
        this.state.retired ??= [];
        // Whatever was going on when the earlier session ended, ended then.
        this.state.spans ??= [];
        for (const span of this.state.spans) span.to ??= this.state.updatedAt;
        // The Worker of the earlier session is gone too: what it had taken is handed out again,
        // and it is told again when the stage is done.
        for (const t of this.state.tasks) {
          // Pictures being taken when the earlier session ended are not coming.
          if (t.capturing) t.capturing = false;
          if (t.status === 'working' && t.agent === 0) {
            t.status = 'waiting';
            t.agent = null;
            t.takenAt = null;
            t.stepsDone = 0;
          }
        }
        this.state.stageDoneTold = null;
      } else {
        // State from an older, incompatible version: keep it aside and start fresh.
        fs.renameSync(file, path.join(this.metaDir, `state.v${String(parsed.version ?? 0)}.json`));
      }
    }
  }

  get exists(): boolean {
    return this.state !== null;
  }

  snapshot(): ProjectState {
    return structuredClone(this.require());
  }

  /** The record of the project, put together again from the activity log (record.ts). */
  record(): ProjectRecord {
    const file = path.join(this.metaDir, 'activity.jsonl');
    const lines: ActivityLine[] = [];
    if (fs.existsSync(file)) {
      for (const text of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!text) continue;
        try {
          lines.push(JSON.parse(text) as ActivityLine);
        } catch {
          /* a line cut short by a crash */
        }
      }
    }
    return buildRecord(this.require(), lines);
  }

  snapshotOrNull(): ProjectState | null {
    return this.state ? structuredClone(this.state) : null;
  }

  /** Start a new project, or return the existing one untouched. */
  init(request: string): { resumed: boolean } {
    const again = this.ranHere;
    this.ranHere = true;
    // Started a moment ago in this same session and nothing planned yet: a second call is the
    // Worker correcting the request it passed (a translation by mistake, a typo), so it wins.
    const text0 = request.trim();
    const s0 = this.state;
    if (s0 && again && s0.stage === 'planning' && !s0.plan && text0 && text0 !== s0.request) {
      s0.request = text0;
      const first = s0.feed.find((f) => f.who === 'user' && f.kind === 'request');
      if (first) first.data = { ...first.data, text: text0 };
      this.commit({ type: 'request_corrected', request: text0 });
      return { resumed: false };
    }
    if (this.state) {
      this.state.resting = false;
      this.state.finished = false;
      this.commit(null);
      return { resumed: true };
    }
    const text = request.trim();
    if (!text) throw new ProjectError('Describe what to build, e.g. /matryoshka:start "a bakery reservation site".');
    const now = this.iso();
    this.state = {
      version: 2,
      request: text,
      stage: 'planning',
      profile: null,
      settings: { agents: DEFAULT_AGENTS, stopOnLowConfidence: false, planning: this.planning },
      paused: false,
      finished: false,
      resting: false,
      plan: null,
      briefs: {},
      pieces: [],
      tasks: [],
      agents: [],
      retired: [],
      decisions: [],
      overrides: [],
      feed: [],
      feedSeq: 0,
      spans: [],
      stageDoneTold: null,
      createdAt: now,
      updatedAt: now,
    };
    this.say('user', 'request', { text });
    this.commit({ type: 'project_started', request: text });
    return { resumed: false };
  }

  // ---------------------------------------------------------------- the user

  setProfile(profile: Profile): void {
    this.require().profile = profile;
    this.commit({ type: 'profile_set', profile });
  }

  /** The user's three answers in words, or null while they have not answered. */
  answers(): { what_matters_more: string; mood: string; feature_scope: string } | null {
    const p = this.require().profile;
    return p ? { what_matters_more: PROFILE_LABELS.pace[p.pace], mood: PROFILE_LABELS.mood[p.mood], feature_scope: PROFILE_LABELS.scope[p.scope] } : null;
  }

  setSettings(patch: Partial<Settings>): void {
    const s = this.require();
    if (patch.agents !== undefined) {
      if (!Number.isInteger(patch.agents) || patch.agents < MIN_AGENTS || patch.agents > MAX_AGENTS) {
        throw new ProjectError(`The number of agents must be between ${MIN_AGENTS} and ${MAX_AGENTS}.`);
      }
      if (patch.agents !== s.settings.agents) {
        s.settings.agents = patch.agents;
        // Ten presses on the minus button are one change, not ten lines of conversation.
        const last = s.feed.at(-1);
        if (last && last.kind === 'count' && last.who === 'user' && this.clock() - Date.parse(last.at) < COUNT_MERGE_MS) s.feed.pop();
        this.say('user', 'count', { agents: patch.agents });
      }
    }
    if (patch.stopOnLowConfidence !== undefined) s.settings.stopOnLowConfidence = patch.stopOnLowConfidence;
    if (patch.planning !== undefined && patch.planning !== (s.settings.planning ?? 'quick')) {
      if (patch.planning !== 'deep' && patch.planning !== 'quick') throw new ProjectError('Planning is "deep" or "quick".');
      if (s.stage !== 'planning') throw new ProjectError('How the plan is made can be changed only while it is being made.');
      s.settings.planning = patch.planning;
    }
    this.commit({ type: 'settings', settings: s.settings });
  }

  setPaused(on: boolean): void {
    const s = this.require();
    if (s.paused === on) return;
    s.paused = on;
    this.say('user', 'pause', { on });
    this.commit({ type: 'paused', on });
  }

  finish(): void {
    const s = this.require();
    if (s.finished) return;
    s.finished = true;
    this.say('user', 'finished', {});
    this.commit({ type: 'finished' });
  }

  /**
   * A memo becomes a task at once. Work does not stop for it. With `capturing`, its reference
   * sites are being pictured: nobody takes it until `attachRefs` (or a restart) says they are.
   */
  addMemo(text: string, anchor: Anchor | null = null, opts: { capturing?: boolean } = {}): Task {
    const s = this.require();
    const trimmed = text.trim();
    if (!trimmed) throw new ProjectError('The memo is empty.');
    if (trimmed.length > 2000) throw new ProjectError('The memo is too long (2000 characters at most).');
    this.memoHeard = true;
    let piece: Piece | null = null;
    if (anchor?.piece) {
      piece = s.pieces.find((p) => p.id === anchor.piece) ?? null;
      if (!piece) throw new ProjectError('Unknown piece.');
    }
    const sourceFile = anchor?.source ? this.rel(anchor.source.replace(/(:\d+){1,2}$/, '')) : null;
    // A memo on a request is about the route file that answers it, when there is one: the file
    // the server's error came from, else the file named after the address.
    let requestFile: string | null = null;
    if (anchor?.request) {
      const named = routeFileFor(anchor.request.path);
      const known = (f: string | null) => f !== null && (s.pieces.some((p) => p.file === f) || fs.existsSync(path.join(this.dir, f)));
      requestFile = named && known(named) ? named : null;
    }
    const file = piece?.file ?? sourceFile ?? requestFile;
    piece ??= file ? (this.latestPieceFor(file) ?? null) : null;
    const task = this.newTask({
      kind: 'memo',
      text: trimmed,
      anchor: anchor ? { ...anchor, ...(piece && !anchor.label ? { label: piece.name } : {}) } : null,
      file,
      piece: piece?.id ?? null,
      decision: null,
      // Before any piece exists the memo is about the plan, which the Worker writes. So is one
      // about a request no route file answers yet, and one about a file only the Worker edits.
      for: s.stage === 'start' || s.stage === 'planning' || (anchor?.request && !file) || isWorkerFile(file) ? 'worker' : 'agent',
    });
    if (opts.capturing) task.capturing = true;
    this.say('user', 'memo', { task: task.id });
    this.commit({ type: 'memo_added', id: task.id, file });
    return structuredClone(task);
  }

  /** The user picks an option: confirming an unsure choice, answering, or changing one. */
  userChoose(id: string, key: string): void {
    const s = this.require();
    const d = this.findDecision(id);
    if (!d.options.some((o) => o.key === key)) throw new ProjectError('Unknown option.');
    if (d.status === 'open') throw new ProjectError('The proxy is still deciding this one. Try again in a moment.');
    const label = (k: string | null) => d.options.find((o) => o.key === k)?.label ?? k ?? '';
    const now = this.iso();

    if (d.status === 'decided' && d.chosen === key) {
      if (d.flags.includes('unsure')) {
        d.flags = d.flags.filter((f) => f !== 'unsure');
        d.decidedBy = 'user';
        this.say('user', 'confirmed', { decision: d.id });
        this.commit({ type: 'user_confirmed', id: d.id });
      }
      return;
    }

    const wasWaiting = d.status === 'needs_user';
    const previous = d.chosen;
    const proxyChoice = d.proxy?.choice ?? null;
    s.overrides = s.overrides.filter((o) => o.decisionId !== d.id);
    if (!wasWaiting && proxyChoice === key && d.unsure === null) {
      // Back to what the Proxy had chosen with confidence: undo the override.
      d.decidedBy = 'proxy';
      d.flags = d.flags.filter((f) => f !== 'user_changed');
    } else {
      d.decidedBy = 'user';
      d.flags = d.flags.filter((f) => f !== 'unsure' && f !== 'user_changed');
      if (!wasWaiting) d.flags.push('user_changed');
      if (proxyChoice && proxyChoice !== key) {
        s.overrides.push({
          decisionId: d.id,
          question: d.question,
          proxyChoiceLabel: label(proxyChoice),
          userChoiceLabel: label(key),
          at: now,
        });
      }
    }
    d.chosen = key;
    d.status = 'decided';
    d.decidedAt = now;

    // An answer the asker was waiting for reaches it through read_decisions, but only while it
    // is still there and still on that piece. Otherwise the answer becomes a task like a change.
    const piece = d.piece ? (s.pieces.find((p) => p.id === d.piece) ?? null) : null;
    const asker = s.agents.find((a) => a.n === d.askedBy);
    const askerStillOnIt =
      d.askedBy === 0 ||
      (asker?.live === true &&
        (piece === null || (piece.agent === d.askedBy && (piece.status === 'building' || piece.status === 'polishing'))));
    if (!wasWaiting || !askerStillOnIt) {
      // Work already built on the old choice has to be redone, and only that part.
      const text = `${d.question} → ${label(key)}`;
      const pending = s.tasks.find((t) => t.kind === 'redo' && t.decision === d.id && t.status === 'waiting');
      if (pending) pending.text = text;
      else {
        this.newTask({
          kind: 'redo',
          text,
          anchor: piece ? { piece: piece.id, label: piece.name } : null,
          file: piece?.file ?? null,
          piece: piece?.id ?? null,
          decision: d.id,
          for: piece ? 'agent' : 'worker',
        });
      }
      if (!wasWaiting) this.say('user', 'changed', { decision: d.id, from: label(previous), to: label(key) });
    }
    this.commit({ type: 'user_chose', id: d.id, choice: key, wasWaiting }, true);
  }

  // ---------------------------------------------------------------- the Worker

  setPlan(plan: Plan): void {
    this.require().plan = plan;
    this.markEdit(0);
    this.commit({ type: 'plan_saved' });
  }

  /** Is the plan being made step by step with the user? */
  deep(): boolean {
    return (this.require().settings.planning ?? 'quick') === 'deep';
  }

  /**
   * Writes a step of the deep plan down and puts it to the user. A step written again replaces
   * what was there and is asked again; an answer to a question that did not change is kept.
   */
  putBriefStep(input: BriefStepInput): BriefStep {
    const s = this.require();
    if (s.stage !== 'planning') throw new ProjectError('The plan is closed: its steps are written in the planning stage. A change now is a memo for the piece it touches.');
    const id = input.id.trim();
    const at = /^([1-9]\d?)(?:-([1-9]\d?))?$/.exec(id);
    if (!at) throw new ProjectError('A step is numbered "1" to "99", or "4-1" for a step that goes deeper into step 4.');
    const steps = (s.brief ??= []);
    if (at[2] && !steps.some((x) => x.id === at[1])) throw new ProjectError(`Step ${id} goes deeper into step ${at[1]}, which is not written yet.`);
    const title = input.title.trim();
    const body = input.body.trim();
    if (!title || !body) throw new ProjectError('A step needs a title and what you worked out in it.');
    const asked = input.questions.map((q) => ({ ...q, text: q.text.trim() })).filter((q) => q.text);
    if (asked.length === 0) throw new ProjectError('Every step asks the user at least one thing. A step they are only told about is not planned with them.');
    const panels = (input.panels ?? []).map((p) => ({ ...p, n: String(p.n).trim(), where: p.where.trim(), sees: p.sees.trim(), does: p.does.trim() }));
    const numbers = new Set<string>();
    for (const p of panels) {
      if (!p.n || !p.where || !p.sees || !p.does) throw new ProjectError('A panel needs its number, where it is, what is seen and what is done.');
      if (numbers.has(p.n) || steps.some((x) => x.id !== id && x.panels.some((o) => o.n === p.n))) throw new ProjectError(`Panel ${p.n} is there twice. Each panel has a number of its own.`);
      numbers.add(p.n);
    }
    const pictures = (input.pictures ?? []).map((p) => {
      const file = path.posix.normalize(String(p.file).trim().replace(/\\/g, '/'));
      if (!PICTURE.test(file) || !fs.existsSync(path.join(this.dir, file))) throw new ProjectError(`"${p.file}" is not a picture of the project that can be shown: a PNG or JPEG under sketches/ or public/art/, as draw_sketch and make_art name them.`);
      return { file, caption: String(p.caption ?? '').trim().slice(0, 200) };
    });
    const before = steps.find((x) => x.id === id);
    const now = this.iso();
    const step: BriefStep = {
      id,
      title,
      body,
      questions: asked.map((q, i) => {
        const qid = q.id?.trim() || `q${i + 1}`;
        const was = before?.questions.find((o) => o.id === qid && o.text === q.text);
        return { id: qid, text: q.text, ...(q.options?.length ? { options: q.options.map((o) => o.trim()).filter(Boolean).slice(0, 6) } : {}), answer: was?.answer ?? null };
      }),
      panels,
      ...(pictures.length ? { pictures } : {}),
      status: 'asked',
      note: null,
      round: (before?.round ?? 0) + 1,
      fresh: false,
      askedAt: now,
      answeredAt: null,
    };
    if (before) steps[steps.indexOf(before)] = step;
    else steps.push(step);
    steps.sort((a, b) => stepOrder(a.id) - stepOrder(b.id));
    this.say('worker', 'brief', { step: id, title, round: step.round, questions: step.questions.length, panels: panels.length });
    this.markEdit(0);
    this.commit({ type: 'brief_step', step: id, round: step.round });
    return structuredClone(step);
  }

  /** The user's word on a step: answers, a note on the whole of it, and whether it stands. */
  answerBrief(id: string, input: { answers?: Record<string, string>; note?: string; approve?: boolean }): BriefStep {
    const s = this.require();
    const step = s.brief?.find((x) => x.id === id);
    if (!step) throw new ProjectError(`There is no step ${id} in the plan.`);
    if (s.stage !== 'planning') throw new ProjectError('The plan is closed. Leave a memo on what should change.');
    for (const q of step.questions) {
      const said = input.answers?.[q.id];
      if (typeof said === 'string' && said.trim()) q.answer = said.trim().slice(0, 2000);
    }
    const note = input.note?.trim().slice(0, 4000) || null;
    if (note) step.note = note;
    step.status = input.approve ? 'approved' : 'answered';
    step.fresh = true;
    step.answeredAt = this.iso();
    this.say('user', 'brief', { step: id, title: step.title, approved: step.status === 'approved', ...(note ? { text: note } : {}) });
    this.commit({ type: 'brief_answer', step: id, approved: step.status === 'approved' });
    return structuredClone(step);
  }

  /** What the user said since the Worker last asked, handed over once. */
  takeBriefNews(): BriefStep[] {
    const fresh = (this.require().brief ?? []).filter((x) => x.fresh);
    if (fresh.length === 0) return [];
    const out = structuredClone(fresh);
    for (const x of fresh) x.fresh = false;
    this.commit(null);
    return out;
  }

  briefHasNews(): boolean {
    return (this.state?.brief ?? []).some((x) => x.fresh);
  }

  /** What still stands between a deep plan and the design stage. Empty: nothing. */
  briefOpen(): { steps: number; need: number; waiting: string[]; to_revise: string[] } {
    const steps = this.require().brief ?? [];
    return {
      steps: steps.filter((x) => !x.id.includes('-')).length,
      need: MIN_BRIEF_STEPS,
      waiting: steps.filter((x) => x.status === 'asked').map((x) => x.id),
      to_revise: steps.filter((x) => x.status === 'answered').map((x) => x.id),
    };
  }

  /** The panels of the storyboard, whole or by number. */
  panels(numbers?: string[]): Panel[] {
    const all = (this.require().brief ?? []).flatMap((x) => x.panels);
    return structuredClone(numbers ? all.filter((p) => numbers.includes(p.n)) : all);
  }

  setStage(stage: Stage | 'done', note?: string): void {
    const s = this.require();
    if (s.stage === stage) return;
    if (s.stage === 'planning' && stage !== 'planning' && this.deep()) {
      const open = this.briefOpen();
      if (open.steps < open.need || open.waiting.length > 0 || open.to_revise.length > 0) {
        throw new ProjectError(
          `The plan is not finished, and nothing is built before it is. It has ${open.steps} of at least ${open.need} steps` +
            (open.waiting.length ? `; the user has not answered step ${open.waiting.join(', ')} (call wait_for_answers)` : '') +
            (open.to_revise.length ? `; step ${open.to_revise.join(', ')} was answered and not approved: write it again with what they said, or go deeper in a step ${open.to_revise[0]}-1` : '') +
            '. Planning is the longest and the most important part of the work: do not hurry it.',
        );
      }
    }
    s.stage = stage;
    this.say('worker', 'stage', { stage, ...(note?.trim() ? { text: note.trim() } : {}) });
    this.commit({ type: 'stage', stage });
  }

  /**
   * Register the pieces of one screen. One file belongs to one piece per stage, which is
   * what lets many agents edit at once without stepping on each other.
   */
  addPieces(stage: BuildStage, screen: string, inputs: PieceInput[], opts: { shared?: string; note?: string } = {}): Piece[] {
    const s = this.require();
    if (inputs.length === 0) throw new ProjectError('Pass at least one piece.');
    const now = this.iso();
    const seen = new Set(s.pieces.filter((p) => p.stage === stage).map((p) => p.file));
    // Check every piece before adding any, so a rejected call leaves nothing behind.
    const checked = inputs.map((input) => {
      const name = input.name.trim();
      if (!name) throw new ProjectError('Every piece needs a name.');
      const file = this.rel(input.file);
      if (!file) throw new ProjectError(`"${input.file}" is outside the project folder.`);
      if (file.toLowerCase().startsWith('.matryoshka')) throw new ProjectError('Pieces cannot live in .matryoshka/.');
      if (seen.has(file)) {
        throw new ProjectError(`"${file}" already belongs to another piece of the ${stage} stage. One file, one piece.`);
      }
      seen.add(file);
      const panels = [...new Set((input.panels ?? []).map((n) => String(n).trim()).filter(Boolean))];
      const known = new Set((s.brief ?? []).flatMap((x) => x.panels.map((p) => p.n)));
      const unknown = panels.filter((n) => !known.has(n));
      if (unknown.length > 0) throw new ProjectError(`"${name}" names panel ${unknown.join(', ')}, which the storyboard does not have.`);
      return { name, file, brief: input.brief.trim(), panels };
    });
    const created: Piece[] = [];
    for (const { name, file, brief, panels } of checked) {
      const piece: Piece = {
        id: `pc_${String(s.pieces.length + 1).padStart(3, '0')}`,
        stage,
        screen: screen.trim() || '-',
        name,
        file,
        brief,
        status: 'waiting',
        agent: null,
        polish: 0,
        edits: 0,
        lastEditAt: null,
        summary: null,
        ...(panels.length > 0 ? { panels } : {}),
        createdAt: now,
        doneAt: null,
      };
      s.pieces.push(piece);
      created.push(piece);
    }
    if (opts.shared?.trim()) s.briefs[stage] = opts.shared.trim();
    if (s.stageDoneTold === stage) s.stageDoneTold = null;
    this.say('worker', 'split', {
      stage,
      screen: screen.trim(),
      pieces: created.map((p) => p.name),
      ...(opts.note?.trim() ? { text: opts.note.trim() } : {}),
    });
    this.commit({ type: 'pieces_added', stage, ids: created.map((p) => p.id) });
    return structuredClone(created);
  }

  /** What the Worker should do now, or null when there is nothing for it to do yet. */
  workerWork(): WorkerWork {
    const s = this.require();
    this.reap();
    this.stopAsked = false;
    this.attended = true;
    this.turnEnded = false;
    this.userTurn = false;
    if (s.finished) return { status: 'finished' };
    if (s.resting) {
      s.resting = false;
      this.commit(null);
    }

    const mine = s.tasks.filter((t) => t.for === 'worker' && t.status === 'waiting' && !t.capturing);
    if (mine.length > 0) {
      const now = this.iso();
      for (const t of mine) {
        t.status = 'working';
        t.agent = 0;
        t.takenAt = now;
        this.say('worker', 'task_taken', { task: t.id });
      }
      this.commit({ type: 'tasks_taken', agent: 0, ids: mine.map((t) => t.id) });
      return { status: 'tasks', tasks: structuredClone(mine) };
    }

    const spawn = this.spawnNow();
    if (spawn) return { status: 'spawn', ...spawn };

    const stage = this.buildStage();
    if (stage && s.stageDoneTold !== stage && this.stageIsDone(stage)) {
      s.stageDoneTold = stage;
      this.commit({ type: 'stage_done', stage });
      return { status: 'stage_done', stage };
    }
    return null;
  }

  /**
   * The agents to start now for the work there is, asked for as `wait_for_work` asks for them,
   * or null. `add_pieces` asks right away, so the first screen is built while the Worker is
   * still writing the next one down.
   */
  spawnNow(): { agents: number[]; again?: number[] } | null {
    const s = this.require();
    if (s.finished) return null;
    const agents = this.agentsToSpawn();
    if (agents.length === 0) return null;
    const now = this.iso();
    // Asked for once already and never seen: the Worker is told so, because it let the first request go by.
    const again = agents.filter((n) => this.agent(n).spawnedAt !== null);
    for (const n of agents) this.agent(n).spawnedAt = now;
    this.commit({ type: 'spawn', agents, ...(again.length ? { again } : {}) });
    return { agents, ...(again.length ? { again } : {}) };
  }

  /** The Worker stops waiting after a long idle time. Shown in the UI. */
  rest(): void {
    const s = this.require();
    if (s.resting) return;
    s.resting = true;
    this.commit({ type: 'rest' });
  }

  /** True while someone is working or something is waiting to be picked up. */
  busy(): boolean {
    const s = this.require();
    return (
      s.agents.some((a) => a.live || this.spawning(a)) ||
      s.tasks.some((t) => t.status !== 'done') ||
      s.pieces.some((p) => p.status !== 'done') ||
      s.stage === 'planning' ||
      s.stage === 'start'
    );
  }

  // ---------------------------------------------------------------- the agents

  /** An agent says which number it is. The hook on this call ties its Claude Code id to the number. */
  join(n: number): { agents: number; stage: string; user_request: string; write_for_the_user_in: string } {
    const s = this.require();
    const a = this.agent(n);
    a.live = true;
    a.spawnedAt = null;
    a.continuations = 0;
    a.lastSeenAt = this.iso();
    this.commit({ type: 'agent_joined', agent: n });
    // An agent sees briefs, not the user: without the request it guesses the user's language.
    return { agents: s.settings.agents, stage: s.stage, user_request: s.request, write_for_the_user_in: 'the language of user_request, for every report, summary and note' };
  }

  /** Called by the hook that sees an agent's `join`: later hook events carry only the id. */
  bindAgent(agentId: string, n: number): void {
    const s = this.require();
    if (!Number.isInteger(n) || n < 1 || n > MAX_AGENTS) return;
    for (const other of s.agents) if (other.agentId === agentId && other.n !== n) other.agentId = null;
    const a = this.agent(n);
    // The subagent that had this number before is retired: its edits are refused from now on.
    if (a.agentId && a.agentId !== agentId) {
      s.retired.push(a.agentId);
      if (s.retired.length > RETIRED_LIMIT) s.retired.splice(0, s.retired.length - RETIRED_LIMIT);
    }
    s.retired = s.retired.filter((id) => id !== agentId);
    a.agentId = agentId;
    this.commit(null);
  }

  /** Next work for an agent: waiting tasks first, then pieces, then polishing. */
  nextTask(n: number): NextWork {
    const s = this.require();
    const a = this.agent(n);
    a.live = true;
    a.spawnedAt = null;
    a.continuations = 0;
    a.lastSeenAt = this.iso();

    // Unfinished work comes back first, so a forgotten finish_piece cannot strand a piece.
    const heldTask = s.tasks.find((t) => t.status === 'working' && t.agent === n);
    if (heldTask) {
      this.commit(null);
      return this.taskWork(heldTask, true);
    }
    const held = s.pieces.find((p) => p.agent === n && (p.status === 'building' || p.status === 'polishing'));
    if (held) {
      this.commit(null);
      return held.status === 'building'
        ? { kind: 'piece', piece: structuredClone(held), brief: s.briefs[held.stage] ?? '', again: true }
        : { kind: 'polish', piece: structuredClone(held), brief: s.briefs[held.stage] ?? '' };
    }

    const stop = s.finished ? 'finished' : s.paused ? 'paused' : n > s.settings.agents ? 'reduced' : null;
    if (stop) {
      this.letGo(a);
      this.commit({ type: 'agent_ended', agent: n, reason: stop });
      return { kind: 'none', reason: stop };
    }

    // New work: where it last edited says nothing about where it is now.
    a.file = null;
    a.line = null;
    const task = s.tasks.find((t) => this.takeable(t, n));
    if (task) {
      this.assign(task, n);
      this.commit({ type: 'task_taken', agent: n, id: task.id });
      return this.taskWork(task, false);
    }

    const stage = this.buildStage();
    if (stage) {
      const piece = s.pieces.find((p) => this.pieceTakeable(p, stage, n));
      if (piece) {
        piece.status = 'building';
        piece.agent = n;
        a.piece = piece.id;
        this.commit({ type: 'piece_taken', agent: n, id: piece.id });
        return { kind: 'piece', piece: structuredClone(piece), brief: s.briefs[stage] ?? '', again: false };
      }
      const polish = s.pieces.find((p) => this.polishable(p, stage));
      if (polish) {
        polish.status = 'polishing';
        polish.agent = n;
        a.piece = polish.id;
        this.commit({ type: 'polish_taken', agent: n, id: polish.id });
        return { kind: 'polish', piece: structuredClone(polish), brief: s.briefs[stage] ?? '' };
      }
    }

    this.letGo(a);
    this.commit({ type: 'agent_ended', agent: n, reason: 'no_work' });
    return { kind: 'none', reason: 'no_work' };
  }

  /** One line of progress. Returns memos that arrived for the file this agent is working on. */
  report(n: number, text: string): Task[] {
    const a = this.agent(n);
    a.say = text.trim().slice(0, 200);
    a.lastSeenAt = this.iso();
    const delivered = this.deliverToOwner(n);
    this.commit(delivered.length > 0 ? { type: 'tasks_delivered', agent: n, ids: delivered.map((t) => t.id) } : null);
    return structuredClone(delivered);
  }

  finishPiece(n: number, id: string, summary: string): void {
    const s = this.require();
    const piece = s.pieces.find((p) => p.id === id);
    if (!piece) throw new ProjectError(`Unknown piece id: ${id}`);
    if (piece.agent !== n || (piece.status !== 'building' && piece.status !== 'polishing')) {
      throw new ProjectError(`Piece ${id} is not yours to finish. Call next_task.`);
    }
    // A memo about this file that arrived (or was handed over) since its last edit is its to handle too.
    const arrived = this.deliverToOwner(n);
    const waiting = s.tasks.filter((t) => t.status === 'working' && t.agent === n);
    if (waiting.length > 0) {
      if (arrived.length > 0) this.commit({ type: 'tasks_delivered', agent: n, ids: arrived.map((t) => t.id) });
      throw new ProjectError(
        `Handle ${waiting.map((t) => t.id).join(', ')} first (they are about this file), call resolve_task for each, then finish_piece.` +
          arrived.map((t) => `\n${this.memoLine(t)}`).join(''),
      );
    }
    if (piece.status === 'polishing') piece.polish += 1;
    piece.status = 'done';
    piece.summary = summary.trim().slice(0, 300) || piece.summary;
    piece.doneAt = this.iso();
    const a = this.agent(n);
    a.piece = null;
    a.editing = false;
    a.lastSeenAt = piece.doneAt;
    this.commit({ type: 'piece_done', agent: n, id });
  }

  /** `n` is 0 for the Worker. */
  resolveTask(n: number, id: string, summary: string): void {
    const s = this.require();
    const task = s.tasks.find((t) => t.id === id);
    if (!task) throw new ProjectError(`Unknown task id: ${id}`);
    if (task.status === 'done') return;
    if (task.status !== 'working' || task.agent !== n) throw new ProjectError(`Task ${id} is not yours. Call next_task.`);
    task.status = 'done';
    task.stepsDone = 3;
    task.summary = summary.trim().slice(0, 300) || null;
    task.doneAt = this.iso();
    if (n > 0) this.agent(n).lastSeenAt = task.doneAt;
    // The error a check was made for is forgotten here. If the fix did not work the app says so again.
    if (task.kind === 'check' && s.problems) s.problems = s.problems.filter((p) => p.task !== id);
    this.say(n === 0 ? 'worker' : 'agent', 'task_done', { task: id }, n || undefined);
    this.commit({ type: 'task_done', agent: n, id });
  }

  // ---- checks: errors of the app being built (M2-5)

  /**
   * The app reported an error: the dev server could not build a file, or the page threw while
   * running. It is only noted here. checkProblems decides whether it becomes a task.
   */
  reportProblem(input: { source: ProblemSource; file?: string | null; message: string; line?: number | null; screen?: string | null }): void {
    const s = this.state;
    if (!s || s.finished || !(s.stage === 'design' || s.stage === 'develop' || s.stage === 'done')) return;
    // Addresses and cache marks change from one load to the next; the error is the same one.
    const message = String(input.message ?? '')
      .replace(/https?:\/\/(127\.0\.0\.1|localhost):\d+/g, '')
      .replace(/\?[tv]=[\w.-]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);
    if (!message) return;
    let file = input.file ? this.rel(input.file) : null;
    if (file && (file.startsWith('node_modules/') || file.startsWith('.matryoshka/'))) file = null;
    const source: ProblemSource = input.source === 'build' || input.source === 'backend' ? input.source : 'runtime';
    const line = Number.isInteger(input.line) && (input.line as number) > 0 ? (input.line as number) : null;
    const key = `${source}|${file ?? ''}|${message.slice(0, 120)}`;
    const list = (s.problems ??= []);
    const now = this.iso();
    const had = list.find((p) => p.key === key);
    if (had) {
      had.seenAt = now;
      if (line !== null) had.line = line;
      return;
    }
    if (list.length >= PROBLEMS_KEPT) list.splice(0, list.length - PROBLEMS_KEPT + 1);
    list.push({ key, source, file, message, line, screen: input.screen ? String(input.screen).slice(0, 80) : null, seenAt: now, task: null });
    this.commit({ type: 'problem_seen', source, file });
  }

  /** A file was written, by an agent or by hand: errors seen before this moment may be gone with it. */
  fileSaved(file: string): void {
    const rel = this.rel(file);
    // Our own notes (.matryoshka/, the trace among them) and the app's data are no edit of the project.
    if (!rel || /^(\.matryoshka|\.data|\.git)\//.test(rel)) return;
    if (this.state?.problems?.length) this.touched(rel);
  }

  /** The dev server built this file again: its build errors are over. */
  clearProblems(source: ProblemSource, file: string): void {
    const s = this.state;
    const rel = this.rel(file);
    if (!s?.problems || !rel) return;
    const gone = s.problems.filter((p) => p.source === source && p.file === rel);
    if (gone.length === 0) return;
    for (const p of gone) this.dropProblem(p);
    this.commit({ type: 'problem_gone', source, file: rel });
  }

  /** What the app's server did: failing to start, or failing while answering, is watched like a build error. */
  apiSaid(word: ApiWord): void {
    if (word.kind === 'request') {
      if (word.request.missing) this.requestMissing(word.request.method, word.request.path);
      return;
    }
    if (word.kind === 'status') {
      // Starting again: a file of it changed, or its data was emptied. What it said before is over.
      if (word.status === 'starting') this.clearBackendProblems();
      if (word.status === 'down' && word.error) this.reportProblem({ source: 'backend', file: word.error.file, message: word.error.message, line: word.error.line });
      return;
    }
    const e = word.error;
    // The same mistake on /api/bookings/3 and /api/bookings/4 is one error.
    const where = e.method && e.path ? ` (${e.method} ${e.path.split('?')[0]!.replace(/\/\d+(?=\/|$)/g, '/:id')})` : '';
    this.reportProblem({ source: 'backend', file: e.file, message: `${e.message}${where}`, line: e.line });
  }

  /**
   * The app asked for an address its server does not answer. In the plan: the route file is
   * missing it, and its piece fixes that. Not in the plan: a screen calls something nobody
   * agreed on, which is the Worker's to settle (add it to the plan, or correct the call).
   */
  private requestMissing(method: string, requestPath: string): void {
    const s = this.state;
    if (!s?.plan?.api?.length) return;
    const address = requestPath.split(/[?#]/)[0]!;
    const shape = address.replace(/\/\d+(?=\/|$)/g, '/:id');
    const planned = s.plan.api.some((r) => r.method === method && samePath(r.path, address));
    const file = planned ? routeFileFor(address) : null;
    const call = `${method} ${shape}`;
    this.reportProblem({
      source: 'backend',
      file,
      // In English, as an agent is given it to fix. The workspace shows it in its user's language (server/ui/said.js).
      message: planned ? `${call}: the plan has this API, but the app's server does not answer it (404)` : `${call}: a screen called an API that is not in the plan (404)`,
      line: null,
    });
  }

  /** The app's server starts again (a file of it changed, or the data was emptied): what it reported before is over. */
  clearBackendProblems(): void {
    const s = this.state;
    const gone = s?.problems?.filter((p) => p.source === 'backend') ?? [];
    if (gone.length === 0) return;
    for (const p of gone) this.dropProblem(p);
    this.commit({ type: 'problem_gone', source: 'backend', file: null });
  }

  /**
   * Turn errors that have stayed into check tasks. Called every couple of seconds by the server.
   * An error is left alone while someone is working on its file, and forgotten when the file
   * changed after it was last seen and it did not come back.
   */
  checkProblems(): void {
    const s = this.state;
    if (!s?.problems?.length || s.finished || s.paused) return;
    const now = this.clock();
    let changed = false;
    for (const p of [...s.problems]) {
      const seen = Date.parse(p.seenAt);
      const edited = p.file ? (this.editedAt.get(p.file) ?? 0) : this.anyEditAt;
      if (edited > seen) {
        if (now - edited >= this.settleMs) {
          this.dropProblem(p);
          changed = true;
        }
        continue;
      }
      if (p.task || now - seen < this.settleMs) continue;
      // Whoever is on the file is not done with it. For an error with no file, wait until nobody is mid-edit.
      if (p.file ? this.fileOwner(p.file) !== null : s.agents.some((a) => a.live && a.editing)) continue;
      const tries = s.problemTries?.[p.key] ?? 0;
      const fileKey = `file|${p.file ?? ''}`;
      const fileTries = s.problemTries?.[fileKey] ?? 0;
      if (tries >= CHECK_TRIES || fileTries >= CHECK_TRIES_FILE) continue;
      if (s.tasks.filter((t) => t.kind === 'check' && t.status !== 'done').length >= CHECKS_OPEN) continue;
      const piece = p.file ? this.latestPieceFor(p.file) : undefined;
      const task = this.newTask({
        kind: 'check',
        text: p.message,
        anchor: p.screen || piece ? { ...(piece ? { label: piece.name } : {}), ...(p.screen ? { screen: p.screen } : {}) } : null,
        file: p.file,
        piece: piece?.id ?? null,
        decision: null,
        // The server's shared files are the Worker's, and so is a server failure no file is named for.
        for: isWorkerFile(p.file) || (p.source === 'backend' && !p.file) ? 'worker' : 'agent',
      });
      task.check = { source: p.source, line: p.line };
      p.task = task.id;
      (s.problemTries ??= {})[p.key] = tries + 1;
      s.problemTries[fileKey] = fileTries + 1;
      this.say('worker', 'check', { task: task.id, source: p.source, file: p.file });
      this.commit({ type: 'check_added', id: task.id, source: p.source, file: p.file });
    }
    if (changed) this.commit(null);
  }

  /** Forget an error. A check nobody had taken yet goes with it: there is nothing left to fix. */
  private dropProblem(p: Problem): void {
    const s = this.require();
    s.problems = (s.problems ?? []).filter((x) => x !== p);
    const task = p.task ? s.tasks.find((t) => t.id === p.task) : undefined;
    if (task && task.status === 'waiting') {
      task.status = 'done';
      task.stepsDone = 3;
      task.doneAt = this.iso();
    }
  }

  private touched(rel: string): void {
    const now = this.clock();
    this.editedAt.set(rel, now);
    this.anyEditAt = now;
  }

  /**
   * An agent found that the change a memo asks for belongs in a file another agent is editing.
   * It must not close the memo with nothing changed: the memo is tied to that file and put back.
   * It reaches the agent editing the file at its next edit or report, and that agent cannot
   * finish its piece before handling it.
   */
  passTask(n: number, id: string, file: string, note = ''): { to: number | null; task?: string } {
    if (n === 0) return this.handOn(id, file, note);
    const s = this.require();
    const task = s.tasks.find((t) => t.id === id);
    if (!task) throw new ProjectError(`Unknown task id: ${id}`);
    if (task.status !== 'working' || task.agent !== n) throw new ProjectError(`Task ${id} is not yours. Call next_task.`);
    const rel = this.rel(path.resolve(this.dir, file));
    if (!rel) throw new ProjectError(`${file} is not a file of this project.`);
    if (isWorkerFile(rel)) {
      // A shared file of the app's server: the Worker gets it, through wait_for_work.
      task.file = rel;
      task.for = 'worker';
      task.status = 'waiting';
      task.agent = null;
      task.takenAt = null;
      task.stepsDone = 0;
      task.note = note.trim().slice(0, 300) || null;
      this.agent(n).lastSeenAt = this.iso();
      this.say('agent', 'task_passed', { task: id, to: 0, file: rel }, n);
      this.commit({ type: 'task_passed', agent: n, id, to: 0, file: rel });
      return { to: 0 };
    }
    const owner = this.fileOwner(rel);
    if (owner === null || owner === n) {
      throw new ProjectError(`Nobody else is editing ${rel} right now. Make the change yourself, then call resolve_task.`);
    }
    task.file = rel;
    task.piece = this.latestPieceFor(rel)?.id ?? task.piece;
    task.status = 'waiting';
    task.agent = null;
    task.takenAt = null;
    task.stepsDone = 0;
    task.note = note.trim().slice(0, 300) || null;
    this.agent(n).lastSeenAt = this.iso();
    this.say('agent', 'task_passed', { task: id, to: owner, file: rel }, n);
    this.commit({ type: 'task_passed', agent: n, id, to: owner, file: rel });
    return { to: owner };
  }

  /**
   * The Worker changed the shared files a memo needed; what it asks of a screen (an input for
   * the new field, showing it in the list) is for the agents. Each file gets that part as a memo
   * of its own, taken like any memo. The user's memo stays with the Worker until it resolves it.
   */
  private handOn(id: string, file: string, note: string): { to: number | null; task: string } {
    const s = this.require();
    const task = s.tasks.find((t) => t.id === id);
    if (!task) throw new ProjectError(`Unknown task id: ${id}`);
    if (task.status !== 'working' || task.agent !== 0) throw new ProjectError(`Task ${id} is not one you are working on. Call wait_for_work.`);
    if (task.kind !== 'memo') throw new ProjectError('Only a memo from the user is handed on.');
    const rel = this.rel(path.resolve(this.dir, file));
    if (!rel) throw new ProjectError(`${file} is not a file of this project.`);
    if (isWorkerFile(rel)) throw new ProjectError(`${rel} is one of your shared files: change it yourself.`);
    const piece = this.latestPieceFor(rel);
    if (!piece) throw new ProjectError(`No piece owns ${rel}. Hand on only to a file an agent built.`);
    const text = note.trim().slice(0, 300) || null;
    const had = s.tasks.find((t) => t.from === id && t.file === rel && t.status === 'waiting');
    if (had) {
      if (text) had.note = text;
      this.commit(null);
      return { to: this.fileOwner(rel), task: had.id };
    }
    const part = this.newTask({ kind: 'memo', text: task.text, anchor: { piece: piece.id, label: piece.name }, file: rel, piece: piece.id, decision: null, for: 'agent' });
    part.from = id;
    part.note = text;
    const to = this.fileOwner(rel);
    this.say('worker', 'task_passed', { task: part.id, from: id, to, file: rel });
    this.commit({ type: 'task_passed', agent: 0, id: part.id, to, file: rel });
    return { to, task: part.id };
  }

  // ---------------------------------------------------------------- decisions

  /**
   * Register decision points. The asker's recommendation stays on the server.
   * Decisions over the cap for one call are settled with the asker's recommendation.
   */
  openDecisions(asker: { agent: number; piece?: string | null }, inputs: DecisionInput[]): Decision[] {
    const s = this.require();
    if (inputs.length === 0) throw new ProjectError('Pass at least one decision.');
    for (const input of inputs) validateDecisionInput(input);
    const piece = asker.piece ? (s.pieces.find((p) => p.id === asker.piece) ?? null) : null;
    if (asker.piece && !piece) throw new ProjectError(`Unknown piece id: ${asker.piece}`);
    const stage: Stage = piece?.stage ?? (s.stage === 'start' ? 'planning' : s.stage === 'done' ? 'develop' : s.stage);
    const now = this.iso();
    const created: Decision[] = [];
    inputs.forEach((input, i) => {
      const overCap = i >= CALL_CAP;
      const decision: Decision = {
        id: `dp_${String(s.decisions.length + 1).padStart(3, '0')}`,
        stage,
        piece: piece?.id ?? null,
        askedBy: asker.agent,
        question: input.question.trim(),
        options: input.options.map((o) => ({ key: o.key, label: o.label.trim(), ...(o.tradeoff ? { tradeoff: o.tradeoff.trim() } : {}) })),
        impact: input.impact,
        recommendation: input.recommendation,
        proxy: null,
        status: overCap ? 'decided' : 'open',
        chosen: overCap ? input.recommendation : null,
        decidedBy: overCap ? 'asker' : null,
        flags: overCap ? ['over_cap'] : [],
        unsure: null,
        threshold: null,
        createdAt: now,
        decidedAt: overCap ? now : null,
      };
      s.decisions.push(decision);
      created.push(decision);
    });
    if (asker.agent > 0) this.agent(asker.agent).lastSeenAt = now;
    this.say(asker.agent === 0 ? 'worker' : 'agent', 'ask', { decisions: created.map((d) => d.id) }, asker.agent || undefined);
    this.commit({ type: 'decisions_opened', by: asker.agent, ids: created.map((d) => d.id) }, true);
    return structuredClone(created);
  }

  /**
   * Everything the Proxy needs to judge, assembled here rather than written by the asker,
   * so the asker's opinion cannot leak in and the same input can be replayed.
   */
  proxyContext(ids: string[]): Record<string, unknown> {
    const s = this.require();
    const targets = ids.map((id) => this.findDecision(id));
    const label = (d: Decision, key: string | null) => d.options.find((o) => o.key === key)?.label ?? key;
    return {
      user_request: s.request,
      write_each_reason_in: 'the language of user_request: the user reads it',
      user_preferences: this.answers(),
      earlier_decisions: s.decisions
        .filter((d) => d.status === 'decided' && !ids.includes(d.id))
        .slice(-30)
        .map((d) => ({ question: d.question, chosen: label(d, d.chosen), decided_by: d.decidedBy })),
      times_the_user_overruled_you: s.overrides.map((o) => ({
        question: o.question,
        you_chose: o.proxyChoiceLabel,
        user_chose: o.userChoiceLabel,
      })),
      decisions_to_make: targets.map((d) => ({
        id: d.id,
        question: d.question,
        impact: d.impact,
        options: d.options,
        already_answered: d.status !== 'open',
      })),
    };
  }

  /** Record the Proxy's answers and apply the verdict rules. */
  submitChoices(choices: ChoiceInput[]): { recorded: string[]; errors: { id: string; error: string }[] } {
    const s = this.require();
    const recorded: string[] = [];
    const errors: { id: string; error: string }[] = [];
    const now = this.iso();
    for (const c of choices) {
      const d = s.decisions.find((x) => x.id === c.id);
      if (!d) errors.push({ id: c.id, error: 'Unknown decision id.' });
      else if (d.status !== 'open') errors.push({ id: c.id, error: 'This decision has already been answered.' });
      else if (!d.options.some((o) => o.key === c.choice)) {
        errors.push({ id: c.id, error: `choice must be one of: ${d.options.map((o) => o.key).join(', ')}` });
      } else if (!(c.confidence >= 0 && c.confidence <= 1)) {
        errors.push({ id: c.id, error: 'confidence must be a number between 0 and 1.' });
      } else {
        const answer: ProxyAnswer = { choice: c.choice, confidence: c.confidence, reason: c.reason.trim() };
        const v = judge({ decision: d, answer, profile: s.profile, stopOnLowConfidence: s.settings.stopOnLowConfidence });
        d.proxy = answer;
        d.status = v.status;
        d.chosen = v.chosen;
        d.decidedBy = v.decidedBy;
        d.flags = v.flags;
        d.unsure = v.unsure;
        d.threshold = v.threshold;
        d.decidedAt = v.status === 'decided' ? now : null;
        recorded.push(d.id);
      }
    }
    if (recorded.length > 0) this.commit({ type: 'proxy_answered', ids: recorded }, true);
    return { recorded, errors };
  }

  decisionsById(ids: string[]): Decision[] {
    return structuredClone(ids.map((id) => this.findDecision(id)));
  }

  /** An agent waiting for answers is alive, however long the user takes. */
  stillAsking(ids: string[]): void {
    const now = this.iso();
    for (const id of ids) {
      const d = this.findDecision(id);
      const a = d.askedBy > 0 ? this.require().agents.find((x) => x.n === d.askedBy) : undefined;
      if (a?.live) a.lastSeenAt = now;
    }
  }

  // ---------------------------------------------------------------- hooks

  /**
   * An edit is about to happen. Refuses it when the file is being edited by another agent,
   * which is what keeps two agents out of one file.
   */
  hookPreEdit(agentId: string | null, file: string, at?: EditAt): { deny?: string } {
    if (!this.state) return {};
    const s = this.state;
    const rel = this.rel(file);
    if (!rel) return {};
    this.touched(rel);
    if (!agentId) {
      if (isContractFile(rel)) this.contractBefore.set(rel, this.readText(rel));
      this.workerEdits(rel, this.lineOf(file, at), true);
      return {};
    }
    if (agentId && s.retired.includes(agentId)) {
      return { deny: 'Another agent has taken over your number and your work. Do not edit anything more. End now.' };
    }
    const a = agentId ? s.agents.find((x) => x.agentId === agentId) : undefined;
    // An unknown subagent is let through: a failed `join` must not lock every agent out.
    if (!a) return {};
    if (!a.live) {
      // Let go (told there is no work, or silent too long): what it held may be someone else's now.
      return { deny: 'You hold no work right now. Call next_task before editing anything.' };
    }
    if (isWorkerFile(rel)) {
      const memo = s.tasks.find((t) => t.status === 'working' && t.agent === a.n);
      return {
        deny:
          `${rel} is shared by every screen and route, so only the Worker edits it. Leave it as it is. ` +
          (memo
            ? `If ${memo.id} needs a change in it, do not resolve it: call pass_task with id "${memo.id}" and file "${rel}", and the Worker gets it.`
            : 'Build your piece with what it has now. If something your piece needs is missing from it, say exactly what in your finish_piece summary.'),
      };
    }
    const owner = this.fileOwner(rel);
    if (owner !== null && owner !== a.n) {
      const memo = s.tasks.find((t) => t.status === 'working' && t.agent === a.n && t.file !== rel);
      return {
        deny:
          `Agent ${owner} is editing ${rel} right now. Leave this file alone. ` +
          (memo
            ? `If ${memo.id} needs a change in this file, do not resolve it: call pass_task with id "${memo.id}" and file "${rel}", and agent ${owner} gets it.`
            : `Work on your own piece. A memo about this file goes to agent ${owner}.`),
      };
    }
    a.file = rel;
    a.line = this.lineOf(file, at);
    a.editing = true;
    a.lastSeenAt = this.iso();
    for (const t of s.tasks) {
      if (t.status === 'working' && t.agent === a.n && (t.file === null || t.file === rel)) t.stepsDone = Math.max(t.stepsDone, 1);
    }
    this.commit({ type: 'edit_start', agent: a.n, file: rel });
    return {};
  }

  /** An edit finished. Returns memos to slip into the agent's context, if any arrived for its file. */
  hookPostEdit(agentId: string | null, file: string, at?: EditAt): { context?: string } {
    if (!this.state) return {};
    const s = this.state;
    const rel = this.rel(file);
    if (rel) this.touched(rel);
    if (rel && !agentId) {
      if (isContractFile(rel)) this.contractChanged(rel);
      this.workerEdits(rel, this.lineOf(file, at), false);
      return {};
    }
    const a = agentId ? s.agents.find((x) => x.agentId === agentId) : undefined;
    if (!a || !rel) return {};
    const now = this.iso();
    // The changed text is in the file now: say where it is. If it cannot be found, the place the edit began stands.
    const line = this.lineOf(file, at);
    if (line !== null || a.file !== rel) a.line = line;
    a.file = rel;
    a.editing = false;
    a.edits += 1;
    a.lastSeenAt = now;
    const piece = s.pieces.find((p) => p.file === rel && p.agent === a.n && (p.status === 'building' || p.status === 'polishing'));
    const touched = piece ?? this.latestPieceFor(rel);
    if (touched) {
      touched.edits += 1;
      touched.lastEditAt = now;
    }
    this.markEdit(a.n);
    for (const t of s.tasks) {
      if (t.status === 'working' && t.agent === a.n && (t.file === null || t.file === rel)) t.stepsDone = Math.max(t.stepsDone, 2);
    }
    const delivered = this.deliverToOwner(a.n);
    this.commit({ type: 'edit_done', agent: a.n, file: rel, ...(delivered.length ? { delivered: delivered.map((t) => t.id) } : {}) });
    if (delivered.length === 0) return {};
    return {
      context:
        (delivered.every((t) => t.kind === 'memo')
          ? `The user left ${delivered.length === 1 ? 'a memo' : 'memos'} about the file you are working on. Apply it as part of your current work, then call resolve_task for it.\n`
          : 'Work arrived for the file you are working on (a memo from the user, or a shared file of the server the Worker changed, which this file uses: read that file again and follow it). Do it as part of your current work, then call resolve_task for each.\n') +
        delivered.map((t) => this.memoLine(t)).join('\n'),
    };
  }

  /**
   * The Worker changed a shared file of the app's server (the types, the client functions, the
   * tables). Pieces already built or being built on what changed are brought in line with it,
   * each by its own task; pieces nobody has started read the new version when they start.
   */
  private contractChanged(rel: string): void {
    const s = this.require();
    const before = this.contractBefore.get(rel);
    this.contractBefore.delete(rel);
    if (before === undefined || s.finished) return;
    const changed = changedNames(rel, before, this.readText(rel));
    // A type reaches screens through the client functions that take or give it back. (A table
    // does not: the server's routes read it, and the screens see it only through the types.)
    const names = rel === 'src/api/contract.ts' ? withCallers(changed, this.readText('src/api/client.ts')) : changed;
    if (names.length === 0) return;
    const made: string[] = [];
    for (const p of s.pieces) {
      if (p.stage !== 'develop' || p.status === 'waiting' || isWorkerFile(p.file)) continue;
      // The newest piece of a file stands for it: one task per file.
      if (this.latestPieceFor(p.file)?.id !== p.id) continue;
      // Only the server reads the tables. (A screen's "bookings" is a list, not the table.)
      if (rel.endsWith('.sql') && !p.file.startsWith('backend/')) continue;
      const text = this.readText(p.file);
      const used = names.filter((n) => uses(text, n));
      if (used.length === 0) continue;
      const pending = s.tasks.find((t) => t.kind === 'sync' && t.piece === p.id && t.status === 'waiting');
      if (pending?.sync) {
        const all = [...new Set([...pending.sync.names, ...used])];
        const files = [...new Set([...pending.sync.files, rel])];
        pending.sync = { files, names: all };
        pending.text = syncText(files, all);
        continue;
      }
      const task = this.newTask({ kind: 'sync', text: syncText([rel], used), anchor: { piece: p.id, label: p.name }, file: p.file, piece: p.id, decision: null, for: 'agent' });
      task.sync = { files: [rel], names: used };
      made.push(task.id);
    }
    if (made.length === 0) return;
    this.say('worker', 'sync', { file: rel, names, tasks: made });
    this.commit({ type: 'contract_changed', file: rel, names, tasks: made });
  }

  private readText(rel: string): string {
    try {
      return fs.readFileSync(path.join(this.dir, rel), 'utf8');
    } catch {
      return '';
    }
  }

  /**
   * The Worker edits too while agents build: the shared files and the skeleton of each screen.
   * Only where it is is kept, for its pointer. Nothing is refused and nothing is counted.
   */
  private workerEdits(rel: string, line: number | null, editing: boolean): void {
    const s = this.require();
    if (s.finished || !this.buildStage()) return;
    const was = s.workerEdit?.file === rel ? s.workerEdit : null;
    s.workerEdit = {
      file: rel,
      line: line ?? (editing ? null : (was?.line ?? null)),
      editing,
      edits: (s.workerEdit?.edits ?? 0) + (editing ? 0 : 1),
      at: this.iso(),
    };
    this.commit({ type: editing ? 'edit_start' : 'edit_done', agent: 0, file: rel });
  }

  /**
   * The line of a file where an edit begins. The hook sends the start of the text the edit
   * looks for (before the edit) or put in (after it), and how far into that text the change
   * starts. The text is used here and nowhere else: it is not kept and not written to disk.
   */
  private lineOf(file: string, at?: EditAt): number | null {
    if (!at || !at.find) return null;
    try {
      if (fs.statSync(file).size > LINE_SEARCH_LIMIT) return null;
      const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
      const find = at.find.replace(/\r\n/g, '\n');
      const start = text.indexOf(find);
      if (start < 0) return null;
      const end = Math.min(text.length, start + Math.max(0, at.offset));
      let line = 1;
      for (let i = text.indexOf('\n'); i >= 0 && i < end; i = text.indexOf('\n', i + 1)) line++;
      return line;
    } catch {
      return null;
    }
  }

  /** An agent is about to end. Keeps it going when it holds unfinished work or more is waiting. */
  hookSubagentStop(agentId: string | null): { block?: string } {
    if (!this.state || !agentId) return {};
    const s = this.state;
    const a = s.agents.find((x) => x.agentId === agentId);
    if (!a) return {};
    // Already let go: a replacement with the same number may be starting, so never call it back.
    if (!a.live) return {};
    const heldTasks = s.tasks.filter((t) => t.status === 'working' && t.agent === a.n);
    const held = s.pieces.find((p) => p.agent === a.n && (p.status === 'building' || p.status === 'polishing'));
    let block: string | undefined;
    if (a.continuations < MAX_CONTINUATIONS && !s.finished) {
      if (heldTasks.length > 0) {
        block = `Do not stop yet. You have not finished ${heldTasks.map((t) => t.id).join(', ')}. Finish, call resolve_task, then call next_task.`;
      } else if (held) {
        block = `Do not stop yet. You have not finished piece ${held.id} (${held.file}). Finish it, call finish_piece, then call next_task.`;
      } else if (!s.paused && a.n <= s.settings.agents && this.hasWorkFor(a.n)) {
        block = 'Do not stop yet. More work is waiting. Call next_task.';
      }
    }
    if (block) {
      a.continuations += 1;
      a.lastSeenAt = this.iso();
      this.commit({ type: 'agent_continued', agent: a.n });
      return { block };
    }
    this.letGo(a);
    this.commit({ type: 'agent_ended', agent: a.n, reason: 'stopped' });
    return {};
  }

  /**
   * The Worker's turn is about to end. Until the user presses finish or the workspace rests,
   * it is sent back to waiting: a memo left a minute from now needs someone to hear it, also
   * when everything is built. It is asked once: a Worker that stops again without having gone
   * back to waiting means it (the user told it to), and the workspace shows that it rests.
   *
   * A session that has only opened a folder with an earlier, fully built project in it is left
   * alone: it is not running the project until it asks for work.
   */
  hookStop(): { block?: string } {
    const s = this.state;
    const ends = (): {} => {
      this.turnEnded = true;
      this.userTurn = false;
      this.emit('change');
      return {};
    };
    if (!s || s.finished || s.resting) return ends();
    if (!this.attended && !this.busy()) return ends();
    if (this.stopAsked) {
      this.stopAsked = false;
      this.rest();
      return ends();
    }
    this.stopAsked = true;
    this.turnEnded = false;
    return {
      block:
        (this.busy()
          ? 'Matryoshka is still running: agents are working or work is waiting. '
          : 'The workspace is still open and the user can leave a memo at any moment. ') +
        'Do not end your turn and do not write a closing summary: call the wait_for_work tool, act on its result, and keep calling it ' +
        'until it returns "finished" or "rest". Only if the user told you in this conversation to stop, stop.',
    };
  }

  /** The pictures of a memo's reference sites are taken (or could not be): the memo can be taken now. */
  attachRefs(id: string, refs: { url: string; shot: string | null }[]): void {
    const t = this.state?.tasks.find((x) => x.id === id);
    if (!t) return;
    t.refs = refs.slice(0, 3);
    t.capturing = false;
    this.commit({ type: 'refs', task: id, shots: refs.filter((r) => r.shot).length });
  }

  /** The main conversation is at work: the user wrote to it, or it used a tool the hooks see. */
  workerActive(): void {
    this.turnEnded = false;
  }

  /** The Worker is waiting on the plan's steps: it is here, so a rest is over and it can be woken again. */
  workerAtPlan(): void {
    this.attended = true;
    this.turnEnded = false;
    this.userTurn = false;
    if (this.state?.resting) {
      this.state.resting = false;
      this.commit(null);
    }
  }

  /** The user typed in the terminal. `own`: their own words, not the command that starts Matryoshka. */
  userPrompt(own: boolean): void {
    this.userTurn = own;
  }

  /**
   * The Worker is about to run a shell command. While it runs the build, it is sent to the file
   * tools instead: a shell command stops for the user's permission in a terminal the user is
   * not watching, and the build waits. What the user asks for in the terminal is left alone, and
   * so is a session that is not running the project.
   */
  hookPreBash(): { deny?: string } {
    const s = this.state;
    if (!s || s.finished || this.userTurn || !(this.attended || this.ranHere)) return {};
    return {
      deny:
        'Matryoshka is running: do not use shell commands. Write and change files with the Write and Edit tools (several in one message is fine), and look with Read, Grep and Glob. ' +
        'A shell command stops and asks the user for permission in this terminal, which they are not watching, and the whole build waits. The server installs packages and runs the app itself.',
    };
  }

  /**
   * A waker started: the Stop hook runs one in the background each time the main
   * conversation's turn ends. Only the last one started keeps watching.
   */
  wakerStarted(id: string): void {
    this.wakerId = id;
    this.emit('change');
  }

  /**
   * What the waker `id` should do now. "wake": the turn has ended and there is work for the
   * Worker (a memo, agents to start, a finished stage), so the conversation is woken to call
   * wait_for_work. "stop": nothing more to watch for (finished, no project, a newer waker).
   * Null: keep watching.
   */
  wakeAnswer(id: string): 'wake' | 'stop' | null {
    const s = this.state;
    if (!s || s.finished || this.wakerId !== id) return 'stop';
    // A session that only opened the folder of an unfinished project is not woken to run it,
    // unless the user leaves a memo in the workspace.
    if (!this.turnEnded || !(this.attended || this.memoHeard) || !this.workerHasWork()) return null;
    this.turnEnded = false;
    this.wakerId = null;
    this.commit({ type: 'wake' });
    return 'wake';
  }

  // ---------------------------------------------------------------- waiting

  /** Resolve when `predicate` holds, or with `false` after `timeoutMs` or when `signal` aborts. */
  waitFor(predicate: () => boolean, timeoutMs: number, signal?: AbortSignal): Promise<boolean> {
    if (predicate()) return Promise.resolve(true);
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      const onAbort = () => {
        cleanup();
        resolve(false);
      };
      const onChange = () => {
        if (predicate()) {
          cleanup();
          resolve(true);
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        resolve(false);
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        this.off('change', onChange);
        signal?.removeEventListener('abort', onAbort);
      };
      this.on('change', onChange);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  /**
   * How long until an agent that was asked for, and has not come, is asked for again: the
   * Worker's wait must end then, not when its own time is up. Null when none is awaited.
   */
  spawnWaitMs(): number | null {
    const s = this.state;
    if (!s) return null;
    const now = this.clock();
    const left = s.agents
      .filter((a) => !a.live && a.spawnedAt !== null)
      .map((a) => Date.parse(a.spawnedAt as string) + this.graceMs(a) - now)
      .filter((ms) => ms > 0);
    return left.length > 0 ? Math.min(...left) : null;
  }

  /** True when `workerWork` would return something. Does not change anything. */
  workerHasWork(): boolean {
    const s = this.require();
    if (s.finished) return true;
    // The user's word on a step of the plan is work for the Worker too: it wakes it from a rest.
    if (s.stage === 'planning' && this.briefHasNews()) return true;
    if (s.tasks.some((t) => t.for === 'worker' && t.status === 'waiting' && !t.capturing)) return true;
    if (this.agentsToSpawn().length > 0) return true;
    const stage = this.buildStage();
    return stage !== null && s.stageDoneTold !== stage && this.stageIsDone(stage);
  }

  // ---------------------------------------------------------------- internals

  /** Path relative to the project folder with forward slashes, or null when outside it. */
  rel(file: string): string | null {
    const relative = path.relative(this.dir, path.resolve(this.dir, file));
    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return null;
    return relative.split(path.sep).join('/');
  }

  private iso(): string {
    return new Date(this.clock()).toISOString();
  }

  private agent(n: number): AgentState {
    const s = this.require();
    if (!Number.isInteger(n) || n < 1 || n > MAX_AGENTS) throw new ProjectError(`Agent numbers run from 1 to ${MAX_AGENTS}.`);
    let a = s.agents.find((x) => x.n === n);
    if (!a) {
      a = { n, agentId: null, live: false, spawnedAt: null, piece: null, file: null, line: null, editing: false, say: '', edits: 0, continuations: 0, lastSeenAt: null };
      s.agents.push(a);
      s.agents.sort((x, y) => x.n - y.n);
    }
    return a;
  }

  private spawning(a: AgentState): boolean {
    return a.spawnedAt !== null && this.clock() - Date.parse(a.spawnedAt) < this.graceMs(a);
  }

  /**
   * How long an agent asked for is waited for. Once the hook has shown the Worker's Agent tool
   * calls, an agent the Worker did not start after it was asked for is not on its way at all.
   * Without that hook (it never fired) every agent gets the full time, so none is started twice.
   */
  private graceMs(a: AgentState): number {
    if (this.launchSeen && a.spawnedAt !== null) {
      const launched = Math.max(this.launchedAt.get(a.n) ?? 0, this.anyLaunchAt);
      if (launched < Date.parse(a.spawnedAt)) return LAUNCH_MS;
    }
    return SPAWN_GRACE_MS;
  }

  /** The Worker is starting a builder (its Agent tool call, seen by the hook): agent n, when the prompt names it. */
  hookStarting(n: number | null): void {
    const now = this.clock();
    this.launchSeen = true;
    if (n !== null) this.launchedAt.set(n, now);
    else this.anyLaunchAt = now;
  }

  /** The build stage agents are working in, or null (planning, or everything built). */
  private buildStage(): BuildStage | null {
    const stage = this.require().stage;
    return stage === 'design' || stage === 'develop' ? stage : null;
  }

  /** Who is editing this file now: the agent building its piece, or fixing a task on it. */
  private fileOwner(file: string): number | null {
    const s = this.require();
    const piece = s.pieces.find((p) => p.file === file && (p.status === 'building' || p.status === 'polishing'));
    if (piece?.agent) return piece.agent;
    const task = s.tasks.find((t) => t.status === 'working' && t.file === file && (t.agent ?? 0) > 0);
    return task?.agent ?? null;
  }

  private latestPieceFor(file: string): Piece | undefined {
    return this.require()
      .pieces.filter((p) => p.file === file)
      .at(-1);
  }

  /** A waiting task agent `n` may take (any agent when `n` is null). */
  private takeable(t: Task, n: number | null): boolean {
    if (t.status !== 'waiting' || t.for !== 'agent' || t.capturing) return false;
    if (t.file === null) return true;
    // A task about a piece nobody has started goes to whoever builds that piece.
    if (this.waitingPieceFor(t.file)) return false;
    const owner = this.fileOwner(t.file);
    return owner === null || owner === n;
  }

  /** A waiting piece agent `n` may take: not while another agent is fixing a task in its file. */
  private pieceTakeable(p: Piece, stage: BuildStage, n: number | null): boolean {
    if (p.stage !== stage || p.status !== 'waiting') return false;
    const owner = this.fileOwner(p.file);
    return owner === null || owner === n;
  }

  private waitingPieceFor(file: string): Piece | undefined {
    const stage = this.buildStage();
    return stage ? this.require().pieces.find((p) => p.stage === stage && p.status === 'waiting' && p.file === file) : undefined;
  }

  private polishable(p: Piece, stage: BuildStage): boolean {
    const s = this.require();
    if (p.stage !== stage || p.status !== 'done') return false;
    if (p.polish >= POLISH_PASSES[s.profile?.pace ?? 'auto']) return false;
    // A route of the app's server has nothing to look better: it is checked by its requests.
    if (p.file.startsWith('backend/')) return false;
    // Wait until every piece of the stage is taken, and stay out of files with open tasks.
    if (s.pieces.some((x) => x.stage === stage && x.status === 'waiting')) return false;
    return !s.tasks.some((t) => t.status !== 'done' && t.file === p.file);
  }

  private hasWorkFor(n: number): boolean {
    const s = this.require();
    if (s.tasks.some((t) => this.takeable(t, n))) return true;
    const stage = this.buildStage();
    if (!stage) return false;
    return s.pieces.some((p) => this.pieceTakeable(p, stage, n) || this.polishable(p, stage));
  }

  private assign(task: Task, n: number): void {
    task.status = 'working';
    task.agent = n;
    task.takenAt = this.iso();
    this.say('agent', 'task_taken', { task: task.id }, n);
  }

  private taskWork(task: Task, again: boolean): NextWork {
    const s = this.require();
    return {
      kind: 'task',
      task: structuredClone(task),
      piece: structuredClone(s.pieces.find((p) => p.id === task.piece) ?? null),
      decision: structuredClone(s.decisions.find((d) => d.id === task.decision) ?? null),
      again,
      places: task.file === null ? this.places(task.anchor?.screen) : [],
    };
  }

  /** The parts of one screen (or, when the screen is not known, of the whole app) and their files. */
  private places(screen?: string): Place[] {
    const byFile = new Map<string, Place>();
    for (const p of this.require().pieces) byFile.set(p.file, { screen: p.screen, name: p.name, file: p.file });
    const all = [...byFile.values()];
    const ofScreen = screen ? all.filter((p) => p.screen === screen) : [];
    return (ofScreen.length > 0 ? ofScreen : all).slice(0, PLACES_LIMIT);
  }

  /** One line that hands a memo to an agent, naming the element it was left on when the user pressed one. */
  private memoLine(t: Task): string {
    const lines = t.anchor?.source ? /:(\d+):(\d+)$/.exec(t.anchor.source) : null;
    const on = lines
      ? ` [left on ${t.anchor?.tag ? `the <${t.anchor.tag}>` : 'one element'}${t.anchor?.text ? ` that reads "${t.anchor.text}"` : ''}, at ${
          lines[1] === lines[2] ? `line ${lines[1]}` : `lines ${lines[1]} to ${lines[2]}`
        } of ${t.file ?? 'its file'} when the memo was left${
          (t.anchor?.of ?? 1) > 1 ? `, number ${(t.anchor?.nth ?? 0) + 1} of the ${t.anchor?.of} those lines drew (a memo about how it looks is about all of them)` : ''
        }: the memo is about that element]`
      : '';
    const refs = referenceView(t);
    const sites = refs
      ? ` [reference sites: ${refs.addresses.join(', ')}${refs.screenshots.length ? `; screenshots: ${refs.screenshots.join(', ')}` : ''}. ${refs.do_this_first}]`
      : '';
    return `- ${t.id}: ${t.text}${on}${t.note ? ` (from the agent that looked into it: ${t.note})` : ''}${sites}`;
  }

  /** Hand waiting tasks about a file to the agent that is editing that file. */
  private deliverToOwner(n: number): Task[] {
    const s = this.require();
    const mine = s.tasks.filter((t) => t.status === 'waiting' && t.for === 'agent' && !t.capturing && t.file !== null && this.fileOwner(t.file) === n);
    for (const t of mine) this.assign(t, n);
    return mine;
  }

  /** Numbers of agents the Worker should start now. */
  private agentsToSpawn(): number[] {
    const s = this.require();
    if (s.paused || s.finished || s.stage === 'start' || s.stage === 'planning') return [];
    const active = s.agents.filter((a) => a.live || this.spawning(a));
    const free = s.settings.agents - active.length;
    if (free <= 0) return [];
    const stage = this.buildStage();
    const work =
      s.tasks.filter((t) => this.takeable(t, null)).length +
      (stage ? s.pieces.filter((p) => this.pieceTakeable(p, stage, null) || this.polishable(p, stage)).length : 0);
    // Agents already on their way to this work are counted first: started but not joined yet,
    // or seen a moment ago with nothing in hand. One memo calls for one agent, not three.
    const now = this.clock();
    const coming = active.filter((a) => {
      if (s.pieces.some((p) => p.agent === a.n && (p.status === 'building' || p.status === 'polishing'))) return false;
      if (s.tasks.some((t) => t.agent === a.n && t.status === 'working')) return false;
      return !a.live || (a.lastSeenAt !== null && now - Date.parse(a.lastSeenAt) < ABOUT_TO_ASK_MS);
    }).length;
    const want = Math.min(free, work - coming);
    const numbers: number[] = [];
    for (let n = 1; n <= s.settings.agents && numbers.length < want; n++) {
      if (!active.some((a) => a.n === n)) numbers.push(n);
    }
    return numbers;
  }

  private stageIsDone(stage: BuildStage): boolean {
    const s = this.require();
    const pieces = s.pieces.filter((p) => p.stage === stage);
    if (pieces.length === 0 || pieces.some((p) => p.status !== 'done')) return false;
    if (pieces.some((p) => this.polishable(p, stage))) return false;
    return !s.tasks.some((t) => t.for === 'agent' && t.status !== 'done');
  }

  /** The agent is no longer running: hand back whatever it held. */
  private letGo(a: AgentState): void {
    const s = this.require();
    a.live = false;
    a.spawnedAt = null;
    a.editing = false;
    a.continuations = 0;
    a.piece = null;
    for (const p of s.pieces) {
      if (p.agent !== a.n) continue;
      if (p.status === 'building') {
        p.status = 'waiting';
        p.agent = null;
      } else if (p.status === 'polishing') p.status = 'done';
    }
    for (const t of s.tasks) {
      if (t.status === 'working' && t.agent === a.n) {
        t.status = 'waiting';
        t.agent = null;
        t.takenAt = null;
        t.stepsDone = 0;
      }
    }
    // A question it never got the Proxy's answer to would stay open forever: settle it with
    // what the agent itself would have picked. The user can still change it.
    for (const d of s.decisions) {
      if (d.askedBy === a.n && d.status === 'open') {
        d.status = 'decided';
        d.chosen = d.recommendation;
        d.decidedBy = 'asker';
        d.decidedAt = this.iso();
      }
    }
  }

  /** Let go of agents that have been silent too long (crashed or cancelled without a stop event). */
  private reap(): void {
    const s = this.require();
    const now = this.clock();
    const gone = s.agents.filter((a) => a.live && a.lastSeenAt !== null && now - Date.parse(a.lastSeenAt) > this.staleMs);
    for (const a of gone) this.letGo(a);
    if (gone.length > 0) this.commit({ type: 'agents_reaped', agents: gone.map((a) => a.n) });
  }

  /** An edit landed: a tick inside whatever the agent is doing now. */
  private markEdit(n: number): void {
    const span = this.require().spans.find((x) => x.agent === n && x.to === null);
    if (span && span.edits.length < SPAN_EDIT_LIMIT) span.edits.push(this.iso());
  }

  /**
   * Bring the timeline in line with who holds what. Called on every change, so a span is
   * closed however the work ended: finished, handed back, or its agent gone.
   */
  private syncSpans(): void {
    const s = this.require();
    const now = this.iso();
    const want = (n: number): { kind: SpanKind; target: string | null } | null => {
      if (n > 0 && !s.agents.find((a) => a.n === n)?.live) return null;
      const task = s.tasks.find((t) => t.status === 'working' && t.agent === n);
      if (task) return { kind: task.kind, target: task.id };
      if (n === 0) return s.stage === 'planning' && !s.finished && !s.resting ? { kind: 'plan', target: null } : null;
      const piece = s.pieces.find((p) => p.agent === n && (p.status === 'building' || p.status === 'polishing'));
      return piece ? { kind: piece.status === 'building' ? 'write' : 'polish', target: piece.id } : null;
    };
    const open = new Map<number, Span>();
    for (const span of s.spans) if (span.to === null) open.set(span.agent, span);
    for (const n of new Set([0, ...s.agents.map((a) => a.n), ...open.keys()])) {
      const next = want(n);
      const cur = open.get(n);
      if (cur && next && cur.kind === next.kind && cur.target === next.target) continue;
      // Work that was handed out and taken back in the same instant never showed: leave no trace of it.
      if (cur && cur.from === now && cur.edits.length === 0) s.spans.splice(s.spans.indexOf(cur), 1);
      else if (cur) cur.to = now;
      if (next) s.spans.push({ agent: n, ...next, from: now, to: null, edits: [] });
    }
    if (s.spans.length > SPAN_LIMIT) s.spans.splice(0, s.spans.length - SPAN_LIMIT);
  }

  private newTask(input: Pick<Task, 'kind' | 'text' | 'anchor' | 'file' | 'piece' | 'decision' | 'for'>): Task {
    const s = this.require();
    const task: Task = {
      id: `task_${String(s.tasks.length + 1).padStart(3, '0')}`,
      status: 'waiting',
      agent: null,
      stepsDone: 0,
      summary: null,
      createdAt: this.iso(),
      takenAt: null,
      doneAt: null,
      ...input,
    };
    s.tasks.push(task);
    return task;
  }

  private say(who: FeedItem['who'], kind: FeedKind, data: Record<string, unknown>, agent?: number): void {
    const s = this.require();
    s.feedSeq += 1;
    s.feed.push({ id: s.feedSeq, at: this.iso(), who, ...(agent ? { agent } : {}), kind, data });
    if (s.feed.length > FEED_LIMIT) s.feed.splice(0, s.feed.length - FEED_LIMIT);
  }

  private findDecision(id: string): Decision {
    const d = this.require().decisions.find((x) => x.id === id);
    if (!d) throw new ProjectError(`Unknown decision id: ${id}`);
    return d;
  }

  private require(): ProjectState {
    if (!this.state) throw new ProjectError('No project here yet. Run /matryoshka:start first.');
    return this.state;
  }

  /** Persist, append to the logs, and notify listeners. */
  private commit(event: Record<string, unknown> | null, decision = false): void {
    const s = this.require();
    this.syncSpans();
    s.updatedAt = this.iso();
    fs.mkdirSync(this.metaDir, { recursive: true });
    const file = path.join(this.metaDir, 'state.json');
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
    fs.renameSync(tmp, file);
    if (event) {
      const line = `${JSON.stringify({ at: s.updatedAt, ...event })}\n`;
      fs.appendFileSync(path.join(this.metaDir, 'activity.jsonl'), line);
      if (decision) fs.appendFileSync(path.join(this.metaDir, 'decisions.jsonl'), line);
    }
    this.emit('change');
  }
}

/** Whether a request's address is one of the plan's paths, where `:name` stands for any one part. */
function samePath(planned: string, address: string): boolean {
  const a = planned.split('/');
  const b = address.split('/');
  return a.length === b.length && a.every((part, i) => (part.startsWith(':') ? b[i] !== '' : part === b[i]));
}

/** What a piece is told when the Worker changed a shared file it uses. Shown to the user too, in their language (server/ui/said.js). */
function syncText(files: string[], names: string[]): string {
  return `Match what the Worker changed in ${files.join(', ')}: ${names.join(', ')}`;
}

function validateDecisionInput(input: DecisionInput): void {
  if (!input.question.trim()) throw new ProjectError('A decision needs a question.');
  if (input.options.length < 2 || input.options.length > 4) {
    throw new ProjectError(`"${input.question}": give 2 to 4 options.`);
  }
  const keys = input.options.map((o) => o.key);
  if (new Set(keys).size !== keys.length) throw new ProjectError(`"${input.question}": option keys must be unique.`);
  if (input.options.some((o) => !o.key.trim() || !o.label.trim())) {
    throw new ProjectError(`"${input.question}": every option needs a key and a label.`);
  }
  if (!keys.includes(input.recommendation)) {
    throw new ProjectError(`"${input.question}": recommendation must be one of the option keys.`);
  }
}
