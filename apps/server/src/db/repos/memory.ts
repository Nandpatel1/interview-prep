import type { Database } from 'better-sqlite3';
import type { InterviewType, MemoryItem, MemoryKind, MemoryStatus, MemoryTypeTag } from '@ip/shared';
import { newId } from '../id.js';

interface ItemRaw {
  id: string;
  kind: string;
  type_tags: string;
  text: string;
  importance: number;
  evidence_count: number;
  first_seen: string;
  last_seen: string;
  status: string;
  pinned: number;
  dimension: string | null;
  last_interview_id: string | null;
}

export interface StoredItem extends MemoryItem {
  lastInterviewId: string | null;
}

/** Type tags are stored as one space-separated string ("hld lld", or "*" for every type). */
export const encodeTags = (tags: MemoryTypeTag[]) =>
  tags.includes('*') ? '*' : [...new Set(tags)].join(' ');
const decodeTags = (s: string): MemoryTypeTag[] =>
  s.trim() ? (s.trim().split(/\s+/) as MemoryTypeTag[]) : ['*'];

/** An item applies to an interview type if it's tagged with it or with every type. */
export const appliesTo = (tags: MemoryTypeTag[], type: InterviewType) =>
  type === 'mixed' || tags.includes('*') || tags.includes(type);

const toItem = (r: ItemRaw): StoredItem => ({
  id: r.id,
  kind: r.kind as MemoryKind,
  typeTags: decodeTags(r.type_tags),
  text: r.text,
  importance: r.importance,
  evidenceCount: r.evidence_count,
  firstSeen: r.first_seen,
  lastSeen: r.last_seen,
  status: r.status as MemoryStatus,
  pinned: r.pinned === 1,
  dimension: r.dimension,
  lastInterviewId: r.last_interview_id,
});

export interface NewItem {
  kind: MemoryKind;
  typeTags: MemoryTypeTag[];
  text: string;
  importance: number;
  dimension?: string | null;
  interviewId: string | null;
  at: string;
}

export interface Digest {
  interviewId: string;
  type: InterviewType;
  digestMd: string;
  questions: string[];
  /** The discussion takeaways this digest already includes (null = none). */
  debriefMd: string | null;
  createdAt: string;
}

export interface RecallHit {
  interviewId: string;
  source: string;
  snippet: string;
  type: InterviewType;
  at: string;
}

/** Interviews that count for memory: real (not playground) and not forgotten. */
const IN_MEMORY = `json_extract(i.config_json, '$.playground') IS NULL AND i.forgotten = 0`;

/** FTS5 query from free text: each word quoted (no syntax errors), any word may match. */
export function ftsQuery(text: string): string | null {
  const words = (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1);
  const unique = [...new Set(words)].slice(0, 24);
  return unique.length ? unique.map((w) => `"${w}"`).join(' OR ') : null;
}

const clampImportance = (n: number) => Math.min(5, Math.max(1, Math.round(n)));

