import type { InterviewType, MemoryKind } from '@ip/shared';
import { appliesTo, type StoredItem } from '../db/repos/memory.js';
import { estimateTokens, TYPE_LABELS } from '../interview/prompt.js';
import { normalise } from './writer.js';

/** Hard budget for the whole brief, profile included (architecture §5). */
export const BRIEF_MAX_TOKENS = 600;
/** Items considered before trimming (~8 survive in a typical brief). */
const MAX_ITEMS = 10;
/** Past interviews of the type whose questions are listed. */
export const QUESTION_INTERVIEWS = 10;
const MAX_QUESTIONS = 15;
/** Trimming keeps at least this many items and questions before it touches the profile. */
const KEEP_ITEMS = 3;
const KEEP_QUESTIONS = 6;
/** Recency half-life when ranking items. */
const HALF_LIFE_DAYS = 45;
const DAY = 86_400_000;

const KIND_WEIGHT: Partial<Record<MemoryKind, number>> = {
  weakness: 1,
  goal: 1,
  context: 0.9,
  preference: 0.9,
  strength: 0.8,
  topic_covered: 0.6,
};
const KIND_LABEL: Partial<Record<MemoryKind, string>> = {
  weakness: 'Weak spot',
  goal: 'Goal',
  context: 'Background',
  preference: 'Prefers',
  strength: 'Strength',
  topic_covered: 'Covered before',
};

/** Importance × recency (never below half), with a boost for pinned items (F6.4). */
export function rank(item: StoredItem, now: number): number {
  const days = Math.max(0, (now - Date.parse(item.lastSeen)) / DAY);
  const recency = 0.5 + 0.5 * 0.5 ** (days / HALF_LIFE_DAYS);
  return (item.importance + (item.pinned ? 2 : 0)) * recency * (KIND_WEIGHT[item.kind] ?? 0);
}

export interface BriefInput {
  type: InterviewType;
  profile: string;
  /** Active items (any type; filtered here). */
  items: StoredItem[];
  /** Questions per past interview of this type, newest interview first. */
  pastQuestions: { at: string; questions: string[] }[];
  /** The last scored interview of this type. */
  last?: { at: string; overall: number; improvement: string | null } | null;
  now?: number;
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

const LEAD =
  'From earlier mock interviews with this candidate. Use it like an interviewer who remembers them: probe the weak spots again naturally (e.g. "Last time we got into cache invalidation, so…"), pick questions they have not had, and never mention notes, memory or a profile.';

/**
 * The pre-interview brief (F6.4), placed in the cached system prompt. Empty when nothing is
 * remembered yet. Kept within BRIEF_MAX_TOKENS by trimming the lowest-ranked items first, then
 * the oldest questions, then the end of the profile.
 */
export function buildBrief(input: BriefInput): string {
  const now = input.now ?? Date.now();
  const items = input.items
    .filter((i) => i.status === 'active' && KIND_LABEL[i.kind] && appliesTo(i.typeTags, input.type))
    .map((i) => ({ i, r: rank(i, now) }))
    .sort((a, b) => b.r - a.r)
    .slice(0, MAX_ITEMS)
    .map(
      ({ i }) =>
        `- ${KIND_LABEL[i.kind]}: ${clip(i.text, 200)}${i.evidenceCount > 1 ? ` (seen ${i.evidenceCount}×)` : ''}`,
    );

  const seen = new Set<string>();
  const questions: string[] = [];
  for (const p of input.pastQuestions)
    for (const q of p.questions) {
      const k = normalise(q);
      if (!k || seen.has(k) || questions.length >= MAX_QUESTIONS) continue;
      seen.add(k);
      questions.push(`- ${clip(q, 140)}`);
    }

  let profile = input.profile
    .trim()
    .split('\n')
    .filter((l) => l.trim());
  const where = input.type === 'mixed' ? 'past rounds' : `past ${TYPE_LABELS[input.type]} rounds`;
  const last = input.last
    ? `Last ${input.type === 'mixed' ? 'mixed' : TYPE_LABELS[input.type]} round (${shortDate(input.last.at)}): ${input.last.overall}/100.${input.last.improvement ? ` Main thing to improve: ${clip(input.last.improvement, 200)}` : ''}`
    : '';

  const render = () =>
    [
      profile.length ? `Profile:\n${profile.join('\n')}` : '',
      items.length ? `For this round:\n${items.join('\n')}` : '',
      questions.length ? `Already asked in ${where} (don't repeat):\n${questions.join('\n')}` : '',
      last,
    ].filter(Boolean);

  if (!render().length) return '';
  const text = () => [LEAD, ...render()].join('\n\n');
  const over = () => estimateTokens(text()) > BRIEF_MAX_TOKENS;
  // Questions are newest first, so popping drops the oldest.
  while (over() && items.length > KEEP_ITEMS) items.pop();
  while (over() && questions.length > KEEP_QUESTIONS) questions.pop();
  while (over() && profile.length > 1) profile = profile.slice(0, -1);
  while (over() && items.length) items.pop();
  while (over() && questions.length) questions.pop();
  if (over()) profile = [clip(profile.join(' '), 400)];
  return text();
}
