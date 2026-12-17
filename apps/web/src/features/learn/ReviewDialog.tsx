import { useEffect, useState } from 'react';
import { Dialog as D } from 'radix-ui';
import { AnimatePresence, motion } from 'motion/react';
import { PartyPopper, RotateCcw, ThumbsUp, X } from 'lucide-react';
import type { CardResult, Flashcard } from '@ip/shared';
import { api } from '@/lib/api';
import { Button, Kbd } from '@/components/ui';
import { cn } from '@/lib/cn';

type Card = Flashcard & { topic?: string };

/**
 * Flashcard review (F8.6): think, flip, and say how it went. In "review" mode the answer
 * reschedules the card (Leitner); "practice" (right after a lesson) changes nothing. "Again"
 * cards come back at the end of this session too.
 */
export function ReviewDialog({
  open,
  onOpenChange,
  cards,
  mode,
  onReviewed,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cards: Card[];
  mode: 'review' | 'practice';
  onReviewed?: () => void;
}) {
  const [queue, setQueue] = useState<Card[]>([]);
  const [flipped, setFlipped] = useState(false);
  const [stats, setStats] = useState({ good: 0, again: 0 });
  const [total, setTotal] = useState(0);
  // A new session every time it opens (adjusting state on a prop change, in render).
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setQueue(cards);
      setTotal(cards.length);
      setFlipped(false);
      setStats({ good: 0, again: 0 });
    }
  }

  const card = queue[0];
  const answer = (result: CardResult) => {
    if (!card || !flipped) return;
    if (mode === 'review') void api.reviewCard(card.id, result).then(() => onReviewed?.());
    setStats((s) => ({ ...s, [result]: s[result] + 1 }));
    setQueue((q) => (result === 'again' ? [...q.slice(1), q[0]!] : q.slice(1)));
    setFlipped(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (!flipped) setFlipped(true);
        else answer('good');
      } else if (flipped && e.key === '1') answer('again');
      else if (flipped && e.key === '2') answer('good');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const done = total > 0 && queue.length === 0;
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 animate-fade-in bg-black/60 backdrop-blur-[2px]" />
        <D.Content className="fixed left-1/2 top-1/2 z-50 flex w-[min(92vw,560px)] -translate-x-1/2 -translate-y-1/2 animate-pop-in flex-col gap-5 rounded-card border border-line bg-panel p-7 shadow-overlay focus:outline-none">
          <div className="flex items-center justify-between gap-4">
            <D.Title className="text-lg font-semibold tracking-tight">
              {mode === 'review' ? 'Review' : 'Practise your cards'}
            </D.Title>
            <D.Description className="sr-only">Flashcards: think of the answer, flip, then rate it.</D.Description>
            <div className="flex items-center gap-3">
              {!done && total > 0 && (
                <span className="text-[13px] text-muted tabular-nums">
                  {Math.min(total, total - queue.length + 1)} / {total}
                </span>
              )}
              <D.Close
                aria-label="Close"
                className="cursor-pointer rounded-md p-1.5 text-muted transition-colors hover:bg-raised hover:text-fg"
              >
                <X size={16} />
              </D.Close>
            </div>
          </div>

          {done || !card ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <PartyPopper size={28} className="text-accent" />
              <p className="text-lg font-semibold">{total ? 'All done' : 'Nothing to review'}</p>
              {total > 0 && (
                <p className="text-sm text-muted">
                  {stats.good} got it{stats.again ? ` · ${stats.again} to look at again` : ''}.
                  {mode === 'review' && ' They come back when they’re due.'}
                </p>
              )}
              <D.Close asChild>
                <Button variant="primary" className="mt-3">
                  Done
                </Button>
              </D.Close>
            </div>
          ) : (
            <>
              <button
                onClick={() => setFlipped(true)}
                className={cn(
                  'flex min-h-56 cursor-pointer flex-col items-center justify-center gap-4 rounded-card border px-8 py-8 text-center transition-colors duration-200',
                  flipped ? 'cursor-default border-accent/30 bg-accent/5' : 'border-line bg-raised/60 hover:border-line-strong',
                )}
              >
                {card.topic && <span className="text-[11px] tracking-wide text-faint uppercase">{card.topic}</span>}
                <p className="text-[17px] leading-relaxed font-medium text-fg">{card.front}</p>
                <AnimatePresence initial={false}>
                  {flipped ? (
                    <motion.p
                      key="back"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                      className="border-t border-line pt-4 text-[15px] leading-relaxed text-fg/90"
                    >
                      {card.back}
                    </motion.p>
                  ) : (
                    <span className="text-[13px] text-faint">
                      Think of your answer, then click or press <Kbd combo="Space" className="mx-1" />
                    </span>
                  )}
                </AnimatePresence>
              </button>
              <div className="flex justify-center gap-3">
                <Button
                  variant="secondary"
                  icon={<RotateCcw size={15} />}
                  disabled={!flipped}
                  onClick={() => answer('again')}
                >
                  Again <Kbd combo="1" className="ml-1" />
                </Button>
                <Button
                  variant="primary"
                  icon={<ThumbsUp size={15} />}
                  disabled={!flipped}
                  onClick={() => answer('good')}
                >
                  Got it <Kbd combo="2" className="ml-1" />
                </Button>
              </div>
            </>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
