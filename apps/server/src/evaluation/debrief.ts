import fs from 'node:fs';
import type { EvaluationReport, InterviewConfig } from '@ip/shared';
import type { OneShot } from '../claude/oneshot.js';
import type { TurnUsage } from '../claude/conversation.js';
import { levelBar, rubricFor, TYPE_LABELS } from '../interview/prompt.js';
import { renderTurns, type LogTurn } from '../interview/compactor.js';
import { transcriptPart } from './input.js';

const PERSONA = fs.readFileSync(new URL('../prompts/debrief.md', import.meta.url), 'utf8').trim();

/** The interview transcript in the debrief prefix is capped; the scorecard carries the rest. */
export const DEBRIEF_TRANSCRIPT_TOKENS = 5_000;

export const DEBRIEF_OPENING = '(the candidate opened the post-interview discussion)';
export const DEBRIEF_REOPENING = '(the candidate came back to the discussion)';

/** The scorecard as compact text (cheaper than JSON, same content). */
export function scorecardText(r: EvaluationReport): string {
  const s = (n: number | null) => (n === null ? 'not assessed' : `${n}/5`);
  return [
    `Overall: ${r.overall}/100 · hire signal: ${r.hireSignal ?? 'n/a'}`,
    `Summary: ${r.summary}`,
    'Dimensions:',
    ...r.dimensions.map((d) => `- ${d.name}: ${s(d.score)}. Evidence: ${d.evidence} Advice: ${d.advice}`),
    r.questions.length ? 'Questions:' : '',
    ...r.questions.map(
      (q, i) =>
        `${i + 1}. ${q.question} (${s(q.answerQuality)}). Notes: ${q.notes} Strong answer: ${q.idealAnswerSketch}`,
    ),
    r.strengths.length ? `Strengths: ${r.strengths.join('; ')}` : '',
    r.improvements.length ? `Improvements: ${r.improvements.join('; ')}` : '',
    r.studyTopics.length ? `Study next: ${r.studyTopics.join('; ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * The mentor's system prompt (F4.5): persona + this interview's facts and rubric + the scorecard
 * + the interview itself (notes and capped transcript). Built from data that no longer changes
 * once the interview is scored, so it is byte-identical every time: cacheable, and safe to resume.
 */
export function buildDebriefPrompt(input: {
  config: InterviewConfig;
  report: EvaluationReport;
  turns: LogTurn[];
  notes: string | null;
  toolGuide: string[];
}): string {
  const { config, report } = input;
  const tools = input.toolGuide.length ? `## Tools\n${input.toolGuide.map((t) => `- ${t}`).join('\n')}` : '';
  const bar = levelBar(config.type, config.level);
  const facts = [
    `- Type: ${TYPE_LABELS[config.type]}`,
    `- Level practised for: ${config.level}${bar ? ` (the bar: ${bar})` : ''}`,
    config.tech ? `- Technology: ${config.tech}` : '',
    config.role ? `- Target role or company: ${config.role}` : '',
    `- Rubric: ${rubricFor(config.type).join(' · ')}`,
  ].filter(Boolean);
  const { text } = transcriptPart(input.turns, input.notes, DEBRIEF_TRANSCRIPT_TOKENS);
  return (
    [
      PERSONA.replace('{{tools}}', tools).trim(),
      `# The interview\n${facts.join('\n')}`,
      `# Scorecard (already shown to the candidate)\n${scorecardText(report)}`,
      `# What was said (speech-to-text; "System:" lines are notes)\n${text}`,
    ].join('\n\n') + '\n'
  );
}

const TAKEAWAYS_SYSTEM = `You write short notes after a mentoring call that followed a mock interview. They are shown to the
candidate under "From your discussion" and kept as memory for future interviews.
Write plain markdown: 3–5 bullet points of one or two short sentences each, at most 130 words in total. No headings,
no preamble. Cover:
- what the candidate asked about or wanted to understand,
- the key explanations or advice given (concrete: the idea, not "we discussed X"),
- anything the candidate said about themselves (e.g. nervous, never used Kafka, interview next week).
Only what was actually said: no bullet about greetings or ending the call, and don't repeat the score.
Address the candidate as "you". "Mentor:" lines are the mentor, "Candidate:" lines the candidate.`;

/** F4.6: Haiku turns the discussion into ≤ ~200 tokens of takeaways (merged with earlier ones). */
export async function writeTakeaways(
  oneShot: OneShot,
  previous: string | null,
  turns: LogTurn[],
): Promise<{ text: string; usage: TurnUsage }> {
  const convo = renderTurns(turns.filter((t) => t.role !== 'system')).replace(/^Interviewer:/gm, 'Mentor:');
  const prompt = [
    previous ? `<earlier_takeaways>\n${previous}\n</earlier_takeaways>` : '',
    `<discussion>\n${convo}\n</discussion>`,
    previous
      ? 'Merge the earlier takeaways with this discussion into one list (still at most 130 words).'
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  const { text, usage } = await oneShot({ system: TAKEAWAYS_SYSTEM, prompt });
  return { text, usage };
}
