import type { Database } from 'better-sqlite3';
import type { EvaluationReport } from '@ip/shared';

export interface StoredEvaluation {
  report: EvaluationReport;
  createdAt: string;
}

/** The evaluator's result, one row per interview (F4.2). */
export function evaluationsRepo(db: Database) {
  return {
    save(interviewId: string, report: EvaluationReport, at = new Date()): void {
      db.prepare(
        `INSERT INTO evaluations (interview_id, overall, dimensions_json, report_json, hire_signal, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (interview_id) DO UPDATE SET overall = excluded.overall,
           dimensions_json = excluded.dimensions_json, report_json = excluded.report_json,
           hire_signal = excluded.hire_signal, created_at = excluded.created_at`,
      ).run(
        interviewId,
        Math.round(report.overall),
        JSON.stringify(report.dimensions),
        JSON.stringify(report),
        report.hireSignal,
        at.toISOString(),
      );
    },
    get(interviewId: string): StoredEvaluation | undefined {
      const r = db
        .prepare<[string], { report_json: string; created_at: string }>(
          'SELECT report_json, created_at FROM evaluations WHERE interview_id = ?',
        )
        .get(interviewId);
      return r && { report: JSON.parse(r.report_json) as EvaluationReport, createdAt: r.created_at };
    },
  };
}
