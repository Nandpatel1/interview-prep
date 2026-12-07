import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { AppSettings } from '@ip/shared';
import type { AppDeps } from '../app.js';
import { settingsRepo } from '../db/repos/settings.js';

const Patch = z
  .object({
    voice: z.string().regex(/^aura-2-[a-z]+-[a-z]{2}$/),
    pttKey: z.string().min(1).max(40),
    micDeviceId: z.string().max(512).nullable(),
    defaultDurationMin: z.number().int().min(5).max(120),
  })
  .partial()
  .strict();

export const settingsRoutes =
  (deps: AppDeps): FastifyPluginAsync =>
  async (app) => {
    const repo = settingsRepo(deps.db);
    app.get('/settings', async (): Promise<AppSettings> => repo.get());
    app.patch('/settings', async (req, reply) => {
      const parsed = Patch.safeParse(req.body);
      if (!parsed.success)
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid' });
      return repo.update(parsed.data);
    });
  };
