import type { FastifyPluginAsync } from 'fastify';
import type { HealthResponse } from '@ip/shared';
import type { AppDeps } from '../app.js';

export const APP_VERSION = '0.1.0';

export const healthRoutes =
  (deps: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get('/health', async (): Promise<HealthResponse> => ({
      ok: true,
      version: APP_VERSION,
      deepgramConfigured: deps.config.deepgramApiKey.length > 0 || Boolean(deps.config.fake?.voice),
    }));
  };
