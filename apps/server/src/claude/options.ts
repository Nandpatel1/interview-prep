import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Options } from '@anthropic-ai/claude-agent-sdk';

/**
 * Working directory for every Agent SDK session. Deliberately OUTSIDE the repo: the CLI
 * resolves a cwd inside a git repo to the repo root, which would mix interview sessions
 * into the developer's own Claude Code session list and memory folder.
 */
export const CLAUDE_SESSION_CWD = path.join(os.homedir(), '.interview-prep', 'claude');

/**
 * Isolation options shared by every Claude call in the app (interviewer, evaluator,
 * background Haiku jobs). Verified in F0.4 — see plan/architecture.md §10:
 *
 * - `tools: []`, `settingSources: []`, custom `systemPrompt`: no Claude Code prompt,
 *   tools, CLAUDE.md or settings.
 * - `strictMcpConfig` + `ENABLE_CLAUDEAI_MCP_SERVERS=false`: without these, the account's
 *   claude.ai connectors (Make, Canva, Drive…) attach ~150k tokens of tool schemas from
 *   turn 2 onwards.
 * - `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`: keeps the developer's auto-memory out of context.
 * - `ANTHROPIC_API_KEY` removed: always bill the logged-in subscription, never an API key.
 * - `title`: skips the automatic session-title generation call.
 * - {@link MODEL_OVERRIDES} removed: the model and effort picked for the interview are the ones
 *   that run, even when the server is started from a shell that sets them.
 *
 * Not removable (Phase 2 finding): the CLI still attaches a short environment block (cwd, OS)
 * and the logged-in account's email as user context. The persona says not to use names the
 * candidate didn't give.
 */
/**
 * Env vars that change which model or effort the CLI runs. Measured (Dec 2026): an inherited
 * `CLAUDE_CODE_EFFORT_LEVEL=high` made a session asked for `effort: 'low'` run at high. The model
 * vars didn't override an explicit full model id, but are removed in case a CLI version does.
 */
export const MODEL_OVERRIDES = [
  'CLAUDE_CODE_EFFORT_LEVEL',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_SMALL_FAST_MODEL',
  'CLAUDE_CODE_SUBAGENT_MODEL',
] as const;

export function isolatedClaudeOptions(): Pick<
  Options,
  'tools' | 'settingSources' | 'strictMcpConfig' | 'cwd' | 'env' | 'title'
> {
  fs.mkdirSync(CLAUDE_SESSION_CWD, { recursive: true });
  const env: Record<string, string | undefined> = {
    ...process.env,
    ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
  };
  delete env.ANTHROPIC_API_KEY;
  delete env.DEEPGRAM_API_KEY;
  for (const k of MODEL_OVERRIDES) delete env[k];
  return {
    tools: [],
    settingSources: [],
    strictMcpConfig: true,
    cwd: CLAUDE_SESSION_CWD,
    env,
    // A fixed title skips the CLI's per-session Haiku title call (~1.2k tokens each, Phase 2).
    title: 'interview-prep',
  };
}
