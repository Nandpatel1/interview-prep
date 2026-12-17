import type { Database } from 'better-sqlite3';
import type { BoardItem, BoardKind, SessionPhase } from '@ip/shared';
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
      phase: SessionPhase = 'interview',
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
    list(interviewId: string, phase?: SessionPhase): BoardItem[] {
      return db
        .prepare<[string, string | null, string | null], Raw>(
          `SELECT * FROM board_items WHERE interview_id = ? AND (? IS NULL OR phase = ?)
             ORDER BY created_at, id`,
        )
        .all(interviewId, phase ?? null, phase ?? null)
        .map(toItem);
    },
    /** One item, with the interview it belongs to. */
    get(id: string): (BoardItem & { interviewId: string }) | undefined {
      const r = db
        .prepare<[string], Raw & { interview_id: string }>('SELECT * FROM board_items WHERE id = ?')
        .get(id);
      return r && { ...toItem(r), interviewId: r.interview_id };
    },
    /** Replaces an item's content (a quiz once answered). */
    setContent(id: string, content: string): BoardItem | undefined {
      db.prepare('UPDATE board_items SET content = ? WHERE id = ?').run(content, id);
      const item = this.get(id);
      if (!item) return undefined;
      const { interviewId: _i, ...rest } = item;
      return rest;
    },
  };
}
