import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import type { MicTestServerMessage, SystemStatus } from '@ip/shared';
import { buildApp } from '../app.js';
import { migrate } from '../db/migrate.js';
import { repos as makeRepos } from '../db/repos/index.js';
import type { Config } from '../config.js';
import type { SystemChecks } from '../system/checks.js';
import { FAKE_TRANSCRIPT } from '../fake/providers.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

async function setup(opts: { config?: Partial<Config>; checks?: SystemChecks } = {}) {
  const db = new Database(':memory:');
  migrate(db);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ip-p7-'));
  dirs.push(dataDir);
  const config: Config = {
    deepgramApiKey: 'k'.repeat(30),
    port: 0,
    dataDir,
    compactAtTokens: 30_000,
    ...opts.config,
  };
  const app = await buildApp({ config, db, checks: opts.checks });
  return { app, db, repos: makeRepos(db), dataDir };
}

describe('settings (F7.2)', () => {
  it('saves every setting and rejects bad values', async () => {
    const { app } = await setup();
    const before = (await app.inject({ method: 'GET', url: '/api/settings' })).json();
    expect(before).toMatchObject({ voiceSpeed: 1, pttMode: 'toggle', defaultLevel: 'mid', onboarded: false });

    const patch = {
      voice: 'aura-2-draco-en',
      voiceSpeed: 1.149,
      pttKey: 'Meta+Shift+K',
      pttMode: 'hold',
      defaultLevel: 'senior',
      defaultDurationMin: 45,
      interviewerModel: 'claude-sonnet-5-5',
      interviewerEffort: 'low',
      onboarded: true,
    };
    const res = await app.inject({ method: 'PATCH', url: '/api/settings', payload: patch });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ...patch, voiceSpeed: 1.15 });

    for (const bad of [
      { voiceSpeed: 0.5 }, // below Aura-2's range
      { voice: 'aura-2-unknown-en' },
      { pttKey: 'Alt+Space; DROP TABLE' },
      { interviewerModel: 'claude-haiku-5-5' },
      { pttMode: 'push' },
      { unknown: 1 },
    ]) {
      const r = await app.inject({ method: 'PATCH', url: '/api/settings', payload: bad });
      expect(r.statusCode, JSON.stringify(bad)).toBe(400);
    }
    await app.close();
  });
});

describe('status (F7.2/F7.3/F7.6)', () => {
  it('reports both checks and caches them for a minute unless refreshed', async () => {
    let calls = 0;
    const checks: SystemChecks = {
      deepgram: async () => (calls++, { state: 'invalid', balanceUsd: null }),
      claude: async () => ({ state: 'ok', subscription: 'Claude Pro' }),
    };
    const { app } = await setup({ checks });
    const s = (await app.inject({ method: 'GET', url: '/api/status' })).json() as SystemStatus;
    expect(s.deepgram.state).toBe('invalid');
    expect(s.claude).toEqual({ state: 'ok', subscription: 'Claude Pro' });
    await app.inject({ method: 'GET', url: '/api/status' });
    expect(calls).toBe(1);
    await app.inject({ method: 'GET', url: '/api/status?refresh=1' });
    expect(calls).toBe(2);
    await app.close();
  });

  it('says the key is missing without calling Deepgram', async () => {
    const { checkDeepgram } = await import('../system/checks.js');
    expect(await checkDeepgram('')).toEqual({ state: 'missing', balanceUsd: null });
  });
});

