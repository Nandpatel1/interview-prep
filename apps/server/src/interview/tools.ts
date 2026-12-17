import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import {
  SIMPLE_BOARD_KINDS,
  type BoardItem,
  type EndReason,
  type InterviewType,
  type QuizContent,
  type SessionPhase,
} from '@ip/shared';
import type { FrameInput } from '../lesson/board.js';

export const TOOL_SERVER = 'interview';

export interface InterviewToolHandlers {
  endInterview: (reason: EndReason) => void;
  /** Each returns the text the interviewer gets back. */
  showOnBoard: (item: Omit<BoardItem, 'id' | 'createdAt'>) => string;
  readWorkspace: (paths?: string[]) => string;
  seedWorkspace: (files: { path: string; content: string }[]) => string;
  /** The mentor closed the post-interview discussion (F4.5). */
  endDiscussion: () => void;
  /** Search past interviews (F6.5). */
  recallMemory: (query: string) => string;
  /** Lessons (F8.3). */
  walkthrough: (input: { title: string; frames: FrameInput[] }) => string;
  quiz: (input: Omit<QuizContent, 'picked'>) => string;
  lessonPlan: (input: { steps?: string[]; current: number }) => string;
  buildDemo: (input: { title: string; spec: string }) => string;
  endLesson: () => void;
}

export type ToolPhase = SessionPhase;
type ToolName =
  | 'show_on_board'
  | 'walkthrough'
  | 'quiz'
  | 'lesson_plan'
  | 'build_demo'
  | 'read_workspace'
  | 'seed_workspace'
  | 'recall_memory'
  | 'end_interview'
  | 'end_discussion'
  | 'end_lesson';

export interface ToolOptions {
  /** The candidate has past interviews in memory: offer recall_memory (F6.5). */
  memory?: boolean;
}

/**
 * Tools per interview type and phase. Behavioral rounds are talk-only: no workspace tools, so
 * their schemas cost nothing. The debrief reads the (read-only) workspace but never seeds it.
 * recall_memory exists only when there is a past to recall, so a first interview doesn't pay for it.
 */
export function toolsFor(
  type: InterviewType,
  phase: ToolPhase = 'interview',
  opts: ToolOptions = {},
): ToolName[] {
  const workspace = type !== 'behavioral';
  // Lessons (F8.3): the teaching tools, plus the workspace for practice. No recall_memory: the
  // memory note is already in the prompt, and its schema would cost every turn.
  if (phase === 'lesson')
    return [
      'show_on_board',
      'walkthrough',
      'quiz',
      'lesson_plan',
      'build_demo',
      'read_workspace',
      'seed_workspace',
      'end_lesson',
    ];
  if (phase === 'debrief')
    return ['show_on_board', ...(workspace ? (['read_workspace'] as const) : []), 'end_discussion'];
  return [
    'show_on_board',
    ...(workspace ? (['read_workspace', 'seed_workspace'] as const) : []),
    ...(opts.memory ? (['recall_memory'] as const) : []),
    'end_interview',
  ];
}

/** One line per tool for the persona's Tools section (static per interview type: cache-stable). */
const GUIDE: Partial<Record<ToolName, string>> = {
  show_on_board:
    'show_on_board: for anything to be seen (code, diagram, table). Never read it out; say one short line.',
  read_workspace:
    'read_workspace: their files and whiteboard (only what changed since your last look). Call it first on "(candidate shared their workspace)", or when they ask you to look; then discuss specifics. Not every turn.',
  seed_workspace:
    'seed_workspace: starter files (e.g. PROBLEM.md, a skeleton); never overwrites. Mention it in one line.',
  recall_memory:
    'recall_memory: only when the past clearly matters right now (e.g. "like I said last time…", or a topic they struggled with before); a few times per interview at most.',
  end_interview:
    'end_interview: call it right after your closing line, in the same reply. Say nothing after it.',
  end_discussion:
    'end_discussion: call it right after your closing line, in the same reply. Say nothing after it.',
};
const DEBRIEF_GUIDE: Partial<Record<ToolName, string>> = {
  read_workspace:
    'read_workspace: their final files and whiteboard. Use it when you discuss their code or diagram, not every turn.',
};
/** The teacher persona already says when to use the visual tools; only these need a line. */
const LESSON_GUIDE: Partial<Record<ToolName, string>> = {
  read_workspace:
    'read_workspace: their files and whiteboard (only what changed since your last look). Call it on "(learner shared their workspace)" or when they ask you to look.',
  seed_workspace:
    'seed_workspace: exercise files (e.g. EXERCISE.md and a skeleton); never overwrites. Mention it in one line.',
  end_lesson: 'end_lesson: right after your closing recap, in the same reply. Say nothing after it.',
};