/** Memory: profile, atomic items, per-interview digests, and the search behind recall (Phase 6). */
export function memoryRepo(db: Database) {
  const itemById = db.prepare<[string], ItemRaw>('SELECT * FROM memory_items WHERE id = ?');
  return {
    profile(): { md: string; updatedAt: string } {
      const r = db
        .prepare<[], { profile_md: string; updated_at: string }>(
          'SELECT profile_md, updated_at FROM profile WHERE id = 1',
        )
        .get();
      return { md: r?.profile_md ?? '', updatedAt: r?.updated_at ?? new Date(0).toISOString() };
    },
    setProfile(md: string, at = new Date().toISOString()): void {
      db.prepare(
        `INSERT INTO profile (id, profile_md, updated_at) VALUES (1, ?, ?)
           ON CONFLICT (id) DO UPDATE SET profile_md = excluded.profile_md, updated_at = excluded.updated_at`,
      ).run(md, at);
    },

    items(status?: MemoryStatus): StoredItem[] {
      const rows = status
        ? db
            .prepare<[string], ItemRaw>(
              'SELECT * FROM memory_items WHERE status = ? ORDER BY importance DESC, last_seen DESC',
            )
            .all(status)
        : db
            .prepare<[], ItemRaw>('SELECT * FROM memory_items ORDER BY importance DESC, last_seen DESC')
            .all();
      return rows.map(toItem);
    },
    item(id: string): StoredItem | undefined {
      const r = itemById.get(id);
      return r && toItem(r);
    },
    insert(n: NewItem): StoredItem {
      const id = newId();
      db.prepare(
        `INSERT INTO memory_items (id, kind, type_tags, text, importance, evidence_count, first_seen,
           last_seen, status, pinned, dimension, last_interview_id)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'active', 0, ?, ?)`,
      ).run(
        id,
        n.kind,
        encodeTags(n.typeTags),
        n.text,
        clampImportance(n.importance),
        n.at,
        n.at,
        n.dimension ?? null,
        n.interviewId,
      );
      return this.item(id)!;
    },
    update(
      id: string,
      p: Partial<{
        text: string;
        importance: number;
        evidenceCount: number;
        lastSeen: string;
        status: MemoryStatus;
        pinned: boolean;
        typeTags: MemoryTypeTag[];
        dimension: string | null;
        lastInterviewId: string | null;
      }>,
    ): StoredItem | undefined {
      const cols: Record<string, unknown> = {};
      if (p.text !== undefined) cols.text = p.text;
      if (p.importance !== undefined) cols.importance = clampImportance(p.importance);
      if (p.evidenceCount !== undefined) cols.evidence_count = p.evidenceCount;
      if (p.lastSeen !== undefined) cols.last_seen = p.lastSeen;
      if (p.status !== undefined) cols.status = p.status;
      if (p.pinned !== undefined) cols.pinned = p.pinned ? 1 : 0;
      if (p.typeTags !== undefined) cols.type_tags = encodeTags(p.typeTags);
      if (p.dimension !== undefined) cols.dimension = p.dimension;
      if (p.lastInterviewId !== undefined) cols.last_interview_id = p.lastInterviewId;
      const keys = Object.keys(cols);
      if (keys.length)
        db.prepare(
          `UPDATE memory_items SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`,
        ).run({
          ...cols,
          id,
        });
      return this.item(id);
    },
    remove(id: string): boolean {
      return db.prepare('DELETE FROM memory_items WHERE id = ?').run(id).changes > 0;
    },
    /** Existing items of a kind whose text shares words with `text`, best match first (F6.3). */
    similar(kind: MemoryKind, text: string, limit = 3): StoredItem[] {
      const q = ftsQuery(text);
      if (!q) return [];
      return db
        .prepare<[string, string, number], ItemRaw>(
          `SELECT m.* FROM fts_items f JOIN memory_items m ON m.rowid = f.rowid
             WHERE fts_items MATCH ? AND m.kind = ? ORDER BY bm25(fts_items) LIMIT ?`,
        )
        .all(q, kind, limit)
        .map(toItem);
    },

    digest(interviewId: string): Digest | undefined {
      const r = db
        .prepare<
          [string],
          {
            interview_id: string;
            type: string;
            digest_md: string;
            questions_json: string;
            debrief_md: string | null;
            created_at: string;
          }
        >('SELECT * FROM digests WHERE interview_id = ?')
        .get(interviewId);
      return (
        r && {
          interviewId: r.interview_id,
          type: r.type as InterviewType,
          digestMd: r.digest_md,
          questions: JSON.parse(r.questions_json) as string[],
          debriefMd: r.debrief_md,
          createdAt: r.created_at,
        }
      );
    },
    /** Saves the digest and (re)indexes it for recall (F6.2). */
    saveDigest(d: Digest): void {
      db.transaction(() => {
        db.prepare(
          `INSERT INTO digests (interview_id, type, digest_md, questions_json, debrief_md, created_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (interview_id) DO UPDATE SET digest_md = excluded.digest_md,
               questions_json = excluded.questions_json, debrief_md = excluded.debrief_md`,
        ).run(d.interviewId, d.type, d.digestMd, JSON.stringify(d.questions), d.debriefMd, d.createdAt);
        db.prepare(`DELETE FROM fts_memory WHERE interview_id = ? AND source = 'digest'`).run(d.interviewId);
        db.prepare(`INSERT INTO fts_memory (interview_id, source, text) VALUES (?, 'digest', ?)`).run(
          d.interviewId,
          d.digestMd,
        );
      })();
    },
    /**
     * Questions asked in the most recent `interviews` digested interviews of a type (all types
     * for mixed), newest interview first (F6.4).
     */
    pastQuestions(type: InterviewType, interviews = 10): { at: string; questions: string[] }[] {
      const where = type === 'mixed' ? '' : 'AND d.type = @type';
      return db
        .prepare<{ type: string; n: number }, { at: string; questions_json: string }>(
          `SELECT COALESCE(i.started_at, i.created_at) AS at, d.questions_json
             FROM digests d JOIN interviews i ON i.id = d.interview_id
             WHERE ${IN_MEMORY} ${where}
             ORDER BY at DESC LIMIT @n`,
        )
        .all({ type, n: interviews })
        .map((r) => ({ at: r.at, questions: JSON.parse(r.questions_json) as string[] }));
    },
    /** Interviews in memory that took place after a moment (the "not seen in 8 interviews" rule, F6.3). */
    interviewsSince(at: string): number {
      return db
        .prepare(
          `SELECT COUNT(*) FROM digests d JOIN interviews i ON i.id = d.interview_id
             WHERE ${IN_MEMORY} AND COALESCE(i.started_at, i.created_at) > ?`,
        )
        .pluck()
        .get(at) as number;
    },
    /** BM25 search over digests, takeaways and transcript chunks of past interviews (F6.5). */
    search(query: string, excludeInterviewId: string, limit = 3): RecallHit[] {
      const q = ftsQuery(query);
      if (!q) return [];
      const rows = db
        .prepare<
          [string, string],
          { interview_id: string; source: string; snippet: string; type: string; at: string }
        >(
          `SELECT f.interview_id, f.source, snippet(fts_memory, 2, '', '', '…', 32) AS snippet,
                  i.type, COALESCE(i.started_at, i.created_at) AS at
             FROM fts_memory f JOIN interviews i ON i.id = f.interview_id
             WHERE fts_memory MATCH ? AND f.interview_id != ? AND ${IN_MEMORY}
             ORDER BY bm25(fts_memory) LIMIT 20`,
        )
        .all(q, excludeInterviewId);
      // At most two hits from one interview, so three results can show more than one past interview.
      const perInterview = new Map<string, number>();
      const out: RecallHit[] = [];
      for (const r of rows) {
        const n = perInterview.get(r.interview_id) ?? 0;
        if (n >= 2) continue;
        perInterview.set(r.interview_id, n + 1);
        out.push({
          interviewId: r.interview_id,
          source: r.source,
          snippet: r.snippet,
          type: r.type as InterviewType,
          at: r.at,
        });
        if (out.length >= limit) break;
      }
      return out;
    },
    /** Scored real interviews with no digest yet (F6.6 catch-up), oldest first. */
    missing(): string[] {
      return db
        .prepare(
          `SELECT i.id FROM interviews i JOIN evaluations e ON e.interview_id = i.id
             LEFT JOIN digests d ON d.interview_id = i.id
             WHERE ${IN_MEMORY} AND d.interview_id IS NULL
               AND json_extract(e.report_json, '$.insufficient') IS NOT 1
             ORDER BY COALESCE(i.started_at, i.created_at)`,
        )
        .pluck()
        .all() as string[];
    },
    inMemory(interviewId: string): boolean {
      return (
        db.prepare(`SELECT 1 FROM interviews i WHERE i.id = ? AND ${IN_MEMORY}`).pluck().get(interviewId) ===
        1
      );
    },
    /**
     * "Forget everything" (F6.6): items, digests, profile and every search row go; interviews,
     * reports and takeaways stay, marked so they never come back into memory.
     */
    forgetAll(at = new Date().toISOString()): void {
      db.transaction(() => {
        db.prepare('DELETE FROM memory_items').run();
        db.prepare('DELETE FROM digests').run();
        db.prepare('DELETE FROM fts_memory').run();
        db.prepare('UPDATE interviews SET forgotten = 1').run();
        this.setProfile('', at);
      })();
    },
  };
}
export type MemoryRepo = ReturnType<typeof memoryRepo>;
