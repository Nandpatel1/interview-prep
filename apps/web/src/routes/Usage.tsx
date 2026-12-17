import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ChevronDown, Pencil } from 'lucide-react';
import type { UsageResponse, UsageTotals } from '@ip/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { PageHeader } from '@/components/shell/AppShell';
import { PageSkeleton } from '@/components/shell/Skeleton';
import { Button, Card, CardHeader, Input, useToast } from '@/components/ui';
import { TYPE_INFO } from '@/features/setup/types';
import { CreditMeter } from '@/features/dashboard/CreditMeter';
import { allInput, PurposeTable, sumTokens as sum } from '@/features/usage/PurposeTable';
import { formatCount, formatMinutes, formatPercent, formatUsd, longDate } from '@/lib/format';

/** `/usage` — Claude tokens and Deepgram usage, per period and per interview (F5.6). */
export default function Usage() {
  const [data, setData] = useState<UsageResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    api
      .usage()
      .then((d) => alive && setData(d))
      .catch((e: unknown) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [version]);

  if (!data) {
    return (
      <>
        <PageHeader title="Usage" />
        <PageSkeleton shape="cards" error={error} />
      </>
    );
  }

  const eff = data.allTime.cacheEfficiency;
  const iv = data.allTime.claude.interview;
  const interviewEff = allInput(iv) > 0 ? iv.cacheRead / allInput(iv) : null;
  return (
    <div className="flex flex-col gap-6 pb-10 [&>header]:mb-4">
      <PageHeader
        title="Usage"
        description="Claude runs on your subscription; Deepgram voice is paid from your credit."
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader
            title="Deepgram credit"
            description="Estimated from recorded speech and spoken replies."
          />
          <CreditMeter remainingUsd={data.credit.remainingUsd} startUsd={data.credit.startUsd} />
          <CreditEditor startUsd={data.credit.startUsd} onSaved={() => setVersion((v) => v + 1)} />
        </Card>
        <Card>
          <CardHeader
            title="Cache efficiency"
            description="Share of Claude input read from the prompt cache. Higher is cheaper on your limits."
          />
          <span className="text-[28px] font-semibold leading-none tracking-tight">
            {eff === null ? '—' : formatPercent(eff)}
          </span>
          <p className="mt-3 text-sm text-muted">
            {eff === null
              ? 'No Claude usage yet.'
              : `${formatCount(sum(data.allTime, (c) => c.cacheRead))} of ${formatCount(sum(data.allTime, allInput))} input tokens came from the cache.`}
          </p>
          {interviewEff !== null && (
            <p className="mt-2 text-sm text-muted">
              Interview turns only: <span className="font-medium text-fg">{formatPercent(interviewEff)}</span>
              <span className="text-faint"> (target 90% or more)</span>
            </p>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <PeriodCard title="Last 7 days" totals={data.last7Days} />
        <PeriodCard
          title="All time"
          totals={data.allTime}
          note="Includes deleted interviews and resume condensing."
        />
      </div>

      <Card padding="p-0" className="overflow-hidden">
        <div className="px-6 pt-6">
          <CardHeader title="Per interview" description="Select a row for the split by kind of work." />
        </div>
        {data.interviews.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-faint">No interviews have used anything yet.</p>
        ) : (
          <InterviewTable rows={data.interviews} />
        )}
      </Card>
    </div>
  );
}

function CreditEditor({ startUsd, onSaved }: { startUsd: number; onSaved: () => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(startUsd));
  const [saving, setSaving] = useState(false);
  const n = Number(value);
  const valid = value.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 100_000;
  const save = async () => {
    setSaving(true);
    try {
      await api.updateSettings({ deepgramCreditUsd: Math.round(n * 100) / 100 });
      setEditing(false);
      onSaved();
    } catch (err) {
      toast.show({ tone: 'danger', title: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };
  if (!editing)
    return (
      <button
        onClick={() => {
          setValue(String(startUsd));
          setEditing(true);
        }}
        className="mt-4 inline-flex cursor-pointer items-center gap-1.5 text-[13px] text-faint transition-colors hover:text-fg"
      >
        <Pencil size={13} /> Change starting credit
      </button>
    );
  return (
    <form
      className="mt-4 flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) void save();
      }}
    >
      <span className="text-sm text-muted">$</span>
      <Input
        aria-label="Starting Deepgram credit in US dollars"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        inputMode="decimal"
        autoFocus
        className="w-28"
      />
      <Button size="sm" variant="primary" type="submit" disabled={!valid} loading={saving}>
        Save
      </Button>
      <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(false)}>
        Cancel
      </Button>
    </form>
  );
}

function PeriodCard({ title, totals, note }: { title: string; totals: UsageTotals; note?: string }) {
  return (
    <Card>
      <CardHeader title={title} description={note} />
      <div className="grid grid-cols-3 gap-4">
        <Figure label="Speech recognised" value={formatMinutes(totals.sttSeconds)} />
        <Figure label="Characters spoken" value={formatCount(totals.ttsChars)} />
        <Figure label="Deepgram cost" value={formatUsd(totals.deepgramUsd)} />
      </div>
      <div className="mt-6">
        <PurposeTable totals={totals} />
      </div>
    </Card>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-faint">{label}</p>
      <p className="mt-1 text-xl font-semibold tracking-tight">{value}</p>
    </div>
  );
}

function InterviewTable({ rows }: { rows: UsageResponse['interviews'] }) {
  const [open, setOpen] = useState<string | null>(null);
  const head = ['Date', 'Interview', 'Claude input', 'Cached', 'Output', 'Speech', 'Spoken', 'Deepgram'];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-y border-line text-left text-[12px] uppercase tracking-wide text-faint">
            {head.map((h, i) => (
              <th
                key={h}
                className={cn(
                  'py-2.5 font-medium',
                  i < 2 ? 'pl-6 pr-3' : 'px-3 text-right',
                  i === head.length - 1 && 'pr-6',
                )}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const t = r.totals;
            const expanded = open === r.interviewId;
            return (
              <Fragment key={r.interviewId}>
                <tr
                  className="cursor-pointer border-b border-line/60 transition-colors hover:bg-raised/60"
                  onClick={() => setOpen(expanded ? null : r.interviewId)}
                >
                  <td className="py-3 pl-6 pr-3 text-muted">
                    <button
                      aria-expanded={expanded}
                      aria-label={`Show usage split for ${r.lesson !== undefined ? `lesson ${r.lesson}` : TYPE_INFO[r.type].label}, ${longDate(r.at)}`}
                      className="inline-flex cursor-pointer items-center gap-1.5"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpen(expanded ? null : r.interviewId);
                      }}
                    >
                      <ChevronDown
                        size={14}
                        className={cn('text-faint transition-transform', expanded && 'rotate-180')}
                      />
                      {longDate(r.at)}
                    </button>
                  </td>
                  <td className="py-3 pl-6 pr-3">
                    <Link
                      to={r.lesson !== undefined ? `/lesson/${r.interviewId}` : `/report/${r.interviewId}`}
                      onClick={(e) => e.stopPropagation()}
                      className="text-fg hover:text-accent"
                    >
                      {r.lesson !== undefined ? (
                        <>
                          Lesson<span className="text-muted"> · {r.lesson}</span>
                        </>
                      ) : (
                        <>
                          {TYPE_INFO[r.type].label}
                          {r.tech && <span className="text-muted"> · {r.tech}</span>}
                        </>
                      )}
                    </Link>
                  </td>
                  <Num v={formatCount(sum(t, allInput))} />
                  <Num v={t.cacheEfficiency === null ? '—' : formatPercent(t.cacheEfficiency)} />
                  <Num v={formatCount(sum(t, (c) => c.output))} />
                  <Num v={formatMinutes(t.sttSeconds)} />
                  <Num v={`${formatCount(t.ttsChars)} ch`} />
                  <Num v={formatUsd(t.deepgramUsd)} last />
                </tr>
                {expanded && (
                  <tr className="border-b border-line/60 bg-bg/40">
                    <td colSpan={head.length} className="px-6 py-4">
                      <div className="max-w-2xl animate-fade-in">
                        <PurposeTable totals={t} />
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const Num = ({ v, last }: { v: string; last?: boolean }) => (
  <td className={cn('px-3 py-3 text-right tabular-nums text-muted', last && 'pr-6')}>{v}</td>
);
