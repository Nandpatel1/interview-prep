import fs from 'node:fs';
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import { DEFAULT_VOICE } from '@ip/shared';
import type { AppDeps } from '../app.js';
import { settingsRepo } from '../db/repos/settings.js';

const SAMPLE_TEXT =
  "Hi, I'm Alex. I'll be your interviewer today. If you can hear me clearly, you're all set.";

/**
 * Sound check (F2.1): a short sample in the chosen voice. Synthesised once per voice with Aura-2
 * and cached on disk, so repeated checks cost nothing. The Deepgram key stays on the server.
 */
export const voiceRoutes =
  (deps: AppDeps): FastifyPluginAsync =>
  async (app) => {
    const settings = settingsRepo(deps.db);
    const dir = path.join(deps.config.dataDir, 'voice-samples');

    app.get('/voice/sample', async (_req, reply) => {
      const voice = settings.get().voice || DEFAULT_VOICE;
      if (!/^aura-2-[a-z]+-[a-z]{2}$/.test(voice)) return reply.code(400).send({ error: 'bad voice' });
      const file = path.join(dir, `${voice}.mp3`);
      if (!fs.existsSync(file)) {
        const res = await fetch(`https://api.deepgram.com/v1/speak?model=${voice}&encoding=mp3`, {
          method: 'POST',
          headers: {
            Authorization: `Token ${deps.config.deepgramApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ text: SAMPLE_TEXT }),
        }).catch(() => null);
        if (!res?.ok)
          return reply.code(502).send({ error: 'Voice service unavailable. Check your connection.' });
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      }
      return reply
        .header('Content-Type', 'audio/mpeg')
        .header('Cache-Control', 'no-store')
        .send(fs.readFileSync(file));
    });
  };
