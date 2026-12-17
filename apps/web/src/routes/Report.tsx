import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  ChevronDown,
  Eye,
  GraduationCap,
  MessagesSquare,
  RotateCcw,
  Sparkles,
  ThumbsUp,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { DimensionScore, QuestionReview, ReportResponse, TranscriptTurn } from '@ip/shared';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Badge, Button, Card, EmptyState, Spinner, Tooltip, useToast } from '@/components/ui';
import { teachFromInterview } from '@/features/learn/startLesson';
import { interviewerLabel, LEVEL_LABELS, TYPE_INFO } from '@/features/setup/types';
import { HirePill, ScoreRing, formatDuration } from '@/features/report/score';
import { Markdown } from '@/features/workspace/board/Markdown';
import { workspaceDefaults, type WorkspaceTab } from '@/features/workspace/layout';
import { WorkspacePane } from '@/features/workspace/WorkspacePane';
import { DeleteInterviewDialog } from '@/features/history/DeleteInterviewDialog';
import { allInput, PurposeTable, sumTokens } from '@/features/usage/PurposeTable';
import { formatCount, formatMinutes, formatUsd, longDate } from '@/lib/format';
import { PageSkeleton } from '@/components/shell/Skeleton';

const END_REASON: Record<string, string> = {
  interviewer: 'Interviewer wrapped up',
  candidate_voice: 'You asked to stop',
  candidate_button: 'You ended it',
  time_cap: 'Time ran out',
};
const POLL_MS = 3000;

