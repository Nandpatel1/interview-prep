import { motion } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { WalkthroughFrame } from '@ip/shared';
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { CodeBlock } from './CodeBlock';
import { Markdown } from './Markdown';
import { Mermaid } from './Mermaid';

export function parseFrames(content: string): WalkthroughFrame[] {
  try {
    const frames = JSON.parse(content) as WalkthroughFrame[];
    return Array.isArray(frames) ? frames : [];
  } catch {
    return [];
  }
}

/** One frame's visual. */
export function FrameView({ frame }: { frame: WalkthroughFrame }) {
  if (frame.kind === 'code')
    return (
      <CodeBlock
        code={frame.content}
        language={frame.language}
        lines={frame.highlight?.map(Number).filter((n) => Number.isInteger(n) && n > 0)}
      />
    );
  if (frame.kind === 'mermaid') return <Mermaid source={frame.content} highlight={frame.highlight} />;
  return (
    <div className="px-1">
      <Markdown source={frame.content} />
    </div>
  );
}

/**
 * A step-by-step visual (F8.3). The teacher's `[step N]` cues move it in time with the voice; the
 * learner can also step through it by hand (buttons, dots, ← / →).
 */
export function Walkthrough({
  frames,
  step,
  onStep,
}: {
  frames: WalkthroughFrame[];
  step: number;
  onStep: (step: number) => void;
}) {
  if (!frames.length) return <p className="text-sm text-muted">This walkthrough is empty.</p>;
  const i = Math.max(0, Math.min(frames.length - 1, step));
  const frame = frames[i]!;
  const go = (n: number) => onStep(Math.max(0, Math.min(frames.length - 1, n)));
  return (
    <div
      className="flex flex-col gap-3 outline-none"
      tabIndex={0}
      aria-label="Walkthrough: use the left and right arrow keys to step"
      onKeyDown={(e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        go(e.key === 'ArrowRight' ? i + 1 : i - 1);
      }}
    >
      <div className="flex items-start gap-3 px-1">
        <span className="mt-0.5 inline-flex h-6 shrink-0 items-center rounded-full bg-accent/15 px-2.5 text-[11px] font-semibold tabular-nums text-accent">
          {i + 1} / {frames.length}
        </span>
        {/* Enter-only, so the caption changes the moment the voice cues it. */}
        <motion.p
          key={i}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
          className="text-[15px] leading-relaxed text-fg"
        >
          {frame.caption}
        </motion.p>
      </div>

      <motion.div
        key={`${i}-${frame.kind}`}
        initial={{ opacity: 0.4 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
      >
        <FrameView frame={frame} />
      </motion.div>

      {frames.length > 1 && (
        <div className="flex items-center justify-between gap-3 px-1">
          <Button
            variant="ghost"
            size="sm"
            icon={<ChevronLeft size={15} />}
            disabled={i === 0}
            onClick={() => go(i - 1)}
          >
            Back
          </Button>
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Steps">
            {frames.map((f, n) => (
              <button
                key={n}
                role="tab"
                aria-selected={n === i}
                aria-label={`Step ${n + 1}: ${f.caption}`}
                onClick={() => go(n)}
                className={cn(
                  'h-2 cursor-pointer rounded-full transition-all duration-200',
                  n === i ? 'w-6 bg-accent' : n < i ? 'w-2 bg-accent/45' : 'w-2 bg-line-strong hover:bg-muted',
                )}
              />
            ))}
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={i === frames.length - 1}
            onClick={() => go(i + 1)}
            className="flex-row-reverse"
            icon={<ChevronRight size={15} />}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
