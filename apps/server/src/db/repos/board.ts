import type { Database } from 'better-sqlite3';
import type { BoardItem, BoardKind } from '@ip/shared';
import { newId } from '../id.js';

interface Raw {
  id: string;
  kind: BoardKind;
  title: string | null;
  language: string | null;
  content: string;
  created_at: string;
}

const toItem = (r: Raw): BoardItem => ({
  id: r.id,
  kind: r.kind,
  title: r.title ?? '',
  content: r.content,
  ...(r.language ? { language: r.language } : {}),
  createdAt: r.created_at,
});

/** What the interviewer put on the board (F3.2). */
export function boardRepo(db: Database) {
  return {
    add(
      interviewId: string,
      item: Omit<BoardItem, 'id' | 'createdAt'>,
      at = new Date(),
      phase: 'interview' | 'debrief' = 'interview',
    ): BoardItem {
      const row: Raw = {
        id: newId(),
        kind: item.kind,
        title: item.title || null,
        language: item.language ?? null,
        content: item.content,
        created_at: at.toISOString(),
      };
      db.prepare(
        `INSERT INTO board_items (id, interview_id, kind, title, language, content, created_at, phase)
         VALUES (@id, @interview_id, @kind, @title, @language, @content, @created_at, @phase)`,
      ).run({ ...row, interview_id: interviewId, phase });
      return toItem(row);
    },
    /** Everything on the board (both phases), or one phase only. */
    list(interviewId: string, phase?: 'interview' | 'debrief'): BoardItem[] {
      return db
        .prepare<[string, string | null, string | null], Raw>(
          `SELECT * FROM board_items WHERE interview_id = ? AND (? IS NULL OR phase = ?)
             ORDER BY created_at, id`,
        )
        .all(interviewId, phase ?? null, phase ?? null)
        .map(toItem);
    },
  };
}
