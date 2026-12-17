import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { BookOpenCheck, GraduationCap, Layers3, Play, RotateCcw } from 'lucide-react';
import type { LessonDetail } from '@ip/shared';
import { api } from '@/lib/api';
import { Button, Spinner } from '@/components/ui';
import { Markdown } from '@/features/workspace/board/Markdown';
import { formatDuration } from '@/features/report/score';
import { ReviewDialog } from './ReviewDialog';

/**
 * After a lesson (F8.5, F8.6): what you learned (notes), your flashcards, and the way back in.
 * Notes are written in the background; this waits for them.
 */
export function LessonComplete({
  lessonId,
  topic,
  notesSignal,
  onContinue,
}: {
  lessonId: string;
  topic: string;
  /** The room's live notes state; a change refetches. */
  notesSignal: string | null;
  onContinue: () => void;
}) {
  const [data, setData] = useState<LessonDetail | null>(null);
  const [practice, setPractice] = useState(false);
  const writing = data?.notesState === 'writing' || notesSignal === 'writing';

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const load = () =>
      api
        .lesson(lessonId)
        .then((d) => {
          if (!alive) return;
          setData(d);
          // Notes take ~10–20 s; check again until they're there.
          if (d.notesState === 'writing') timer = window.setTimeout(load, 2500);
        })
        .catch(() => {});
    void load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [lessonId, notesSignal]);

  const minutes = formatDuration(data?.elapsedMs ?? null);
  const cards = data?.cards ?? [];

  return (
    <div className="flex w-full max-w-xl flex-1 animate-fade-in flex-col gap-6 py-10">
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="flex size-14 items-center justify-center rounded-full bg-accent/15 text-accent">
          <GraduationCap size={28} />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Nice work</h1>
          <p className="mt-2 text-[15px] text-muted">
            {topic}
            {minutes ? ` · ${minutes}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" icon={<Play size={15} />} onClick={onContinue}>
            Continue lesson
          </Button>
          <Link to="/learn">
            <Button variant="ghost">Back to Learn</Button>
          </Link>
        </div>
      </div>

      <section className="rounded-card border border-line bg-panel/60 p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <BookOpenCheck size={16} className="text-accent" /> Your notes
        </h2>
        {writing ? (
          <p className="inline-flex items-center gap-2.5 text-sm text-muted" role="status">
            <Spinner size={14} /> Writing your notes and flashcards…
          </p>
        ) : data?.notes ? (
          <Markdown source={data.notes} />
        ) : data?.notesState === 'failed' ? (
          <p className="text-sm text-warning">
            The notes couldn't be written this time. They'll be written again when you continue and end the
            lesson.
          </p>
        ) : (
          <p className="text-sm text-muted">No notes for this lesson yet: they're written once you've talked a little.</p>
        )}
      </section>

      {cards.length > 0 && (
        <section className="flex items-center justify-between gap-4 rounded-card border border-line bg-panel/60 p-5">
          <div className="flex items-center gap-3">
            <Layers3 size={18} className="shrink-0 text-accent" />
            <div>
              <p className="text-sm font-semibold">
                {cards.length} flashcard{cards.length === 1 ? '' : 's'}
              </p>
              <p className="text-[13px] text-muted">They come back for review on the Learn page, spaced out over days.</p>
            </div>
          </div>
          <Button variant="secondary" icon={<RotateCcw size={14} />} onClick={() => setPractice(true)}>
            Practise now
          </Button>
        </section>
      )}

      <ReviewDialog
        open={practice}
        onOpenChange={setPractice}
        cards={cards.map((c) => ({ ...c, topic }))}
        mode="practice"
      />
    </div>
  );
}
