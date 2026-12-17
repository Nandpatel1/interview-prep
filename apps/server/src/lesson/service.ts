import type { LessonDetail } from '@ip/shared';
import type { Repos } from '../db/repos/index.js';
import type { OneShot } from '../claude/oneshot.js';
import type { TurnUsage } from '../claude/conversation.js';
import { buildDemo } from './demo.js';
import { writeLessonNotes } from './notes.js';

/**
 * Background work around lessons (Phase 8): interactive demos while teaching, and notes +
 * flashcards when a lesson ends. One instance per server; sessions and routes share it.
 */
export class LessonService {
  private writing = new Set<string>();
  private failed = new Set<string>();

  constructor(
    private readonly deps: { repos: Repos; oneShot: OneShot; log?: (m: string) => void },
  ) {}

  buildDemo(req: { title: string; spec: string; topic: string }): Promise<{ html: string; usage: TurnUsage }> {
    return buildDemo(this.deps.oneShot, req);
  }

  notesState(lessonId: string): LessonDetail['notesState'] {
    if (this.writing.has(lessonId)) return 'writing';
    if (this.failed.has(lessonId)) return 'failed';
    return this.deps.repos.interviews.get(lessonId)?.lessonNotesMd ? 'done' : 'none';
  }

  /**
   * Notes + flashcards for a lesson that just ended (F8.6). Resolves true when they were saved.
   * Skipped when the learner never said or did anything.
   */
  async afterLesson(lessonId: string): Promise<boolean> {
    const { repos, oneShot } = this.deps;
    const row = repos.interviews.get(lessonId);
    const topic = row?.config.lesson?.topic;
    if (!row || !topic || this.writing.has(lessonId)) return false;
    const turns = repos.turns.log(lessonId, 'lesson');
    if (!turns.some((t) => t.role === 'candidate' || /^\((learner|quiz)/.test(t.text))) return false;
    this.writing.add(lessonId);
    this.failed.delete(lessonId);
    try {
      const { result, usage } = await writeLessonNotes(oneShot, {
        topic,
        turns,
        compaction: row.compactionMd,
        previousNotes: row.lessonNotesMd,
        previousCards: repos.cards.forLesson(lessonId).map((c) => c.front),
      });
      for (const u of usage) repos.usage.record({ interviewId: lessonId, ...u, purpose: 'background' });
      repos.interviews.setLessonNotes(lessonId, result.notes, topic);
      if (result.cards.length) repos.cards.add(lessonId, result.cards);
      this.deps.log?.(`[${lessonId}] lesson notes saved (${result.cards.length} cards)`);
      return true;
    } catch (err) {
      this.failed.add(lessonId);
      this.deps.log?.(`[${lessonId}] lesson notes failed: ${(err as Error).message}`);
      return false;
    } finally {
      this.writing.delete(lessonId);
    }
  }
}
