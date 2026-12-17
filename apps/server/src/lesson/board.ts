import type { LessonPlan, QuizContent, WalkthroughFrame } from '@ip/shared';

/** A frame as the teacher writes it: kind and content may be left out to reuse the previous ones. */
export interface FrameInput {
  caption: string;
  kind?: WalkthroughFrame['kind'];
  content?: string;
  language?: string;
  highlight?: (string | number)[];
}

const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/**
 * Fills each frame's missing kind/content/language from the frame before it (F8.3), so "same
 * diagram, highlight B" costs the teacher a few tokens. Stored resolved, so the browser needs no
 * logic. Returns an error message for the teacher when the first frame has nothing to show.
 */
export function resolveFrames(frames: FrameInput[]): WalkthroughFrame[] | string {
  const first = frames[0];
  if (!first?.kind || !first.content?.trim()) return 'The first frame needs both kind and content.';
  const out: WalkthroughFrame[] = [];
  let prev: WalkthroughFrame | null = null;
  for (const f of frames) {
    const kind = f.kind ?? prev!.kind;
    // A new kind without content can't reuse content of another kind.
    const sameKind = prev?.kind === kind;
    const content = f.content?.trim() ? f.content : sameKind ? prev!.content : null;
    if (content === null) return `Frame ${out.length + 1} changes the kind, so it needs content.`;
    const language = f.language ?? (sameKind && !f.content ? prev!.language : undefined);
    const frame: WalkthroughFrame = {
      caption: f.caption,
      kind,
      content,
      ...(language ? { language } : {}),
      ...(f.highlight?.length ? { highlight: f.highlight } : {}),
    };
    out.push(frame);
    prev = frame;
  }
  return out;
}

/** Validates a quiz from the teacher; an error message when it can't be shown. */
export function makeQuiz(q: Omit<QuizContent, 'picked'>): QuizContent | string {
  const options = q.options.map((o) => o.trim()).filter(Boolean);
  if (options.length < 2) return 'A quiz needs at least two options.';
  if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= options.length)
    return `answer must be the 0-based index of the right option (0–${options.length - 1}).`;
  return { question: q.question.trim(), options, answer: q.answer, explain: q.explain.trim() };
}

/** The one-line note the teacher gets when the learner answers a quiz. */
export function quizNote(q: QuizContent, picked: number): string {
  const right = picked === q.answer;
  const verdict = right ? 'right' : `wrong; the answer is "${clip(q.options[q.answer] ?? '', 70)}"`;
  return `(quiz "${clip(q.question, 90)}": picked "${clip(q.options[picked] ?? '', 70)}" — ${verdict})`;
}

/**
 * Applies a `lesson_plan` call: new steps replace the roadmap, `current` moves the marker.
 * Returns an error message when there is no roadmap to move along yet.
 */
export function nextPlan(
  existing: LessonPlan | null,
  input: { steps?: string[]; current: number },
): LessonPlan | string {
  const steps = input.steps?.map((s) => clip(s, 80)).filter(Boolean) ?? existing?.steps;
  if (!steps?.length) return 'Give the steps first (steps: ["…", "…"]).';
  return { steps, current: Math.max(0, Math.min(steps.length - 1, Math.round(input.current))) };
}

/** The roadmap in one line (compaction preamble). */
export const planLine = (p: LessonPlan) =>
  `Roadmap: ${p.steps.map((s, i) => `${i + 1}. ${s}${i < p.current ? ' (done)' : i === p.current ? ' (current)' : ''}`).join(' · ')}`;
