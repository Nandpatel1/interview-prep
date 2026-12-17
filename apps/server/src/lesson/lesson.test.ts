import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { LEVELS, type EvaluationReport, type LessonSpec } from '@ip/shared';
import { filterTags } from '../interview/tags.js';
import { estimateTokens, buildSystemPrompt } from '../interview/prompt.js';
import { interviewTools, toolGuide, toolsFor, type InterviewToolHandlers } from '../interview/tools.js';
import { AGAIN_DELAY_MS, schedule } from '../db/repos/cards.js';
import { makeQuiz, nextPlan, planLine, quizNote, resolveFrames } from './board.js';
import { buildLessonPrompt, memoryNote, sourceExcerpt, SOURCE_MAX_TOKENS } from './prompt.js';
import { extractHtml } from './demo.js';
import { parseNotes } from './notes.js';

const DAY = 86_400_000;

describe('filterTags (F8.3)', () => {
  it('strips [step N] and records where in the text it sat', () => {
    expect(filterTags('', 'First this. [step 2] Then that.')).toEqual({
      text: 'First this. Then that.',
      hold: '',
      hint: false,
      cues: [{ at: 'First this. '.length, step: 2 }],
    });
  });

  it('holds back a tag split across deltas and resolves it with the next one', () => {
    const a = filterTags('', 'Look here [ste');
    expect(a).toMatchObject({ text: 'Look here ', hold: '[ste', cues: [] });
    const b = filterTags(a.hold, 'p 3]now.');
    expect(b).toMatchObject({ text: 'now.', hold: '', cues: [{ at: 0, step: 3 }] });
  });

  it('lets ordinary brackets through and still handles [hint]', () => {
    expect(filterTags('', 'arr[0] and [x]').text).toBe('arr[0] and [x]');
    expect(filterTags('', 'Look at [').hold).toBe('[');
    expect(filterTags('', '[Hint] Try a map.')).toMatchObject({ text: 'Try a map.', hint: true });
    expect(filterTags('', '[STEP 12]x').cues).toEqual([{ at: 0, step: 12 }]);
  });
});

describe('lesson board helpers (F8.3)', () => {
  it('walkthrough frames reuse the previous content and language when left out', () => {
    const frames = resolveFrames([
      { caption: 'The loop', kind: 'code', language: 'java', content: 'for (;;) {}', highlight: [1] },
      { caption: 'Same, line 1 again' },
      { caption: 'Now as a picture', kind: 'mermaid', content: 'flowchart LR\n A-->B' },
      { caption: 'B lit up', highlight: ['B'] },
    ]);
    expect(Array.isArray(frames)).toBe(true);
    const f = frames as Exclude<typeof frames, string>;
    expect(f[1]).toEqual({ caption: 'Same, line 1 again', kind: 'code', content: 'for (;;) {}', language: 'java' });
    expect(f[3]).toMatchObject({ kind: 'mermaid', content: 'flowchart LR\n A-->B', highlight: ['B'] });
    expect(f[3]).not.toHaveProperty('language');
  });

  it('explains what is wrong instead of showing a broken walkthrough', () => {
    expect(resolveFrames([{ caption: 'nothing' }])).toMatch(/first frame/);
    expect(
      resolveFrames([
        { caption: 'a', kind: 'text', content: 'x' },
        { caption: 'b', kind: 'code' },
      ]),
    ).toMatch(/Frame 2 changes the kind/);
  });

  it('quizzes are validated and answers become one short note', () => {
    expect(makeQuiz({ question: 'Q?', options: ['a', ' '], answer: 0, explain: '' })).toMatch(/two options/);
    expect(makeQuiz({ question: 'Q?', options: ['a', 'b'], answer: 2, explain: '' })).toMatch(/0-based/);
    const q = makeQuiz({ question: ' Which? ', options: ['Left', 'Right'], answer: 1, explain: 'Because.' });
    expect(q).toEqual({ question: 'Which?', options: ['Left', 'Right'], answer: 1, explain: 'Because.' });
    if (typeof q === 'string') throw new Error(q);
    expect(quizNote(q, 1)).toBe('(quiz "Which?": picked "Right" — right)');
    expect(quizNote(q, 0)).toBe('(quiz "Which?": picked "Left" — wrong; the answer is "Right")');
  });

  it('the roadmap is set once, then moved along', () => {
    expect(nextPlan(null, { current: 0 })).toMatch(/steps first/);
    const p = nextPlan(null, { steps: ['Why', 'How', 'Practice'], current: 0 });
    expect(p).toEqual({ steps: ['Why', 'How', 'Practice'], current: 0 });
    const moved = nextPlan(p as Exclude<typeof p, string>, { current: 7 });
    expect(moved).toEqual({ steps: ['Why', 'How', 'Practice'], current: 2 });
    expect(planLine({ steps: ['Why', 'How'], current: 1 })).toBe('Roadmap: 1. Why (done) · 2. How (current)');
  });
});

