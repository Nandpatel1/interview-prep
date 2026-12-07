import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDb } from './index.js';
import { migrate } from './migrate.js';
import { repos } from './repos/index.js';

const tmpDirs: string[] = [];
const freshDir = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ip-db-'));
  tmpDirs.push(d);
  return d;
};
afterEach(() => tmpDirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

describe('migrations', () => {
  it('create every table on a fresh DB and are idempotent', () => {
    const db = openDb(path.join(freshDir(), 'nested'));
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table') ORDER BY name")
      .pluck()
      .all() as string[];
    for (const t of [
      'settings',
      'resumes',
      'interviews',
      'turns',
      'board_items',
      'workspace_snapshots',
      'evaluations',
      'digests',
      'memory_items',
      'profile',
      'usage',
      'fts_memory',
    ]) {
      expect(tables).toContain(t);
    }
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(migrate(db)).toEqual([]); // second run applies nothing
    db.close();
  });

  it('supports FTS5 search and the repositories', () => {
    const db = openDb(freshDir());
    const r = repos(db);
    expect(r.settings.get().defaultDurationMin).toBe(30);
    expect(r.settings.update({ defaultDurationMin: 45 }).defaultDurationMin).toBe(45);

    const iv = r.interviews.create({ type: 'hld', level: 'mid', durationMin: 30 });
    expect(r.interviews.get(iv.id)?.status).toBe('setup');
    r.usage.record({ interviewId: iv.id, input: 100, cacheRead: 900, ttsChars: 50 });
    expect(r.usage.totals(iv.id)).toMatchObject({ input: 100, cacheRead: 900, ttsChars: 50 });

    db.prepare('INSERT INTO fts_memory (interview_id, source, text) VALUES (?, ?, ?)').run(
      iv.id,
      'digest',
      'Struggled with cache invalidation strategies in Redis',
    );
    const hits = db
      .prepare("SELECT interview_id FROM fts_memory WHERE fts_memory MATCH 'invalidating'")
      .all();
    expect(hits).toHaveLength(1); // porter stemming: invalidating ≈ invalidation
    db.close();
  });
});
