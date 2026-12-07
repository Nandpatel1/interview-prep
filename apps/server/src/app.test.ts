import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { buildApp } from './app.js';
import { migrate } from './db/migrate.js';

describe('GET /api/health', () => {
  it('returns ok without leaking the key', async () => {
    const key = 'secret-key-'.repeat(4);
    const db = new Database(':memory:');
    migrate(db);
    const app = await buildApp({
      config: { deepgramApiKey: key, port: 0, dataDir: '', compactAtTokens: 30_000 },
      db,
    });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, deepgramConfigured: true });
    expect(res.body).not.toContain(key);
    await app.close();
  });
});
