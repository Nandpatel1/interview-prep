import { z } from 'zod';
import {
  INTERVIEW_TYPES,
  MEMORY_KINDS,
  type EvaluationReport,
  type InterviewConfig,
  type MemoryKind,
  type MemoryTypeTag,
} from '@ip/shared';
import type { OneShot } from '../claude/oneshot.js';
import type { TurnUsage } from '../claude/conversation.js';
import { rubricFor, TYPE_LABELS } from '../interview/prompt.js';
import type { LogTurn } from '../interview/compactor.js';
import { transcriptPart } from '../evaluation/input.js';
import { scorecardText } from '../evaluation/debrief.js';

/** The writer sees the transcript up to this size; beyond it, compaction notes + the latest turns. */
export const WRITER_TRANSCRIPT_TOKENS = 6_000;
/** At most this many items per interview (fewer, sharper items beat many vague ones). */
export const MAX_ITEMS = 10;

/** One remembered fact as the writer proposes it, before consolidation (F6.2). */
export interface DraftItem {
  kind: MemoryKind;
  typeTags: MemoryTypeTag[];
  text: string;
  importance: number;
  dimension: string | null;
}

export interface WriterOutput {
  digest: string;
  questions: string[];
  items: DraftItem[];
}

export const WRITER_SYSTEM = `You keep the long-term memory of an AI interviewer who runs mock interviews with the same candidate
over weeks. After each interview you write down what is worth remembering. Future interviewers see only what you
write, so be specific and brief.

Reply with only a JSON object:
{"digest": string, "questions": string[], "items": [{"kind": string, "types": string[], "text": string, "importance": number, "dimension": string | null}]}

digest: at most 120 words of plain prose: what was asked, how it went, the key moments, and anything the candidate
said about themselves. Leave out scores and anything that didn't happen.
questions: each main question of the interview as a short normalised title, e.g. "Design a URL shortener",
"Explain Redis eviction policies", "Tell me about a conflict with a teammate". No follow-ups, no numbering.
items: atomic facts about the candidate, one short sentence each (at most 15 words):
- weakness: a gap, phrased as the general skill so it can be recognised in any question ("Weak at cache
  invalidation strategies; relies on TTL expiry"), not as what happened in this question. One item per skill.
- strength: a skill clearly shown, phrased the same general way ("Strong back-of-envelope estimation").
- goal: what they're preparing for ("Targets senior backend roles at fintechs").
- preference: how they like to be interviewed or taught.
- context: lasting facts about them ("Has never used Kafka in production", "Works mostly in Java").
- topic_covered: only a notable topic discussed in depth beyond the main question; usually none.
If this interview shows a skill, gap, goal or fact that <already_remembered> lists, copy that line's text exactly
(it then counts as more evidence) instead of writing a new variant. Don't repeat lines this interview doesn't show.
types: the interview types the fact matters for, from: ${INTERVIEW_TYPES.join(', ')}; or ["*"] when it matters for
every type (goals, context, communication habits).
importance: 5 = central (a serious, recurring gap; a firm goal), 3 = useful, 1 = trivia. Most items are 3.
dimension: for weakness and strength, the rubric dimension it belongs to, copied exactly from the rubric; else null.
At most ${MAX_ITEMS} items; fewer, sharper items beat many. Only what the material shows; never invent.`;

const ItemSchema = z.object({
  kind: z.string(),
  types: z.array(z.string()).default(['*']),
  text: z.string().trim().min(3).max(300),
  importance: z.number().default(3),
  dimension: z.string().nullable().optional(),
});
const OutputSchema = z.object({
  digest: z.string().trim().min(20).max(4000),
  questions: z.array(z.string().trim().min(2).max(240)).max(20).default([]),
  items: z.array(z.unknown()).max(30).default([]),
});

const TAGS = new Set<string>([...INTERVIEW_TYPES, '*']);
const KINDS = new Set<string>(MEMORY_KINDS.filter((k) => k !== 'question_asked'));

