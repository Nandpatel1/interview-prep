import fs from 'node:fs';
import { z } from 'zod';
import { HIRE_SIGNALS, type EvaluationReport, type InterviewConfig } from '@ip/shared';
import type { OneShot } from '../claude/oneshot.js';
import type { TurnUsage } from '../claude/conversation.js';
import { rubricFor } from '../interview/prompt.js';
import { buildEvaluationPrompt, type EvaluationInput } from './input.js';

/** Scoring runs once per interview on Opus at high effort (plan README §2). */
export const EVALUATION_MODEL = 'claude-opus-5-5';
const TIMEOUT_MS = 5 * 60_000;

const SYSTEM = fs.readFileSync(new URL('../prompts/evaluation.md', import.meta.url), 'utf8').trim();

const score = z.number().int().min(1).max(5).nullable();
const text = (max: number) => z.string().trim().min(1).max(max);
const ReportSchema = z.object({
  overall: z.number().min(0).max(100),
  hireSignal: z.enum(HIRE_SIGNALS),
  summary: text(1200),
  dimensions: z
    .array(z.object({ name: text(120), score, evidence: text(1500), advice: text(800) }))
    .min(1)
    .max(12),
  questions: z
    .array(
      z.object({
        question: text(400),
        answerQuality: score,
        notes: text(1500),
        idealAnswerSketch: text(2500),
      }),
    )
    .max(20),
  strengths: z.array(text(400)).max(8),
  improvements: z.array(text(400)).max(8),
  studyTopics: z.array(text(200)).max(10),
});

/** The first {...} block of a reply (models sometimes wrap JSON in fences or add a line). */
export function extractJson(reply: string): unknown {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no JSON object in the reply');
  return JSON.parse(reply.slice(start, end + 1));
}

/** Validates a reply against the scorecard shape and the type's rubric. */
export function parseReport(reply: string, config: InterviewConfig): EvaluationReport {
  const parsed = ReportSchema.safeParse(extractJson(reply));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`invalid scorecard: ${issue?.path.join('.') || '(root)'} ${issue?.message ?? ''}`.trim());
  }
  const r = parsed.data;
  // Keep the rubric's names and order even if the model paraphrased a dimension.
  const rubric = rubricFor(config.type);
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
  const dimensions = rubric.length
    ? rubric.map((name, i) => {
        const d = r.dimensions.find((x) => norm(x.name) === norm(name)) ?? r.dimensions[i];
        return d
          ? { ...d, name }
          : {
              name,
              score: null,
              evidence: 'Not covered in this interview.',
              advice: 'Practise this next time.',
            };
      })
    : r.dimensions;
  return { ...r, overall: Math.round(r.overall), dimensions };
}

export interface EvaluationResult {
  report: EvaluationReport;
  usage: TurnUsage[];
}

/**
 * One-shot evaluation (F4.2): Opus 5.5 at high effort, strict JSON validated with zod and retried
 * once with the validation error if the first reply doesn't parse.
 */
export async function evaluate(oneShot: OneShot, input: EvaluationInput): Promise<EvaluationResult> {
  const prompt = buildEvaluationPrompt(input);
  const usage: TurnUsage[] = [];
  const ask = async (p: string) => {
    const r = await oneShot({
      system: SYSTEM,
      prompt: p,
      model: EVALUATION_MODEL,
      effort: 'high',
      timeoutMs: TIMEOUT_MS,
    });
    usage.push(r.usage);
    return r.text;
  };
  const first = await ask(prompt);
  try {
    return { report: parseReport(first, input.config), usage };
  } catch (err) {
    const retry = `${prompt}\n\nYour previous reply could not be used (${(err as Error).message}). Reply again with only the JSON object, exactly in the required shape.`;
    return { report: parseReport(await ask(retry), input.config), usage };
  }
}

/** A report without a model call, for interviews with nothing to score. */
export function insufficientReport(config: InterviewConfig, reason: string): EvaluationReport {
  return {
    overall: 0,
    hireSignal: null,
    summary: reason,
    dimensions: rubricFor(config.type).map((name) => ({
      name,
      score: null,
      evidence: 'Not assessed.',
      advice: 'Try a full interview to get feedback on this.',
    })),
    questions: [],
    strengths: [],
    improvements: [],
    studyTopics: [],
    insufficient: true,
  };
}

/** Under this many candidate words there is nothing to score (ended before really starting). */
export const MIN_CANDIDATE_WORDS = 40;
