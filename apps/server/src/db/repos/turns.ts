import type { Database } from 'better-sqlite3';
import { newId } from '../id.js';
import type { TranscriptTurn } from '@ip/shared';

export interface NewTurn {
  interviewId: string;
  role: 'candidate' | 'interviewer' | 'system';
  text: string;
  phase?: 'interview' | 'debrief';
  startedAt: string;
  endedAt?: string | null;
  usage?: unknown;
  interrupted?: boolean;
}

interface Raw {
  id: string;
  role: 'candidate' | 'interviewer' | 'system';
  text: string;
  interrupted: number;
}

export function turnsRepo(db: Database) {
  const insert = db.prepare(
    `INSERT INTO turns (id, interview_id, phase, role, text, started_at, ended_at, usage_json, interrupted)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const ftsInsert = db.prepare(
    `INSERT INTO fts_memory (interview_id, source, text) VALUES (?, 'transcript', ?)`,
  );
  return {
    add(t: NewTurn): TranscriptTurn {
      const id = newId();
      db.transaction(() => {
        insert.run(
          id,
          t.interviewId,
          t.phase ?? 'interview',
          t.role,
          t.text,
          t.startedAt,
          t.endedAt ?? null,
          t.usage === undefined ? null : JSON.stringify(t.usage),
          t.interrupted ? 1 : 0,
        );
        // F2.9: transcript chunks are searchable for memory recall (Phase 6).
        if (t.role !== 'system' && (t.phase ?? 'interview') === 'interview') {
          ftsInsert.run(t.interviewId, `${t.role === 'candidate' ? 'Candidate' : 'Interviewer'}: ${t.text}`);
        }
      })();
      // 'system' turns never reach the transcript panel; callers only show candidate/interviewer.
      const role = t.role as TranscriptTurn['role'];
      return { id, role, text: t.text, ...(t.interrupted ? { interrupted: true } : {}) };
    },
    /** Every turn of one phase including system notes, oldest first (compaction, evaluation). */
    log(
      interviewId: string,
      phase: 'interview' | 'debrief' = 'interview',
    ): { role: NewTurn['role']; text: string }[] {
      return db
        .prepare<[string, string], { role: NewTurn['role']; text: string }>(
          `SELECT role, text FROM turns WHERE interview_id = ? AND phase = ?
             ORDER BY started_at, id`,
        )
        .all(interviewId, phase);
    },
    /** Candidate + interviewer turns of one phase for the transcript panel, oldest first. */
    transcript(interviewId: string, phase: 'interview' | 'debrief' = 'interview'): TranscriptTurn[] {
      return db
        .prepare<[string, string], Raw>(
          `SELECT id, role, text, interrupted FROM turns
             WHERE interview_id = ? AND phase = ? AND role != 'system' ORDER BY started_at, id`,
        )
        .all(interviewId, phase)
        .map((r) => ({
          id: r.id,
          role: r.role as 'candidate' | 'interviewer',
          text: r.text,
          ...(r.interrupted ? { interrupted: true } : {}),
        }));
    },
  };
}
