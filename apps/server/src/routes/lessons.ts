import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  CARD_RESULTS,
  EFFORTS,
  INTERVIEWER_MODELS,
  LESSON_GOALS,
  LESSON_KNOWN,
  type DueCard,
  type Flashcard,
  type InterviewConfig,
  type InterviewInfo,
  type LessonDetail,
  type LessonSuggestion,
  type LessonSummary,
} from '@ip/shared';
import type { AppDeps } from '../app.js';
import { repos as makeRepos } from '../db/repos/index.js';
import { toInfo } from '../db/repos/interviews.js';
import { defaultInterviewer } from '../interview/interviewer.js';
import { TYPE_LABELS } from '../interview/prompt.js';

const Create = z
  .object({
    topic: z.string().trim().min(2).max(200),
    known: z.enum(LESSON_KNOWN),
    goal: z.enum(LESSON_GOALS),
    minutes: z.number().int().min(5).max(90),
    focus: z
      .string()
      .trim()
      .max(300)
      .optional()
      .transform((v) => v || undefined),
    teacher: z.object({ model: z.enum(INTERVIEWER_MODELS), effort: z.enum(EFFORTS) }).strict().optional(),
    sourceInterviewId: z.string().max(60).optional(),
  })
  .strict();

const Review = z.object({ result: z.enum(CARD_RESULTS) }).strict();

const SUGGESTIONS = 8;
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Lessons and flashcards (Phase 8). */
export const lessonRoutes =
  (deps: AppDeps): FastifyPluginAsync =>
  async (app) => {
    const r = makeRepos(deps.db);

    app.post('/lessons', async (req, reply): Promise<InterviewInfo | void> => {
      const parsed = Create.safeParse(req.body);
      if (!parsed.success)
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid' });
      const b = parsed.data;
      const settings = r.settings.get();
      const source = b.sourceInterviewId ? r.interviews.get(b.sourceInterviewId) : undefined;
      if (b.sourceInterviewId && (!source || source.kind !== 'interview'))
        return reply.code(400).send({ error: 'That interview no longer exists.' });
      const config: InterviewConfig = {
        // The interview it follows up on sets the area and the level; otherwise the defaults.
        type: source?.config.type ?? 'mixed',
        level: source?.config.level ?? settings.defaultLevel,
        durationMin: b.minutes,
        interviewer: b.teacher ?? defaultInterviewer(settings),
        lesson: {
          topic: b.topic,
          known: b.known,
          goal: b.goal,
          ...(b.focus ? { focus: b.focus } : {}),
          ...(source ? { sourceInterviewId: source.id } : {}),
        },
      };
      return toInfo(r.interviews.create(config, undefined, 'lesson'));
    });

    app.get('/lessons', async (): Promise<LessonSummary[]> => {
      const counts = r.cards.counts();
      return r.interviews.lessons().map((l) => {
        const sourceId = l.config.lesson?.sourceInterviewId;
        const source = sourceId ? r.interviews.get(sourceId) : undefined;
        const c = counts.get(l.id);
        return {
          id: l.id,
          topic: l.config.lesson?.topic ?? '',
          status: l.status,
          createdAt: l.createdAt,
          elapsedMs: l.elapsedMs,
          minutes: l.config.durationMin,
          cards: c?.cards ?? 0,
          due: c?.due ?? 0,
          hasNotes: Boolean(l.lessonNotesMd),
          source: source ? { interviewId: source.id, type: source.config.type } : null,
        };
      });
    });

    /** Study topics from recent reports, then remembered weak spots; minus topics already taught. */
    app.get('/lessons/suggestions', async (): Promise<LessonSuggestion[]> => {
      const taught = new Set(r.interviews.lessons().map((l) => norm(l.config.lesson?.topic ?? '')));
      const seen = new Set<string>();
      const out: LessonSuggestion[] = [];
      const push = (s: LessonSuggestion) => {
        const k = norm(s.topic);
        if (!k || seen.has(k) || taught.has(k) || out.length >= SUGGESTIONS) return;
        seen.add(k);
        out.push(s);
      };
      const recent = r.history
        .all()
        .filter((h) => h.overall !== null)
        .reverse()
        .slice(0, 5);
      for (const h of recent) {
        const report = r.evaluations.get(h.row.id)?.report;
        for (const topic of report?.studyTopics.slice(0, 3) ?? [])
          push({
            topic,
            why: `From your ${TYPE_LABELS[h.row.config.type]} interview, ${shortDate(h.at)}`,
            sourceInterviewId: h.row.id,
          });
      }
      for (const w of r.memory
        .items('active')
        .filter((i) => i.kind === 'weakness')
        .sort((a, b) => b.importance - a.importance))
        push({ topic: w.text, why: `A weak spot seen in ${w.evidenceCount} interview${w.evidenceCount === 1 ? '' : 's'}` });
      return out;
    });

    app.get('/lessons/:id', async (req, reply): Promise<LessonDetail | void> => {
      const row = r.interviews.get((req.params as { id: string }).id);
      if (!row || row.kind !== 'lesson') return reply.code(404).send({ error: 'not found' });
      return {
        lesson: toInfo(row),
        elapsedMs: row.elapsedMs,
        plan: row.lessonPlan,
        notes: row.lessonNotesMd,
        notesState: deps.lessons?.notesState(row.id) ?? (row.lessonNotesMd ? 'done' : 'none'),
        cards: r.cards.forLesson(row.id),
      };
    });

    app.get('/cards/due', async (): Promise<DueCard[]> => r.cards.due());

    app.post('/cards/:id/review', async (req, reply): Promise<Flashcard | void> => {
      const parsed = Review.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: 'result must be "again" or "good"' });
      const card = r.cards.review((req.params as { id: string }).id, parsed.data.result);
      return card ?? reply.code(404).send({ error: 'not found' });
    });
  };
