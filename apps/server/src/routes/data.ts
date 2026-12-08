import type { FastifyPluginAsync } from 'fastify';
import type { DataInfo } from '@ip/shared';
import type { AppDeps } from '../app.js';
import { z } from 'zod';
import { dataInfo, deleteAllData, deleteInterview, exportAll } from '../stats/data.js';
import { APP_VERSION } from './health.js';

export const DELETE_ALL_PHRASE = 'delete everything';

/** Data management (F5.5): delete an interview, export everything, where the data lives. */
export const dataRoutes =
  ({ db, config, sessions, evaluations, memory }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.delete<{ Params: { id: string } }>('/interviews/:id', async (req, reply) => {
      const { id } = req.params;
      if (sessions?.isAttached(id))
        return reply.code(409).send({ error: 'This interview is open in the room. Leave it first.' });
      if (evaluations?.isRunning(id))
        return reply
          .code(409)
          .send({ error: 'This interview is being scored. Try again once the report is ready.' });
      sessions?.drop(id);
      if (!deleteInterview(db, config.dataDir, id)) return reply.code(404).send({ error: 'not found' });
      evaluations?.forget(id);
      return { ok: true };
    });

    app.get('/data', async (): Promise<DataInfo> => dataInfo(db, config.dataDir));

    // F7.2 "Delete all data": typed confirmation, and nothing may be running.
    app.post('/data/delete-all', async (req, reply) => {
      if (!z.object({ confirm: z.literal(DELETE_ALL_PHRASE) }).safeParse(req.body).success)
        return reply.code(400).send({ error: `Type "${DELETE_ALL_PHRASE}" to confirm.` });
      if (sessions?.anyAttached())
        return reply.code(409).send({ error: 'An interview is open in another tab. Close it first.' });
      if (evaluations?.anyRunning() || (memory?.writing ?? 0) > 0)
        return reply
          .code(409)
          .send({ error: 'An interview is being scored or saved to memory. Try again in a minute.' });
      sessions?.disposeAll();
      deleteAllData(db, config.dataDir);
      return dataInfo(db, config.dataDir);
    });

    app.get('/export', async (_req, reply) => {
      const day = new Date().toISOString().slice(0, 10);
      return reply
        .header('Content-Type', 'application/json; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="interview-prep-${day}.json"`)
        .send(JSON.stringify(exportAll(db, config.dataDir, APP_VERSION), null, 2));
    });
  };
