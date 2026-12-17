import { describe, expect, it } from 'vitest';
import type { Impact, Profile, ProxyAnswer } from '../src/types.js';
import { judge, thresholdFor } from '../src/verdict.js';

const profile = (pace: Profile['pace']): Profile => ({ pace, mood: 'auto', scope: 'auto' });
const answer = (choice: string, confidence: number): ProxyAnswer => ({ choice, confidence, reason: 'r' });
const decision = (impact: Impact, recommendation = 'A') => ({ impact, recommendation });
const go = (impact: Impact, choice: string, confidence: number, stop = false, p: Profile | null = null) =>
  judge({ decision: decision(impact), answer: answer(choice, confidence), profile: p, stopOnLowConfidence: stop });

describe('thresholdFor', () => {
  it('rises with impact', () => {
    expect(thresholdFor('low', null)).toBe(0.6);
    expect(thresholdFor('medium', null)).toBe(0.7);
    expect(thresholdFor('high', null)).toBe(0.85);
  });

  it('shifts with the pace preference', () => {
    expect(thresholdFor('medium', profile('fast'))).toBe(0.65);
    expect(thresholdFor('medium', profile('quality'))).toBe(0.75);
    expect(thresholdFor('medium', profile('balanced'))).toBe(0.7);
    expect(thresholdFor('medium', profile('auto'))).toBe(0.7);
  });
});

describe('judge', () => {
  it('accepts a confident answer that agrees with the asker', () => {
    expect(go('medium', 'A', 0.82)).toMatchObject({ status: 'decided', chosen: 'A', decidedBy: 'proxy', flags: [], unsure: null, threshold: 0.7 });
  });

  it('accepts an answer exactly at the threshold', () => {
    expect(go('high', 'A', 0.85).unsure).toBeNull();
  });

  it('applies an unsure answer instead of stopping, and marks it for the user', () => {
    expect(go('medium', 'A', 0.62)).toMatchObject({ status: 'decided', chosen: 'A', decidedBy: 'proxy', flags: ['unsure'], unsure: 'low_confidence' });
  });

  it('treats disagreement on a medium or high impact decision as unsure', () => {
    expect(go('medium', 'B', 0.95)).toMatchObject({ status: 'decided', chosen: 'B', flags: ['disagreement', 'unsure'], unsure: 'disagreement' });
    expect(go('high', 'B', 0.95).unsure).toBe('disagreement');
  });

  it('only notes disagreement on a low impact decision', () => {
    expect(go('low', 'B', 0.9)).toMatchObject({ status: 'decided', chosen: 'B', flags: ['disagreement'], unsure: null });
  });

  it('uses the pace preference', () => {
    expect(go('medium', 'A', 0.67, false, profile('fast')).unsure).toBeNull();
    expect(go('medium', 'A', 0.72, false, profile('quality')).unsure).toBe('low_confidence');
  });

  it('waits for the user only when they asked to be stopped', () => {
    expect(go('medium', 'A', 0.62, true)).toMatchObject({ status: 'needs_user', chosen: null, decidedBy: null, flags: [], unsure: 'low_confidence' });
    expect(go('medium', 'A', 0.9, true).status).toBe('decided');
  });
});
