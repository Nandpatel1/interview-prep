import type { TypeSummary } from '@ip/shared';
import type { OneShot } from '../claude/oneshot.js';
import type { TurnUsage } from '../claude/conversation.js';
import type { StoredItem } from '../db/repos/memory.js';
import { estimateTokens, TYPE_LABELS } from '../interview/prompt.js';

/** Hard cap on the profile (architecture §5); the prompt asks for far less so the brief has room. */
export const PROFILE_MAX_TOKENS = 500;
/** Items fed to the rewrite: the important ones, most important first. */
const MAX_INPUT_ITEMS = 40;

export const PROFILE_SYSTEM = `You maintain a short profile of a candidate who practises mock interviews with an AI interviewer.
Future interviewers read it before every interview.
Write at most 120 words of plain markdown, no headings, no preamble: 3–6 bullet points of one short sentence each,
most important first: what they're preparing for and their level, persistent strengths, persistent weaknesses,
and how their scores are moving.
Use only the memory items and scores given. Keep facts from the current profile that are still true (the candidate
may have written some of it themselves); drop what newer evidence contradicts. No advice, no speculation, no names.
Address no one: write about "the candidate".`;

/** Cuts a profile to the token cap at a line boundary. */
export function capProfile(md: string, max = PROFILE_MAX_TOKENS): string {
  const lines = md.trim().split('\n');
  while (lines.length > 1 && estimateTokens(lines.join('\n')) > max) lines.pop();
  const out = lines.join('\n');
  return estimateTokens(out) > max ? `${out.slice(0, max * 4 - 1).trimEnd()}…` : out;
}

/** F6.3 profile rewrite: Haiku, from the active important items and the score trend per type. */
export async function rewriteProfile(
  oneShot: OneShot,
  input: { current: string; items: StoredItem[]; types: TypeSummary[] },
): Promise<{ md: string; usage: TurnUsage }> {
  const items = input.items
    .filter((i) => i.status === 'active' && i.kind !== 'question_asked' && (i.importance >= 3 || i.pinned))
    .slice(0, MAX_INPUT_ITEMS)
    .map(
      (i) =>
        `- [${i.kind}${i.pinned ? ', pinned' : ''}] ${i.text} (importance ${i.importance}, seen ${i.evidenceCount}×, ${i.typeTags.join('/')})`,
    );
  const scores = input.types.map(
    (t) =>
      `- ${TYPE_LABELS[t.type]}: ${t.count} interview${t.count === 1 ? '' : 's'}${t.latest === null ? '' : `, latest ${t.latest}/100, average ${t.average}/100${t.trend ? `, trend ${t.trend}` : ''}`}`,
  );
  const prompt = [
    `<current_profile>\n${input.current.trim() || '(empty)'}\n</current_profile>`,
    `<memory_items>\n${items.join('\n') || '(none)'}\n</memory_items>`,
    `<scores>\n${scores.join('\n') || '(none yet)'}\n</scores>`,
  ].join('\n\n');
  const r = await oneShot({ system: PROFILE_SYSTEM, prompt });
  return { md: capProfile(r.text), usage: r.usage };
}
