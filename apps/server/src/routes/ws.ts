import type { FastifyPluginAsync } from 'fastify';
import type { AppDeps } from '../app.js';

/** Placeholder socket; the interview protocol (architecture.md §8) arrives in Phase 1. */
export const wsRoutes =
  (_deps: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get('/ws', { websocket: true }, (socket) => {
      socket.send(JSON.stringify({ type: 'hello' }));
    });
  };
