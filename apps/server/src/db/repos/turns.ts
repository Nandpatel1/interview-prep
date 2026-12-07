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
  return {
    add(t: NewTurn): TranscriptTurn {
      const id = newId();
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
      // 'system' turns never reach the transcript panel; callers only show candidate/interviewer.
      const role = t.role as TranscriptTurn['role'];
      return { id, role, text: t.text, ...(t.interrupted ? { interrupted: true } : {}) };
    },
    /** Candidate + interviewer turns for the transcript panel, oldest first. */
    transcript(interviewId: string): TranscriptTurn[] {
      return db
        .prepare<[string], Raw>(
          `SELECT id, role, text, interrupted FROM turns
             WHERE interview_id = ? AND role != 'system' ORDER BY started_at, id`,
        )
        .all(interviewId)
        .map((r) => ({
          id: r.id,
          role: r.role as 'candidate' | 'interviewer',
          text: r.text,
          ...(r.interrupted ? { interrupted: true } : {}),
        }));
    },
  };
}