/** The report (F4.3): score, dimensions, questions, takeaways, transcript and final workspace. */
export default function Report() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [data, setData] = useState<ReportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Bumped to fetch again (polling while evaluating, after a retry).
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let alive = true;
    api
      .report(id)
      .then((r) => {
        if (!alive) return;
        setData(r);
        setError(null);
      })
      .catch((err: unknown) => {
        if (alive)
          setError(err instanceof ApiError && err.status === 404 ? 'missing' : (err as Error).message);
      });
    return () => {
      alive = false;
    };
  }, [id, version]);

  // While it's being scored, check back every few seconds.
  const waiting = data?.interview.status === 'evaluating' && data.evaluation.state !== 'failed';
  useEffect(() => {
    if (!waiting) return;
    const t = window.setInterval(reload, POLL_MS);
    return () => clearInterval(t);
  }, [waiting, reload]);

  if (error === 'missing') {
    return (
      <EmptyState
        className="py-24"
        title="Report not found"
        description="This interview doesn't exist (anymore)."
        action={
          <Link to="/">
            <Button>Back to dashboard</Button>
          </Link>
        }
      />
    );
  }
  if (!data) {
    return <PageSkeleton shape="report" error={error} />;
  }

  const { interview, report } = data;
  const { config } = interview;
  const live = !['evaluating', 'report', 'debrief', 'closed'].includes(interview.status);
  const scored = report && !report.insufficient;
  const discuss = () => void navigate(`/interview/${interview.id}`, { state: { debrief: true } });

  return (
    <div className="flex flex-col gap-6 pb-10">
      <Header data={data} onDiscuss={scored && interview.status !== 'debrief' ? discuss : undefined} />

      {live ? (
        <Card>
          <EmptyState
            title="This interview is still open"
            description="The report is written once the interview ends."
            action={
              <Link to={`/interview/${interview.id}`}>
                <Button variant="primary">Rejoin</Button>
              </Link>
            }
          />
        </Card>
      ) : !report ? (
        <Card padding="px-6 py-14" className="flex flex-col items-center gap-4 text-center">
          {data.evaluation.state === 'failed' ? (
            <>
              <p className="inline-flex max-w-md items-start gap-2 text-left text-sm text-warning">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                <span>The evaluation didn't finish. {data.evaluation.message} Your interview is saved.</span>
              </p>
              <Button
                variant="primary"
                icon={<RotateCcw size={15} />}
                loading={retrying}
                onClick={async () => {
                  setRetrying(true);
                  await api.retryEvaluation(interview.id).catch(() => {});
                  reload();
                  setRetrying(false);
                }}
              >
                Retry evaluation
              </Button>
            </>
          ) : (
            <>
              <Spinner />
              <p className="text-[15px] text-fg">Evaluating your interview…</p>
              <p className="max-w-sm text-sm text-faint">
                This usually takes a minute or two. This page updates by itself.
              </p>
            </>
          )}
        </Card>
      ) : (
        <>
          <Card padding="p-8" className="flex items-center gap-8 max-md:flex-col max-md:text-center">
            <ScoreRing value={scored ? report.overall : null} size={148} />
            <div className="flex min-w-0 flex-col gap-3 max-md:items-center">
              <div className="flex flex-wrap items-center gap-2">
                {report.hireSignal ? <HirePill signal={report.hireSignal} /> : <Badge>Not scored</Badge>}
                <span className="text-[13px] text-faint">
                  judged as a {LEVEL_LABELS[config.level].toLowerCase()} engineer
                </span>
              </div>
              <p className="max-w-2xl text-[17px] leading-relaxed text-fg">{report.summary}</p>
            </div>
          </Card>

          {scored && (
            <>
              <Section
                title="Dimensions"
                description="1 to 5 against the bar for your level. Open one for the evidence."
              >
                <div className="flex flex-col divide-y divide-line">
                  {report.dimensions.map((d) => (
                    <Dimension key={d.name} d={d} />
                  ))}
                </div>
              </Section>

              {report.questions.length > 0 && (
                <Section
                  title="Questions"
                  description="How each answer landed. Try answering again before you reveal the strong answer."
                >
                  <div className="flex flex-col gap-2">
                    {report.questions.map((q, i) => (
                      <Question key={i} n={i + 1} q={q} />
                    ))}
                  </div>
                </Section>
              )}

              <div className="grid gap-4 md:grid-cols-3">
                <ListCard
                  icon={<ThumbsUp size={16} />}
                  title="Strengths"
                  items={report.strengths}
                  tone="success"
                />
                <ListCard
                  icon={<TrendingUp size={16} />}
                  title="To improve"
                  items={report.improvements}
                  tone="warning"
                />
                <ListCard
                  icon={<BookOpen size={16} />}
                  title="Study next"
                  items={report.studyTopics}
                  tone="accent"
                  onTeach={(topic) =>
                    void teachFromInterview(navigate, topic, interview.id).catch(() =>
                      toast.show({ tone: 'danger', title: 'Could not start the lesson.' }),
                    )
                  }
                />
              </div>
            </>
          )}

          {data.takeaways && (
            <Section title="From your discussion" icon={<MessagesSquare size={16} className="text-accent" />}>
              <div className="text-[15px] leading-relaxed text-muted">
                <Markdown source={data.takeaways} />
              </div>
            </Section>
          )}
        </>
      )}

      {!live && (
        <>
          <Collapsible title="Transcript" meta={`${data.transcript.length} turns`}>
            <Transcript turns={data.transcript} />
          </Collapsible>
          {data.discussion.length > 0 && (
            <Collapsible title="Discussion transcript" meta={`${data.discussion.length} turns`}>
              <Transcript turns={data.discussion} mentor />
            </Collapsible>
          )}
          <Collapsible title="Final workspace and board" meta="read-only">
            <FinalWorkspace data={data} />
          </Collapsible>
          {data.brief && (
            <Collapsible
              title="What the interviewer remembered"
              meta={`memory brief · ~${Math.ceil(data.brief.length / 4)} tokens`}
            >
              <pre className="whitespace-pre-wrap px-6 py-5 font-mono text-[12.5px] leading-relaxed text-muted">
                {data.brief}
              </pre>
            </Collapsible>
          )}
          <Collapsible
            title="Usage"
            meta={`${formatCount(sumTokens(data.usage, allInput) + sumTokens(data.usage, (c) => c.output))} Claude tokens · ${formatUsd(data.usage.deepgramUsd)} Deepgram`}
          >
            <UsageDetails data={data} />
          </Collapsible>
          <div className="flex justify-end">
            <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={() => setDeleting(true)}>
              Delete interview
            </Button>
          </div>
          <DeleteInterviewDialog
            interviewId={interview.id}
            label={`${config.playground ? 'Practice room' : TYPE_INFO[config.type].label} on ${longDate(interview.startedAt ?? interview.createdAt)}`}
            open={deleting}
            onOpenChange={setDeleting}
            onDeleted={() => void navigate('/history', { replace: true })}
          />
        </>
      )}
    </div>
  );
}

// ---- header ---------------------------------------------------------------------------------

