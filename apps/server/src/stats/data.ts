import fs from 'node:fs';
import path from 'node:path';
import type { Database } from 'better-sqlite3';
import type { DataInfo } from '@ip/shared';
import { repos as makeRepos } from '../db/repos/index.js';
import { workspaceRoot } from '../workspace/service.js';
import { WorkspaceStore } from '../workspace/store.js';

/**
 * Deletes an interview and everything that belongs to it (F5.5): turns, board, snapshots,
 * evaluation, digest, search rows and the workspace folder. Usage rows stay (unlinked) so the
 * Deepgram credit estimate stays true. Child rows are deleted explicitly, so it doesn't depend
 * on `foreign_keys` being on.
 */
export function deleteInterview(db: Database, dataDir: string, id: string): boolean {
  const removed = db.transaction(() => {
    for (const table of ['turns', 'board_items', 'workspace_snapshots', 'evaluations', 'digests'])
      db.prepare(`DELETE FROM ${table} WHERE interview_id = ?`).run(id);
    db.prepare('DELETE FROM fts_memory WHERE interview_id = ?').run(id);
    db.prepare('DELETE FROM cards WHERE lesson_id = ?').run(id);
    db.prepare('UPDATE usage SET interview_id = NULL WHERE interview_id = ?').run(id);
    return db.prepare('DELETE FROM interviews WHERE id = ?').run(id).changes > 0;
  })();
  if (removed && dataDir) fs.rmSync(workspaceRoot(dataDir, id), { recursive: true, force: true });
  return removed;
}

/**
 * "Delete all data" (F7.2): every interview (with its files), memory, profile and resumes.
 * Settings stay, and so do usage rows (unlinked), so the Deepgram credit estimate stays true.
 */
export function deleteAllData(db: Database, dataDir: string): number {
  const ids = db.prepare('SELECT id FROM interviews').pluck().all() as string[];
  for (const id of ids) deleteInterview(db, dataDir, id);
  db.transaction(() => {
    for (const table of ['memory_items', 'digests', 'fts_memory', 'resumes'])
      db.prepare(`DELETE FROM ${table}`).run();
    db.prepare(`UPDATE profile SET profile_md = '', updated_at = ? WHERE id = 1`).run(
      new Date().toISOString(),
    );
  })();
  return ids.length;
}

function sizeOf(p: string): number {
  let st: fs.Stats;
  try {
    st = fs.lstatSync(p);
  } catch {
    return 0;
  }
  if (!st.isDirectory()) return st.isFile() ? st.size : 0;
  return fs.readdirSync(p).reduce((n, name) => n + sizeOf(path.join(p, name)), 0);
}

/** Where the data lives and how big it is (Settings, F5.5). */
export function dataInfo(db: Database, dataDir: string): DataInfo {
  const dbBytes = ['app.db', 'app.db-wal', 'app.db-shm'].reduce(
    (n, f) => n + sizeOf(path.join(dataDir, f)),
    0,
  );
  const interviews = db
    .prepare(
      `SELECT COUNT(*) FROM interviews WHERE json_extract(config_json, '$.playground') IS NULL
         AND kind = 'interview'`,
    )
    .pluck()
    .get() as number;
  return {
    dataDir,
    totalBytes: dataDir ? sizeOf(dataDir) : 0,
    dbBytes,
    workspaceBytes: dataDir ? sizeOf(path.join(dataDir, 'workspaces')) : 0,
    interviews,
  };
}

const parse = <T>(s: string | null): T | null => {
  if (s === null) return null;
  try {
    return JSON.parse(s) as T;
  } catch {
    return null;
  }
};

/**
 * Everything the app stores, as one JSON document (F5.5 "Export all data"): settings, resumes,
 * every interview with its transcript, board, evaluation, digest and workspace files, memory,
 * profile and usage. Import is out of scope.
 */
export function exportAll(db: Database, dataDir: string, version: string) {
  const r = makeRepos(db);
  const all = <T>(sql: string) => db.prepare(sql).all() as T[];
  const interviews = all<{ id: string }>('SELECT id FROM interviews ORDER BY created_at').map(({ id }) => {
    const row = r.interviews.get(id)!;
    const evaluation = r.evaluations.get(id);
    const digest = db.prepare('SELECT * FROM digests WHERE interview_id = ?').get(id) as
      { digest_md: string; questions_json: string; created_at: string } | undefined;
    const store = new WorkspaceStore(workspaceRoot(dataDir, id));
    let files: Record<string, string> = {};
    let whiteboard: unknown = null;
    if (dataDir && fs.existsSync(store.root)) {
      const listed = store.list().files;
      files = Object.fromEntries(listed.map((f) => [f.path, store.read(f.path)]));
      whiteboard = parse(store.readWhiteboard());
    }
    const { sdkSessionId: _s, debriefSessionId: _d, ...interview } = row;
    return {
      ...interview,
      turns: db
        .prepare(
          `SELECT phase, role, text, started_at AS startedAt, ended_at AS endedAt, interrupted,
                  usage_json AS usage FROM turns WHERE interview_id = ? ORDER BY started_at, rowid`,
        )
        .all(id)
        .map((t) => {
          const turn = t as { usage: string | null; interrupted: number };
          return { ...turn, usage: parse(turn.usage), interrupted: turn.interrupted === 1 };
        }),
      board: r.board.list(id),
      evaluation: evaluation ? { ...evaluation.report, evaluatedAt: evaluation.createdAt } : null,
      digest: digest
        ? {
            digestMd: digest.digest_md,
            questions: parse(digest.questions_json),
            createdAt: digest.created_at,
          }
        : null,
      workspace: { files, whiteboard },
      // Lessons (Phase 8): the notes are on the row (lessonNotesMd); the flashcards are here.
      ...(row.kind === 'lesson' ? { cards: r.cards.forLesson(id) } : {}),
    };
  });
  return {
    app: 'interview-prep',
    formatVersion: 1,
    appVersion: version,
    exportedAt: new Date().toISOString(),
    settings: r.settings.get(),
    profile: db.prepare('SELECT profile_md AS profileMd, updated_at AS updatedAt FROM profile').get() ?? null,
    resumes: all(
      `SELECT id, name, raw_text AS rawText, condensed_md AS condensedMd, is_active AS isActive,
              created_at AS createdAt FROM resumes ORDER BY created_at`,
    ),
    interviews,
    memoryItems: all('SELECT * FROM memory_items ORDER BY first_seen'),
    usage: all(
      `SELECT interview_id AS interviewId, model, purpose, input, cache_read AS cacheRead,
              cache_write AS cacheWrite, output, stt_seconds AS sttSeconds, tts_chars AS ttsChars,
              created_at AS createdAt FROM usage ORDER BY id`,
    ),
  };
}
