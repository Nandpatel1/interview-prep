import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type { EndReason } from '@ip/shared';

export const TOOL_SERVER = 'interview';

export interface InterviewToolHandlers {
  endInterview: (reason: EndReason) => void;
}

/** One line per tool for the persona's Tools section (static, so the prompt stays cache-stable). */
export const TOOL_GUIDE = [
  'end_interview: call it right after your closing line, in the same reply. Say nothing after it.',
];

const END_REASON = {
  complete: 'interviewer',
  candidate_requested: 'candidate_voice',
  time_up: 'interviewer',
} as const satisfies Record<string, EndReason>;

/**
 * The interviewer's in-process tools (architecture §6). Phase 2 has `end_interview`; the board,
 * workspace and memory tools join in Phases 3 and 6. Each tool comes with one line for the
 * persona's Tools section, so the prompt only mentions tools that exist.
 */
export function interviewTools(h: InterviewToolHandlers) {
  const endInterview = tool(
    'end_interview',
    'End the interview. Call it right after your closing line, in the same reply, and say nothing after it.',
    {
      reason: z
        .enum(['complete', 'candidate_requested', 'time_up'])
        .describe(
          'complete = you finished; candidate_requested = the candidate asked to stop; time_up = out of time',
        ),
    },
    async ({ reason }) => {
      h.endInterview(END_REASON[reason]);
      return { content: [{ type: 'text', text: 'Interview ended. Write nothing more.' }] };
    },
  );
  const tools = [endInterview];
  return {
    server: createSdkMcpServer({ name: TOOL_SERVER, version: '1.0.0', tools, alwaysLoad: true }),
    allowedTools: tools.map((t) => `mcp__${TOOL_SERVER}__${t.name}`),
  };
}
