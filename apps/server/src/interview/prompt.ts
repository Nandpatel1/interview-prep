import fs from 'node:fs';
import { INTERVIEW_TYPES, type InterviewConfig, type InterviewType, type Level } from '@ip/shared';

const read = (rel: string) => fs.readFileSync(new URL(`../prompts/${rel}`, import.meta.url), 'utf8').trim();

const PERSONA = read('persona.md');
const PLAYBOOKS = Object.fromEntries(INTERVIEW_TYPES.map((t) => [t, read(`types/${t}.md`)])) as Record<
  InterviewType,
  string
>;

export const TYPE_LABELS: Record<InterviewType, string> = {
  resume: 'Resume deep-dive',
  tech: 'Technology-specific',
  dsa: 'DSA / problem solving',
  lld: 'LLD / machine coding',
  hld: 'HLD / system design',
  database: 'Database',
  behavioral: 'Behavioral',
  mixed: 'Mixed',
};

export interface PromptInputs {
  config: InterviewConfig;
  /** One line per available tool (see tools.ts), or empty. */
  toolGuide: string[];
  /** Candidate brief from memory (Phase 6). Empty until then. */
  brief?: string;
  /** Condensed resume, when the interview uses one. */
  resumeMd?: string;
}

/** Keeps only the level line that matches, so other levels never cost tokens (F2.3). */
export function playbookFor(type: InterviewType, level: Level): string {
  const lines = PLAYBOOKS[type].split('\n');
  const start = lines.findIndex((l) => /^## Level\b/.test(l));
  if (start === -1) return PLAYBOOKS[type];
  const out = lines.slice(0, start + 1);
  for (const l of lines.slice(start + 1)) {
    const m = /^- (\w+):/.exec(l);
    if (!m || m[1] === level) out.push(l);
  }
  return out.join('\n').trim();
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * The interviewer's system prompt (F2.5), built ONCE per interview in a fixed order:
 * persona → playbook (type + level) → session facts → candidate brief → condensed resume.
 * It must be a pure function of its inputs: the prompt cache depends on it being byte-identical
 * on every turn and after a resume. Anything that changes mid-interview goes in user messages.
 */
export function buildSystemPrompt({ config, toolGuide, brief, resumeMd }: PromptInputs): string {
  const tools = toolGuide.length ? `## Tools\n${toolGuide.map((t) => `- ${t}`).join('\n')}` : '';
  const persona = PERSONA.replace('{{tools}}', tools).trim();

  const facts = [
    `- Type: ${TYPE_LABELS[config.type]}`,
    `- Level: ${config.level}`,
    `- Planned length: ${config.durationMin} min`,
    config.tech ? `- Technology: ${oneLine(config.tech)}` : '',
    config.role ? `- Target role or company: ${oneLine(config.role)}` : '',
    config.focus ? `- Candidate asked to focus on: ${oneLine(config.focus)}` : '',
  ].filter(Boolean);

  const sections = [
    persona,
    playbookFor(config.type, config.level),
    `# This interview\n${facts.join('\n')}`,
    brief?.trim() ? `# What you know about the candidate\n${brief.trim()}` : '',
    resumeMd?.trim() ? `# Candidate resume (condensed)\n${resumeMd.trim()}` : '',
  ];
  return sections.filter(Boolean).join('\n\n') + '\n';
}

/** The body of one `## Heading` section of a type's playbook ('' if missing). */
export function playbookSection(type: InterviewType, heading: string): string {
  const lines = PLAYBOOKS[type].split('\n');
  const start = lines.findIndex((l) => l.trim().toLowerCase() === `## ${heading.toLowerCase()}`);
  if (start === -1) return '';
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines
    .slice(start + 1, end === -1 ? undefined : end)
    .join('\n')
    .trim();
}

/** Rubric dimensions of a type, from its playbook ("a · b · c"). */
export function rubricFor(type: InterviewType): string[] {
  return playbookSection(type, 'Rubric')
    .split('·')
    .map((d) => d.trim())
    .filter(Boolean);
}

/** What the playbook expects at this level (one line), or ''. */
export function levelBar(type: InterviewType, level: Level): string {
  const line = playbookSection(type, 'Level')
    .split('\n')
    .find((l) => l.startsWith(`- ${level}:`));
  return line ? line.slice(`- ${level}:`.length).trim() : '';
}

/** Whether this interview should carry the condensed resume in its prompt. */
export function usesResume(type: InterviewType): boolean {
  return type === 'resume' || type === 'mixed';
}

/** Rough token estimate (≈ 4 chars per token for English prose). */
export const estimateTokens = (s: string) => Math.ceil(s.length / 4);
