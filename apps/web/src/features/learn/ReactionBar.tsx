import { CircleHelp, Layers, LifeBuoy, Lightbulb, ThumbsUp, Turtle, type LucideIcon } from 'lucide-react';
import type { LessonReaction } from '@ip/shared';
import { Kbd, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';

/** ⌥L: the one that matters most mid-explanation. */
export const LOST_KEY = 'Alt+L';

export const REACTIONS: { id: LessonReaction; label: string; hint: string; icon: LucideIcon }[] = [
  { id: 'lost', label: "I'm lost", hint: 'Re-explain that a different way', icon: LifeBuoy },
  { id: 'slower', label: 'Slower', hint: 'Smaller steps, simpler words', icon: Turtle },
  { id: 'example', label: 'Example?', hint: 'A concrete worked example', icon: Lightbulb },
  { id: 'deeper', label: 'Go deeper', hint: 'Internals, edge cases, trade-offs', icon: Layers },
  { id: 'quiz', label: 'Quiz me', hint: 'A quick check on what was just covered', icon: CircleHelp },
  { id: 'got_it', label: 'Got it', hint: 'Move on to the next step', icon: ThumbsUp },
];

/**
 * Raise-your-hand buttons (F8.4). Any of them cuts the teacher off, like a learner would, and
 * costs a one-line note.
 */
export function ReactionBar({
  disabled,
  onReact,
}: {
  disabled: boolean;
  onReact: (r: LessonReaction) => void;
}) {
  return (
    <div role="group" aria-label="Tell Alex" className="flex max-w-xl flex-wrap justify-center gap-1.5">
      {REACTIONS.map((r) => (
        <Tooltip
          key={r.id}
          content={
            <>
              {r.hint}
              {r.id === 'lost' && <Kbd combo={LOST_KEY} className="ml-1.5" />}
            </>
          }
        >
          <button
            disabled={disabled}
            onClick={() => onReact(r.id)}
            className={cn(
              'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-panel/70 px-3 text-[13px] text-muted',
              'transition-colors duration-150 hover:border-accent/50 hover:bg-raised hover:text-fg active:scale-[0.97]',
              'disabled:pointer-events-none disabled:opacity-40',
              r.id === 'lost' && 'hover:border-warning/60',
            )}
          >
            <r.icon size={14} strokeWidth={1.9} aria-hidden />
            {r.label}
          </button>
        </Tooltip>
      ))}
    </div>
  );
}
