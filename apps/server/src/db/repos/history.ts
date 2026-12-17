import type { Database } from 'better-sqlite3';
import type { DimensionScore, HireSignal } from '@ip/shared';
import { toRow, type InterviewRow, type Raw } from './interviews.js';

/** An interview with its score, for the dashboard, progress and history views (Phase 5). */
export interface ScoredInterview {
  row: InterviewRow;
  /** When the interview took place: started, else created. */
  at: string;
  overall: number | null;
  hireSignal: HireSignal | null;
  insufficient: boolean;
  dimensions: DimensionScore[];
  evaluatedAt: string | null;
}

interface RawScored extends Raw {
  overall: number | null;
  hire_signal: string | null;
  dimensions_json: string | null;
  insufficient: number | null;
  evaluated_at: string | null;
}

export function historyRepo(db: Database) {
  const all = db.prepare<[], RawScored>(
    `SELECT i.*, e.overall, e.hire_signal, e.dimensions_json, e.created_at AS evaluated_at,
            json_extract(e.report_json, '$.insufficient') AS insufficient
       FROM interviews i LEFT JOIN evaluations e ON e.interview_id = i.id
      WHERE json_extract(i.config_json, '$.playground') IS NULL AND i.kind = 'interview'
      ORDER BY COALESCE(i.started_at, i.created_at) ASC, i.id ASC`,
  );
  return {
    /** Every real (non-playground) interview, oldest first. */
    all(): ScoredInterview[] {
      return all.all().map((r) => {
        const insufficient = r.insufficient === 1;
        return {
          row: toRow(r),
          at: r.started_at ?? r.created_at,
          overall: r.overall === null || insufficient ? null : r.overall,
          hireSignal: insufficient ? null : (r.hire_signal as HireSignal | null),
          insufficient,
          dimensions: r.dimensions_json ? (JSON.parse(r.dimensions_json) as DimensionScore[]) : [],
          evaluatedAt: r.evaluated_at,
        };
      });
    },
  };
}
