import Fastify from 'fastify';
import websocket from '@fastify/websocket';
import type { Database } from 'better-sqlite3';
import type { Config } from './config.js';
import { healthRoutes } from './routes/health.js';
import { wsRoutes } from './routes/ws.js';

export interface AppDeps {
  config: Config;
  db: Database;
}

export async function buildApp(deps: AppDeps, opts: { logger?: boolean } = {}) {
  const app = Fastify({
    // Quiet by default: warnings and errors only (per-request lines are info level).
    logger: opts.logger ? { level: 'warn', redact: ['req.headers.authorization'] } : false,
  });
  await app.register(websocket);
  await app.register(healthRoutes(deps), { prefix: '/api' });
  await app.register(wsRoutes(deps));
  return app;
}
