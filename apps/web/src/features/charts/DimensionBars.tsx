import { useState } from 'react';
import type { DimensionAverage } from '@ip/shared';
import { cn } from '@/lib/cn';

const MAX = 5;
const SCALE = [1, 2, 3, 4, 5];
const RECENT = 'var(--color-series-1)';
const ALL = 'var(--color-series-2)';

const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const fmt = (v: number | null) => (v === null ? '—' : v.toFixed(1));

/**
 * Rubric dimension averages (F5.2): a bar for the last 5 interviews, a tick for all time, on the
 * 1–5 scale. Two series with different marks, so identity never rests on colour alone. Each row
 * shows both numbers on hover or focus; the table view holds them too.
 */
export function DimensionBars({ dimensions }: { dimensions: DimensionAverage[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const pct = (v: number) => `${(v / MAX) * 100}%`;
  return (
    <div className="flex flex-col">
      {dimensions.map((d) => {
        const on = hover === d.name;
        return (
          <div
            key={d.name}
            tabIndex={0}
            aria-label={`${label(d.name)}: last 5 ${fmt(d.recent)}, all time ${fmt(d.allTime)} out of 5`}
            onPointerEnter={() => setHover(d.name)}
            onPointerLeave={() => setHover(null)}
            onFocus={() => setHover(d.name)}
            onBlur={() => setHover(null)}
            className="group relative grid grid-cols-[minmax(0,16rem)_1fr_2.5rem] items-center gap-4 rounded-lg px-2 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <span className={cn('truncate text-sm transition-colors', on ? 'text-fg' : 'text-muted')}>
              {label(d.name)}
            </span>
            <div className="relative h-5">
              {/* 1–5 hairlines; 3 = meets the bar. */}
              {SCALE.map((s) => (
                <span
                  key={s}
                  className={cn('absolute inset-y-0 w-px', s === 3 ? 'bg-line-strong' : 'bg-line')}
                  style={{ left: pct(s) }}
                />
              ))}
              {d.recent !== null && (
                <span
                  className={cn(
                    'absolute left-0 top-1/2 h-2.5 -translate-y-1/2 rounded-r-[4px] transition-[filter] duration-150',
                    on && 'brightness-125',
                  )}
                  style={{ width: pct(d.recent), background: RECENT }}
                />
              )}
              {d.allTime !== null && (
                <span
                  className="absolute top-1/2 h-[18px] w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full"
                  style={{ left: pct(d.allTime), background: ALL, boxShadow: '0 0 0 2px var(--color-panel)' }}
                />
              )}
            </div>
            <span className="text-right text-sm font-medium tabular-nums text-fg">{fmt(d.recent)}</span>

            {on && (
              <div
                role="status"
                className="pointer-events-none absolute right-12 top-full z-10 -mt-1 w-max animate-fade-in rounded-xl border border-line-strong bg-raised px-3.5 py-2.5 shadow-overlay"
              >
                <p className="mb-1.5 text-xs text-muted">{label(d.name)}</p>
                <TipRow color={RECENT} value={fmt(d.recent)} name={`Last 5 (${d.recentCount} scored)`} bar />
                <TipRow color={ALL} value={fmt(d.allTime)} name={`All time (${d.allTimeCount} scored)`} />
              </div>
            )}
          </div>
        );
      })}
      <div className="grid grid-cols-[minmax(0,16rem)_1fr_2.5rem] gap-4 px-2 pt-1">
        <span />
        <div className="relative h-4">
          {SCALE.map((s) => (
            <span
              key={s}
              className="absolute -translate-x-1/2 text-[11px] tabular-nums text-faint"
              style={{ left: pct(s) }}
            >
              {s}
            </span>
          ))}
        </div>
      </div>
      <p className="px-2 pt-2 text-xs text-faint">
        Scores are 1–5 against the bar for your level; 3 meets the bar.
      </p>
    </div>
  );
}

function TipRow({ color, value, name, bar }: { color: string; value: string; name: string; bar?: boolean }) {
  return (
    <div className="flex items-center gap-2 py-0.5">
      <span
        className={bar ? 'h-0.5 w-3 rounded-full' : 'h-3 w-0.5 rounded-full'}
        style={{ background: color }}
      />
      <span className="text-sm font-semibold tabular-nums text-fg">{value}</span>
      <span className="text-xs text-muted">{name}</span>
    </div>
  );
}

export const DIMENSION_SERIES = { recent: RECENT, allTime: ALL };
