import fs from 'node:fs';
import type { EvaluationReport, InterviewConfig, LessonGoal, LessonKnown, LessonSpec, Level } from '@ip/shared';
import { estimateTokens, TYPE_LABELS } from '../interview/prompt.js';

const PERSONA = fs.readFileSync(new URL('../prompts/teacher.md', import.meta.url), 'utf8').trim();

/** Budgets inside the cached prefix (F8.2). */
export const SOURCE_MAX_TOKENS = 1_200;
export const MEMORY_NOTE_MAX_TOKENS = 300;

export const LESSON_OPENING = '(the learner joined — open the lesson)';
export const LESSON_REOPENING = '(the learner came back to continue the lesson)';

const KNOWN: Record<LessonKnown, string> = {
  new: "new to them — start from zero, don't quiz them on what they know first",
  basics: 'they know the basics',
  solid: 'they know it well — go deep fast',
};
const GOAL: Record<LessonGoal, string> = {
  interview: 'preparing for interviews',
  understand: 'to understand it deeply',
  refresh: 'a quick refresher',
};

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const clip = (s: string, n: number) => {
  const t = oneLine(s);
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/**
 * What the lesson follows up on (F8.7): the weak parts of that interview's scorecard, weakest
 * first, so the teacher can aim at what actually went wrong. Capped at SOURCE_MAX_TOKENS.
 */
export function sourceExcerpt(
  report: EvaluationReport,
  config: Pick<InterviewConfig, 'type' | 'level'>,
  at: string,
): string {
  const dims = report.dimensions
    .filter((d) => d.score !== null && d.score <= 3)
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))
    .map((d) => `- ${d.name} (${d.score}/5): ${clip(d.evidence, 220)} Advice: ${clip(d.advice, 160)}`);
  const questions = report.questions
    .filter((q) => q.answerQuality !== null && q.answerQuality <= 3)
    .sort((a, b) => (a.answerQuality ?? 0) - (b.answerQuality ?? 0))
    .map(
      (q) =>
        `- ${clip(q.question, 140)} (${q.answerQuality}/5). What happened: ${clip(q.notes, 200)} Strong answer: ${clip(q.idealAnswerSketch, 320)}`,
    );
  const head = `${TYPE_LABELS[config.type]} interview at ${config.level} level on ${shortDate(at)}: ${report.overall}/100. ${clip(report.summary, 300)}`;
  const render = () =>
    [
      head,
      dims.length ? `Weak areas:\n${dims.join('\n')}` : '',
      questions.length ? `Questions they struggled with:\n${questions.join('\n')}` : '',
      report.studyTopics.length ? `Study next: ${report.studyTopics.map((t) => clip(t, 80)).join('; ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  while (estimateTokens(render()) > SOURCE_MAX_TOKENS && (questions.length > 1 || dims.length > 1)) {
    if (questions.length >= dims.length) questions.pop();
    else dims.pop();
  }
  return render();
}

/** Earlier sessions that matter for this topic (memory), kept small. '' when there is nothing. */
export function memoryNote(input: {
  profile: string;
  weaknesses: string[];
  pastLessons: { topic: string; at: string }[];
}): string {
  const profile = input.profile
    .trim()
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const weak = input.weaknesses.slice(0, 3).map((w) => `- Weak spot from interviews: ${clip(w, 160)}`);
  const past = input.pastLessons
    .slice(0, 2)
    .map((l) => `- Already had a lesson on "${clip(l.topic, 80)}" (${shortDate(l.at)})`);
  const render = () =>
    [profile.length ? `Profile:\n${profile.join('\n')}` : '', [...weak, ...past].join('\n')]
      .filter(Boolean)
      .join('\n');
  if (!render()) return '';
  while (estimateTokens(render()) > MEMORY_NOTE_MAX_TOKENS && profile.length > 1) profile.pop();
  if (estimateTokens(render()) > MEMORY_NOTE_MAX_TOKENS) profile.splice(0, profile.length);
  return render();
}

export interface LessonPromptInputs {
  spec: LessonSpec;
  durationMin: number;
  level: Level;
  toolGuide: string[];
  /** From memory (may be ''). */
  memory?: string;
  /** The scorecard excerpt when the lesson follows an interview (may be ''). */
  source?: string;
}

/**
 * The teacher's system prompt (F8.2): persona → this lesson → what we know about the learner →
 * the interview it follows up on. A pure function of data fixed when the lesson is created, so it
 * is byte-identical on every turn and after a resume (prompt cache).
 */
export function buildLessonPrompt(p: LessonPromptInputs): string {
  const tools = p.toolGuide.length ? `## Tools\n${p.toolGuide.map((t) => `- ${t}`).join('\n')}` : '';
  const facts = [
    `- Topic: ${oneLine(p.spec.topic)}`,
    `- What they know: ${KNOWN[p.spec.known]}`,
    `- Goal: ${GOAL[p.spec.goal]}`,
    p.spec.goal === 'interview' ? `- Level they're aiming for: ${p.level}` : '',
    `- Planned length: ${p.durationMin} min`,
    p.spec.focus ? `- They asked for: ${oneLine(p.spec.focus)}` : '',
  ].filter(Boolean);
  return (
    [
      PERSONA.replace('{{tools}}', tools).trim(),
      `# This lesson\n${facts.join('\n')}`,
      p.memory?.trim()
        ? `# From earlier sessions (use naturally; never mention notes or memory)\n${p.memory.trim()}`
        : '',
      p.source?.trim()
        ? `# Why this lesson: their mock interview (aim the lesson at what went wrong)\n${p.source.trim()}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n') + '\n'
  );
}