describe('flashcard scheduling (F8.6)', () => {
  const now = Date.parse('2026-12-10T09:00:00Z');
  it('"Got it" climbs the Leitner boxes: 3, 7, 16, 35 days, then stays at 35', () => {
    const days = (box: number) => (Date.parse(schedule(box, 'good', now).dueAt) - now) / DAY;
    expect([1, 2, 3, 4, 5].map((b) => [schedule(b, 'good', now).box, days(b)])).toEqual([
      [2, 3],
      [3, 7],
      [4, 16],
      [5, 35],
      [5, 35],
    ]);
  });
  it('"Again" drops back to box 1, due in a few minutes', () => {
    expect(schedule(4, 'again', now)).toEqual({ box: 1, dueAt: new Date(now + AGAIN_DELAY_MS).toISOString() });
  });
});

const SPEC: LessonSpec = { topic: 'Consistent hashing', known: 'basics', goal: 'interview' };
const handlers = {} as InterviewToolHandlers;

/** What a tool definition costs in the prefix: name + description + JSON schema. */
function toolTokens(phase: 'interview' | 'lesson'): number {
  const { tools } = interviewTools('hld', handlers, phase, { memory: phase === 'interview' });
  return tools.reduce(
    (sum, t) =>
      sum +
      estimateTokens(
        t.name + t.description + JSON.stringify(z.toJSONSchema(z.object(t.inputSchema as z.ZodRawShape))),
      ),
    0,
  );
}

