import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { WorkspaceTree } from '@ip/shared';
import type { AppDeps } from '../app.js';
import { repos as makeRepos } from '../db/repos/index.js';
import { isFinished } from '../interview/state.js';
import { InterviewWorkspace } from '../workspace/service.js';
import { WHITEBOARD_MAX_BYTES, WorkspaceError } from '../workspace/store.js';

const STATUS: Record<WorkspaceError['code'], number> = {
  bad_path: 400,
  not_found: 404,
  exists: 409,
  too_large: 413,
  too_many_files: 422,
};

const PathBody = z.object({ path: z.string().min(1).max(400) });
const FileBody = PathBody.extend({ content: z.string() });
const MoveBody = z.object({ from: z.string().min(1).max(400), to: z.string().min(1).max(400) });

/**
 * The candidate's workspace over REST (F3.4): real files under data/workspaces/<id>/, plus the
 * whiteboard scene (F3.7). Writes are refused once the interview is over (read-only review).
 */
export const workspaceRoutes =
  (deps: AppDeps): FastifyPluginAsync =>
  async (app) => {
    const r = makeRepos(deps.db);

    const open = (id: string, reply: FastifyReply, write: boolean) => {
      const row = r.interviews.get(id);
      if (!row) {
        void reply.code(404).send({ error: 'Interview not found.' });
        return null;
      }
      const readOnly = isFinished(row.status);
      if (write && readOnly) {
        void reply
          .code(409)
          .send({ error: 'The interview is over, so the workspace is read-only.', code: 'read_only' });
        return null;
      }
      return { ws: new InterviewWorkspace(deps.config.dataDir, id, r), readOnly };
    };

    const run = async <T>(reply: FastifyReply, fn: () => T): Promise<T | void> => {
      try {
        return fn();
      } catch (err) {
        if (err instanceof WorkspaceError)
          return reply.code(STATUS[err.code]).send({ error: err.message, code: err.code });
        throw err;
      }
    };

    const body = <S extends z.ZodType>(schema: S, data: unknown, reply: FastifyReply) => {
      const p = schema.safeParse(data);
      if (!p.success) void reply.code(400).send({ error: p.error.issues[0]?.message ?? 'invalid' });
      return p.success ? (p.data as z.infer<S>) : null;
    };

    type P = { Params: { id: string } };

    app.get<P>('/interviews/:id/workspace', async (req, reply): Promise<WorkspaceTree | void> => {
      const o = open(req.params.id, reply, false);
      return o ? o.ws.tree(o.readOnly) : undefined;
    });

    app.get<P & { Querystring: { path?: string } }>('/interviews/:id/workspace/file', async (req, reply) => {
      const o = open(req.params.id, reply, false);
      if (!o) return;
      const path = req.query.path ?? '';
      return run(reply, () => ({ path, content: o.ws.store.read(path) }));
    });

    app.put<P>('/interviews/:id/workspace/file', { bodyLimit: 1024 * 1024 }, async (req, reply) => {
      const o = open(req.params.id, reply, true);
      const b = o && body(FileBody, req.body, reply);
      if (!o || !b) return;
      return run(reply, () => o.ws.store.write(b.path, b.content));
    });

    app.post<P>('/interviews/:id/workspace/dir', async (req, reply) => {
      const o = open(req.params.id, reply, true);
      const b = o && body(PathBody, req.body, reply);
      if (!o || !b) return;
      return run(reply, () => (o.ws.store.mkdir(b.path), { ok: true }));
    });

    app.post<P>('/interviews/:id/workspace/move', async (req, reply) => {
      const o = open(req.params.id, reply, true);
      const b = o && body(MoveBody, req.body, reply);
      if (!o || !b) return;
      return run(reply, () => (o.ws.move(b.from, b.to), { ok: true }));
    });

    app.delete<P & { Querystring: { path?: string } }>(
      '/interviews/:id/workspace/entry',
      async (req, reply) => {
        const o = open(req.params.id, reply, true);
        if (!o) return;
        return run(reply, () => (o.ws.store.remove(req.query.path ?? ''), { ok: true }));
      },
    );

    app.get<P>('/interviews/:id/workspace/whiteboard', async (req, reply) => {
      const o = open(req.params.id, reply, false);
      if (!o) return;
      const json = o.ws.store.readWhiteboard();
      return reply.type('application/json').send(json ?? 'null');
    });

    app.put<P>(
      '/interviews/:id/workspace/whiteboard',
      { bodyLimit: WHITEBOARD_MAX_BYTES + 1024 },
      async (req, reply) => {
        const o = open(req.params.id, reply, true);
        if (!o) return;
        const scene = req.body as { elements?: unknown } | null;
        if (!scene || !Array.isArray(scene.elements))
          return reply.code(400).send({ error: 'Expected an Excalidraw scene.' });
        return run(reply, () => (o.ws.store.writeWhiteboard(JSON.stringify(scene)), { ok: true }));
      },
    );
  };