describe('delete all data (F7.2)', () => {
  it('needs the typed phrase, then removes interviews and memory but keeps settings and usage', async () => {
    const { app, repos, db, dataDir } = await setup();
    const iv = repos.interviews.create({ type: 'hld', level: 'mid', durationMin: 30 });
    fs.mkdirSync(path.join(dataDir, 'workspaces', iv.id), { recursive: true });
    repos.memory.insert({
      kind: 'weakness',
      typeTags: ['hld'],
      text: 'Weak at caching',
      importance: 3,
      interviewId: iv.id,
      at: new Date().toISOString(),
    });
    repos.memory.setProfile('- Backend engineer.');
    repos.resumes.create('cv', 'raw', 'condensed');
    repos.usage.record({ interviewId: iv.id, model: 'm', input: 1, output: 1, purpose: 'interview' });
    await app.inject({ method: 'PATCH', url: '/api/settings', payload: { voice: 'aura-2-draco-en' } });

    const refused = await app.inject({
      method: 'POST',
      url: '/api/data/delete-all',
      payload: { confirm: 'yes' },
    });
    expect(refused.statusCode).toBe(400);
    expect(repos.interviews.get(iv.id)).toBeDefined();

    const res = await app.inject({
      method: 'POST',
      url: '/api/data/delete-all',
      payload: { confirm: 'delete everything' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ interviews: 0 });
    expect(repos.interviews.get(iv.id)).toBeUndefined();
    expect(repos.memory.items()).toHaveLength(0);
    expect(repos.memory.profile().md).toBe('');
    expect(db.prepare('SELECT COUNT(*) AS n FROM resumes').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM usage').get()).toEqual({ n: 1 });
    expect(repos.settings.get().voice).toBe('aura-2-draco-en');
    expect(fs.existsSync(path.join(dataDir, 'workspaces', iv.id))).toBe(false);
    await app.close();
  });
});

describe('mic test socket (F7.3)', () => {
  it('streams captions and the final text, and records the STT seconds', async () => {
    const { app, db } = await setup({ config: { fake: { claude: false, voice: true } } });
    await app.ready();
    const got: MicTestServerMessage[] = [];
    let resolveDone!: () => void;
    const done = new Promise<void>((r) => (resolveDone = r));
    // Listen from the start: the server says "ready" as soon as the socket opens.
    await app.injectWS(
      '/ws/mic-test',
      {},
      {
        onInit: (ws) => {
          ws.on('message', (d) => {
            const m = JSON.parse(d.toString()) as MicTestServerMessage;
            got.push(m);
            if (m.type === 'ready') {
              ws.send(Buffer.alloc(640));
              ws.send(JSON.stringify({ type: 'stop' }));
            }
          });
          ws.on('close', () => resolveDone());
        },
      },
    );
    await done;
    expect(got.map((m) => m.type)).toEqual(['ready', 'partial', 'final']);
    expect(got.at(-1)).toEqual({ type: 'final', text: FAKE_TRANSCRIPT });
    expect(db.prepare('SELECT SUM(stt_seconds) AS s FROM usage').get()).toEqual({ s: 1 });
    await app.close();
  });

  it('explains a missing key instead of failing silently', async () => {
    const { app } = await setup({ config: { deepgramApiKey: '' } });
    await app.ready();
    const msg = await new Promise<MicTestServerMessage>((resolve) => {
      void app.injectWS(
        '/ws/mic-test',
        {},
        {
          onInit: (ws) =>
            ws.once('message', (d) => resolve(JSON.parse(d.toString()) as MicTestServerMessage)),
        },
      );
    });
    expect(msg).toMatchObject({ type: 'error', message: expect.stringMatching(/No Deepgram key/) });
    await app.close();
  });
});

describe('voice sample preview (F7.2)', () => {
  it('validates the voice and speed, and explains a missing key', async () => {
    const { app } = await setup({ config: { deepgramApiKey: '' } });
    const bad = await app.inject({ method: 'GET', url: '/api/voice/sample?voice=../../etc&speed=1' });
    expect(bad.statusCode).toBe(400);
    const slow = await app.inject({
      method: 'GET',
      url: '/api/voice/sample?voice=aura-2-draco-en&speed=0.2',
    });
    expect(slow.statusCode).toBe(400);
    const none = await app.inject({
      method: 'GET',
      url: '/api/voice/sample?voice=aura-2-draco-en&speed=1.2',
    });
    expect(none.statusCode).toBe(503);
    expect(none.json().error).toMatch(/No Deepgram key/);
    await app.close();
  });
});
