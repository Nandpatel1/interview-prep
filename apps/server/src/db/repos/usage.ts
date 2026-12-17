import type { Database } from 'better-sqlite3';
import type { UsagePurpose } from '@ip/shared';

export interface UsageEntry {
  interviewId?: string | null;
  model?: string | null;
  purpose?: UsagePurpose;
  input?: number;
  cacheRead?: number;
  cacheWrite?: number;
  output?: number;
  sttSeconds?: number;
  ttsChars?: number;
}

export interface UsageTotals {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  sttSeconds: number;
  ttsChars: number;
}

export function usageRepo(db: Database) {
  const insert = db.prepare(
    `INSERT INTO usage (interview_id, model, purpose, input, cache_read, cache_write, output, stt_seconds, tts_chars, created_at)
     VALUES (@interviewId, @model, @purpose, @input, @cacheRead, @cacheWrite, @output, @sttSeconds, @ttsChars, @createdAt)`,
  );
  const totalsSql = `SELECT
      COALESCE(SUM(input), 0) AS input, COALESCE(SUM(cache_read), 0) AS cacheRead,
      COALESCE(SUM(cache_write), 0) AS cacheWrite, COALESCE(SUM(output), 0) AS output,
      COALESCE(SUM(stt_seconds), 0) AS sttSeconds, COALESCE(SUM(tts_chars), 0) AS ttsChars
    FROM usage`;
  return {
    record(e: UsageEntry): void {
      insert.run({
        interviewId: e.interviewId ?? null,
        model: e.model ?? null,
        purpose: e.purpose ?? 'interview',
        input: e.input ?? 0,
        cacheRead: e.cacheRead ?? 0,
        cacheWrite: e.cacheWrite ?? 0,
        output: e.output ?? 0,
        sttSeconds: e.sttSeconds ?? 0,
        ttsChars: e.ttsChars ?? 0,
        createdAt: new Date().toISOString(),
      });
    },
    totals(interviewId?: string): UsageTotals {
      return (
        interviewId
          ? db.prepare(`${totalsSql} WHERE interview_id = ?`).get(interviewId)
          : db.prepare(totalsSql).get()
      ) as UsageTotals;
    },
  };
}
