import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Gauge, Mic, Radio } from 'lucide-react';
import { INTERVIEW_TYPES, type DashboardResponse, type InterviewInfo } from '@ip/shared';
import { api } from '@/lib/api';
import { Button, Card, CardHeader, Kbd } from '@/components/ui';
import { LEVEL_LABELS, TYPE_INFO } from '@/features/setup/types';
import { TryCard, TypeCard } from '@/features/dashboard/TypeCards';
import { WeakAreasPanel } from '@/features/dashboard/WeakAreasPanel';
import { CreditMeter } from '@/features/dashboard/CreditMeter';
import { formatPercent } from '@/lib/format';
import { PageSkeleton } from '@/components/shell/Skeleton';

function greeting(now = new Date()) {
  const h = now.getHours();
  if (h >= 5 && h < 12) return 'Good morning';
  if (h >= 12 && h < 18) return 'Good afternoon';
  return 'Good evening';
}

/** `/` — progress at a glance (F5.1), weak areas (F5.4) and credit left (F5.6). */
export default function Dashboard() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<InterviewInfo[]>([]);
  useEffect(() => {
    void api
      .dashboard()
      .then(setData)
      .catch((e: unknown) => setError((e as Error).message));
    void api
      .activeInterviews()
      .then(setActive)
      .catch(() => {});
  }, []);

  const start = (
    <Link to="/new">
      <Button variant="primary" size="lg" icon={<Mic size={18} />}>
        Start new interview
      </Button>
    </Link>
  );

  if (!data) {
    return <PageSkeleton shape="dashboard" error={error} />;
  }

  const { stats } = data;
  const firstRun = stats.interviews === 0;
  const practised = new Set(data.types.map((t) => t.type));
  const untried = INTERVIEW_TYPES.filter((t) => !practised.has(t));

  return (
    <div className="flex flex-col gap-10 pb-10">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="text-[32px] font-semibold tracking-tight">{greeting()}</h1>
          <p className="mt-2 text-[15px] text-muted">
            {firstRun ? (
              'Ready for your first mock interview?'
            ) : (
              <>
                {stats.interviews} interview{stats.interviews === 1 ? '' : 's'} done · {stats.last7Days} in
                the last 7 days
                {stats.averageScore !== null && <> · average score {stats.averageScore}</>}
              </>
            )}
          </p>
        </div>
        {start}
      </header>

      {active.map((iv) => (
        <Card key={iv.id} className="-mt-4 flex items-center gap-4 border-accent/30 py-5">
          <div className="flex size-10 items-center justify-center rounded-full bg-accent/15 text-accent">
            <Radio size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-medium">
              {TYPE_INFO[iv.config.type].label}
              {iv.config.tech ? ` · ${iv.config.tech}` : ''} is still open
            </p>
            <p className="mt-0.5 text-sm text-muted">
              {LEVEL_LABELS[iv.config.level]} · {iv.config.durationMin} min ·{' '}
              {iv.status === 'paused' ? 'paused' : 'in progress'}
            </p>
          </div>
          <Link to={`/interview/${iv.id}`}>
            <Button variant="primary" size="sm">
              Rejoin <ArrowRight size={14} />
            </Button>
          </Link>
        </Card>
      ))}

      {firstRun ? (
        <Card padding="px-8 py-14" className="flex flex-col items-center text-center">
          <img src="/favicon.svg" alt="" className="mb-6 size-12" />
          <h2 className="text-xl font-semibold tracking-tight">Practise interviews out loud</h2>
          <div className="mt-4 flex max-w-md flex-col gap-1.5 text-[15px] leading-relaxed text-muted">
            <p>Pick an interview type and level; Claude runs a realistic interview by voice.</p>
            <p>
              Press <Kbd combo="Alt+Space" className="mx-0.5 align-middle" /> to talk; code and diagrams go in
              the workspace.
            </p>
            <p>At the end you get a score, a detailed report and a chance to talk it through.</p>
          </div>
          <Link to="/new" className="mt-8">
            <Button variant="primary" size="lg" icon={<Mic size={18} />}>
              Start your first interview
            </Button>
          </Link>
        </Card>
      ) : (
        <>
          <section>
            <h2 className="mb-4 text-[13px] font-medium uppercase tracking-wide text-faint">
              Progress by type
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {data.types.map((t) => (
                <TypeCard key={t.type} summary={t} />
              ))}
            </div>
            {untried.length > 0 && (
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                {untried.map((t) => (
                  <TryCard key={t} type={t} />
                ))}
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <WeakAreasPanel areas={data.weakAreas} />
            </div>
            <Card className="flex flex-col self-start">
              <CardHeader title="Deepgram credit" description="Estimated from voice usage." />
              <CreditMeter remainingUsd={data.usage.remainingUsd} startUsd={data.usage.startUsd} />
              {data.usage.cacheEfficiency !== null && (
                <p className="mt-5 text-sm text-muted">
                  Cache efficiency{' '}
                  <span className="font-medium text-fg">{formatPercent(data.usage.cacheEfficiency)}</span>
                  <span className="text-faint"> of Claude input read from cache</span>
                </p>
              )}
              <Link
                to="/usage"
                className="mt-6 inline-flex w-fit items-center gap-1.5 text-sm text-accent hover:text-accent-strong"
              >
                <Gauge size={15} /> View usage <ArrowRight size={14} />
              </Link>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
