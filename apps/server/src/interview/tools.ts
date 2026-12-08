import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { BOARD_KINDS, type BoardItem, type EndReason, type InterviewType } from '@ip/shared';

export const TOOL_SERVER = 'interview';

export interface InterviewToolHandlers {
  endInterview: (reason: EndReason) => void;
  /** Each returns the text the interviewer gets back. */
  showOnBoard: (item: Omit<BoardItem, 'id' | 'createdAt'>) => string;
  readWorkspace: (paths?: string[]) => string;
  seedWorkspace: (files: { path: string; content: string }[]) => string;
}

type ToolName = 'show_on_board' | 'read_workspace' | 'seed_workspace' | 'end_interview';

/** Behavioral rounds are talk-only: no workspace tools, so their schemas cost nothing. */
export function toolsFor(type: InterviewType): ToolName[] {
  return type === 'behavioral'
    ? ['show_on_board', 'end_interview']
    : ['show_on_board', 'read_workspace', 'seed_workspace', 'end_interview'];
}

/** One line per tool for the persona's Tools section (static per interview type: cache-stable). */
const GUIDE: Record<ToolName, string> = {
  show_on_board:
    'show_on_board: for anything to be seen (code, diagram, table). Never read it out; say one short line.',
  read_workspace:
    'read_workspace: their files and whiteboard (only what changed since your last look). Call it first on "(candidate shared their workspace)", or when they ask you to look; then discuss specifics. Not every turn.',
  seed_workspace:
    'seed_workspace: starter files (e.g. PROBLEM.md, a skeleton); never overwrites. Mention it in one line.',
  end_interview:
    'end_interview: call it right after your closing line, in the same reply. Say nothing after it.',
};

export const toolGuide = (type: InterviewType) => toolsFor(type).map((t) => GUIDE[t]);

const END_REASON = {
  complete: 'interviewer',
  candidate_requested: 'candidate_voice',
  time_up: 'interviewer',
} as const satisfies Record<string, EndReason>;

const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] });
const MAX_CONTENT = 20_000;

/**
 * The interviewer's in-process tools (architecture §6), scoped to the interview type. Tool
 * results are short so they add little to the context.
 */
export function interviewTools(type: InterviewType, h: InterviewToolHandlers) {
  const all = {
    show_on_board: tool(
      'show_on_board',
      "Show code, a mermaid diagram, a markdown table or short markdown on the candidate's board.",
      {
        kind: z.enum(BOARD_KINDS),
        title: z.string().max(120),
        content: z.string().min(1).max(MAX_CONTENT),
        language: z.string().max(30).optional().describe('code only'),
      },
      async (item) => text(h.showOnBoard(item)),
    ),
    read_workspace: tool(
      'read_workspace',
      "The candidate's file tree, new files in full, diffs of changed ones, and the whiteboard as a text graph.",
      {
        paths: z
          .array(z.string().max(200))
          .max(20)
          .optional()
          .describe('Only these (or "whiteboard"); omit for all'),
      },
      async ({ paths }) => text(h.readWorkspace(paths)),
    ),
    seed_workspace: tool(
      'seed_workspace',
      "Create starter files in the candidate's workspace.",
      {
        files: z
          .array(
            z.object({
              path: z.string().max(200),
              content: z.string().max(MAX_CONTENT),
            }),
          )
          .min(1)
          .max(10),
      },
      async ({ files }) => text(h.seedWorkspace(files)),
    ),
    end_interview: tool(
      'end_interview',
      'End the interview, right after your closing line.',
      {
        reason: z
          .enum(['complete', 'candidate_requested', 'time_up'])
          .describe(
            'complete = you finished; candidate_requested = the candidate asked to stop; time_up = out of time',
          ),
      },
      async ({ reason }) => {
        h.endInterview(END_REASON[reason]);
        return text('Interview ended. Write nothing more.');
      },
    ),
  };
  const tools = toolsFor(type).map((n) => all[n]);
  return {
    server: createSdkMcpServer({ name: TOOL_SERVER, version: '1.0.0', tools, alwaysLoad: true }),
    allowedTools: tools.map((t) => `mcp__${TOOL_SERVER}__${t.name}`),
  };
}
