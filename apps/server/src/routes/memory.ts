import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { MEMORY_STATUSES, type MemoryItem, type MemoryResponse } from '@ip/shared';
import type { AppDeps } from '../app.js';
import { repos as makeRepos } from '../db/repos/index.js';
import type { StoredItem } from '../db/repos/memory.js';
import { capProfile } from '../memory/profile.js';

type P = { Params: { id: string } };

const ProfileBody = z.object({ md: z.string().max(4000) });
const ItemPatch = z
  .object({
    text: z.string().trim().min(2).max(300),
    pinned: z.boolean(),
    status: z.enum(MEMORY_STATUSES),
    importance: z.number().int().min(1).max(5),
  })
  .partial()
  .strict();
/** "Forget everything" needs the exact phrase, like the dialog asks for. */
export const FORGET_PHRASE = 'forget everything';
const ForgetBody = z.object({ confirm: z.literal(FORGET_PHRASE) });

const toItem = ({ lastInterviewId: _, ...item }: StoredItem): MemoryItem => item;

/** The memory viewer (F6.6): profile, items, catch-up and "forget everything". */
export const memoryRoutes =
  ({ db, memory }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    const r = makeRepos(db);
    const view = (): MemoryResponse => ({
      profile: r.memory.profile(),
      items: r.memory.items().map(toItem),
      missing: r.memory.missing().length,
      writing: memory?.writing ?? 0,
    });

    app.get('/memory', async () => view());

    app.put('/memory/profile', async (req, reply) => {
      const body = ProfileBody.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: 'The profile is too long.' });
      r.memory.setProfile(capProfile(body.data.md));
      return r.memory.profile();
    });

    app.patch<P>('/memory/items/:id', async (req, reply) => {
      const body = ItemPatch.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: body.error.issues[0]?.message ?? 'invalid' });
      if (!r.memory.item(req.params.id)) return reply.code(404).send({ error: 'not found' });
      return toItem(r.memory.update(req.params.id, body.data)!);
    });

    app.delete<P>('/memory/items/:id', async (req, reply) => {
      if (!r.memory.remove(req.params.id)) return reply.code(404).send({ error: 'not found' });
      return { ok: true };
    });

    // Interviews scored before memory existed, or whose memory write failed.
    app.post('/memory/catch-up', async (_req, reply) => {
      if (!memory) return reply.code(503).send({ error: 'Memory is not available.' });
      memory.catchUp();
      return view();
    });

    app.post('/memory/forget', async (req, reply) => {
      if (!ForgetBody.safeParse(req.body).success)
        return reply.code(400).send({ error: `Type "${FORGET_PHRASE}" to confirm.` });
      r.memory.forgetAll();
      return view();
    });
  };
