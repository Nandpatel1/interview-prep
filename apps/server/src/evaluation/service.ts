import type { EvaluationReport, EvaluationStatus } from '@ip/shared';
import type { Repos } from '../db/repos/index.js';
import type { OneShot } from '../claude/oneshot.js';
import { classifyClaudeFailure } from '../claude/errors.js';
import { InterviewWorkspace } from '../workspace/service.js';
import { evaluate, insufficientReport, MIN_CANDIDATE_WORDS } from './evaluator.js';

export interface EvaluationServiceDeps {
  repos: Repos;
  dataDir: string;
  oneShot: OneShot;
  log?: (msg: string) => void;
}

type Job = { state: 'running'; startedAt: string } | { state: 'failed'; message: string };

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/**
 * Runs the evaluator for finished interviews (F4.1/F4.2) in the background, one job per
 * interview. Results are saved in `evaluations` and the interview moves `evaluating → report`.
 * A failure keeps everything as it was and can be retried; job state lives in memory, so after a
 * server restart an interview still in `evaluating` simply starts again when it's next viewed.
 */
export class EvaluationService {
  private jobs = new Map<string, Job>();
  private listeners = new Set<(interviewId: string, status: EvaluationStatus) => void>();

  constructor(private readonly deps: EvaluationServiceDeps) {}

  onChange(fn: (interviewId: string, status: EvaluationStatus) => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  status(interviewId: string): EvaluationStatus {
    const saved = this.deps.repos.evaluations.get(interviewId);
    if (saved) return doneStatus(saved.report);
    return this.jobs.get(interviewId) ?? { state: 'pending' };
  }

  /** An evaluation is in flight (the interview can't be deleted meanwhile, F5.5). */
  isRunning(interviewId: string): boolean {
    return this.jobs.get(interviewId)?.state === 'running';
  }

  anyRunning(): boolean {
    return [...this.jobs.values()].some((j) => j.state === 'running');
  }

  /** Drops a failed job's state once the interview is deleted. */
  forget(interviewId: string): void {
    if (!this.isRunning(interviewId)) this.jobs.delete(interviewId);
  }

  /**
   * Starts the evaluation if the interview is waiting for one and nothing is running. A failed
   * job is only restarted by `retry` (the candidate's choice), never automatically.
   */
  ensure(interviewId: string): EvaluationStatus {
    return this.start(interviewId, false);
  }

  retry(interviewId: string): EvaluationStatus {
    return this.start(interviewId, true);
  }

  private start(interviewId: string, retry: boolean): EvaluationStatus {
    const { repos } = this.deps;
    const row = repos.interviews.get(interviewId);
    if (!row || row.status !== 'evaluating') return this.status(interviewId);
    if (repos.evaluations.get(interviewId)) {
      // Saved but the status update was lost (e.g. a crash in between): finish the move.
      repos.interviews.setStatus(interviewId, 'report');
      const s = this.status(interviewId);
      this.emit(interviewId, s);
      return s;
    }
    const job = this.jobs.get(interviewId);
    if (job?.state === 'running' || (job?.state === 'failed' && !retry)) return job;
    const running: Job = { state: 'running', startedAt: new Date().toISOString() };
    this.jobs.set(interviewId, running);
    this.emit(interviewId, running);
    void this.run(interviewId);
    // Interviews with nothing to score finish synchronously: report what really happened.
    return this.status(interviewId);
  }

  private async run(interviewId: string): Promise<void> {
    const { repos, oneShot } = this.deps;
    const log = (m: string) => this.deps.log?.(`[${interviewId}] ${m}`);
    const t0 = Date.now();
    try {
      const row = repos.interviews.get(interviewId);
      if (!row) throw new Error('interview not found');
      const turns = repos.turns.log(interviewId, 'interview');
      const said = turns.filter((t) => t.role === 'candidate').reduce((n, t) => n + words(t.text), 0);

      let report: EvaluationReport;
      if (row.config.playground) {
        report = insufficientReport(
          row.config,
          "Practice rooms aren't scored. Start a real interview to get a report.",
        );
      } else if (said < MIN_CANDIDATE_WORDS) {
        report = insufficientReport(
          row.config,
          'The interview ended before there was enough of your answers to score. Try again and let it run a little longer.',
        );
      } else {
        const started = row.startedAt ? Date.parse(row.startedAt) : null;
        const ended = row.endedAt ? Date.parse(row.endedAt) : null;
        const workspace = new InterviewWorkspace(this.deps.dataDir, interviewId, repos);
        log('evaluating…');
        const result = await evaluate(oneShot, {
          config: row.config,
          turns,
          notes: row.compactionMd,
          workspace: row.config.type === 'behavioral' ? '' : workspace.finalSummary(),
          board: repos.board.list(interviewId, 'interview'),
          durationMin: started && ended ? Math.max(1, Math.round((ended - started) / 60_000)) : null,
        });
        for (const u of result.usage) repos.usage.record({ interviewId, ...u, purpose: 'evaluation' });
        report = result.report;
      }
      repos.evaluations.save(interviewId, report);
      this.jobs.delete(interviewId);
      if (repos.interviews.get(interviewId)?.status === 'evaluating')
        repos.interviews.setStatus(interviewId, 'report');
      log(
        `evaluated in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${report.insufficient ? 'not scored' : `${report.overall}/100 ${report.hireSignal}`}`,
      );
      this.emit(interviewId, doneStatus(report));
    } catch (err) {
      const message = classifyClaudeFailure(undefined, (err as Error).message).message;
      log(`evaluation failed: ${(err as Error).message}`);
      const failed: Job = { state: 'failed', message };
      this.jobs.set(interviewId, failed);
      this.emit(interviewId, failed);
    }
  }

  private emit(interviewId: string, status: EvaluationStatus): void {
    for (const l of this.listeners) l(interviewId, status);
  }
}

function doneStatus(report: EvaluationReport): EvaluationStatus {
  return {
    state: 'done',
    overall: report.overall,
    hireSignal: report.hireSignal,
    summary: report.summary,
    ...(report.insufficient ? { insufficient: true } : {}),
  };
}
