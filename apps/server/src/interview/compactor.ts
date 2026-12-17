import type { SessionPhase } from '@ip/shared';
import type { OneShot } from '../claude/oneshot.js';
import type { TurnUsage } from '../claude/conversation.js';

/** Default context size that triggers compaction (architecture §4.7). */
export const COMPACT_AT_TOKENS = 30_000;
/** Turns kept verbatim after the notes. */
export const KEEP_TURNS = 4;

export interface LogTurn {
  role: 'candidate' | 'interviewer' | 'system';
  text: string;
}

const SYSTEM = `You take notes for an AI interviewer during a live mock interview. The interviewer's
context is being reset, and your notes are all it will remember of the interview so far, so be precise.
Write at most ~600 tokens of plain markdown with exactly these headings:

## Questions asked
(each main question, in order, one line each — the interviewer must never repeat them)
## Answers
(per question: the gist of the candidate's answer and its quality: strong / ok / weak, with the reason)
## Hints given
## Open threads
(follow-ups the interviewer meant to come back to, unanswered parts)
## Where we are
(current section of the interview plan and what should come next)

Lines starting with "System:" are time and status notes, not speech. No preamble, no closing remarks.`;

const DEBRIEF_SYSTEM = `You take notes for an AI mentor during a post-interview discussion with a candidate. The mentor's
context is being reset, and your notes are all it will remember of the discussion so far, so be precise.
Write at most ~400 tokens of plain markdown with exactly these headings:

## Topics covered
(what the candidate asked about, and the gist of each explanation given)
## About the candidate
(anything they said about themselves: worries, experience, goals)
## Open threads
(questions not yet answered, things the mentor offered to go through)

Lines starting with "System:" are notes, not speech. No preamble, no closing remarks.`;

const LESSON_SYSTEM = `You take notes for an AI teacher during a live one-to-one lesson. The teacher's context is being
reset, and your notes are all it will remember of the lesson so far, so be precise.
Write at most ~500 tokens of plain markdown with exactly these headings:

## Covered
(each idea taught so far, in order, with the analogy or example used — so it isn't repeated)
## The learner
(what they understand well, what confused them and how it was resolved, quiz results, how they like to learn)
## On the board
(the visuals shown, by title, from the "System:" lines)
## Open threads
(questions not yet answered, exercises in progress, things the teacher promised to come back to)
## Where we are
(the current step and what should come next)

"Interviewer:" lines are the teacher, "Candidate:" lines the learner, "System:" lines are board and
button notes. No preamble, no closing remarks.`;

const label = (t: LogTurn) =>
  t.role === 'candidate' ? 'Candidate' : t.role === 'interviewer' ? 'Interviewer' : 'System';
export const renderTurns = (turns: LogTurn[]) => turns.map((t) => `${label(t)}: ${t.text}`).join('\n');

/** Haiku writes "interview so far" notes from earlier notes plus the turns since then (F2.10). */
export async function writeNotes(
  oneShot: OneShot,
  previousNotes: string | null,
  turns: LogTurn[],
  phase: SessionPhase = 'interview',
): Promise<{ notes: string; usage: TurnUsage }> {
  const prompt = [
    previousNotes ? `<earlier_notes>\n${previousNotes}\n</earlier_notes>` : '',
    `<transcript>\n${renderTurns(turns)}\n</transcript>`,
    previousNotes ? 'Merge the earlier notes with the new transcript into one set of notes.' : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  const system = phase === 'debrief' ? DEBRIEF_SYSTEM : phase === 'lesson' ? LESSON_SYSTEM : SYSTEM;
  const { text, usage } = await oneShot({ system, prompt });
  return { notes: text, usage };
}

/** First message of the fresh session: the notes, the last turns verbatim, then the new turn. */
export function compactedPreamble(
  notes: string,
  lastTurns: LogTurn[],
  phase: SessionPhase = 'interview',
  extra?: string,
): string {
  const what = phase === 'debrief' ? 'discussion' : phase === 'lesson' ? 'lesson' : 'interview';
  return [
    `(context note: the ${what} is already in progress. Your notes so far and the last few exchanges follow. Carry on naturally; never mention this note.)`,
    `<notes>\n${notes}${extra ? `\n\n${extra}` : ''}\n</notes>`,
    `<recent>\n${renderTurns(lastTurns)}\n</recent>`,
    phase === 'lesson' ? '(the learner continues:)' : '(the candidate continues:)',
  ].join('\n\n');
}
