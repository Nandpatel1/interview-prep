import fs from 'node:fs';
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import { DEFAULT_VOICE, VOICE_SPEED, VOICES } from '@ip/shared';
import { speakQuery } from '../voice/tts.js';
import type { AppDeps } from '../app.js';
import { settingsRepo } from '../db/repos/settings.js';

const SAMPLE_TEXT =
  "Hi, I'm Alex. I'll be your interviewer today. If you can hear me clearly, you're all set.";

/**
 * Sound check (F2.1) and Settings preview (F7.2): a short sample. Synthesised once per voice+speed
 * and cached on disk, so repeated checks cost nothing. The Deepgram key stays on the server.
 */
export const voiceRoutes =
  (deps: AppDeps): FastifyPluginAsync =>
  async (app) => {
    const settings = settingsRepo(deps.db);
    const dir = path.join(deps.config.dataDir, 'voice-samples');

    app.get<{ Querystring: { voice?: string; speed?: string } }>('/voice/sample', async (req, reply) => {
      const current = settings.get();
      // Settings previews a voice/speed before saving it; the sound check uses the saved one.
      const voice = req.query.voice ?? (current.voice || DEFAULT_VOICE);
      const speed = req.query.speed !== undefined ? Number(req.query.speed) : current.voiceSpeed;
      if (!VOICES.some((v) => v.id === voice) && !/^aura-2-[a-z]+-[a-z]{2}$/.test(voice))
        return reply.code(400).send({ error: 'bad voice' });
      if (!(speed >= VOICE_SPEED.min && speed <= VOICE_SPEED.max))
        return reply.code(400).send({ error: 'bad speed' });
      const rounded = Math.round(speed * 100) / 100;
      if (deps.config.fake?.voice) return reply.header('Content-Type', 'audio/wav').send(silentWav());
      if (!deps.config.deepgramApiKey)
        return reply.code(503).send({ error: 'No Deepgram key is set up, so the voice can’t play yet.' });
      const file = path.join(dir, rounded === 1 ? `${voice}.mp3` : `${voice}@${rounded}.mp3`);
      if (!fs.existsSync(file)) {
        const res = await fetch(
          `https://api.deepgram.com/v1/speak?${speakQuery(voice, rounded)}&encoding=mp3`,
          {
            method: 'POST',
            headers: {
              Authorization: `Token ${deps.config.deepgramApiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ text: SAMPLE_TEXT }),
          },
        ).catch(() => null);
        if (res?.status === 401)
          return reply
            .code(502)
            .send({ error: 'Deepgram rejected the API key. Check DEEPGRAM_API_KEY in .env.' });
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

/** 0.3 s of silence (fake voice mode, F7.7). */
function silentWav(): Buffer {
  const rate = 8000;
  const data = Math.round(rate * 0.3) * 2;
  const b = Buffer.alloc(44 + data);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + data, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); // PCM
  b.writeUInt16LE(1, 22); // mono
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(data, 40);
  return b;
}
