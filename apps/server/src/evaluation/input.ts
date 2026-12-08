import type { BoardItem, InterviewConfig } from '@ip/shared';
import { estimateTokens, levelBar, playbookSection, rubricFor, TYPE_LABELS } from '../interview/prompt.js';
import { renderTurns, type LogTurn } from '../interview/compactor.js';

/** Verbatim transcript that fits this budget goes in whole; beyond it, notes + the latest turns. */
export const TRANSCRIPT_BUDGET_TOKENS = 24_000;
const BOARD_BUDGET_CHARS = 12_000;
const BOARD_ITEM_MAX_CHARS = 2_000;

export interface EvaluationInput {
  config: InterviewConfig;
  /** Interview-phase turns, including system notes, oldest first. */
  turns: LogTurn[];
  /** Compaction notes, if the interview was long enough to be compacted. */
  notes: string | null;
  /** `read_workspace`-style text of the final workspace ('' when there is none). */
  workspace: string;
  board: BoardItem[];
  durationMin: number | null;
}

/**
 * The transcript part: everything verbatim when it fits (best evidence), otherwise the
 * compaction notes plus as many of the latest turns as fit (architecture §4, F4.2).
 */
export function transcriptPart(turns: LogTurn[], notes: string | null, budget = TRANSCRIPT_BUDGET_TOKENS) {
  const full = renderTurns(turns);
  if (estimateTokens(full) <= budget || !turns.length) return { text: full, truncated: false };
  const kept: LogTurn[] = [];
  let used = notes ? estimateTokens(notes) : 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = estimateTokens(renderTurns([turns[i]!]));
    if (used + t > budget) break;
    used += t;
    kept.unshift(turns[i]!);
  }
  const lead = notes
    ? `Earlier notes (summary of the start of the interview):\n${notes}\n\nThe rest of the interview, verbatim:`
    : '(The start of the interview is not included because it was too long. Judge only what is shown.)';
  return { text: `${lead}\n${renderTurns(kept)}`, truncated: true };
}

function boardPart(board: BoardItem[]): string {
  let left = BOARD_BUDGET_CHARS;
  const out: string[] = [];
  for (const b of board) {
    if (left <= 0) {
      out.push(`(${board.length - out.length} more board items not shown)`);
      break;
    }
    const body =
      b.content.length > BOARD_ITEM_MAX_CHARS ? `${b.content.slice(0, BOARD_ITEM_MAX_CHARS)}\n…` : b.content;
    const item = `[${b.kind}${b.language ? `, ${b.language}` : ''}] ${b.title}\n${body}`;
    left -= item.length;
    out.push(item);
  }
  return out.join('\n\n');
}

/** The user message for the evaluator (the system prompt is prompts/evaluation.md). */
export function buildEvaluationPrompt(input: EvaluationInput): string {
  const { config } = input;
  const rubric = rubricFor(config.type);
  const bar = levelBar(config.type, config.level);
  const facts = [
    `Type: ${TYPE_LABELS[config.type]}`,
    `Level: ${config.level}${bar ? ` — the bar: ${bar}` : ''}`,
    `Planned length: ${config.durationMin} min${input.durationMin !== null ? ` · actual: ~${input.durationMin} min` : ''}`,
    config.tech ? `Technology: ${config.tech}` : '',
    config.role ? `Target role or company: ${config.role}` : '',
    config.focus ? `Candidate asked to focus on: ${config.focus}` : '',
  ].filter(Boolean);
  const goal = playbookSection(config.type, 'Goal');
  const { text: transcript } = transcriptPart(input.turns, input.notes);
  return [
    `<interview>\n${facts.join('\n')}${goal ? `\nWhat this interview type tests: ${goal}` : ''}\n</interview>`,
    `<rubric>\n${rubric.map((d, i) => `${i + 1}. ${d}`).join('\n')}\n</rubric>`,
    `<transcript>\n${transcript}\n</transcript>`,
    input.workspace.trim() ? `<final_workspace>\n${input.workspace.trim()}\n</final_workspace>` : '',
    input.board.length ? `<interviewer_board>\n${boardPart(input.board)}\n</interviewer_board>` : '',
    'Write the scorecard JSON now.',
  ]
    .filter(Boolean)
    .join('\n\n');
}
