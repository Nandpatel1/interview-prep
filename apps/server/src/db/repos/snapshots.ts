import { createHash } from 'node:crypto';
import type { Database } from 'better-sqlite3';

export interface Snapshot {
  path: string;
  hash: string;
  content: string;
  seeded: boolean;
}

export const contentHash = (s: string) => createHash('sha1').update(s).digest('hex');

/**
 * What the interviewer last saw of each workspace file (F3.5), so later reads send only diffs.
 * The whiteboard is stored as its text graph under its file name.
 */
export function snapshotsRepo(db: Database) {
  const upsert = db.prepare(
    `INSERT INTO workspace_snapshots (interview_id, path, content_hash, content, seen_at, seeded)
     VALUES (@interviewId, @path, @hash, @content, @at, @seeded)
     ON CONFLICT (interview_id, path) DO UPDATE SET
       content_hash = excluded.content_hash, content = excluded.content, seen_at = excluded.seen_at,
       seeded = MAX(seeded, excluded.seeded)`,
  );
  return {
    all(interviewId: string): Map<string, Snapshot> {
      const rows = db
        .prepare<[string], { path: string; content_hash: string; content: string; seeded: number }>(
          'SELECT path, content_hash, content, seeded FROM workspace_snapshots WHERE interview_id = ?',
        )
        .all(interviewId);
      return new Map(
        rows.map((r) => [
          r.path,
          { path: r.path, hash: r.content_hash, content: r.content, seeded: r.seeded === 1 },
        ]),
      );
    },
    save(interviewId: string, path: string, content: string, opts: { seeded?: boolean } = {}): void {
      upsert.run({
        interviewId,
        path,
        hash: contentHash(content),
        content,
        at: new Date().toISOString(),
        seeded: opts.seeded ? 1 : 0,
      });
    },
    remove(interviewId: string, path: string): void {
      db.prepare('DELETE FROM workspace_snapshots WHERE interview_id = ? AND path = ?').run(
        interviewId,
        path,
      );
    },
    /** Keeps history across renames: a moved file (or folder) is diffed, not re-sent whole. */
    move(interviewId: string, from: string, to: string): void {
      db.prepare(
        `UPDATE workspace_snapshots SET path = ? || substr(path, ?)
          WHERE interview_id = ? AND (path = ? OR path LIKE ? ESCAPE '\\')`,
      ).run(to, from.length + 1, interviewId, from, `${from.replace(/[\\%_]/g, '\\$&')}/%`);
    },
  };
}
