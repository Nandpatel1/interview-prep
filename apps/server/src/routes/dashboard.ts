import type { FastifyPluginAsync } from 'fastify';
import {
  INTERVIEW_TYPES,
  type DashboardResponse,
  type HistoryItem,
  type InterviewType,
  type TypeProgressResponse,
  type UsageResponse,
} from '@ip/shared';
import type { AppDeps } from '../app.js';
import { repos as makeRepos } from '../db/repos/index.js';
import {
  dimensionAverages,
  headlineStats,
  historyItems,
  isFinished,
  scorePoints,
  typeSummaries,
  typeSummary,
} from '../stats/progress.js';
import { usageReport } from '../stats/usage.js';
import { combinedWeakAreas, evaluationWeakAreas, memoryWeakAreas } from '../stats/weakAreas.js';

const WEAK_AREAS = 5;

/** Dashboard (F5.1), progress per type (F5.2), history (F5.3), weak areas (F5.4), usage (F5.6). */
export const dashboardRoutes =
  (deps: AppDeps): FastifyPluginAsync =>
  async (app) => {
    const r = makeRepos(deps.db);
    const weakAreas =
      deps.weakAreas ??
      combinedWeakAreas(
        memoryWeakAreas(r),
        evaluationWeakAreas(() => r.history.all()),
      );
    const usage = () => usageReport(deps.db, { startUsd: r.settings.get().deepgramCreditUsd });

    app.get('/dashboard', async (): Promise<DashboardResponse> => {
      const all = r.history.all();
      const u = usage();
      return {
        stats: headlineStats(all),
        types: typeSummaries(all),
        weakAreas: weakAreas.top(WEAK_AREAS),
        usage: {
          remainingUsd: u.credit.remainingUsd,
          startUsd: u.credit.startUsd,
          cacheEfficiency: u.allTime.cacheEfficiency,
        },
      };
    });

    app.get<{ Params: { type: string } }>(
      '/progress/:type',
      async (req, reply): Promise<TypeProgressResponse | void> => {
        const type = req.params.type as InterviewType;
        if (!INTERVIEW_TYPES.includes(type)) return reply.code(404).send({ error: 'unknown type' });
        const list = r.history.all().filter((s) => isFinished(s) && s.row.config.type === type);
        return {
          summary: typeSummary(type, list),
          points: scorePoints(list),
          dimensions: dimensionAverages(type, list),
        };
      },
    );

    app.get('/history', async (): Promise<HistoryItem[]> => historyItems(r.history.all()));

    app.get('/usage', async (): Promise<UsageResponse> => usage());
  };