export const toolGuide = (type: InterviewType, phase: ToolPhase = 'interview', opts: ToolOptions = {}) =>
  toolsFor(type, phase, opts)
    .map((t) =>
      phase === 'lesson' ? LESSON_GUIDE[t] : ((phase === 'debrief' ? DEBRIEF_GUIDE[t] : undefined) ?? GUIDE[t]),
    )
    .filter((l): l is string => Boolean(l));

const END_REASON = {
  complete: 'interviewer',
  candidate_requested: 'candidate_voice',
  time_up: 'interviewer',
} as const satisfies Record<string, EndReason>;

const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] });
const MAX_CONTENT = 20_000;
const FRAME_KINDS = ['code', 'mermaid', 'text', 'table'] as const;

/**
 * The interviewer's in-process tools (architecture §6), scoped to the interview type. Tool
 * results are short so they add little to the context.
 */
export function interviewTools(
  type: InterviewType,
  h: InterviewToolHandlers,
  phase: ToolPhase = 'interview',
  opts: ToolOptions = {},
) {
  const all = {
    show_on_board: tool(
      'show_on_board',
      "Show code, a mermaid diagram, a markdown table or short markdown on the candidate's board.",
      {
        kind: z.enum(SIMPLE_BOARD_KINDS),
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
    recall_memory: tool(
      'recall_memory',
      'Search earlier interviews with this candidate. Returns up to 3 short dated snippets.',
      { query: z.string().min(2).max(200).describe('Topic or phrase, e.g. "redis consistency"') },
      async ({ query }) => text(h.recallMemory(query)),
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
    walkthrough: tool(
      'walkthrough',
      'Show a step-by-step visual on the board: frames the learner steps through as you narrate with [step N] cues.',
      {
        title: z.string().max(120),
        frames: z
          .array(
            z.object({
              caption: z.string().max(200),
              kind: z.enum(FRAME_KINDS).optional().describe("omit to keep the previous frame's"),
              content: z.string().max(MAX_CONTENT).optional().describe("omit to reuse the previous frame's"),
              language: z.string().max(30).optional(),
              highlight: z
                .array(z.union([z.string().max(60), z.number().int()]))
                .max(30)
                .optional()
                .describe('code line numbers, or flowchart node ids'),
            }),
          )
          .min(1)
          .max(12),
      },
      async (input) => text(h.walkthrough(input)),
    ),
    quiz: tool(
      'quiz',
      'Ask a multiple-choice question that the learner answers by clicking.',
      {
        question: z.string().min(3).max(400),
        options: z.array(z.string().min(1).max(200)).min(2).max(5),
        answer: z.number().int().describe('index of the right option, 0-based'),
        explain: z.string().max(500).describe('shown once they answer'),
      },
      async (input) => text(h.quiz(input)),
    ),
    lesson_plan: tool(
      'lesson_plan',
      "Set or update the lesson's roadmap, shown to the learner.",
      {
        steps: z.array(z.string().min(1).max(80)).min(1).max(8).optional().describe('omit to keep the steps'),
        current: z.number().int().describe('step in progress, 0-based'),
      },
      async (input) => text(h.lessonPlan(input)),
    ),
    build_demo: tool(
      'build_demo',
      'Build an interactive widget for the board in the background (~30 s). Returns at once.',
      {
        title: z.string().min(1).max(80),
        spec: z
          .string()
          .min(10)
          .max(1500)
          .describe('What it shows and how the learner interacts: controls, states, labels, example values'),
      },
      async (input) => text(h.buildDemo(input)),
    ),
    end_lesson: tool('end_lesson', 'End the lesson, right after your closing recap.', {}, async () => {
      h.endLesson();
      return text('Lesson ended. Write nothing more.');
    }),
    end_discussion: tool(
      'end_discussion',
      'End the post-interview discussion, right after your closing line.',
      {},
      async () => {
        h.endDiscussion();
        return text('Discussion ended. Write nothing more.');
      },
    ),
  };
  const tools = toolsFor(type, phase, opts).map((n) => all[n]);
  return {
    server: createSdkMcpServer({ name: TOOL_SERVER, version: '1.0.0', tools, alwaysLoad: true }),
    allowedTools: tools.map((t) => `mcp__${TOOL_SERVER}__${t.name}`),
    /** The definitions themselves (tests measure what their schemas cost per turn). */
    tools,
  };
}
