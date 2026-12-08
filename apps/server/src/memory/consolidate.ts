import { z } from 'zod';
import type { EvaluationReport, InterviewType, MemoryTypeTag } from '@ip/shared';
import type { OneShot } from '../claude/oneshot.js';
import type { TurnUsage } from '../claude/conversation.js';
import type { MemoryRepo, StoredItem } from '../db/repos/memory.js';
import { normalise, type DraftItem } from './writer.js';

/** A weakness whose dimension later scores at least this is resolved (F6.3). */
export const RESOLVE_AT = 4;
/** Forgetting: low-importance active items not seen for this long… */
export const FORGET_AFTER_DAYS = 60;
/** …or for this many interviews are archived. */
export const FORGET_AFTER_INTERVIEWS = 8;
export const FORGET_MAX_IMPORTANCE = 2;
/** Importance of a "question asked" item when first seen. */
const QUESTION_IMPORTANCE = 2;

const DAY = 86_400_000;

export interface ConsolidationInput {
  interviewId: string;
  type: InterviewType;
  at: string;
  items: DraftItem[];
  questions: string[];
  /** The evaluation (resolving weaknesses); absent when only a discussion was added. */
  report?: EvaluationReport;
}

export interface ConsolidationPlan {
  input: ConsolidationInput;
  /** For each draft (questions first, then items): the existing item it repeats, or null. */
  matches: (StoredItem | null)[];
  drafts: DraftItem[];
  usage: TurnUsage[];
}

export interface ConsolidationResult {
  added: number;
  merged: number;
  resolved: number;
  archived: number;
}

const overlaps = (a: MemoryTypeTag[], b: MemoryTypeTag[]) =>
  a.includes('*') || b.includes('*') || a.some((t) => b.includes(t));

export const JUDGE_SYSTEM = `You tidy the long-term memory of an AI interviewer. For each new memory item you get a few existing
items that might say the same thing. Pick the existing item that is about the SAME underlying skill, gap, goal or
fact, even if it came up in a different question; a repeat makes it stronger evidence. Related but different
skills stay apart.
Same: "Weak at cache invalidation" = "Unsure how to purge deleted posts from cached timelines";
"Design a URL shortener" = "Design a URL shortening service".
Different: "Weak at cache invalidation" ≠ "Doesn't consider cache stampedes".
Reply with only JSON: {"matches": [{"new": number, "existing": string | null}]}, one entry per new item, using
the given keys.`;

const JudgeSchema = z.object({
  matches: z.array(z.object({ new: z.number().int(), existing: z.string().nullable() })),
});

/**
 * Step 1 of consolidation (F6.3): pairs each new item with an existing one it repeats. Exact
 * repeats (same words) need no model; other candidates come from full-text search over items of
 * the same kind and overlapping types, and Haiku judges them all in one call.
 */
export async function planConsolidation(
  repo: MemoryRepo,
  oneShot: OneShot,
  input: ConsolidationInput,
): Promise<ConsolidationPlan> {
  const drafts: DraftItem[] = [
    ...input.questions.map<DraftItem>((q) => ({
      kind: 'question_asked',
      typeTags: [input.type],
      text: q,
      importance: QUESTION_IMPORTANCE,
      dimension: null,
    })),
    ...input.items,
  ];
  const matches: (StoredItem | null)[] = drafts.map(() => null);
  const ask: { index: number; candidates: StoredItem[] }[] = [];
  drafts.forEach((d, i) => {
    const candidates = repo.similar(d.kind, d.text, 4).filter((c) => overlaps(c.typeTags, d.typeTags));
    const exact = candidates.find((c) => normalise(c.text) === normalise(d.text));
    if (exact) matches[i] = exact;
    else if (candidates.length) ask.push({ index: i, candidates: candidates.slice(0, 3) });
  });

  const usage: TurnUsage[] = [];
  if (ask.length) {
    const keys = new Map<string, StoredItem>();
    const lines = ask.map(({ index, candidates }, n) => {
      const opts = candidates.map((c) => {
        const key = `e${keys.size + 1}`;
        keys.set(key, c);
        return `   ${key}: ${c.text}`;
      });
      return `${n + 1}. [${drafts[index]!.kind}] ${drafts[index]!.text}\n${opts.join('\n')}`;
    });
    const r = await oneShot({
      system: JUDGE_SYSTEM,
      prompt: `New items and their candidates:\n${lines.join('\n')}`,
    });
    usage.push(r.usage);
    const start = r.text.indexOf('{');
    const parsed = JudgeSchema.safeParse(JSON.parse(r.text.slice(start, r.text.lastIndexOf('}') + 1)));
    if (!parsed.success) throw new Error('invalid merge JSON');
    for (const m of parsed.data.matches) {
      const entry = ask[m.new - 1];
      const existing = m.existing ? keys.get(m.existing) : undefined;
      // Only accept one of the candidates offered for this item.
      if (entry && existing && entry.candidates.includes(existing)) matches[entry.index] = existing;
    }
  }
  return { input, matches, drafts, usage };
}

