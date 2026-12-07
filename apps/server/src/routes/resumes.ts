import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { repos as makeRepos } from '../db/repos/index.js';
import { runOneShot } from '../claude/oneshot.js';
import { condenseResume, MAX_PDF_BYTES, MAX_RESUME_CHARS, normalise, pdfToText } from '../resume/condense.js';

const Create = z.object({
  text: z.string().trim().min(80, { error: 'That looks too short for a resume.' }).max(MAX_RESUME_CHARS),
  name: z.string().trim().min(1).max(120).optional(),
});

const Patch = z
  .object({
    name: z.string().trim().min(1).max(120),
    condensedMd: z.string().trim().min(1).max(4000),
    isActive: z.literal(true),
  })
  .partial()
  .strict();

/** Resume intake (F2.2): paste text or upload a PDF; Haiku condenses it once. */
export const resumeRoutes =
  (deps: AppDeps): FastifyPluginAsync =>
  async (app) => {
    const { resumes, usage } = makeRepos(deps.db);
    const oneShot = deps.oneShot ?? runOneShot;

    app.addContentTypeParser(
      'application/pdf',
      { parseAs: 'buffer', bodyLimit: MAX_PDF_BYTES },
      (_req, body, done) => done(null, body),
    );

    const store = async (name: string, raw: string) => {
      const { condensedMd, usage: u } = await condenseResume(oneShot, raw);
      usage.record({ ...u, purpose: 'background' });
      return resumes.create(name, raw, condensedMd);
    };

    app.get('/resumes', async () => resumes.list());

    app.post('/resumes', async (req, reply) => {
      try {
        if (req.headers['content-type']?.startsWith('application/pdf')) {
          const name = String((req.query as { name?: string }).name ?? 'Resume.pdf').slice(0, 120);
          let text: string;
          try {
            text = await pdfToText(req.body as Buffer);
          } catch {
            return reply.code(400).send({ error: "Couldn't read that PDF. Try pasting the text instead." });
          }
          if (text.length < 80)
            return reply
              .code(400)
              .send({ error: 'No text found in that PDF (is it a scan?). Paste the text instead.' });
          return await store(name, text);
        }
        const parsed = Create.safeParse(req.body);
        if (!parsed.success)
          return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid' });
        return await store(parsed.data.name ?? 'Pasted resume', normalise(parsed.data.text));
      } catch (err) {
        return reply.code(502).send({ error: (err as Error).message });
      }
    });

    app.patch('/resumes/:id', async (req, reply) => {
      const parsed = Patch.safeParse(req.body);
      if (!parsed.success)
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid' });
      const r = resumes.update((req.params as { id: string }).id, parsed.data);
      return r ?? reply.code(404).send({ error: 'not found' });
    });

    app.delete('/resumes/:id', async (req) => {
      resumes.remove((req.params as { id: string }).id);
      return { ok: true };
    });
  };
