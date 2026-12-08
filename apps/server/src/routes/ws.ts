import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { ServerMessage } from '@ip/shared';
import type { AppDeps } from '../app.js';
import type { SessionClient } from '../interview/session.js';

const ClientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('interview.start') }),
  z.object({ type: z.literal('interview.end') }),
  z.object({ type: z.literal('interview.pause') }),
  z.object({ type: z.literal('interview.resume') }),
  z.object({ type: z.literal('ptt.start') }),
  z.object({ type: z.literal('ptt.stop') }),
  z.object({ type: z.literal('ptt.cancel') }),
  z.object({ type: z.literal('tts.stop') }),
  z.object({ type: z.literal('text.answer'), text: z.string().min(1).max(8000) }),
  z.object({ type: z.literal('workspace.share') }),
  z.object({ type: z.literal('debrief.start') }),
  z.object({ type: z.literal('debrief.end') }),
]);

/** Interview socket (architecture §8): `/ws?interviewId=<id>`. */
export const wsRoutes =
  ({ sessions }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get('/ws', { websocket: true }, (socket, req) => {
      const interviewId = (req.query as { interviewId?: string }).interviewId ?? '';
      const session = sessions?.get(interviewId);
      if (!session) {
        socket.close(4404, 'interview not found');
        return;
      }
      const client: SessionClient = {
        send: (msg: ServerMessage) => socket.readyState === socket.OPEN && socket.send(JSON.stringify(msg)),
        sendBinary: (data) => socket.readyState === socket.OPEN && socket.send(data),
      };
      session.attach(client);

      socket.on('message', (data, isBinary) => {
        if (isBinary) {
          session.pushAudio(data as Buffer);
          return;
        }
        let parsed;
        try {
          parsed = ClientMessage.safeParse(JSON.parse(data.toString()));
        } catch {
          parsed = { success: false as const };
        }
        if (!parsed.success) {
          client.send({ type: 'error', code: 'bad_request', message: 'Unrecognised message.' });
          return;
        }
        const msg = parsed.data;
        const run = (p: Promise<void> | void) =>
          Promise.resolve(p).catch((err: Error) => app.log.error({ err }, `ws ${msg.type} failed`));
        switch (msg.type) {
          case 'interview.start':
            return run(session.start());
          case 'interview.end':
            return run(session.endByCandidate());
          case 'interview.pause':
            return run(session.pause());
          case 'interview.resume':
            return run(session.resume());
          case 'ptt.start':
            return run(session.pttStart());
          case 'ptt.stop':
            return run(session.pttStop());
          case 'ptt.cancel':
            return run(session.pttCancel());
          case 'tts.stop':
            return run(session.stopSpeaking());
          case 'text.answer':
            return run(session.textAnswer(msg.text));
          case 'workspace.share':
            return run(session.share());
          case 'debrief.start':
            return run(session.startDebrief());
          case 'debrief.end':
            return run(session.endDebrief());
        }
      });
      socket.on('close', () => {
        session.detach(client);
        sessions?.release(interviewId);
      });
    });
  };