describe('lesson prompt (F8.2)', () => {
  const guide = toolGuide('mixed', 'lesson');

  it('has the lesson tools and no recall_memory', () => {
    expect(toolsFor('mixed', 'lesson')).toEqual([
      'show_on_board',
      'walkthrough',
      'quiz',
      'lesson_plan',
      'build_demo',
      'read_workspace',
      'seed_workspace',
      'end_lesson',
    ]);
    expect(toolsFor('mixed', 'lesson', { memory: true })).not.toContain('recall_memory');
    expect(guide.every((l) => l.length > 0)).toBe(true);
  });

  it('is byte-identical for the same inputs and has no unfilled placeholders', () => {
    const inputs = { spec: SPEC, durationMin: 20, level: 'senior' as const, toolGuide: guide, memory: 'Profile:\nx' };
    const a = buildLessonPrompt(inputs);
    expect(buildLessonPrompt({ ...inputs, spec: { ...SPEC }, toolGuide: [...guide] })).toBe(a);
    expect(a).not.toMatch(/\{\{/);
    expect(a).toContain('- Topic: Consistent hashing');
    expect(a).toContain("- Level they're aiming for: senior");
    expect(a).toContain('- end_lesson:');
    expect(a.indexOf('# This lesson')).toBeLessThan(a.indexOf('# From earlier sessions'));
    // Level only matters for interview prep.
    expect(buildLessonPrompt({ ...inputs, spec: { ...SPEC, goal: 'understand' } })).not.toContain('Level');
  });

  it('keeps the whole per-turn prefix (prompt + tool schemas) inside the budget', () => {
    const full = buildLessonPrompt({
      spec: { ...SPEC, focus: 'what happens when a node fails, and virtual nodes', sourceInterviewId: 'x' },
      durationMin: 45,
      level: 'staff',
      toolGuide: guide,
      memory: 'm '.repeat(450), // ~300 tokens
      source: 's '.repeat(1_800), // ~1.2k tokens
    });
    const prompt = estimateTokens(full);
    const tools = toolTokens('lesson');
    // Same order of size as an interview's prefix (architecture §4: ≤ ~5.5k).
    expect(prompt).toBeLessThan(4_200);
    expect(prompt + tools).toBeLessThan(5_500);
    const bare = estimateTokens(buildLessonPrompt({ spec: SPEC, durationMin: 20, level: 'mid', toolGuide: guide }));
    expect(bare).toBeLessThan(2_800);
    for (const level of LEVELS) expect(buildLessonPrompt({ spec: SPEC, durationMin: 20, level, toolGuide: guide })).toContain(level);
    // The interview prefix is untouched by Phase 8.
    const interview = buildSystemPrompt({
      config: { type: 'hld', level: 'senior', durationMin: 45 },
      toolGuide: toolGuide('hld', 'interview', { memory: true }),
    });
    expect(interview).not.toMatch(/walkthrough|\[step/);
  });

  it('memory and source notes stay inside their budgets', () => {
    const report = {
      overall: 52,
      summary: 'Solid start, shaky on partitioning. '.repeat(10),
      dimensions: Array.from({ length: 6 }, (_, i) => ({
        name: `Dim ${i}`,
        score: (i % 3) + 1,
        evidence: 'They said something vague about partitioning. '.repeat(8),
        advice: 'Practise explaining the ring. '.repeat(6),
      })),
      questions: Array.from({ length: 8 }, (_, i) => ({
        question: `Question ${i}: how do you partition a cache across nodes?`,
        answerQuality: (i % 3) + 1,
        notes: 'Missed rebalancing. '.repeat(15),
        idealAnswerSketch: 'Consistent hashing with virtual nodes. '.repeat(15),
      })),
      studyTopics: ['Consistent hashing', 'Replication'],
    } as unknown as EvaluationReport;
    const src = sourceExcerpt(report, { type: 'hld', level: 'senior' }, '2026-12-01T10:00:00Z');
    expect(estimateTokens(src)).toBeLessThanOrEqual(SOURCE_MAX_TOKENS);
    expect(src).toMatch(/^System design interview|Weak areas/m);
    expect(src).toContain('Study next: Consistent hashing; Replication');

    const mem = memoryNote({
      profile: Array.from({ length: 40 }, (_, i) => `- fact ${i} about how they learn and what they know`).join('\n'),
      weaknesses: ['Partitioning', 'Back-of-envelope numbers'],
      pastLessons: [{ topic: 'Sharding', at: '2026-11-20T10:00:00Z' }],
    });
    expect(estimateTokens(mem)).toBeLessThanOrEqual(300);
    expect(mem).toContain('Already had a lesson on "Sharding" (Nov 20)');
    expect(memoryNote({ profile: '', weaknesses: [], pastLessons: [] })).toBe('');
  });
});

describe('demo HTML and notes parsing', () => {
  it('pulls the document out of a fenced answer and rejects non-HTML', () => {
    const html = '<!doctype html><html><body><button>Go</button></body></html>';
    expect(extractHtml(`Here you go:\n\`\`\`html\n${html}\n\`\`\`\nEnjoy!`)).toBe(html);
    expect(extractHtml(`Sure! ${html} hope it helps`)).toBe(html);
    expect(extractHtml('I cannot build that.')).toBeNull();
  });

  it('parses notes + cards, tolerating chatter around the JSON', () => {
    const cards = Array.from({ length: 14 }, (_, i) => ({ front: `Why ${i}?`, back: 'Because.' }));
    const out = parseNotes(`Here:\n${JSON.stringify({ notes: ' **Key ideas**\n- a ', cards })}`);
    expect(out.notes).toBe('**Key ideas**\n- a');
    expect(out.cards).toHaveLength(10);
    expect(() => parseNotes('no json')).toThrow();
  });
});
