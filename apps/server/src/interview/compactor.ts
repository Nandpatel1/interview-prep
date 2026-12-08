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

const label = (t: LogTurn) =>
  t.role === 'candidate' ? 'Candidate' : t.role === 'interviewer' ? 'Interviewer' : 'System';
export const renderTurns = (turns: LogTurn[]) => turns.map((t) => `${label(t)}: ${t.text}`).join('\n');

/** Haiku writes "interview so far" notes from earlier notes plus the turns since then (F2.10). */
export async function writeNotes(
  oneShot: OneShot,
  previousNotes: string | null,
  turns: LogTurn[],
  phase: 'interview' | 'debrief' = 'interview',
): Promise<{ notes: string; usage: TurnUsage }> {
  const prompt = [
    previousNotes ? `<earlier_notes>\n${previousNotes}\n</earlier_notes>` : '',
    `<transcript>\n${renderTurns(turns)}\n</transcript>`,
    previousNotes ? 'Merge the earlier notes with the new transcript into one set of notes.' : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  const { text, usage } = await oneShot({ system: phase === 'debrief' ? DEBRIEF_SYSTEM : SYSTEM, prompt });
  return { notes: text, usage };
}

/** First message of the fresh session: the notes, the last turns verbatim, then the new turn. */
export function compactedPreamble(
  notes: string,
  lastTurns: LogTurn[],
  phase: 'interview' | 'debrief' = 'interview',
): string {
  const what = phase === 'debrief' ? 'discussion' : 'interview';
  return [
    `(context note: the ${what} is already in progress. Your notes so far and the last few exchanges follow. Carry on naturally; never mention this note.)`,
    `<notes>\n${notes}\n</notes>`,
    `<recent>\n${renderTurns(lastTurns)}\n</recent>`,
    '(the candidate continues:)',
  ].join('\n\n');
}
