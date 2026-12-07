import { describe, expect, it } from 'vitest';
import { classifyClaudeFailure } from './errors.js';

describe('classifyClaudeFailure', () => {
  it('maps auth and limit errors to actionable messages', () => {
    expect(classifyClaudeFailure('authentication_failed').code).toBe('claude_not_logged_in');
    expect(classifyClaudeFailure(undefined, 'Not logged in · Please run /login').code).toBe(
      'claude_not_logged_in',
    );
    expect(classifyClaudeFailure('rate_limit').code).toBe('claude_usage_limit');
    expect(classifyClaudeFailure(undefined, "You've hit your usage limit · resets at 5pm").code).toBe(
      'claude_usage_limit',
    );
    expect(classifyClaudeFailure(undefined, 'boom').code).toBe('claude_error');
  });
});
