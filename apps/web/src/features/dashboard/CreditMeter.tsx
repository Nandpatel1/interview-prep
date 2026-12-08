import { cn } from '@/lib/cn';
import { formatUsd } from '@/lib/format';

/**
 * Deepgram credit left (F5.6). A meter: the fill carries severity (accent → warning → danger as
 * the credit runs low) and the track is a quiet step of the same surface.
 */
export function CreditMeter({ remainingUsd, startUsd }: { remainingUsd: number; startUsd: number }) {
  const share = startUsd > 0 ? Math.max(0, Math.min(1, remainingUsd / startUsd)) : 0;
  const tone = share < 0.1 ? 'bg-danger' : share < 0.25 ? 'bg-warning' : 'bg-accent';
  return (
    <div>
      <div className="flex items-baseline gap-2">
        <span className="text-[28px] font-semibold leading-none tracking-tight">
          {formatUsd(remainingUsd)}
        </span>
        <span className="text-sm text-muted">left of {formatUsd(startUsd, 0)}</span>
      </div>
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-raised"
        role="meter"
        aria-label="Deepgram credit left"
        aria-valuemin={0}
        aria-valuemax={startUsd}
        aria-valuenow={Math.max(0, remainingUsd)}
      >
        <div
          className={cn('h-full rounded-full transition-[width] duration-500', tone)}
          style={{ width: `${share * 100}%` }}
        />
      </div>
      {share < 0.25 && (
        <p className={cn('mt-2 text-xs', share < 0.1 ? 'text-danger' : 'text-warning')}>
          {share < 0.1 ? 'Credit is nearly used up.' : 'Credit is running low.'}
        </p>
      )}
    </div>
  );
}
