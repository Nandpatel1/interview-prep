import { useState } from 'react';
import { motion } from 'motion/react';
import { Check, Lightbulb, X } from 'lucide-react';
import type { QuizContent } from '@ip/shared';
import { cn } from '@/lib/cn';

export function parseQuiz(content: string): QuizContent | null {
  try {
    const q = JSON.parse(content) as QuizContent;
    return Array.isArray(q.options) ? q : null;
  } catch {
    return null;
  }
}

const LETTERS = 'ABCDE';

/**
 * A quick check from the teacher (F8.3): click an option and see right away whether it was
 * right, with the why. The teacher hears your pick and reacts to it.
 */
export function Quiz({ quiz, onAnswer }: { quiz: QuizContent; onAnswer?: (choice: number) => void }) {
  // Shown at once on click; the server's saved answer takes over when it arrives.
  const [local, setLocal] = useState<number | undefined>(undefined);
  const picked = quiz.picked ?? local;
  const answered = picked !== undefined;
  const right = picked === quiz.answer;
  return (
    <div className="flex flex-col gap-3 px-1">
      <p className="text-[15px] leading-relaxed font-medium text-fg">{quiz.question}</p>
      <div className="flex flex-col gap-2" role="radiogroup" aria-label={quiz.question}>
        {quiz.options.map((o, i) => {
          const isAnswer = i === quiz.answer;
          const isPicked = i === picked;
          return (
            <button
              key={i}
              role="radio"
              aria-checked={isPicked}
              disabled={answered || !onAnswer}
              onClick={() => {
                setLocal(i);
                onAnswer?.(i);
              }}
              className={cn(
                'flex items-start gap-3 rounded-control border px-3.5 py-2.5 text-left text-sm transition-colors duration-150',
                !answered && onAnswer && 'cursor-pointer border-line bg-panel hover:border-accent/50 hover:bg-raised',
                !answered && !onAnswer && 'border-line bg-panel opacity-70',
                answered && isAnswer && 'border-success/50 bg-success/10 text-fg',
                answered && isPicked && !isAnswer && 'border-danger/50 bg-danger/10 text-fg',
                answered && !isAnswer && !isPicked && 'border-line bg-panel opacity-50',
              )}
            >
              <span
                className={cn(
                  'inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold',
                  answered && isAnswer
                    ? 'border-success bg-success text-bg'
                    : answered && isPicked
                      ? 'border-danger bg-danger text-bg'
                      : 'border-line-strong text-muted',
                )}
              >
                {answered && isAnswer ? (
                  <Check size={13} strokeWidth={3} />
                ) : answered && isPicked ? (
                  <X size={13} strokeWidth={3} />
                ) : (
                  LETTERS[i]
                )}
              </span>
              <span className="pt-0.5 leading-relaxed">{o}</span>
            </button>
          );
        })}
      </div>
      {answered && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          role="status"
          className={cn(
            'flex items-start gap-2.5 rounded-control border px-3.5 py-3 text-sm leading-relaxed',
            right ? 'border-success/30 bg-success/5' : 'border-warning/30 bg-warning/5',
          )}
        >
          <Lightbulb size={16} className={cn('mt-0.5 shrink-0', right ? 'text-success' : 'text-warning')} />
          <span>
            <strong className="font-semibold">{right ? 'Yes! ' : 'Not quite. '}</strong>
            {quiz.explain}
          </span>
        </motion.div>
      )}
    </div>
  );
}
