import type { ErrorCode } from '@ip/shared';

export interface ClaudeFailure {
  code: Extract<ErrorCode, 'claude_not_logged_in' | 'claude_usage_limit' | 'claude_error'>;
  message: string;
}

const AUTH = new Set([
  'authentication_failed',
  'oauth_org_not_allowed',
  'account_on_hold',
  'verification_required',
]);
const LIMIT = new Set(['rate_limit', 'billing_error']);

/** Maps an SDK assistant `error` code and/or error text to a message the candidate can act on. */
export function classifyClaudeFailure(errorCode: string | undefined, text = ''): ClaudeFailure {
  if (
    (errorCode && AUTH.has(errorCode)) ||
    /not logged in|\/login|log ?in|authenticat|credential/i.test(text)
  ) {
    return {
      code: 'claude_not_logged_in',
      message: 'Claude Code is not logged in. Run `claude` in a terminal, log in, then try again.',
    };
  }
  if ((errorCode && LIMIT.has(errorCode)) || /usage limit|rate limit|limit reached|resets? at/i.test(text)) {
    return {
      code: 'claude_usage_limit',
      message: "You've hit your Claude usage limit. The interview is saved; continue when your limit resets.",
    };
  }
  if (errorCode === 'overloaded' || /overloaded/i.test(text)) {
    return { code: 'claude_error', message: 'Claude is overloaded right now. Try again in a moment.' };
  }
  return {
    code: 'claude_error',
    message: `Claude ran into a problem${text ? `: ${text.slice(0, 200)}` : '.'}`,
  };
}
