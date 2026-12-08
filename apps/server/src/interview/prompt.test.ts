import { describe, expect, it } from 'vitest';
import { INTERVIEW_TYPES, LEVELS, type InterviewConfig } from '@ip/shared';
import { buildSystemPrompt, estimateTokens, playbookFor } from './prompt.js';
import { toolGuide } from './tools.js';

const TOOL_GUIDE = toolGuide('lld');
import { canTransition, assertTransition } from './state.js';
import { InterviewClock } from './clock.js';

const config: InterviewConfig = {
  type: 'lld',
  level: 'senior',
  durationMin: 30,
  role: 'Backend engineer at a fintech',
  focus: 'concurrency',
};

describe('buildSystemPrompt (F2.5)', () => {
  it('is byte-identical for the same inputs (prompt-cache stability)', () => {
    const a = buildSystemPrompt({ config, toolGuide: TOOL_GUIDE, resumeMd: '**Role:** x' });
    const b = buildSystemPrompt({
      config: { ...config },
      toolGuide: [...TOOL_GUIDE],
      resumeMd: '**Role:** x',
    });
    expect(a).toBe(b);
  });

  it('keeps the fixed order and has no unfilled placeholders', () => {
    const p = buildSystemPrompt({ config, toolGuide: TOOL_GUIDE, brief: 'Weak at locking.', resumeMd: 'R' });
    const order = [
      'You are Alex',
      '# Playbook: LLD',
      '# This interview',
      '# What you know',
      '# Candidate resume',
    ];
    const at = order.map((s) => p.indexOf(s));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
    expect(p).not.toMatch(/\{\{/);
    expect(p).toContain('- Candidate asked to focus on: concurrency');
    expect(p).toContain('- end_interview:');
  });

  it('includes only the chosen level', () => {
    const p = playbookFor('hld', 'staff');
    expect(p).toContain('- staff:');
    expect(p).not.toMatch(/- (junior|mid|senior):/);
  });

  it('stays within the token budget for every type and level (persona + playbook ≤ ~3k)', () => {
    for (const type of INTERVIEW_TYPES)
      for (const level of LEVELS) {
        const tokens = estimateTokens(
          buildSystemPrompt({ config: { ...config, type, level }, toolGuide: toolGuide(type) }),
        );
        expect(tokens, `${type}/${level}`).toBeLessThan(3000);
        expect(estimateTokens(playbookFor(type, level)), `${type} playbook`).toBeLessThan(800);
      }
  });
});

describe('status machine (F2.8)', () => {
  it('allows the documented path and rejects skips', () => {
    expect(canTransition('setup', 'connecting')).toBe(true);
    expect(canTransition('live', 'paused')).toBe(true);
    expect(canTransition('paused', 'live')).toBe(true);
    expect(canTransition('live', 'wrapping')).toBe(true);
    expect(canTransition('setup', 'live')).toBe(false);
    expect(canTransition('evaluating', 'live')).toBe(false);
    expect(() => assertTransition('closed', 'live')).toThrow(/Can't go/);
  });
});

describe('InterviewClock (F2.6)', () => {
  it('formats the tag and computes the hard stop', () => {
    let t = 0;
    const c = new InterviewClock(0, 30 * 60_000, () => t);
    c.start();
    t = 12 * 60_000 + 30_000;
    expect(c.tag()).toBe('[12:30 / 30:00]');
    c.stop();
    t += 60 * 60_000;
    expect(c.elapsed()).toBe(750_000);
    expect(c.untilHardStop()).toBe(35 * 60_000 - 750_000);
  });
});
