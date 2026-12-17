import type { NavigateFunction } from 'react-router';
import { api } from '@/lib/api';
import { unlockAudio } from '@/audio/context';

/**
 * "Teach me" from a report or the after-interview panel (F8.7): a lesson aimed at what went wrong
 * in that interview, opened and started right away. Call it from a click (it unlocks audio).
 */
export async function teachFromInterview(
  navigate: NavigateFunction,
  topic: string,
  sourceInterviewId: string,
): Promise<void> {
  await unlockAudio();
  const lesson = await api.createLesson({
    topic: topic.slice(0, 200),
    known: 'basics',
    goal: 'interview',
    minutes: 20,
    sourceInterviewId,
  });
  void navigate(`/lesson/${lesson.id}`, { state: { autostart: true } });
}
