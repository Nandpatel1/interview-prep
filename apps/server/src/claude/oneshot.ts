import { query } from '@anthropic-ai/claude-agent-sdk';
import { isolatedClaudeOptions } from './options.js';
import { classifyClaudeFailure } from './errors.js';
import type { TurnUsage } from './conversation.js';

/** Background jobs (resume condensing, compaction, memory) use Haiku (architecture §4.8). */
export const HAIKU_MODEL = 'claude-haiku-5-5';

export interface OneShotRequest {
  system: string;
  prompt: string;
  model?: string;
  effort?: 'low' | 'medium' | 'high';
  timeoutMs?: number;
}

export interface OneShotResult {
  text: string;
  usage: TurnUsage;
}

/** A single prompt → text call: no tools, no saved session, same isolation as the interviewer. */
export type OneShot = (req: OneShotRequest) => Promise<OneShotResult>;

export const runOneShot: OneShot = async ({
  system,
  prompt,
  model = HAIKU_MODEL,
  effort,
  timeoutMs = 60_000,
}) => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  let lastError: string | undefined;
  try {
    const q = query({
      prompt,
      options: {
        ...isolatedClaudeOptions(),
        model,
        ...(effort ? { effort } : {}),
        systemPrompt: system,
        maxTurns: 1,
        persistSession: false,
        abortController: abort,
      },
    });
    for await (const msg of q) {
      if (msg.type === 'assistant' && msg.error) lastError = msg.error;
      if (msg.type !== 'result') continue;
      if (msg.subtype !== 'success' || msg.is_error || lastError) {
        const text = msg.subtype === 'success' ? msg.result : msg.errors.join('; ');
        throw new Error(classifyClaudeFailure(lastError, text).message);
      }
      const u = msg.usage;
      return {
        text: msg.result.trim(),
        usage: {
          model,
          input: u.input_tokens,
          cacheRead: u.cache_read_input_tokens,
          cacheWrite: u.cache_creation_input_tokens,
          output: u.output_tokens,
        },
      };
    }
    throw new Error('Claude returned no result');
  } catch (err) {
    if (abort.signal.aborted) throw new Error('Claude took too long to answer', { cause: err });
    throw err;
  } finally {
    clearTimeout(timer);
  }
};
