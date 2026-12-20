import type { ProblemSource, ProjectState, Task } from './types.js';

/**
 * The record of a project: who built what, how long it took, what was decided, what the user
 * asked for along the way and what came of it.
 *
 * What things are called (pieces, memos, decisions) comes from the saved state. Who did what
 * and when is put together again from the activity log, line by line, so the record of a
 * project can be made long after the session that built it has ended.
 */

/** One line of activity.jsonl. */
export interface ActivityLine {
  at: string;
  type: string;
  agent?: number;
  id?: string;
  file?: string;
  stage?: string;
  [key: string]: unknown;
}

/** A gap in the log longer than this is time nobody worked: the session was closed, or everyone was waiting. */
export const IDLE_GAP_MS = 2 * 60_000;

export interface RecordPiece {
  id: string;
  name: string;
  file: string;
  stage: string;
  /** The agent that built it, and the agents that polished it afterwards. */
  builtBy: number | null;
  polishedBy: number[];
  /** Time agents held it, building and polishing. */
  ms: number;
  edits: number;
  summary: string | null;
  done: boolean;
}

export interface RecordTask {
  id: string;
  kind: Task['kind'];
  /** Memos are numbered in the order they were left. */
  n: number | null;
  text: string;
  where: string | null;
  file: string | null;
  source: ProblemSource | null;
  agent: number | null;
  status: Task['status'];
  /** From the moment it was left to the moment it was done. */
  tookMs: number | null;
  edits: number;
  summary: string | null;
}

export interface RecordDecision {
  id: string;
  question: string;
  askedBy: number;
  chosen: string | null;
  decidedBy: string | null;
  confidence: number | null;
  unsure: boolean;
  /** What the proxy had picked, when the user picked something else. */
  changedFrom: string | null;
}

export interface ProjectRecord {
  request: string;
  startedAt: string;
  /** When everything was built, and when the user pressed finish. */
  builtAt: string | null;
  finishedAt: string | null;
  lastAt: string;
  /** From the first line of the log to the last, without the gaps nobody worked in. */
  workMs: number;
  idleMs: number;
  stages: { stage: string; at: string }[];
  totals: { agents: number; pieces: number; edits: number; memos: number; decisions: number; changed: number; checks: number };
  screens: { name: string; pieces: RecordPiece[] }[];
  agents: { n: number; built: number; polished: number; tasks: number; edits: number; ms: number }[];
  worker: { edits: number; tasks: number };
  memos: RecordTask[];
  checks: RecordTask[];
  redos: RecordTask[];
  decisions: RecordDecision[];
}

function lastOf<T>(list: T[], test: (item: T) => boolean): T | undefined {
  for (let i = list.length - 1; i >= 0; i--) if (test(list[i]!)) return list[i];
  return undefined;
}

interface Held {
  agent: number;
  from: number;
  to: number | null;
}

