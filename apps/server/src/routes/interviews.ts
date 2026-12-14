import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  EFFORTS,
  INTERVIEW_TYPES,
  INTERVIEWER_MODELS,
  LEVELS,
  type InterviewConfig,
  type InterviewInfo,
} from '@ip/shared';
import type { AppDeps } from '../app.js';
import { repos as makeRepos } from '../db/repos/index.js';
import { toInfo } from '../db/repos/interviews.js';
import { defaultInterviewer } from '../interview/interviewer.js';

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined);

const Create = z.object({
  config: z
    .object({
      type: z.enum(INTERVIEW_TYPES),
      level: z.enum(LEVELS),
      durationMin: z.number().int().min(5).max(120),
      tech: text(80),
      role: text(120),
      focus: text(300),
      /** Who takes the interview; the Settings default when left out. */
      interviewer: z
        .object({ model: z.enum(INTERVIEWER_MODELS), effort: z.enum(EFFORTS) })
        .strict()
        .optional(),
    })
    .strict(),
});

/** Interviews (F2.1): create from the setup screen, read for the room and the dashboard. */
export const interviewRoutes =
  (deps: AppDeps): FastifyPluginAsync =>
  async (app) => {
    const r = makeRepos(deps.db);

    app.post('/interviews', async (req, reply): Promise<InterviewInfo | void> => {
      const parsed = Create.safeParse(req.body);
      if (!parsed.success)
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid' });
      const c = parsed.data.config;
      if (c.type === 'tech' && !c.tech) return reply.code(400).send({ error: 'Pick a technology.' });
      // Stored with the interview, so a later Settings change never switches a live interviewer.
      const config: InterviewConfig = {
        ...c,
        interviewer: c.interviewer ?? defaultInterviewer(r.settings.get()),
      };
      if (c.type !== 'tech') delete config.tech;
      const resume = r.resumes.active();
      if (c.type === 'resume' && !resume) return reply.code(400).send({ error: 'Add a resume first.' });
      if ((c.type === 'resume' || c.type === 'mixed') && resume) config.resumeId = resume.id;
      return toInfo(r.interviews.create(config));
    });

    app.get('/interviews/last-config', async () => r.interviews.lastConfig() ?? null);

    app.get('/interviews/active', async () => r.interviews.active().map(toInfo));

    app.get('/interviews/:id', async (req, reply) => {
      const row = r.interviews.get((req.params as { id: string }).id);
      return row ? toInfo(row) : reply.code(404).send({ error: 'not found' });
    });
  };
