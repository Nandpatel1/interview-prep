import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { buildApp } from '../app.js';
import { migrate } from '../db/migrate.js';
import type { OneShot } from '../claude/oneshot.js';

const RESUME =
  'Jane Doe — Senior Backend Engineer at Acme (2019–2025). Built a payments ledger in Go… '.repeat(3);

async function app(oneShot?: OneShot) {
  const db = new Database(':memory:');
  migrate(db);
  const config = { deepgramApiKey: 'k'.repeat(30), port: 0, dataDir: '', compactAtTokens: 30_000 };
  return buildApp({ config, db, oneShot });
}

describe('interview + resume routes (F2.1, F2.2)', () => {
  it('creates interviews, validates config and pre-fills the last one', async () => {
    const a = await app();
    expect((await a.inject({ method: 'GET', url: '/api/interviews/last-config' })).json()).toBeNull();
    const bad = await a.inject({
      method: 'POST',
      url: '/api/interviews',
      payload: { config: { type: 'tech', level: 'mid', durationMin: 30 } },
    });
    expect(bad.statusCode).toBe(400);
    const res = await a.inject({
      method: 'POST',
      url: '/api/interviews',
      payload: { config: { type: 'tech', level: 'mid', durationMin: 45, tech: 'Spring Boot', focus: '' } },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'setup', config: { tech: 'Spring Boot', durationMin: 45 } });
    expect(res.json().config).not.toHaveProperty('focus');
    expect((await a.inject({ method: 'GET', url: '/api/interviews/last-config' })).json()).toMatchObject({
      type: 'tech',
    });
    await a.close();
  });

  it('requires a resume for resume interviews; stores, condenses and activates resumes', async () => {
    const oneShot: OneShot = async () => ({
      text: '**Current/last role:** Senior Backend Engineer, Acme',
      usage: { model: 'haiku', input: 1, cacheRead: 0, cacheWrite: 0, output: 1 },
    });
    const a = await app(oneShot);
    const create = (type: string) =>
      a.inject({
        method: 'POST',
        url: '/api/interviews',
        payload: { config: { type, level: 'senior', durationMin: 30 } },
      });
    expect((await create('resume')).statusCode).toBe(400);

    const r1 = (await a.inject({ method: 'POST', url: '/api/resumes', payload: { text: RESUME } })).json();
    expect(r1).toMatchObject({ isActive: true, name: 'Pasted resume' });
    expect(r1.condensedMd).toContain('Acme');
    const r2 = (
      await a.inject({ method: 'POST', url: '/api/resumes', payload: { text: RESUME, name: 'v2' } })
    ).json();
    const list = (await a.inject({ method: 'GET', url: '/api/resumes' })).json();
    expect(list.filter((r: { isActive: boolean }) => r.isActive).map((r: { id: string }) => r.id)).toEqual([
      r2.id,
    ]);

    await a.inject({
      method: 'PATCH',
      url: `/api/resumes/${r1.id}`,
      payload: { isActive: true, condensedMd: 'edited' },
    });
    const iv = (await create('resume')).json();
    expect(iv.config.resumeId).toBe(r1.id);
    expect((await create('mixed')).json().config.resumeId).toBe(r1.id);
    expect((await create('hld')).json().config).not.toHaveProperty('resumeId');

    const short = await a.inject({ method: 'POST', url: '/api/resumes', payload: { text: 'too short' } });
    expect(short.statusCode).toBe(400);
    await a.close();
  });
});
