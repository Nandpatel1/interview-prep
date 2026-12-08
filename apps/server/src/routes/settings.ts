import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  EFFORTS,
  INTERVIEWER_MODELS,
  LEVELS,
  PTT_MODES,
  VOICE_SPEED,
  VOICES,
  type AppSettings,
} from '@ip/shared';
import type { AppDeps } from '../app.js';
import { settingsRepo } from '../db/repos/settings.js';

/** Modifiers then one key, e.g. "Alt+Space", "Meta+Shift+K", "F8". */
const COMBO = /^((Alt|Ctrl|Meta|Shift)\+){0,3}[A-Za-z0-9]{1,12}$/;

const Patch = z
  .object({
    voice: z.enum(VOICES.map((v) => v.id) as [string, ...string[]]),
    voiceSpeed: z
      .number()
      .min(VOICE_SPEED.min)
      .max(VOICE_SPEED.max)
      .transform((n) => Math.round(n * 100) / 100),
    pttKey: z.string().regex(COMBO, 'Not a valid shortcut'),
    pttMode: z.enum(PTT_MODES),
    micDeviceId: z.string().max(512).nullable(),
    defaultDurationMin: z.number().int().min(5).max(120),
    defaultLevel: z.enum(LEVELS),
    interviewerModel: z.enum(INTERVIEWER_MODELS),
    interviewerEffort: z.enum(EFFORTS),
    deepgramCreditUsd: z.number().min(0).max(100_000),
    onboarded: z.boolean(),
  })
  .partial()
  .strict();

/**
 * App settings (F7.2). Voice, speed, model and effort apply to interviews whose room opens after
 * the change; an open room keeps what it started with (its prompt cache and voice socket).
 */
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
