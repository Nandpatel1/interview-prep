import { Link } from 'react-router';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Plus } from 'lucide-react';
import type { InterviewType, TypeSummary } from '@ip/shared';
import { cn } from '@/lib/cn';
import { Card } from '@/components/ui';
import { TYPE_INFO } from '@/features/setup/types';
import { Sparkline } from '@/features/charts/Sparkline';
import { relativeDay } from '@/lib/format';

/** Latest score minus the mean of the (up to) 3 before it, as the server's trend uses. */
export function trendDelta(s: TypeSummary): number | null {
  const v = s.recent.map((p) => p.overall);
  if (v.length < 2) return null;
  const prev = v.slice(-4, -1);
  return Math.round(v[v.length - 1]! - prev.reduce((a, b) => a + b, 0) / prev.length);
}

export function TrendBadge({ summary }: { summary: TypeSummary }) {
  const delta = trendDelta(summary);
  if (summary.trend === null || delta === null) return null;
  const { trend } = summary;
  const Icon = trend === 'up' ? ArrowUpRight : trend === 'down' ? ArrowDownRight : ArrowRight;
  const text = trend === 'flat' ? 'steady' : `${delta > 0 ? '+' : ''}${delta}`;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 text-[13px] font-medium',
        trend === 'up' ? 'text-success' : trend === 'down' ? 'text-danger' : 'text-muted',
      )}
      title={`Latest score against the average of the ${Math.min(3, summary.recent.length - 1)} before it`}
    >
      <Icon size={15} aria-hidden />
      <span className="sr-only">{trend === 'up' ? 'Up' : trend === 'down' ? 'Down' : 'Steady'}</span>
      {text}
    </span>
  );
}

/** A type the candidate has practised (F5.1): latest, best, count, sparkline, trend. */
export function TypeCard({ summary }: { summary: TypeSummary }) {
  const info = TYPE_INFO[summary.type];
  const Icon = info.icon;
  return (
    <Link
      to={`/progress/${summary.type}`}
      className="group rounded-card outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <Card interactive className="flex h-full flex-col gap-5">
        <div className="flex items-center gap-2.5">
          <Icon size={17} className="text-accent" />
          <span className="text-[15px] font-medium">{info.label}</span>
          <ArrowRight
            size={15}
            className="ml-auto text-faint opacity-0 transition-opacity group-hover:opacity-100"
          />
        </div>
        <div className="flex items-end justify-between gap-3">
          {summary.latest === null ? (
            <div>
              <p className="text-xs text-faint">Latest</p>
              <p className="mt-2 text-sm text-muted">Not scored yet</p>
            </div>
          ) : (
            <div>
              <p className="text-xs text-faint">Latest</p>
              <div className="mt-1 flex items-baseline gap-2.5">
                <span className="text-[34px] font-semibold leading-none tracking-tight">
                  {summary.latest}
                </span>
                <TrendBadge summary={summary} />
              </div>
            </div>
          )}
          <Sparkline values={summary.recent.map((p) => p.overall)} />
        </div>
        <p className="text-[13px] text-muted">
          {summary.best !== null && <>Best {summary.best} · </>}
          {summary.count} interview{summary.count === 1 ? '' : 's'} · {relativeDay(summary.lastAt)}
        </p>
      </Card>
    </Link>
  );
}

/** A type not practised yet: a quiet invitation (F5.1). */
export function TryCard({ type }: { type: InterviewType }) {
  const info = TYPE_INFO[type];
  const Icon = info.icon;
  return (
    <Link
      to="/new"
      state={{ type }}
      className="group flex items-center gap-3 rounded-card border border-dashed border-line px-5 py-4 text-muted outline-none transition-colors hover:border-line-strong hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <Icon size={16} className="shrink-0 text-faint group-hover:text-accent" />
      <span className="min-w-0 flex-1 truncate text-sm">{info.label}</span>
      <span className="inline-flex shrink-0 items-center gap-1 text-[13px] text-faint group-hover:text-accent group-focus-visible:text-accent">
        <Plus size={14} />
        <span className="sr-only group-hover:not-sr-only group-focus-visible:not-sr-only">Try it</span>
      </span>
    </Link>
  );
}
