import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AlertTriangle, CheckCircle2, GraduationCap, MessagesSquare, RotateCcw } from 'lucide-react';
import type { EvaluationStatus, InterviewInfo, ReportResponse } from '@ip/shared';
import { api } from '@/lib/api';
import { Button, Spinner } from '@/components/ui';
import { teachFromInterview } from '@/features/learn/startLesson';
import { HirePill, ScoreRing, formatDuration } from './score';

const END_REASON_TEXT: Record<NonNullable<InterviewInfo['endReason']>, string> = {
  interviewer: 'The interviewer wrapped up.',
  candidate_voice: 'You asked to stop.',
  candidate_button: 'You ended the interview.',
  time_cap: 'Time ran out.',
};

/**
 * What the room shows once the interview is over (F4.1, F4.4): evaluation progress, then the
 * score with the offer to talk it through, or links to the report and the discussion.
 */
export function AfterInterview({
  interview,
  evaluation,
  onStartDebrief,
}: {
  interview: InterviewInfo;
  evaluation: EvaluationStatus;
  onStartDebrief: () => void;
}) {
  const navigate = useNavigate();
  const [data, setData] = useState<ReportResponse | null>(null);
  const [busy, setBusy] = useState<'retry' | 'close' | 'teach' | null>(null);
  const { status } = interview;

  // Stats (duration, questions) come from the report endpoint; refreshed as the state moves on.
  useEffect(() => {
    let alive = true;
    void api
      .report(interview.id)
      .then((r) => alive && setData(r))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [interview.id, status, evaluation.state]);

  const minutes = formatDuration(data?.stats.durationMs ?? null);
  const questions = data?.stats.questions ?? 0;
  const facts = [
    interview.endReason ? END_REASON_TEXT[interview.endReason] : '',
    [minutes, questions ? `${questions} question${questions === 1 ? '' : 's'}` : '']
      .filter(Boolean)
      .join(' · '),
  ]
    .filter(Boolean)
    .join(' ');

  const retry = async () => {
    setBusy('retry');
    await api.retryEvaluation(interview.id).catch(() => {});
    setBusy(null);
  };
  const notNow = async () => {
    setBusy('close');
    await api.closeInterview(interview.id).catch(() => {});
    void navigate(`/report/${interview.id}`);
  };

  const done = evaluation.state === 'done' ? evaluation : null;
  const scored = done && !done.insufficient;
  // F8.7: the top study topic, taught with this interview in mind.
  const missed = scored ? data?.report?.studyTopics[0] : undefined;
  const teach = async () => {
    if (!missed) return;
    setBusy('teach');
    await teachFromInterview(navigate, missed, interview.id).catch(() => setBusy(null));
  };

  return (
    <div className="flex w-full max-w-md flex-1 animate-fade-in flex-col items-center justify-center gap-7 py-10 text-center">
      {done ? (
        <ScoreRing value={scored ? done.overall : null} size={112} />
      ) : (
        <div className="flex size-14 items-center justify-center rounded-full bg-success/15 text-success">
          <CheckCircle2 size={28} />
        </div>
      )}

      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Interview complete</h1>
        {facts && <p className="mt-2 text-[15px] text-muted">{facts}</p>}
      </div>

      {!done && evaluation.state !== 'failed' && (
        <div className="flex flex-col items-center gap-3" role="status">
          <span className="inline-flex items-center gap-2.5 text-sm text-muted">
            <Spinner size={14} /> Evaluating your interview…
          </span>
          <p className="max-w-sm text-[13px] text-faint">
            This usually takes a minute or two. You can leave: the report will be waiting for you.
          </p>
        </div>
      )}

      {evaluation.state === 'failed' && (
        <div className="flex flex-col items-center gap-4">
          <p className="inline-flex max-w-sm items-start gap-2 text-left text-sm text-warning">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>The evaluation didn't finish. {evaluation.message} Your interview is saved.</span>
          </p>
          <Button
            variant="primary"
            icon={<RotateCcw size={15} />}
            loading={busy === 'retry'}
            onClick={() => void retry()}
          >
            Retry evaluation
          </Button>
        </div>
      )}

      {done && (
        <div className="flex flex-col items-center gap-3">
          {done.hireSignal && <HirePill signal={done.hireSignal} />}
          <p className="text-[15px] leading-relaxed text-muted">{done.summary}</p>
        </div>
      )}

      {done && scored && status === 'report' && (
        // F4.4: a gentle offer, not a wall.
        <div className="w-full animate-slide-up rounded-card border border-accent/25 bg-accent/5 p-5 text-left">
          <div className="flex items-start gap-3">
            <MessagesSquare size={18} className="mt-0.5 shrink-0 text-accent" />
            <div>
              <p className="text-[15px] font-medium text-fg">
                Want to talk it through with your interviewer?
              </p>
              <p className="mt-1 text-sm text-muted">
                Ask about any answer, hear what a strong one sounds like, and leave with a plan.
              </p>
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" size="sm" loading={busy === 'close'} onClick={() => void notNow()}>
              Not now
            </Button>
            <Button variant="primary" size="sm" onClick={onStartDebrief}>
              Start discussion
            </Button>
          </div>
        </div>
      )}

      {done && (!scored || status !== 'report') && (
        <div className="flex flex-wrap justify-center gap-2">
          <Link to={`/report/${interview.id}`}>
            <Button variant="primary">View report</Button>
          </Link>
          {scored && (
            <Button variant="secondary" icon={<MessagesSquare size={15} />} onClick={onStartDebrief}>
              Discuss with interviewer
            </Button>
          )}
        </div>
      )}

      {missed && (
        <button
          onClick={() => void teach()}
          disabled={busy === 'teach'}
          className="group flex w-full cursor-pointer items-center gap-3 rounded-card border border-line bg-panel/60 px-4 py-3 text-left transition-colors hover:border-line-strong hover:bg-raised disabled:opacity-60"
        >
          {busy === 'teach' ? (
            <Spinner size={16} />
          ) : (
            <GraduationCap size={18} className="shrink-0 text-accent" />
          )}
          <span className="min-w-0">
            <span className="block text-sm font-medium text-fg">Learn what I missed</span>
            <span className="block truncate text-[13px] text-muted">A voice lesson on: {missed}</span>
          </span>
        </button>
      )}

      {done && scored && status === 'report' && (
        <Link
          to={`/report/${interview.id}`}
          className="text-[13px] text-faint transition-colors hover:text-muted"
        >
          View the full report
        </Link>
      )}
      {!done && (
        <Link to="/" className="text-[13px] text-faint transition-colors hover:text-muted">
          Back to dashboard
        </Link>
      )}
    </div>
  );
}
