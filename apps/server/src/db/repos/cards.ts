import type { Database } from 'better-sqlite3';
import type { CardResult, DueCard, Flashcard } from '@ip/shared';
import { newId } from '../id.js';

const DAY = 86_400_000;
/** Days until a card in box N (1–5) comes back after "Got it". */
export const BOX_INTERVAL_DAYS = [1, 3, 7, 16, 35] as const;
/** "Again": back to box 1, shown again soon. */
export const AGAIN_DELAY_MS = 10 * 60_000;

/**
 * Leitner scheduling (F8.6). "Got it" moves a card up a box and pushes it out by that box's
 * interval; "Again" sends it back to box 1, due again in a few minutes.
 */
export function schedule(box: number, result: CardResult, now: number): { box: number; dueAt: string } {
  if (result === 'again') return { box: 1, dueAt: new Date(now + AGAIN_DELAY_MS).toISOString() };
  const next = Math.min(5, box + 1);
  return { box: next, dueAt: new Date(now + BOX_INTERVAL_DAYS[next - 1]! * DAY).toISOString() };
}

interface Raw {
  id: string;
  lesson_id: string;
  front: string;
  back: string;
  box: number;
  due_at: string;
}

const toCard = (r: Raw): Flashcard => ({
  id: r.id,
  lessonId: r.lesson_id,
  front: r.front,
  back: r.back,
  box: r.box,
  dueAt: r.due_at,
});

/** Flashcards written at the end of a lesson (F8.6). */
export function cardsRepo(db: Database) {
  return {
    /** New cards start in box 1, due tomorrow (the lesson itself was today's study). */
    add(lessonId: string, cards: { front: string; back: string }[], now = Date.now()): Flashcard[] {
      const insert = db.prepare(
        `INSERT INTO cards (id, lesson_id, front, back, box, due_at, created_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
      );
      const due = new Date(now + BOX_INTERVAL_DAYS[0] * DAY).toISOString();
      const at = new Date(now).toISOString();
      return db.transaction(() =>
        cards.map((c) => {
          const id = newId();
          insert.run(id, lessonId, c.front, c.back, due, at);
          return { id, lessonId, front: c.front, back: c.back, box: 1, dueAt: due };
        }),
      )();
    },
    forLesson(lessonId: string): Flashcard[] {
      return db
        .prepare<[string], Raw>('SELECT * FROM cards WHERE lesson_id = ? ORDER BY created_at, id')
        .all(lessonId)
        .map(toCard);
    },
    /** Cards due now, oldest due first, with their lesson's topic. */
    due(now = Date.now(), limit = 50): DueCard[] {
      return db
        .prepare<[string, number], Raw & { topic: string | null }>(
          `SELECT c.*, json_extract(i.config_json, '$.lesson.topic') AS topic
             FROM cards c JOIN interviews i ON i.id = c.lesson_id
             WHERE c.due_at <= ? ORDER BY c.due_at, c.id LIMIT ?`,
        )
        .all(new Date(now).toISOString(), limit)
        .map((r) => ({ ...toCard(r), topic: r.topic ?? '' }));
    },
    /** Card counts per lesson: all, and due now. */
    counts(now = Date.now()): Map<string, { cards: number; due: number }> {
      const rows = db
        .prepare<[string], { lesson_id: string; cards: number; due: number }>(
          `SELECT lesson_id, COUNT(*) AS cards, SUM(due_at <= ?) AS due FROM cards GROUP BY lesson_id`,
        )
        .all(new Date(now).toISOString());
      return new Map(rows.map((r) => [r.lesson_id, { cards: r.cards, due: r.due ?? 0 }]));
    },
    review(id: string, result: CardResult, now = Date.now()): Flashcard | undefined {
      const r = db.prepare<[string], Raw>('SELECT * FROM cards WHERE id = ?').get(id);
      if (!r) return undefined;
      const next = schedule(r.box, result, now);
      db.prepare('UPDATE cards SET box = ?, due_at = ?, reviewed_at = ? WHERE id = ?').run(
        next.box,
        next.dueAt,
        new Date(now).toISOString(),
        id,
      );
      return { ...toCard(r), ...next };
    },
  };
}
