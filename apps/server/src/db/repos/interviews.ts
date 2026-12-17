import type { Database } from 'better-sqlite3';
import { newId } from '../id.js';
import type {
  EndReason,
  InterviewConfig,
  InterviewInfo,
  InterviewKind,
  InterviewStatus,
  LessonPlan,
} from '@ip/shared';

export interface InterviewRow extends InterviewInfo {
  sdkSessionId: string | null;
  compactionMd: string | null;
  elapsedMs: number;
  debriefSessionId: string | null;
  debriefMd: string | null;
  /** The memory brief given to the interviewer (F6.4); null until the room first opened. */
  briefMd: string | null;
  /** Lessons (Phase 8): the teacher's roadmap and the notes written at the end. */
  lessonPlan: LessonPlan | null;
  lessonNotesMd: string | null;
}

export interface Raw {
  id: string;
  type: string;
  config_json: string;
  status: string;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  end_reason: string | null;
  sdk_session_id: string | null;
  compaction_md: string | null;
  elapsed_ms: number;
  debrief_session_id: string | null;
  debrief_md: string | null;
  brief_md: string | null;
  kind: string;
  lesson_plan_json: string | null;
  lesson_notes_md: string | null;
}

const parsePlan = (s: string | null): LessonPlan | null => {
  if (!s) return null;
  try {
    return JSON.parse(s) as LessonPlan;
  } catch {
    return null;
  }
};

export const toRow = (r: Raw): InterviewRow => {
  const config = JSON.parse(r.config_json) as Partial<InterviewConfig>;
  return {
    id: r.id,
    kind: (r.kind ?? 'interview') as InterviewKind,
    // `type` is a column (for indexing) and part of the config; the column wins.
    config: { level: 'mid', durationMin: 30, ...config, type: r.type } as InterviewConfig,
    status: r.status as InterviewStatus,
    createdAt: r.created_at,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    endReason: r.end_reason as EndReason | null,
    sdkSessionId: r.sdk_session_id,
    compactionMd: r.compaction_md,
    elapsedMs: r.elapsed_ms,
    debriefSessionId: r.debrief_session_id,
    debriefMd: r.debrief_md,
    briefMd: r.brief_md ?? null,
    lessonPlan: parsePlan(r.lesson_plan_json ?? null),
    lessonNotesMd: r.lesson_notes_md ?? null,
  };
};

/** The browser-facing part of a row. */
export const toInfo = (r: InterviewRow): InterviewInfo => ({
  id: r.id,
  kind: r.kind,
  config: r.config,
  status: r.status,
  createdAt: r.createdAt,
  startedAt: r.startedAt,
  endedAt: r.endedAt,
  endReason: r.endReason,
});

export function interviewsRepo(db: Database) {
  const byId = db.prepare<[string], Raw>('SELECT * FROM interviews WHERE id = ?');
  return {
    create(config: InterviewConfig, id: string = newId(), kind: InterviewKind = 'interview'): InterviewRow {
      db.prepare(
        'INSERT INTO interviews (id, type, config_json, created_at, kind) VALUES (?, ?, ?, ?, ?)',
      ).run(id, config.type, JSON.stringify(config), new Date().toISOString(), kind);
      return this.get(id)!;
    },
    get(id: string): InterviewRow | undefined {
      const r = byId.get(id);
      return r && toRow(r);
    },
    /** Most recent non-playground interview's config (setup screen pre-fill, F2.1). */
    lastConfig(): InterviewConfig | undefined {
      const r = db
        .prepare<[], Raw>(
          `SELECT * FROM interviews WHERE json_extract(config_json, '$.playground') IS NULL
             AND kind = 'interview' ORDER BY created_at DESC LIMIT 1`,
        )
        .get();
      return r && toRow(r).config;
    },
    /** Interviews that are started but not finished (to offer "rejoin"). */
    active(): InterviewRow[] {
      return db
        .prepare<[], Raw>(
          `SELECT * FROM interviews WHERE status IN ('connecting', 'live', 'paused', 'wrapping')
             AND json_extract(config_json, '$.playground') IS NULL AND kind = 'interview'
             ORDER BY created_at DESC`,
        )
        .all()
        .map(toRow);
    },
    setStatus(id: string, status: InterviewStatus): void {
      db.prepare('UPDATE interviews SET status = ? WHERE id = ?').run(status, id);
    },
    markStarted(id: string, at: string): void {
      db.prepare('UPDATE interviews SET started_at = COALESCE(started_at, ?) WHERE id = ?').run(at, id);
    },
    markEnded(id: string, reason: EndReason, at: string): void {
      db.prepare('UPDATE interviews SET ended_at = ?, end_reason = ? WHERE id = ?').run(at, reason, id);
    },
    setElapsed(id: string, ms: number): void {
      db.prepare('UPDATE interviews SET elapsed_ms = ? WHERE id = ?').run(Math.round(ms), id);
    },
    setSdkSession(id: string, sessionId: string): void {
      db.prepare('UPDATE interviews SET sdk_session_id = ? WHERE id = ?').run(sessionId, id);
    },
    /** Stored once, so the interviewer's prompt is the same bytes after a restart (F6.4). */
    setBrief(id: string, md: string): void {
      db.prepare('UPDATE interviews SET brief_md = ? WHERE id = ? AND brief_md IS NULL').run(md, id);
    },
    setDebriefSession(id: string, sessionId: string): void {
      db.prepare('UPDATE interviews SET debrief_session_id = ? WHERE id = ?').run(sessionId, id);
    },
    /** Saves the takeaways (F4.6) and keeps them searchable for memory recall (Phase 6). */
    setDebriefTakeaways(id: string, md: string): void {
      db.transaction(() => {
        db.prepare('UPDATE interviews SET debrief_md = ? WHERE id = ?').run(md, id);
        db.prepare(`DELETE FROM fts_memory WHERE interview_id = ? AND source = 'debrief'`).run(id);
        db.prepare(`INSERT INTO fts_memory (interview_id, source, text) VALUES (?, 'debrief', ?)`).run(
          id,
          md,
        );
      })();
    },
    setCompaction(id: string, md: string): void {
      db.prepare('UPDATE interviews SET compaction_md = ? WHERE id = ?').run(md, id);
    },
    /** The lesson's roadmap (F8.3). */
    setLessonPlan(id: string, plan: LessonPlan): void {
      db.prepare('UPDATE interviews SET lesson_plan_json = ? WHERE id = ?').run(JSON.stringify(plan), id);
    },
    /** Lesson notes (F8.6), also searchable by the interviewer's recall_memory. */
    setLessonNotes(id: string, md: string, topic: string): void {
      db.transaction(() => {
        db.prepare('UPDATE interviews SET lesson_notes_md = ? WHERE id = ?').run(md, id);
        db.prepare(`DELETE FROM fts_memory WHERE interview_id = ? AND source = 'lesson'`).run(id);
        db.prepare(`INSERT INTO fts_memory (interview_id, source, text) VALUES (?, 'lesson', ?)`).run(
          id,
          `Studied "${topic}" in a lesson.\n${md}`,
        );
      })();
    },
    /** Every lesson, newest first (Learn page). */
    lessons(): InterviewRow[] {
      return db
        .prepare<[], Raw>(`SELECT * FROM interviews WHERE kind = 'lesson' ORDER BY created_at DESC`)
        .all()
        .map(toRow);
    },
  };
}
