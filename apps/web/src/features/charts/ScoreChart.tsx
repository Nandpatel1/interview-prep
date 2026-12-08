import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { ScorePoint } from '@ip/shared';
import { LEVEL_LABELS } from '@/features/setup/types';
import { HIRE_LABELS } from '@/features/report/score';
import { shortDate } from '@/lib/format';
import { useWidth } from './useWidth';

const PLOT_H = 220;
const TOP = 14;
const X_BAND = 30;
const LEFT = 34;
const RIGHT = 36;
const TICKS = [0, 25, 50, 75, 100];
const SERIES = 'var(--color-series-1)';
const SURFACE = 'var(--color-panel)';

/**
 * Overall score over time for one interview type (F5.2). One series, so no legend; each point is
 * one interview, evenly spaced, and opens its report. Hover or arrow keys move a crosshair that
 * snaps to the nearest interview; the latest score is labelled at the end of the line.
 */
export function ScoreChart({ points, onOpen }: { points: ScorePoint[]; onOpen: (id: string) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const n = points.length;
  const plotW = Math.max(120, width - LEFT - RIGHT);
  const x = (i: number) => LEFT + (n === 1 ? plotW / 2 : (i * plotW) / (n - 1));
  const y = (v: number) => TOP + (1 - v / 100) * PLOT_H;
  const height = TOP + PLOT_H + X_BAND;

  // Date labels: first and last always, others spaced so they never collide.
  const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 84))));
  const labelled = points
    .map((_, i) => i)
    .filter((i) => i === 0 || i === n - 1 || (i % step === 0 && x(n - 1) - x(i) > 70));

  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.overall)}`).join(' ');
  const area = n > 1 ? `${line} L${x(n - 1)},${y(0)} L${x(0)},${y(0)} Z` : '';

  const nearest = (clientX: number, el: Element) => {
    const left = el.getBoundingClientRect().left;
    const px = clientX - left;
    if (n === 1) return 0;
    return Math.min(n - 1, Math.max(0, Math.round(((px - LEFT) / plotW) * (n - 1))));
  };
  const onMove = (e: PointerEvent<SVGRectElement>) =>
    setActive(nearest(e.clientX, e.currentTarget.ownerSVGElement!));
  const onKey = (e: KeyboardEvent) => {
    const cur = active ?? n - 1;
    if (e.key === 'ArrowLeft') setActive(Math.max(0, cur - 1));
    else if (e.key === 'ArrowRight') setActive(Math.min(n - 1, cur + 1));
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(n - 1);
    else if (e.key === 'Enter' && active !== null) onOpen(points[active]!.id);
    else return;
    e.preventDefault();
  };

  const a = active === null ? null : points[active]!;
  const tipLeft = active === null ? 0 : x(active);
  const flip = tipLeft > width - 200;

  return (
    <div
      ref={ref}
      className="relative outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-accent/50"
      tabIndex={0}
      role="group"
      aria-label={`Overall score over time, ${n} interview${n === 1 ? '' : 's'}. Arrow keys move between interviews, Enter opens the report.`}
      onKeyDown={onKey}
      onFocus={() => active === null && setActive(n - 1)}
      onBlur={() => setActive(null)}
    >
      <svg width={width} height={height} className="block overflow-visible" aria-hidden>
        {TICKS.map((t) => (
          <g key={t}>
            <line x1={LEFT} x2={LEFT + plotW} y1={y(t)} y2={y(t)} className="stroke-line" strokeWidth={1} />
            <text
              x={LEFT - 10}
              y={y(t)}
              dy="0.32em"
              textAnchor="end"
              className="fill-faint text-[11px] tabular-nums"
            >
              {t}
            </text>
          </g>
        ))}
        {labelled.map((i) => (
          <text
            key={i}
            x={x(i)}
            y={TOP + PLOT_H + 20}
            textAnchor={n === 1 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}
            className="fill-faint text-[11px]"
          >
            {shortDate(points[i]!.at)}
          </text>
        ))}

        {area && <path d={area} fill={SERIES} opacity={0.1} />}
        {n > 1 && (
          <path
            d={line}
            fill="none"
            stroke={SERIES}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
        {active !== null && (
          <line
            x1={x(active)}
            x2={x(active)}
            y1={TOP}
            y2={TOP + PLOT_H}
            className="stroke-line-strong"
            strokeWidth={1}
          />
        )}
        {points.map((p, i) => (
          <circle
            key={p.id}
            cx={x(i)}
            cy={y(p.overall)}
            r={i === active ? 6 : 4}
            fill={SERIES}
            stroke={SURFACE}
            strokeWidth={2}
            className="transition-[r] duration-150"
          />
        ))}
        {/* The latest score, labelled at the end of the line. */}
        <text
          x={x(n - 1) + 10}
          y={y(points[n - 1]!.overall)}
          dy="0.32em"
          className="fill-fg text-[12px] font-semibold tabular-nums"
        >
          {points[n - 1]!.overall}
        </text>

        <rect
          x={LEFT - 12}
          y={TOP}
          width={plotW + 24}
          height={PLOT_H}
          fill="transparent"
          className="cursor-pointer"
          onPointerMove={onMove}
          onPointerLeave={() => setActive(null)}
          onClick={(e) => onOpen(points[nearest(e.clientX, e.currentTarget.ownerSVGElement!)]!.id)}
        />
      </svg>

      {a && (
        <div
          role="status"
          className="pointer-events-none absolute z-10 w-max min-w-40 animate-fade-in rounded-xl border border-line-strong bg-raised px-3.5 py-2.5 shadow-overlay"
          style={{
            top: Math.max(0, y(a.overall) - 70),
            left: flip ? undefined : tipLeft + 14,
            right: flip ? width - tipLeft + 14 : undefined,
          }}
        >
          <div className="flex items-center gap-2">
            <span className="h-0.5 w-3 rounded-full" style={{ background: SERIES }} />
            <span className="text-[15px] font-semibold text-fg">{a.overall}</span>
            <span className="text-xs text-faint">/ 100</span>
          </div>
          <p className="mt-1 text-xs text-muted">
            {shortDate(a.at)} · {LEVEL_LABELS[a.level]}
            {a.hireSignal ? ` · ${HIRE_LABELS[a.hireSignal]}` : ''}
          </p>
          <p className="mt-1 text-[11px] text-faint">Click to open the report</p>
        </div>
      )}
    </div>
  );
}