function Header({ data, onDiscuss }: { data: ReportResponse; onDiscuss?: () => void }) {
  const { interview, stats } = data;
  const { config } = interview;
  const date = new Date(interview.startedAt ?? interview.createdAt).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const facts = [
    date,
    formatDuration(stats.durationMs),
    interview.endReason ? END_REASON[interview.endReason] : null,
    stats.hints ? `${stats.hints} hint${stats.hints === 1 ? '' : 's'}` : null,
  ].filter(Boolean);
  return (
    <header className="mb-2 flex flex-col gap-5">
      <Link
        to="/"
        className="inline-flex w-fit items-center gap-1.5 text-[13px] text-faint transition-colors hover:text-muted"
      >
        <ArrowLeft size={14} /> Dashboard
      </Link>
      <div className="flex items-end justify-between gap-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[28px] font-semibold tracking-tight">
              {config.playground ? 'Practice room' : TYPE_INFO[config.type].label}
              {config.tech ? <span className="text-muted"> · {config.tech}</span> : null}
            </h1>
            <Badge>{LEVEL_LABELS[config.level]}</Badge>
            {config.interviewer && <Badge>{interviewerLabel(config.interviewer)}</Badge>}
          </div>
          <p className="mt-2 text-[15px] text-muted">{facts.join(' · ')}</p>
        </div>
        {onDiscuss && (
          <Button variant="primary" icon={<MessagesSquare size={16} />} onClick={onDiscuss}>
            Discuss with interviewer
          </Button>
        )}
      </div>
    </header>
  );
}

// ---- sections -------------------------------------------------------------------------------

function Section({
  title,
  description,
  icon,
  children,
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card>
      <div className="mb-5">
        <h2 className="inline-flex items-center gap-2 text-[15px] font-semibold tracking-tight">
          {icon}
          {title}
        </h2>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {children}
    </Card>
  );
}

const SCORE_TONE = (n: number) =>
  n >= 4 ? 'bg-success' : n === 3 ? 'bg-accent' : n === 2 ? 'bg-warning' : 'bg-danger';

