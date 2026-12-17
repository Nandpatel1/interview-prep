import { z } from 'zod';
import type { OneShot } from '../claude/oneshot.js';
import type { TurnUsage } from '../claude/conversation.js';
import { renderTurns, type LogTurn } from '../interview/compactor.js';
import { estimateTokens } from '../interview/prompt.js';

/** The lesson transcript given to the notes writer is capped (latest turns kept). */
export const NOTES_TRANSCRIPT_TOKENS = 9_000;
export const MAX_CARDS = 10;

export const NOTES_SYSTEM = `You write study notes and flashcards right after a one-to-one lesson. "Teacher:" and "Learner:"
lines are speech; "System:" lines say what was shown on the board or which buttons the learner pressed.
Reply with JSON only: {"notes": "<markdown>", "cards": [{"front": "...", "back": "..."}]}

notes: plain markdown, at most 300 words, addressed to the learner as "you". Use bold lead-ins, not
headings, in this order: **Key ideas** (3–6 bullets, each one precise line), **Mental model** (the
analogy or picture that made it click, 1–2 sentences), **Watch out for** (misconceptions or pitfalls that
came up), **You practised** (only if there was an exercise or quiz: what, and how it went), **Next** (1–2
concrete things to do). Only what was actually taught, with precise terms and numbers.

cards: 4–10 flashcards that test understanding rather than trivia ("why…?", "what happens if…?", "X vs Y?")
with short precise answers (at most 40 words). One idea per card.`;

const Result = z.object({
  notes: z.string().min(1),
  cards: z
    .array(z.object({ front: z.string().min(3).max(400), back: z.string().min(1).max(600) }))
    .max(20),
});
export type LessonNotes = z.infer<typeof Result>;

/** Teacher/Learner labels, latest turns only when it's long (with the compaction notes first). */
function transcript(turns: LogTurn[], compaction: string | null): string {
  const label = (s: string) => s.replace(/^Interviewer:/gm, 'Teacher:').replace(/^Candidate:/gm, 'Learner:');
  const full = renderTurns(turns);
  if (estimateTokens(full) <= NOTES_TRANSCRIPT_TOKENS) return label(full);
  const kept: LogTurn[] = [];
  let used = compaction ? estimateTokens(compaction) : 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = estimateTokens(renderTurns([turns[i]!]));
    if (used + t > NOTES_TRANSCRIPT_TOKENS) break;
    used += t;
    kept.unshift(turns[i]!);
  }
  return `${compaction ? `Summary of the start of the lesson:\n${compaction}\n\nThe rest, verbatim:\n` : ''}${label(renderTurns(kept))}`;
}

export function parseNotes(text: string): LessonNotes {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no JSON in the notes answer');
  const parsed = Result.parse(JSON.parse(text.slice(start, end + 1)));
  return { notes: parsed.notes.trim(), cards: parsed.cards.slice(0, MAX_CARDS) };
}

/**
 * F8.6: one Haiku call turns the lesson into notes + flashcards. A continued lesson merges with
 * the earlier notes and only adds cards for ideas the earlier cards don't cover.
 */
export async function writeLessonNotes(
  oneShot: OneShot,
  input: {
    topic: string;
    turns: LogTurn[];
    compaction: string | null;
    previousNotes: string | null;
    previousCards: string[];
  },
): Promise<{ result: LessonNotes; usage: TurnUsage[] }> {
  const prompt = [
    `Topic: ${input.topic}`,
    input.previousNotes ? `<earlier_notes>\n${input.previousNotes}\n</earlier_notes>` : '',
    input.previousCards.length
      ? `<earlier_cards>\n${input.previousCards.map((c) => `- ${c}`).join('\n')}\n</earlier_cards>`
      : '',
    `<lesson>\n${transcript(input.turns, input.compaction)}\n</lesson>`,
    input.previousNotes
      ? 'This lesson was continued: merge the earlier notes with it into one set (still at most 300 words), and write cards only for ideas the earlier cards miss (0 is fine).'
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  const usage: TurnUsage[] = [];
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await oneShot({
      system: NOTES_SYSTEM,
      prompt: attempt ? `${prompt}\n\nYour previous answer was not valid (${lastError}). JSON only.` : prompt,
    });
    usage.push(r.usage);
    try {
      return { result: parseNotes(r.text), usage };
    } catch (err) {
      lastError = (err as Error).message.slice(0, 200);
    }
  }
  throw new Error(`notes were not valid JSON: ${lastError}`);
}