/** The first {...} block of a reply (models sometimes wrap JSON in fences). */
function extractJson(reply: string): unknown {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no JSON object in the reply');
  return JSON.parse(reply.slice(start, end + 1));
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * Validates the writer's reply. Unknown kinds, tags and dimensions are dropped item by item rather
 * than failing the whole write; only a missing digest is an error.
 */
export function parseWriterReply(reply: string, rubric: string[]): WriterOutput {
  const parsed = OutputSchema.safeParse(extractJson(reply));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`invalid memory JSON at ${issue?.path.join('.') || 'root'}: ${issue?.message}`);
  }
  const dims = new Map(rubric.map((d) => [d.toLowerCase(), d]));
  const items: DraftItem[] = [];
  for (const raw of parsed.data.items) {
    const r = ItemSchema.safeParse(raw);
    if (!r.success || !KINDS.has(r.data.kind)) continue;
    const tags = r.data.types.map((t) => t.toLowerCase().trim()).filter((t) => TAGS.has(t));
    const kind = r.data.kind as MemoryKind;
    const dim = r.data.dimension ? dims.get(r.data.dimension.trim().toLowerCase()) : undefined;
    items.push({
      kind,
      typeTags: (tags.length ? tags : ['*']) as MemoryTypeTag[],
      text: oneLine(r.data.text),
      importance: Math.min(5, Math.max(1, Math.round(r.data.importance))),
      dimension: kind === 'weakness' || kind === 'strength' ? (dim ?? null) : null,
    });
    if (items.length >= MAX_ITEMS) break;
  }
  const seen = new Set<string>();
  const questions = parsed.data.questions.map(oneLine).filter((q) => {
    const k = normalise(q);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { digest: parsed.data.digest.trim(), questions, items };
}

/** Lower-case words only: "Design a URL-shortener!" → "design a url shortener". */
export const normalise = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');

function facts(config: InterviewConfig, at: string): string {
  return [
    `Type: ${TYPE_LABELS[config.type]} (${config.type}) · Level: ${config.level} · Date: ${at.slice(0, 10)}`,
    config.tech ? `Technology: ${oneLine(config.tech)}` : '',
    config.role ? `Target role or company: ${oneLine(config.role)}` : '',
    config.focus ? `Candidate asked to focus on: ${oneLine(config.focus)}` : '',
    `Rubric: ${rubricFor(config.type).join(' · ')}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export interface WriterInput {
  config: InterviewConfig;
  at: string;
  /** Texts of items already remembered for this type, so repeats reuse their wording. */
  known: string[];
  report: EvaluationReport;
  turns: LogTurn[];
  notes: string | null;
  takeaways: string | null;
}

async function ask(
  oneShot: OneShot,
  prompt: string,
  rubric: string[],
): Promise<{ output: WriterOutput; usage: TurnUsage[] }> {
  const usage: TurnUsage[] = [];
  const call = async (p: string) => {
    const r = await oneShot({ system: WRITER_SYSTEM, prompt: p });
    usage.push(r.usage);
    return r.text;
  };
  const first = await call(prompt);
  try {
    return { output: parseWriterReply(first, rubric), usage };
  } catch (err) {
    const retry = `${prompt}\n\nYour previous reply could not be used (${(err as Error).message}). Reply again with only the JSON object.`;
    return { output: parseWriterReply(await call(retry), rubric), usage };
  }
}

/** F6.2: Haiku writes the digest, the questions asked and the atomic items of one interview. */
export function writeInterviewMemory(oneShot: OneShot, input: WriterInput) {
  const { text } = transcriptPart(input.turns, input.notes, WRITER_TRANSCRIPT_TOKENS);
  const prompt = [
    `<interview>\n${facts(input.config, input.at)}\n</interview>`,
    `<scorecard>\n${scorecardText(input.report)}\n</scorecard>`,
    `<transcript>\n${text}\n</transcript>`,
    input.takeaways ? `<discussion_takeaways>\n${input.takeaways}\n</discussion_takeaways>` : '',
    knownPart(input.known),
  ]
    .filter(Boolean)
    .join('\n\n');
  return ask(oneShot, prompt, rubricFor(input.config.type));
}

const knownPart = (known: string[]) =>
  known.length ? `<already_remembered>\n${known.map((k) => `- ${k}`).join('\n')}\n</already_remembered>` : '';

/**
 * After a post-interview discussion: fold its takeaways into the digest and pull out what the
 * discussion added (goals, context, preferences, a gap the candidate admitted). Questions stay.
 */
export function writeDiscussionMemory(
  oneShot: OneShot,
  input: {
    config: InterviewConfig;
    at: string;
    digest: string;
    questions: string[];
    takeaways: string;
    known: string[];
  },
) {
  const prompt = [
    `<interview>\n${facts(input.config, input.at)}\n</interview>`,
    `<digest>\n${input.digest}\n</digest>`,
    `<discussion_takeaways>\n${input.takeaways}\n</discussion_takeaways>`,
    knownPart(input.known),
    'The interview is already in memory (the digest above). The candidate then had a mentoring discussion about it. ' +
      'Reply with the digest rewritten to also cover the discussion in one or two sentences (still at most 120 words), ' +
      `"questions": ${JSON.stringify(input.questions)} unchanged, and items only for new facts the discussion revealed ` +
      '(often goals, context or preferences); [] if none.',
  ]
    .filter(Boolean)
    .join('\n\n');
  return ask(oneShot, prompt, rubricFor(input.config.type));
}