function Dimension({ d }: { d: DimensionScore }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="py-1">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-4 rounded-md py-3 text-left transition-colors hover:text-fg"
      >
        <span className="w-64 shrink-0 truncate text-sm text-fg first-letter:uppercase max-md:w-40">
          {d.name}
        </span>
        <span className="flex flex-1 gap-1" aria-hidden>
          {[1, 2, 3, 4, 5].map((i) => (
            <span
              key={i}
              className={cn(
                'h-2 flex-1 rounded-full',
                d.score !== null && i <= d.score ? SCORE_TONE(d.score) : 'bg-line',
              )}
            />
          ))}
        </span>
        <span
          className={cn(
            'w-24 shrink-0 text-right text-[13px] tabular-nums',
            d.score === null ? 'text-faint' : 'text-muted',
          )}
        >
          {d.score === null ? 'not assessed' : `${d.score} / 5`}
        </span>
        <ChevronDown
          size={16}
          className={cn('shrink-0 text-faint transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <div className="mb-3 grid animate-fade-in gap-4 rounded-control bg-raised/60 p-4 text-sm leading-relaxed md:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-medium tracking-wide text-faint uppercase">Evidence</p>
            <p className="text-muted">{d.evidence}</p>
          </div>
          <div>
            <p className="mb-1 text-xs font-medium tracking-wide text-faint uppercase">Advice</p>
            <p className="text-fg">{d.advice}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function Question({ n, q }: { n: number; q: QuestionReview }) {
  const [open, setOpen] = useState(false);
  const [reveal, setReveal] = useState(false);
  return (
    <div
      className={cn(
        'rounded-control border transition-colors',
        open ? 'border-line-strong bg-raised/40' : 'border-line',
      )}
    >
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-start gap-3 px-4 py-3.5 text-left"
      >
        <span className="mt-px text-[13px] text-faint tabular-nums">{n}</span>
        <span className="flex-1 text-sm text-fg">{q.question}</span>
        <span
          className={cn(
            'shrink-0 rounded-full px-2 py-0.5 text-xs tabular-nums',
            q.answerQuality === null ? 'bg-raised text-faint' : 'bg-raised text-muted',
          )}
        >
          {q.answerQuality === null ? 'not answered' : `${q.answerQuality} / 5`}
        </span>
        <ChevronDown
          size={16}
          className={cn('mt-0.5 shrink-0 text-faint transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <div className="flex animate-fade-in flex-col gap-4 px-4 pb-4 pl-10 text-sm leading-relaxed">
          <p className="text-muted">{q.notes}</p>
          {reveal ? (
            <div className="rounded-control border border-accent/20 bg-accent/5 p-4">
              <p className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-medium tracking-wide text-accent uppercase">
                <Sparkles size={12} /> A strong answer
              </p>
              <p className="whitespace-pre-line text-fg">{q.idealAnswerSketch}</p>
            </div>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="w-fit"
              icon={<Eye size={14} />}
              onClick={() => setReveal(true)}
            >
              Show a strong answer
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

const LIST_TONE = { success: 'text-success', warning: 'text-warning', accent: 'text-accent' } as const;

function ListCard({
  icon,
  title,
  items,
  tone,
  onTeach,
}: {
  icon: ReactNode;
  title: string;
  items: string[];
  tone: keyof typeof LIST_TONE;
  /** Study topics (F8.7): "Teach me" starts a lesson on it. */
  onTeach?: (topic: string) => void;
}) {
  return (
    <Card padding="p-5">
      <h3 className={cn('mb-3 inline-flex items-center gap-2 text-sm font-semibold', LIST_TONE[tone])}>
        {icon}
        {title}
      </h3>
      {items.length ? (
        <ul className="flex flex-col gap-2.5">
          {items.map((t, i) => (
            <li key={i} className="group flex gap-2.5 text-sm leading-relaxed text-muted">
              <span className={cn('mt-2 size-1 shrink-0 rounded-full bg-current', LIST_TONE[tone])} />
              <span className="flex-1">{t}</span>
              {onTeach && (
                <Tooltip content="Start a lesson on this, aimed at what happened in this interview">
                  <button
                    onClick={() => onTeach(t)}
                    className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 self-start rounded-full border border-accent/30 px-2 text-[11px] font-medium text-accent transition-colors hover:bg-accent/10"
                  >
                    <GraduationCap size={12} /> Teach me
                  </button>
                </Tooltip>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-faint">Nothing here.</p>
      )}
    </Card>
  );
}

function Collapsible({ title, meta, children }: { title: string; meta?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Card padding="p-0">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-3 px-6 py-4 text-left"
      >
        <span className="text-[15px] font-semibold tracking-tight">{title}</span>
        {meta && <span className="text-[13px] text-faint">{meta}</span>}
        <ChevronDown
          size={16}
          className={cn('ml-auto text-faint transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && <div className="animate-fade-in border-t border-line">{children}</div>}
    </Card>
  );
}

function UsageDetails({ data }: { data: ReportResponse }) {
  const u = data.usage;
  return (
    <div className="flex flex-col gap-5 px-6 py-5">
      <div className="flex flex-wrap gap-x-10 gap-y-3 text-sm">
        <span className="text-muted">
          Speech recognised <span className="font-medium text-fg">{formatMinutes(u.sttSeconds)}</span>
        </span>
        <span className="text-muted">
          Characters spoken <span className="font-medium text-fg">{formatCount(u.ttsChars)}</span>
        </span>
        <span className="text-muted">
          Deepgram cost <span className="font-medium text-fg">{formatUsd(u.deepgramUsd)}</span>
        </span>
        {u.cacheEfficiency !== null && (
          <span className="text-muted">
            Cache efficiency{' '}
            <span className="font-medium text-fg">{Math.round(u.cacheEfficiency * 100)}%</span>
          </span>
        )}
      </div>
      <PurposeTable totals={u} />
    </div>
  );
}

function Transcript({ turns, mentor }: { turns: TranscriptTurn[]; mentor?: boolean }) {
  if (!turns.length) return <p className="px-6 py-5 text-sm text-faint">Nothing was said.</p>;
  return (
    <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto px-6 py-5">
      {turns.map((t) => (
        <div key={t.id} className="flex gap-4 text-sm leading-relaxed">
          <span
            className={cn(
              'w-20 shrink-0 text-xs font-medium',
              t.role === 'candidate' ? 'text-accent' : 'text-faint',
            )}
          >
            {t.role === 'candidate' ? 'You' : mentor ? 'Mentor' : 'Interviewer'}
          </span>
          <p className={cn('flex-1', t.role === 'candidate' ? 'text-fg' : 'text-muted')}>
            {t.text}
            {t.interrupted && <span className="text-faint"> (cut off)</span>}
          </p>
        </div>
      ))}
    </div>
  );
}

function FinalWorkspace({ data }: { data: ReportResponse }) {
  const { interview } = data;
  const [tab, setTab] = useState<WorkspaceTab>(data.board.length ? 'board' : 'workspace');
  return (
    <div className="flex h-[620px] flex-col">
      <WorkspacePane
        interviewId={interview.id}
        config={interview.config}
        board={data.board}
        mode={workspaceDefaults(interview.config).mode}
        tab={tab}
        collapsed={false}
        onChange={(p) => p.tab && setTab(p.tab)}
        readOnly
      />
    </div>
  );
}
