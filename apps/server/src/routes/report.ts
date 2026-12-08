import type { FastifyPluginAsync } from 'fastify';
import type { EvaluationStatus, ReportResponse } from '@ip/shared';
import type { AppDeps } from '../app.js';
import { repos as makeRepos } from '../db/repos/index.js';
import { toInfo } from '../db/repos/interviews.js';
import { canTransition } from '../interview/state.js';
import { usageFor } from '../stats/usage.js';

type P = { Params: { id: string } };

/** Interviewer turns that ask something: the question count before the scorecard exists. */
const isQuestion = (t: { role: string; text: string }) => t.role === 'interviewer' && t.text.includes('?');

/**
 * The report (F4.3) and the post-interview actions: retry a failed evaluation (F4.1) and
 * "Not now" (F4.4), which closes the interview.
 */
export const reportRoutes =
  ({ db, evaluations, sessions }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    const r = makeRepos(db);
    const status = (id: string): EvaluationStatus => evaluations?.status(id) ?? { state: 'pending' };

    app.get<P>('/interviews/:id/report', async (req, reply): Promise<ReportResponse | void> => {
      const { id } = req.params;
      const row = r.interviews.get(id);
      if (!row) return reply.code(404).send({ error: 'not found' });
      // Viewing a finished interview that isn't scored yet starts the evaluation (e.g. after a restart).
      const evaluation = row.status === 'evaluating' ? (evaluations?.ensure(id) ?? status(id)) : status(id);
      const saved = r.evaluations.get(id);
      const log = r.turns.log(id, 'interview');
      const started = row.startedAt ? Date.parse(row.startedAt) : null;
      const ended = row.endedAt ? Date.parse(row.endedAt) : null;
      return {
        interview: toInfo(r.interviews.get(id) ?? row),
        evaluation,
        report: saved?.report ?? null,
        evaluatedAt: saved?.createdAt ?? null,
        transcript: r.turns.transcript(id, 'interview'),
        discussion: r.turns.transcript(id, 'debrief'),
        takeaways: row.debriefMd,
        board: r.board.list(id),
        stats: {
          durationMs: started && ended ? ended - started : null,
          questions:
            saved && !saved.report.insufficient
              ? saved.report.questions.length
              : log.filter(isQuestion).length,
          hints: log.filter((t) => t.role === 'system' && t.text === '(hint given)').length,
        },
        usage: usageFor(db, id),
        brief: row.briefMd,
      };
    });

    app.post<P>('/interviews/:id/evaluate', async (req, reply) => {
      const row = r.interviews.get(req.params.id);
      if (!row) return reply.code(404).send({ error: 'not found' });
      if (row.status !== 'evaluating')
        return reply.code(409).send({ error: 'This interview is not waiting for an evaluation.' });
      if (!evaluations) return reply.code(503).send({ error: 'Evaluation is not available.' });
      return evaluations.retry(row.id);
    });

    // "Not now" on the discussion offer: the interview is done; the discussion stays available.
    app.post<P>('/interviews/:id/close', async (req, reply) => {
      const row = r.interviews.get(req.params.id);
      if (!row) return reply.code(404).send({ error: 'not found' });
      if (row.status !== 'closed') {
        if (!canTransition(row.status, 'closed'))
          return reply.code(409).send({ error: "The interview can't be closed right now." });
        r.interviews.setStatus(row.id, 'closed');
        sessions?.refresh(row.id);
      }
      return toInfo(r.interviews.get(row.id)!);
    });
  };
