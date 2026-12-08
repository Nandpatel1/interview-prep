import { query } from '@anthropic-ai/claude-agent-sdk';
import type { SystemStatus } from '@ip/shared';
import { isolatedClaudeOptions } from '../claude/options.js';

export interface SystemChecks {
  deepgram(): Promise<SystemStatus['deepgram']>;
  claude(): Promise<SystemStatus['claude']>;
}

const DG = 'https://api.deepgram.com/v1';
const TIMEOUT_MS = 8000;

/**
 * Is the Deepgram key valid? `GET /v1/projects` answers 401 for a bad key (checked in F7.2). The real balance needs a key with billing scope; without it the UI shows the estimate.
 */
export async function checkDeepgram(apiKey: string): Promise<SystemStatus['deepgram']> {
  if (!apiKey) return { state: 'missing', balanceUsd: null };
  const headers = { Authorization: `Token ${apiKey}` };
  const get = (path: string) => fetch(`${DG}${path}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  try {
    const res = await get('/projects');
    if (res.status === 401) return { state: 'invalid', balanceUsd: null };
    // A working key without permission to list projects: voice works, the balance is unknown.
    if (res.status === 403) return { state: 'valid', balanceUsd: null };
    if (!res.ok) return { state: 'unreachable', balanceUsd: null };
    const { projects = [] } = (await res.json()) as { projects?: { project_id: string }[] };
    let balanceUsd: number | null = null;
    for (const p of projects) {
      const b = await get(`/projects/${encodeURIComponent(p.project_id)}/balances`).catch(() => null);
      if (!b?.ok) continue;
      const { balances = [] } = (await b.json()) as { balances?: { amount: number; units: string }[] };
      for (const x of balances)
        if (x.units?.toLowerCase() === 'usd') balanceUsd = (balanceUsd ?? 0) + x.amount;
    }
    return { state: 'valid', balanceUsd };
  } catch {
    return { state: 'unreachable', balanceUsd: null };
  }
}

/**
 * Is Claude Code logged in? Starts the CLI and asks for the account (a control request: no model
 * call, no tokens), then closes it. Only the plan name is kept; the email never leaves here.
 */
export async function checkClaude(): Promise<SystemStatus['claude']> {
  // A prompt stream that never sends anything: only control requests go over the session.
  const never: AsyncIterable<never> = {
    [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<never>>(() => {}) }),
  };
  const q = query({ prompt: never, options: { ...isolatedClaudeOptions(), persistSession: false } });
  try {
    const info = await Promise.race([
      q.accountInfo(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Claude Code did not answer in time')), 20_000),
      ),
    ]);
    const loggedIn = Boolean(info.subscriptionType || info.email || info.tokenSource || info.apiKeySource);
    return loggedIn
      ? { state: 'ok', subscription: info.subscriptionType ?? null }
      : {
          state: 'not_logged_in',
          subscription: null,
          message: 'Run `claude` in a terminal and log in, then check again.',
        };
  } catch (err) {
    const text = (err as Error).message;
    return /log ?in|authenticat|credential/i.test(text)
      ? { state: 'not_logged_in', subscription: null, message: 'Run `claude` in a terminal and log in.' }
      : {
          state: 'unavailable',
          subscription: null,
          message: `Couldn't start Claude Code: ${text.slice(0, 200)}`,
        };
  } finally {
    q.close();
  }
}

export const liveChecks = (deepgramApiKey: string): SystemChecks => ({
  deepgram: () => checkDeepgram(deepgramApiKey),
  claude: checkClaude,
});

/** Fake mode (end-to-end tests): everything is fine. */
export const okChecks: SystemChecks = {
  deepgram: async () => ({ state: 'valid', balanceUsd: null }),
  claude: async () => ({ state: 'ok', subscription: 'Test' }),
};
