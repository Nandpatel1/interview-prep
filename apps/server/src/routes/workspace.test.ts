import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { buildApp } from '../app.js';
import { migrate } from '../db/migrate.js';
import { repos as makeRepos } from '../db/repos/index.js';

let dir: string;
beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ip-ws-'))));
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

async function app() {
  const db = new Database(':memory:');
  migrate(db);
  const r = makeRepos(db);
  r.interviews.create({ type: 'lld', level: 'mid', durationMin: 30 }, 'iv');
  const config = { deepgramApiKey: 'k'.repeat(30), port: 0, dataDir: dir, compactAtTokens: 30_000 };
  return { a: await buildApp({ config, db }), r };
}

describe('workspace routes (F3.4, F3.7)', () => {
  it('file operations land on disk; the tree marks seeded files', async () => {
    const { a, r } = await app();
    const url = '/api/interviews/iv/workspace';
    const put = (p: string, content: string) =>
      a.inject({ method: 'PUT', url: `${url}/file`, payload: { path: p, content } });
    expect((await put('parking/Lot.java', 'class Lot {}')).json()).toEqual({ created: true });
    expect(fs.readFileSync(path.join(dir, 'workspaces/iv/parking/Lot.java'), 'utf8')).toBe('class Lot {}');
    expect((await put('../escape.txt', 'x')).statusCode).toBe(400);
    expect(
      (await a.inject({ method: 'POST', url: `${url}/dir`, payload: { path: 'model' } })).statusCode,
    ).toBe(200);
    expect(
      (
        await a.inject({
          method: 'POST',
          url: `${url}/move`,
          payload: { from: 'parking/Lot.java', to: 'model/Lot.java' },
        })
      ).statusCode,
    ).toBe(200);
    r.snapshots.save('iv', 'PROBLEM.md', '# P', { seeded: true });
    await put('PROBLEM.md', '# P');
    expect((await a.inject({ method: 'GET', url })).json()).toEqual({
      files: [
        { path: 'model/Lot.java', size: 12, seeded: false },
        { path: 'PROBLEM.md', size: 3, seeded: true },
      ],
      dirs: ['model', 'parking'],
      readOnly: false,
    });
    expect((await a.inject({ method: 'GET', url: `${url}/file?path=model/Lot.java` })).json()).toEqual({
      path: 'model/Lot.java',
      content: 'class Lot {}',
    });
    expect((await a.inject({ method: 'DELETE', url: `${url}/entry?path=parking` })).statusCode).toBe(200);
    expect((await a.inject({ method: 'GET', url: `${url}/file?path=nope.txt` })).statusCode).toBe(404);
    await a.close();
  });

  it('saves the whiteboard and becomes read-only after the interview', async () => {
    const { a, r } = await app();
    const url = '/api/interviews/iv/workspace';
    expect((await a.inject({ method: 'GET', url: `${url}/whiteboard` })).json()).toBeNull();
    const scene = { elements: [{ id: 'a', type: 'rectangle' }], appState: {} };
    expect((await a.inject({ method: 'PUT', url: `${url}/whiteboard`, payload: scene })).statusCode).toBe(
      200,
    );
    expect((await a.inject({ method: 'GET', url: `${url}/whiteboard` })).json()).toEqual(scene);
    expect(
      (await a.inject({ method: 'PUT', url: `${url}/whiteboard`, payload: { nope: 1 } })).statusCode,
    ).toBe(400);

    r.interviews.setStatus('iv', 'evaluating');
    const res = await a.inject({
      method: 'PUT',
      url: `${url}/file`,
      payload: { path: 'a.txt', content: '' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('read_only');
    expect((await a.inject({ method: 'GET', url })).json().readOnly).toBe(true);
    expect((await a.inject({ method: 'GET', url: '/api/interviews/nope/workspace' })).statusCode).toBe(404);
    await a.close();
  });
});
