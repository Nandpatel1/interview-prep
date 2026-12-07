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
 */
export function isolatedClaudeOptions(): Pick<
  Options,
  'tools' | 'settingSources' | 'strictMcpConfig' | 'cwd' | 'env'
> {
  fs.mkdirSync(CLAUDE_SESSION_CWD, { recursive: true });
  const env: Record<string, string | undefined> = {
    ...process.env,
    ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
  };
  delete env.ANTHROPIC_API_KEY;
  delete env.DEEPGRAM_API_KEY;
  return { tools: [], settingSources: [], strictMcpConfig: true, cwd: CLAUDE_SESSION_CWD, env };
}
