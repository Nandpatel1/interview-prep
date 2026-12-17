import { Check } from 'lucide-react';
import type { LessonPlan } from '@ip/shared';
import { cn } from '@/lib/cn';

/** The lesson's roadmap (F8.3): where you are and what's next, kept current by the teacher. */
export function PlanRail({ plan }: { plan: LessonPlan }) {
  return (
    <nav
      aria-label="Lesson roadmap"
      className="flex h-11 shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-panel/30 px-5"
    >
      {plan.steps.map((step, i) => {
        const done = i < plan.current;
        const current = i === plan.current;
        return (
          <div key={i} className="flex min-w-0 shrink-0 items-center gap-1">
            {i > 0 && (
              <span
                aria-hidden
                className={cn('h-px w-6 transition-colors duration-500', done || current ? 'bg-accent/50' : 'bg-line')}
              />
            )}
            <span
              aria-current={current ? 'step' : undefined}
              className={cn(
                'inline-flex h-7 max-w-[260px] items-center gap-2 rounded-full px-2.5 text-[13px] transition-colors duration-300',
                current ? 'bg-accent/12 text-fg' : done ? 'text-muted' : 'text-faint',
              )}
            >
              <span
                className={cn(
                  'inline-flex size-[18px] shrink-0 items-center justify-center rounded-full text-[10px] font-semibold transition-colors duration-300',
                  done && 'bg-accent/80 text-accent-ink',
                  current && 'bg-accent text-accent-ink shadow-glow',
                  !done && !current && 'border border-line-strong text-faint',
                )}
              >
                {done ? <Check size={11} strokeWidth={3} /> : i + 1}
              </span>
              <span className="truncate">{step}</span>
            </span>
          </div>
        );
      })}
    </nav>
  );
}
