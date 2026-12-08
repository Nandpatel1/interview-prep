import type { FastifyPluginAsync } from 'fastify';
import type { MicTestServerMessage } from '@ip/shared';
import type { AppDeps } from '../app.js';
import { repos as makeRepos } from '../db/repos/index.js';
import { DeepgramStt, type SttProvider, type SttSession } from '../voice/stt.js';
import { fakeStt } from '../fake/providers.js';

/** A test never runs longer than this (a few seconds of Nova-3, ~$0.002). */
const MAX_MS = 15_000;

/**
 * Pre-interview mic test with live captions (F7.3): `/ws/mic-test`. The browser streams 16 kHz
 * PCM like in an interview and sends `{"type":"stop"}`; partial captions come back as it speaks,
 * then the final text. Proves the mic, the key and speech-to-text all work before an interview.
 */
export const micTestRoutes =
  ({ db, config }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    const usage = makeRepos(db).usage;
    const stt: SttProvider | null = config.fake?.voice
      ? fakeStt
      : config.deepgramApiKey
        ? new DeepgramStt(config.deepgramApiKey)
        : null;

    app.get('/ws/mic-test', { websocket: true }, (socket) => {
      const send = (m: MicTestServerMessage) =>
        socket.readyState === socket.OPEN && socket.send(JSON.stringify(m));
      if (!stt) {
        send({ type: 'error', message: 'No Deepgram key is set up, so speech can’t be transcribed yet.' });
        socket.close();
        return;
      }
      let session: SttSession | null = stt.start({
        keyterms: [],
        onPartial: (text) => send({ type: 'partial', text }),
      });
      send({ type: 'ready' });

      const finish = async () => {
        const s = session;
        session = null;
        clearTimeout(cap);
        if (!s) return;
        try {
          const r = await s.finalize();
          if (r.audioSeconds > 0)
            usage.record({ model: 'deepgram-nova-3', sttSeconds: r.audioSeconds, purpose: 'background' });
          send({ type: 'final', text: r.text });
        } catch (err) {
          send({ type: 'error', message: `Speech-to-text failed: ${(err as Error).message}` });
        } finally {
          socket.close();
        }
      };
      const cap = setTimeout(() => void finish(), MAX_MS);

      socket.on('message', (data, isBinary) => {
        if (isBinary) return void session?.pushAudio(data as Buffer);
        void finish();
      });
      socket.on('close', () => {
        clearTimeout(cap);
        session?.cancel();
        session = null;
      });
    });
  };
