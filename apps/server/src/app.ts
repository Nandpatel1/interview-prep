import Fastify from 'fastify';
import websocket from '@fastify/websocket';
import type { Database } from 'better-sqlite3';
import type { Config } from './config.js';
import { healthRoutes } from './routes/health.js';
import { wsRoutes } from './routes/ws.js';
import { settingsRoutes } from './routes/settings.js';
import { interviewRoutes } from './routes/interviews.js';
import { resumeRoutes } from './routes/resumes.js';
import { voiceRoutes } from './routes/voice.js';
import { workspaceRoutes } from './routes/workspace.js';
import type { SessionRegistry } from './interview/registry.js';
import type { OneShot } from './claude/oneshot.js';
import type { EvaluationService } from './evaluation/service.js';
import { reportRoutes } from './routes/report.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { dataRoutes } from './routes/data.js';
import type { WeakAreaSource } from './stats/weakAreas.js';
import type { MemoryService } from './memory/service.js';
import { memoryRoutes } from './routes/memory.js';
import { systemRoutes } from './routes/system.js';
import { micTestRoutes } from './routes/micTest.js';
import type { SystemChecks } from './system/checks.js';
import type { LessonService } from './lesson/service.js';
import { lessonRoutes } from './routes/lessons.js';

export interface AppDeps {
  config: Config;
  db: Database;
  /** Live interview sessions. Optional so route tests can build the app without voice/Claude. */
  sessions?: SessionRegistry;
  /** Haiku calls (resume condensing); injectable for tests. */
  oneShot?: OneShot;
  /** Scoring of finished interviews (Phase 4). */
  evaluations?: EvaluationService;
  /** Dashboard weak areas (F5.4); default: memory items, else recent evaluations. */
  weakAreas?: WeakAreaSource;
  /** Memory writing and catch-up (Phase 6). */
  memory?: MemoryService;
  /** Prerequisite checks (Deepgram key, Claude login); injectable for tests. */
  checks?: SystemChecks;
  /** Lesson notes and demos (Phase 8). */
  lessons?: LessonService;
}

export async function buildApp(deps: AppDeps, opts: { logger?: boolean } = {}) {
  const app = Fastify({
    // Quiet by default: warnings and errors only (per-request lines are info level).
    logger: opts.logger ? { level: 'warn', redact: ['req.headers.authorization'] } : false,
  });
  await app.register(websocket);
  await app.register(healthRoutes(deps), { prefix: '/api' });
  await app.register(settingsRoutes(deps), { prefix: '/api' });
  await app.register(interviewRoutes(deps), { prefix: '/api' });
  await app.register(resumeRoutes(deps), { prefix: '/api' });
  await app.register(voiceRoutes(deps), { prefix: '/api' });
  await app.register(workspaceRoutes(deps), { prefix: '/api' });
  await app.register(reportRoutes(deps), { prefix: '/api' });
  await app.register(dashboardRoutes(deps), { prefix: '/api' });
  await app.register(dataRoutes(deps), { prefix: '/api' });
  await app.register(memoryRoutes(deps), { prefix: '/api' });
  await app.register(systemRoutes(deps), { prefix: '/api' });
  await app.register(lessonRoutes(deps), { prefix: '/api' });
  app.addHook('onClose', async () => deps.sessions?.disposeAll());
  await app.register(wsRoutes(deps));
  await app.register(micTestRoutes(deps));
  return app;
}
