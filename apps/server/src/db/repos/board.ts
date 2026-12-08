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
    add(interviewId: string, item: Omit<BoardItem, 'id' | 'createdAt'>, at = new Date()): BoardItem {
      const row: Raw = {
        id: newId(),
        kind: item.kind,
        title: item.title || null,
        language: item.language ?? null,
        content: item.content,
        created_at: at.toISOString(),
      };
      db.prepare(
        `INSERT INTO board_items (id, interview_id, kind, title, language, content, created_at)
         VALUES (@id, @interview_id, @kind, @title, @language, @content, @created_at)`,
      ).run({ ...row, interview_id: interviewId });
      return toItem(row);
    },
    list(interviewId: string): BoardItem[] {
      return db
        .prepare<[string], Raw>('SELECT * FROM board_items WHERE interview_id = ? ORDER BY created_at, id')
        .all(interviewId)
        .map(toItem);
    },
  };
}
