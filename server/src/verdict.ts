import type { Decision, Flag, Impact, Profile, ProxyAnswer, UnsureReason } from './types.js';

/** Base confidence the Proxy needs before its choice counts as sure, by impact. */
export const BASE_THRESHOLD: Record<Impact, number> = { low: 0.6, medium: 0.7, high: 0.85 };

/** Decisions per call the Proxy is asked about. Beyond this the asker decides. */
export const CALL_CAP = 4;

const PACE_ADJUSTMENT: Record<Profile['pace'], number> = { fast: -0.05, balanced: 0, quality: 0.05, auto: 0 };

/** Polish passes per piece, by the answer to "what matters more". */
export const POLISH_PASSES: Record<Profile['pace'], number> = { fast: 0, balanced: 1, quality: 2, auto: 1 };

export function thresholdFor(impact: Impact, profile: Profile | null): number {
  const adjusted = BASE_THRESHOLD[impact] + (profile ? PACE_ADJUSTMENT[profile.pace] : 0);
  return Math.round(Math.min(0.99, Math.max(0, adjusted)) * 100) / 100;
}

export interface Verdict {
  status: 'decided' | 'needs_user';
  chosen: string | null;
  decidedBy: 'proxy' | null;
  flags: Flag[];
  unsure: UnsureReason | null;
  threshold: number;
}

/**
 * Decide what happens to the Proxy's answer.
 *
 * A small model's self-reported confidence is poorly calibrated, so it is never the only
 * signal: agreement with the asker's (hidden) recommendation and the decision's impact
 * are used alongside it.
 *
 * An unsure answer does not stop the work. It is applied and shown to the user, who can
 * change it later. Only when the user asked to be stopped does it wait for them.
 */
export function judge(input: {
  decision: Pick<Decision, 'impact' | 'recommendation'>;
  answer: ProxyAnswer;
  profile: Profile | null;
  stopOnLowConfidence: boolean;
}): Verdict {
  const { decision, answer, profile, stopOnLowConfidence } = input;
  const threshold = thresholdFor(decision.impact, profile);
  const disagrees = answer.choice !== decision.recommendation;
  const flags: Flag[] = disagrees ? ['disagreement'] : [];

  let unsure: UnsureReason | null = null;
  if (answer.confidence < threshold) unsure = 'low_confidence';
  else if (disagrees && decision.impact !== 'low') unsure = 'disagreement';

  if (unsure && stopOnLowConfidence) {
    return { status: 'needs_user', chosen: null, decidedBy: null, flags, unsure, threshold };
  }
  if (unsure) flags.push('unsure');
  return { status: 'decided', chosen: answer.choice, decidedBy: 'proxy', flags, unsure, threshold };
}
