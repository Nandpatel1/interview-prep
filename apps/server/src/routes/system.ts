import type { FastifyPluginAsync } from 'fastify';
import type { SystemStatus } from '@ip/shared';
import type { AppDeps } from '../app.js';
import { liveChecks, okChecks } from '../system/checks.js';

const CACHE_MS = 60_000;

/** Prerequisites for the welcome screen, the ready step and Settings (F7.2/F7.3/F7.6). */
export const systemRoutes =
  (deps: AppDeps): FastifyPluginAsync =>
  async (app) => {
    const checks =
      deps.checks ??
      (deps.config.fake?.claude && deps.config.fake.voice
        ? okChecks
        : liveChecks(deps.config.deepgramApiKey));
    let cached: { at: number; status: Promise<SystemStatus> } | null = null;

    const run = async (): Promise<SystemStatus> => {
      const [deepgram, claude] = await Promise.all([checks.deepgram(), checks.claude()]);
      return { deepgram, claude, checkedAt: new Date().toISOString() };
    };

    app.get<{ Querystring: { refresh?: string } }>('/status', async (req) => {
      const fresh = cached && Date.now() - cached.at < CACHE_MS;
      if (!fresh || req.query.refresh === '1') {
        const status = run();
        cached = { at: Date.now(), status };
        // A failed run shouldn't be served from the cache.
        status.catch(() => (cached = null));
      }
      return cached!.status;
    });
  };
