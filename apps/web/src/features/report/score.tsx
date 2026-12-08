import { motion } from 'motion/react';
import type { HireSignal } from '@ip/shared';
import { cn } from '@/lib/cn';

type Band = 'success' | 'accent' | 'warning' | 'danger';

/** Same bands as the evaluator's anchors (prompts/evaluation.md). */
export function scoreBand(overall: number): Band {
  if (overall >= 70) return 'success';
  if (overall >= 60) return 'accent';
  if (overall >= 50) return 'warning';
  return 'danger';
}

const STROKE: Record<Band, string> = {
  success: 'stroke-success',
  accent: 'stroke-accent',
  warning: 'stroke-warning',
  danger: 'stroke-danger',
};
const TEXT: Record<Band, string> = {
  success: 'text-success',
  accent: 'text-accent',
  warning: 'text-warning',
  danger: 'text-danger',
};

export const HIRE_LABELS: Record<HireSignal, string> = {
  strong_no: 'Strong no',
  no: 'No hire',
  lean_no: 'Leaning no',
  lean_yes: 'Leaning hire',
  yes: 'Hire',
  strong_yes: 'Strong hire',
};

const HIRE_BAND: Record<HireSignal, Band> = {
  strong_no: 'danger',
  no: 'danger',
  lean_no: 'warning',
  lean_yes: 'accent',
  yes: 'success',
  strong_yes: 'success',
};

/** Overall score 0–100 as a ring; `null` = not scored. */
export function ScoreRing({ value, size = 132 }: { value: number | null; size?: number }) {
  const stroke = Math.max(6, Math.round(size / 15));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const band = value === null ? null : scoreBand(value);
  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={value === null ? 'Not scored' : `Overall score ${value} out of 100`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-line" />
        {band && (
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            initial={{ strokeDashoffset: c }}
            animate={{ strokeDashoffset: c * (1 - (value ?? 0) / 100) }}
            transition={{ duration: 0.25, ease: 'easeOut', delay: 0.05 }}
            className={STROKE[band]}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span
          className={cn('font-semibold tracking-tight tabular-nums', band ? TEXT[band] : 'text-faint')}
          style={{ fontSize: size * 0.3 }}
        >
          {value ?? '—'}
        </span>
        {size >= 100 && (
          <span className="text-xs text-faint">{value === null ? 'not scored' : 'of 100'}</span>
        )}
      </div>
    </div>
  );
}

const PILL: Record<Band, string> = {
  success: 'bg-success/10 text-success border-success/25',
  accent: 'bg-accent/10 text-accent border-accent/25',
  warning: 'bg-warning/10 text-warning border-warning/25',
  danger: 'bg-danger/10 text-danger border-danger/25',
};

export function HirePill({ signal, className }: { signal: HireSignal; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-7 items-center rounded-full border px-3 text-[13px] font-medium',
        PILL[HIRE_BAND[signal]],
        className,
      )}
    >
      {HIRE_LABELS[signal]}
    </span>
  );
}

export function formatDuration(ms: number | null): string | null {
  if (ms === null) return null;
  const min = Math.max(1, Math.round(ms / 60_000));
  return `${min} min`;
}
