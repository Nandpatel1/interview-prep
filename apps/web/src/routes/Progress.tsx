import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, ArrowRight, Mic } from 'lucide-react';
import { INTERVIEW_TYPES, type InterviewType, type TypeProgressResponse } from '@ip/shared';
import { api } from '@/lib/api';
import { Button, Card, EmptyState } from '@/components/ui';
import { LEVEL_LABELS, TYPE_INFO } from '@/features/setup/types';
import { HIRE_LABELS } from '@/features/report/score';
import { ChartCard, DataTable, LegendItem } from '@/features/charts/ChartCard';
import { ScoreChart } from '@/features/charts/ScoreChart';
import { DIMENSION_SERIES, DimensionBars } from '@/features/charts/DimensionBars';
import { TrendBadge } from '@/features/dashboard/TypeCards';
import { longDate } from '@/lib/format';
import { PageSkeleton } from '@/components/shell/Skeleton';

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** `/progress/:type` — score over time and rubric dimensions for one interview type (F5.2). */
export default function Progress() {
  const { type = '' } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<TypeProgressResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const known = (INTERVIEW_TYPES as readonly string[]).includes(type);

  useEffect(() => {
    if (!known) return;
    let alive = true;
    api
      .progress(type)
      .then((d) => alive && setData(d))
      .catch((e: unknown) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [type, known]);

  if (!known) {
    return (
      <EmptyState
        className="py-24"
        title="Unknown interview type"
        action={
          <Link to="/">
            <Button>Back to dashboard</Button>
          </Link>
        }
      />
    );
  }
  if (!data) {
    return <PageSkeleton shape="dashboard" error={error} />;
  }

  const t = type as InterviewType;
  const info = TYPE_INFO[t];
  const Icon = info.icon;
  const { summary, points, dimensions } = data;
  const open = (id: string) => void navigate(`/report/${id}`);

  return (
    <div className="flex flex-col gap-6 pb-10">
      <header className="mb-2 flex flex-col gap-5">
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-1.5 text-[13px] text-faint transition-colors hover:text-muted"
        >
          <ArrowLeft size={14} /> Dashboard
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h1 className="flex items-center gap-3 text-[28px] font-semibold tracking-tight">
              <Icon size={24} className="text-accent" /> {info.label}
            </h1>
            <p className="mt-2 text-[15px] text-muted">{info.description}</p>
          </div>
          <Link to="/new" state={{ type: t }}>
            <Button variant="primary" icon={<Mic size={16} />}>
              {summary ? 'Practise again' : 'Start one'}
            </Button>
          </Link>
        </div>
      </header>

      {summary && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Stat label="Latest" value={summary.latest ?? '—'} extra={<TrendBadge summary={summary} />} />
          <Stat label="Best" value={summary.best ?? '—'} />
          <Stat label="Average" value={summary.average ?? '—'} />
          <Stat label="Interviews" value={summary.count} />
        </div>
      )}

      {points.length === 0 ? (
        <Card>
          <EmptyState
            title={summary ? 'No scored interviews yet' : `No ${info.label} interviews yet`}
            description={
              summary
                ? 'Interviews that were too short to score don’t appear on the charts.'
                : 'Your scores and the rubric breakdown will appear here after your first one.'
            }
            action={
              <Link to="/new" state={{ type: t }}>
                <Button variant="primary">Start one</Button>
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          <ChartCard
            title="Overall score"
            description="Each point is one interview (0–100). Select one to open its report."
            chart={<ScoreChart points={points} onOpen={open} />}
            table={
              <DataTable
                head={['Date', 'Level', 'Signal', 'Score']}
                rows={[...points].reverse().map((p) => [
                  <Link key={p.id} to={`/report/${p.id}`} className="hover:text-accent">
                    {longDate(p.at)}
                  </Link>,
                  LEVEL_LABELS[p.level],
                  p.hireSignal ? HIRE_LABELS[p.hireSignal] : '—',
                  <span key="s" className="font-medium text-fg">
                    {p.overall}
                  </span>,
                ])}
              />
            }
          />
          {dimensions.length > 0 && (
            <ChartCard
              title="Rubric dimensions"
              description="Average per dimension: your last 5 interviews against all time."
              legend={
                <div className="mb-4 flex gap-5 px-2">
                  <LegendItem kind="bar" color={DIMENSION_SERIES.recent} label="Last 5 interviews" />
                  <LegendItem kind="tick" color={DIMENSION_SERIES.allTime} label="All time" />
                </div>
              }
              chart={<DimensionBars dimensions={dimensions} />}
              table={
                <DataTable
                  head={['Dimension', 'Last 5', 'All time', 'Scored']}
                  rows={dimensions.map((d) => [
                    sentence(d.name),
                    d.recent?.toFixed(1) ?? '—',
                    d.allTime?.toFixed(1) ?? '—',
                    d.allTimeCount,
                  ])}
                />
              }
            />
          )}
        </>
      )}

      <Link
        to={`/history?type=${t}`}
        className="inline-flex w-fit items-center gap-1.5 text-sm text-accent hover:text-accent-strong"
      >
        All {info.label} interviews <ArrowRight size={14} />
      </Link>
    </div>
  );
}

function Stat({ label, value, extra }: { label: string; value: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <Card padding="px-5 py-4">
      <p className="text-xs text-faint">{label}</p>
      <div className="mt-1.5 flex items-baseline gap-2.5">
        <span className="text-[26px] font-semibold leading-none tracking-tight">{value}</span>
        {extra}
      </div>
    </Card>
  );
}
