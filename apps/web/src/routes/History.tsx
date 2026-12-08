import { useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { History as HistoryIcon, Mic, Play, Sparkles, Trash2 } from 'lucide-react';
import { INTERVIEW_TYPES, LEVELS, type HistoryItem, type InterviewStatus, type Level } from '@ip/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { PageHeader } from '@/components/shell/AppShell';
import { PageSkeleton } from '@/components/shell/Skeleton';
import { Button, Card, EmptyState, Select, Tooltip, useToast } from '@/components/ui';
import { LEVEL_LABELS, TYPE_INFO } from '@/features/setup/types';
import { formatDuration, scoreBand } from '@/features/report/score';
import { DeleteInterviewDialog } from '@/features/history/DeleteInterviewDialog';
import { longDate } from '@/lib/format';

const ALL = 'all';
const UNFINISHED: ReadonlySet<InterviewStatus> = new Set([
  'setup',
  'connecting',
  'live',
  'paused',
  'wrapping',
]);
const END_REASON: Record<string, string> = {
  interviewer: 'Interviewer wrapped up',
  candidate_voice: 'You asked to stop',
  candidate_button: 'You ended it',
  time_cap: 'Time ran out',
};
const STATUS_TEXT: Partial<Record<InterviewStatus, string>> = {
  setup: 'Not started',
  connecting: 'In progress',
  live: 'In progress',
  paused: 'Paused',
  wrapping: 'Wrapping up',
};
const SCORE_TEXT = {
  success: 'text-success',
  accent: 'text-accent',
  warning: 'text-warning',
  danger: 'text-danger',
};
const COLS = 'grid-cols-[7.5rem_minmax(0,1fr)_5rem_4.5rem_5.5rem_minmax(0,11rem)_8.5rem]';

/** `/history` — every interview, newest first, filterable by type and level (F5.3). */
export default function History() {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const type = params.get('type') ?? ALL;
  const level = params.get('level') ?? ALL;
  const [deleting, setDeleting] = useState<HistoryItem | null>(null);

  useEffect(() => {
    void api
      .history()
      .then(setItems)
      .catch((e: unknown) => setError((e as Error).message));
  }, []);

  const shown = useMemo(
    () =>
      (items ?? []).filter(
        (i) =>
          (type === ALL || i.interview.config.type === type) &&
          (level === ALL || i.interview.config.level === level),
      ),
    [items, type, level],
  );

  const setFilter = (key: 'type' | 'level', v: string) => {
    const next = new URLSearchParams(params);
    if (v === ALL) next.delete(key);
    else next.set(key, v);
    setParams(next, { replace: true });
  };

  return (
    <>
      <PageHeader title="History" description="Every interview you've done, newest first." />
      {!items ? (
        <PageSkeleton shape="list" error={error} />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<HistoryIcon size={24} />}
            title="Nothing here yet"
            description="Finished interviews appear here with their score and report."
            action={
              <Link to="/new">
                <Button variant="primary" icon={<Mic size={16} />}>
                  Start an interview
                </Button>
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <Select
              ariaLabel="Interview type"
              value={type}
              onChange={(v) => setFilter('type', v)}
              options={[
                { value: ALL, label: 'All types' },
                ...INTERVIEW_TYPES.map((t) => ({ value: t, label: TYPE_INFO[t].label })),
              ]}
            />
            <Select
              ariaLabel="Level"
              value={level}
              onChange={(v) => setFilter('level', v)}
              className="min-w-36"
              options={[
                { value: ALL, label: 'All levels' },
                ...LEVELS.map((l) => ({ value: l, label: LEVEL_LABELS[l] })),
              ]}
            />
            <span className="ml-auto text-sm text-faint">
              {shown.length} interview{shown.length === 1 ? '' : 's'}
            </span>
          </div>

          {shown.length === 0 ? (
            <Card>
              <EmptyState
                title="No interviews match these filters"
                action={
                  <Button onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                    Clear filters
                  </Button>
                }
              />
            </Card>
          ) : (
            <Card padding="p-0" className="overflow-hidden">
              <div
                className={cn(
                  'grid gap-4 border-b border-line px-5 py-3 text-[12px] font-medium uppercase tracking-wide text-faint',
                  COLS,
                )}
              >
                <span>Date</span>
                <span>Interview</span>
                <span>Level</span>
                <span>Length</span>
                <span className="text-right">Score</span>
                <span>Ended</span>
                <span className="sr-only">Actions</span>
              </div>
              <ul>
                {shown.map((item) => (
                  <Row key={item.interview.id} item={item} onDelete={() => setDeleting(item)} />
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
      {deleting && (
        <DeleteInterviewDialog
          interviewId={deleting.interview.id}
          label={`${TYPE_INFO[deleting.interview.config.type].label} on ${longDate(deleting.interview.startedAt ?? deleting.interview.createdAt)}`}
          open
          onOpenChange={(o) => !o && setDeleting(null)}
          onDeleted={() =>
            setItems((xs) => xs?.filter((x) => x.interview.id !== deleting.interview.id) ?? null)
          }
        />
      )}
    </>
  );
}

function Row({ item, onDelete }: { item: HistoryItem; onDelete: () => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { interview: iv } = item;
  const info = TYPE_INFO[iv.config.type];
  const Icon = info.icon;
  const unfinished = UNFINISHED.has(iv.status);
  const unevaluated = iv.status === 'evaluating';
  const open = () => void navigate(`/report/${iv.id}`);
  const stop = (fn: () => void) => (e: MouseEvent) => {
    e.stopPropagation();
    fn();
  };
  const evaluate = async () => {
    setBusy(true);
    try {
      await api.retryEvaluation(iv.id);
      void navigate(`/report/${iv.id}`);
    } catch (err) {
      toast.show({ tone: 'danger', title: (err as Error).message });
      setBusy(false);
    }
  };

  return (
    <li
      role="link"
      tabIndex={0}
      aria-label={`${info.label}, ${longDate(iv.startedAt ?? iv.createdAt)}: open the report`}
      onClick={open}
      onKeyDown={(e: KeyboardEvent) => e.key === 'Enter' && e.target === e.currentTarget && open()}
      className={cn(
        'group grid cursor-pointer items-center gap-4 border-b border-line/60 px-5 py-3.5 text-sm outline-none transition-colors last:border-0 hover:bg-raised/60 focus-visible:bg-raised/60',
        COLS,
      )}
    >
      <span className="text-muted">{longDate(iv.startedAt ?? iv.createdAt)}</span>
      <span className="flex min-w-0 items-center gap-2.5">
        <Icon size={15} className="shrink-0 text-faint" />
        <span className="truncate text-fg">
          {info.label}
          {iv.config.tech && <span className="text-muted"> · {iv.config.tech}</span>}
        </span>
      </span>
      <span className="text-muted">{LEVEL_LABELS[iv.config.level as Level]}</span>
      <span className="tabular-nums text-muted">{formatDuration(item.durationMs) ?? '—'}</span>
      <span className="text-right">
        {item.overall !== null ? (
          <span className={cn('font-semibold tabular-nums', SCORE_TEXT[scoreBand(item.overall)])}>
            {item.overall}
          </span>
        ) : (
          <span className="whitespace-nowrap text-faint">{item.insufficient ? 'Not scored' : '—'}</span>
        )}
      </span>
      <span className="truncate text-muted">
        {unfinished ? STATUS_TEXT[iv.status] : iv.endReason ? END_REASON[iv.endReason] : '—'}
      </span>
      <span className="flex items-center justify-end gap-1">
        {unfinished ? (
          <Button
            size="sm"
            variant="secondary"
            icon={<Play size={13} />}
            onClick={stop(() => void navigate(`/interview/${iv.id}`))}
          >
            Resume
          </Button>
        ) : unevaluated ? (
          <Button
            size="sm"
            variant="secondary"
            loading={busy}
            icon={<Sparkles size={13} />}
            onClick={stop(() => void evaluate())}
          >
            Evaluate
          </Button>
        ) : null}
        <Tooltip content="Delete">
          <button
            onClick={stop(onDelete)}
            aria-label="Delete interview"
            className="cursor-pointer rounded-md p-1.5 text-faint opacity-0 transition hover:bg-hover hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
          >
            <Trash2 size={15} />
          </button>
        </Tooltip>
      </span>
    </li>
  );
}
