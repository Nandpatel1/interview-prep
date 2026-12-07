import { extractText } from 'unpdf';
import type { OneShot } from '../claude/oneshot.js';
import type { TurnUsage } from '../claude/conversation.js';

/** Upper bounds that keep a pasted or uploaded resume sane before it reaches Haiku. */
export const MAX_RESUME_CHARS = 40_000;
export const MAX_PDF_BYTES = 5 * 1024 * 1024;

export async function pdfToText(pdf: Uint8Array): Promise<string> {
  const { text } = await extractText(new Uint8Array(pdf), { mergePages: true });
  return normalise(text);
}

export function normalise(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_RESUME_CHARS);
}

const SYSTEM = `You condense resumes for a mock-interview app. An AI interviewer reads your summary to ask
questions about the candidate's real experience. Output ONLY the summary, in this exact markdown shape,
at most ~400 tokens (≈ 280 words). Be factual: never invent anything that is not in the resume.

**Current/last role:** <title, company, years>
**Experience:** <total years; seniority>
**Role history:** <one line per role, newest first: title @ company (years) — scope>
**Key projects:**
- <project — what they built, their part, claimed impact with numbers as written>
(3–5 projects)
**Skills:** <languages, frameworks, data stores, cloud — comma-separated>
**Claims worth probing:**
- <specific claims an interviewer should dig into: metrics, ownership, scale, buzzwords>
(3–5 claims)`;

/** Haiku turns raw resume text into the ≤ ~400-token summary interviews use (F2.2). */
export async function condenseResume(
  oneShot: OneShot,
  rawText: string,
): Promise<{ condensedMd: string; usage: TurnUsage }> {
  const { text, usage } = await oneShot({
    system: SYSTEM,
    prompt: `<resume>\n${rawText}\n</resume>`,
  });
  return { condensedMd: text, usage };
}