/**
 * Step 2 (F6.3), synchronous so the caller can run it in one transaction with the digest:
 * resolve weaknesses the evaluation shows are fixed, merge repeats, add new items, then forget
 * stale trivia. A merge from the interview that already confirmed an item counts no new evidence.
 */
export function applyConsolidation(
  repo: MemoryRepo,
  plan: ConsolidationPlan,
  now = new Date(),
): ConsolidationResult {
  const { input } = plan;
  const result: ConsolidationResult = { added: 0, merged: 0, resolved: 0, archived: 0 };

  // Resolved by this evaluation: the rubric score wins over the writer re-listing the gap.
  const resolvedNow = new Set<string>();
  if (input.report && !input.report.insufficient) {
    const strong = new Set(
      input.report.dimensions
        .filter((d) => d.score !== null && d.score >= RESOLVE_AT)
        .map((d) => d.name.trim().toLowerCase()),
    );
    for (const item of repo.items('active')) {
      if (item.kind !== 'weakness' || !item.dimension || item.lastInterviewId === input.interviewId) continue;
      if (!strong.has(item.dimension.toLowerCase())) continue;
      if (!overlaps(item.typeTags, [input.type])) continue;
      repo.update(item.id, { status: 'resolved' });
      resolvedNow.add(item.id);
      result.resolved += 1;
    }
  }

  const touched = new Set<string>();
  plan.drafts.forEach((d, i) => {
    const match = plan.matches[i];
    const existing = match ? repo.item(match.id) : undefined;
    if (!existing || touched.has(existing.id) || resolvedNow.has(existing.id)) {
      // Two drafts repeating one item count once; a gap this evaluation just resolved stays resolved.
      if (existing) return;
      const added = repo.insert({ ...d, interviewId: input.interviewId, at: input.at });
      touched.add(added.id);
      result.added += 1;
      return;
    }
    touched.add(existing.id);
    const sameInterview = existing.lastInterviewId === input.interviewId;
    const tags =
      existing.typeTags.includes('*') || d.typeTags.includes('*')
        ? ['*']
        : [...existing.typeTags, ...d.typeTags];
    repo.update(existing.id, {
      lastSeen: input.at > existing.lastSeen ? input.at : existing.lastSeen,
      typeTags: tags as MemoryTypeTag[],
      dimension: existing.dimension ?? d.dimension,
      lastInterviewId: input.interviewId,
      ...(sameInterview
        ? {}
        : {
            evidenceCount: existing.evidenceCount + 1,
            importance: Math.max(existing.importance, d.importance) + 1,
            // Seen again: a resolved or archived item is live again.
            status: 'active',
          }),
    });
    result.merged += 1;
  });

  result.archived = forgetStale(repo, now);
  return result;
}

/** F6.3 "forget": low-importance items not seen for 60 days or 8 interviews are archived. */
export function forgetStale(repo: MemoryRepo, now = new Date()): number {
  let archived = 0;
  const cutoff = new Date(now.getTime() - FORGET_AFTER_DAYS * DAY).toISOString();
  for (const item of repo.items('active')) {
    if (item.pinned || item.importance > FORGET_MAX_IMPORTANCE) continue;
    if (item.lastSeen < cutoff || repo.interviewsSince(item.lastSeen) >= FORGET_AFTER_INTERVIEWS) {
      repo.update(item.id, { status: 'archived' });
      archived += 1;
    }
  }
  return archived;
}