export function buildRecord(state: ProjectState, activity: ActivityLine[]): ProjectRecord {
  const lines = activity.filter((l) => l && typeof l.at === 'string' && typeof l.type === 'string' && Number.isFinite(Date.parse(l.at)));
  const at = (l: ActivityLine): number => Date.parse(l.at);
  const first = lines[0] ? at(lines[0]) : Date.parse(state.createdAt);
  const last = lines.length ? at(lines[lines.length - 1]!) : Date.parse(state.updatedAt);

  // Time worked: the log from end to end, without the stretches in which nothing was written to it.
  let idleMs = 0;
  for (let i = 1; i < lines.length; i++) {
    const gap = at(lines[i]!) - at(lines[i - 1]!);
    if (gap > IDLE_GAP_MS) idleMs += gap;
  }

  // Who held which piece or task, and when.
  const held = new Map<string, Held[]>();
  const open = (id: string, agent: number, from: number): void => {
    const list = held.get(id) ?? [];
    const lastOne = list[list.length - 1];
    // Taken again without being finished (the agent was replaced): the earlier stretch ends there.
    if (lastOne && lastOne.to === null) lastOne.to = from;
    list.push({ agent, from, to: null });
    held.set(id, list);
  };
  const close = (id: string, agent: number, to: number): void => {
    const list = held.get(id) ?? [];
    const stretch = lastOf(list, (h) => h.to === null && h.agent === agent) ?? lastOf(list, (h) => h.to === null);
    if (stretch) stretch.to = to;
    else {
      // Done with no "taken" before it (the Worker's tasks): a stretch of no length, so that who did it is known.
      list.push({ agent, from: to, to });
      held.set(id, list);
    }
  };
  const stages: { stage: string; at: string }[] = [];
  let finishedAt: string | null = null;
  const edits: { agent: number; file: string; at: number }[] = [];
  for (const l of lines) {
    const agent = Number.isInteger(l.agent) ? (l.agent as number) : 0;
    if ((l.type === 'piece_taken' || l.type === 'task_taken') && typeof l.id === 'string') open(l.id, agent, at(l));
    else if ((l.type === 'piece_done' || l.type === 'task_done') && typeof l.id === 'string') close(l.id, agent, at(l));
    else if (l.type === 'edit_done' && typeof l.file === 'string') edits.push({ agent, file: l.file, at: at(l) });
    else if (l.type === 'stage' && typeof l.stage === 'string') stages.push({ stage: l.stage, at: l.at });
    else if (l.type === 'finished') finishedAt = l.at;
    // Opened again after finish: it is not finished any more.
    else if (l.type === 'project_started' && finishedAt) finishedAt = null;
  }
  const spent = (id: string): number => (held.get(id) ?? []).reduce((sum, h) => sum + Math.max(0, (h.to ?? last) - h.from), 0);

  // An edit belongs to whatever its agent held at that moment on that file.
  const editsOf = new Map<string, number>();
  const agentEdits = new Map<number, number>();
  const fileOf = new Map<string, string | null>();
  for (const p of state.pieces) fileOf.set(p.id, p.file);
  for (const t of state.tasks) fileOf.set(t.id, t.file);
  for (const e of edits) {
    agentEdits.set(e.agent, (agentEdits.get(e.agent) ?? 0) + 1);
    // Of all it held then, the one for this file; of several, the one taken last. A task with no
    // file of its own may edit anywhere, a piece only its own file.
    let owner: string | null = null;
    let ownerFrom = -1;
    let ownerExact = false;
    for (const [id, list] of held) {
      const stretch = lastOf(list, (h) => h.agent === e.agent && h.from <= e.at && e.at <= (h.to ?? last));
      if (!stretch) continue;
      const file = fileOf.get(id);
      const exact = file === e.file;
      if (!exact && file !== null) continue;
      if ((exact && !ownerExact) || (exact === ownerExact && stretch.from >= ownerFrom)) {
        owner = id;
        ownerFrom = stretch.from;
        ownerExact = exact;
      }
    }
    if (owner) editsOf.set(owner, (editsOf.get(owner) ?? 0) + 1);
  }

  const pieces: (RecordPiece & { screen: string })[] = state.pieces.map((p) => {
    const stretches = held.get(p.id) ?? [];
    const finished = stretches.filter((h) => h.to !== null);
    return {
      id: p.id,
      screen: p.screen,
      name: p.name,
      file: p.file,
      stage: p.stage,
      builtBy: finished[0]?.agent ?? (p.status === 'waiting' ? null : p.agent),
      polishedBy: [...new Set(finished.slice(1).map((h) => h.agent))],
      ms: spent(p.id),
      edits: editsOf.get(p.id) ?? 0,
      summary: p.summary,
      done: p.status === 'done' || p.status === 'polishing',
    };
  });
  const screens: ProjectRecord['screens'] = [];
  for (const { screen, ...piece } of pieces) {
    let group = screens.find((s) => s.name === screen);
    if (!group) screens.push((group = { name: screen, pieces: [] }));
    group.pieces.push(piece);
  }

  let memoNo = 0;
  // A part of a memo the Worker handed on to a screen is no memo of the user's of its own:
  // it counts as work of the agent that did it, not as one more memo.
  const parts = new Set(state.tasks.filter((t) => t.from).map((t) => t.id));
  const own = (t: { id: string; kind: string }): boolean => t.kind === 'memo' && !parts.has(t.id);
  const tasks: RecordTask[] = state.tasks.map((t) => ({
    id: t.id,
    kind: t.kind,
    n: own(t) ? (memoNo += 1) : null,
    text: t.text,
    where: t.anchor?.label ?? null,
    file: t.file,
    source: t.check?.source ?? null,
    agent: t.agent,
    status: t.status,
    tookMs: t.doneAt ? Math.max(0, Date.parse(t.doneAt) - Date.parse(t.createdAt)) : null,
    edits: editsOf.get(t.id) ?? 0,
    summary: t.summary,
  }));
  // A memo whose screens' parts the Worker handed on took until the last of them, and says what each did.
  for (const t of tasks) {
    const of = state.tasks.filter((x) => x.from === t.id);
    if (of.length === 0) continue;
    const origin = state.tasks.find((x) => x.id === t.id)!;
    if (of.some((x) => x.status !== 'done')) t.status = 'working';
    const last = Math.max(...of.map((x) => (x.doneAt ? Date.parse(x.doneAt) : 0)), origin.doneAt ? Date.parse(origin.doneAt) : 0);
    t.tookMs = t.status === 'done' && last ? Math.max(0, last - Date.parse(origin.createdAt)) : null;
    t.summary = [origin.summary, ...of.map((x) => x.summary)].filter(Boolean).join(' ') || null;
    t.edits += of.reduce((sum, x) => sum + (editsOf.get(x.id) ?? 0), 0);
  }

  const agentNumbers = new Set<number>();
  for (const list of held.values()) for (const h of list) if (h.agent > 0) agentNumbers.add(h.agent);
  const agents = [...agentNumbers]
    .sort((a, b) => a - b)
    .map((n) => {
      let ms = 0;
      for (const list of held.values()) for (const h of list) if (h.agent === n) ms += Math.max(0, (h.to ?? last) - h.from);
      return {
        n,
        built: pieces.filter((p) => p.builtBy === n).length,
        polished: pieces.filter((p) => p.polishedBy.includes(n)).length,
        tasks: tasks.filter((t) => t.agent === n && t.status === 'done').length,
        edits: agentEdits.get(n) ?? 0,
        ms,
      };
    });

  const decisions: RecordDecision[] = state.decisions.map((d) => {
    const label = (key: string | null): string | null => (key === null ? null : (d.options.find((o) => o.key === key)?.label ?? key));
    const override = lastOf(state.overrides, (o) => o.decisionId === d.id);
    return {
      id: d.id,
      question: d.question,
      askedBy: d.askedBy,
      chosen: label(d.chosen),
      decidedBy: d.decidedBy,
      confidence: d.proxy?.confidence ?? null,
      unsure: d.flags.includes('unsure'),
      changedFrom: override && override.proxyChoiceLabel !== override.userChoiceLabel ? override.proxyChoiceLabel : null,
    };
  });

  return {
    request: state.request,
    startedAt: new Date(first).toISOString(),
    builtAt: lastOf(stages, (s) => s.stage === 'done')?.at ?? null,
    finishedAt,
    lastAt: new Date(last).toISOString(),
    workMs: Math.max(0, last - first - idleMs),
    idleMs,
    stages,
    totals: {
      agents: agents.length,
      pieces: pieces.filter((p) => p.done).length,
      edits: edits.length,
      memos: tasks.filter(own).length,
      decisions: decisions.length,
      changed: decisions.filter((d) => d.changedFrom !== null).length,
      checks: tasks.filter((t) => t.kind === 'check').length,
    },
    screens,
    agents,
    worker: { edits: agentEdits.get(0) ?? 0, tasks: tasks.filter((t) => t.agent === 0 && t.status === 'done').length },
    memos: tasks.filter(own),
    checks: tasks.filter((t) => t.kind === 'check'),
    redos: tasks.filter((t) => t.kind === 'redo' || t.kind === 'sync'),
    decisions,
  };
}
