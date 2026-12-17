import {
  USAGE_PURPOSES,
  type InterviewType,
  type TokenCounts,
  type UsagePurpose,
  type UsageResponse,
  type UsageTotals,
} from '@ip/shared';
import type { Database } from 'better-sqlite3';

/**
 * Deepgram pay-as-you-go rates (checked in the F0.5 spike): Aura-2 $0.030 per 1k characters;
 * Nova-3 streaming $0.0077/min plus $0.0013/min for keyterms, which every recording sends.
 */
export const DEEPGRAM_RATES = { ttsPer1kChars: 0.03, sttPerMinute: 0.0077 + 0.0013 } as const;

export const deepgramUsd = (sttSeconds: number, ttsChars: number) =>
  (sttSeconds / 60) * DEEPGRAM_RATES.sttPerMinute + (ttsChars / 1000) * DEEPGRAM_RATES.ttsPer1kChars;

interface Group {
  interview_id: string | null;
  purpose: string;
  input: number;
  cache_read: number;
  cache_write: number;
  output: number;
  stt_seconds: number;
  tts_chars: number;
}

const zero = (): TokenCounts => ({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });

export function emptyTotals(): UsageTotals {
  return {
    claude: Object.fromEntries(USAGE_PURPOSES.map((p) => [p, zero()])) as Record<UsagePurpose, TokenCounts>,
    sttSeconds: 0,
    ttsChars: 0,
    deepgramUsd: 0,
    cacheEfficiency: null,
  };
}

function add(t: UsageTotals, g: Group): void {
  const p: UsagePurpose = (USAGE_PURPOSES as readonly string[]).includes(g.purpose)
    ? (g.purpose as UsagePurpose)
    : 'background';
  const c = t.claude[p];
  c.input += g.input;
  c.cacheRead += g.cache_read;
  c.cacheWrite += g.cache_write;
  c.output += g.output;
  t.sttSeconds += g.stt_seconds;
  t.ttsChars += g.tts_chars;
}

function finish(t: UsageTotals): UsageTotals {
  const all = Object.values(t.claude);
  const read = all.reduce((n, c) => n + c.cacheRead, 0);
  const input = all.reduce((n, c) => n + c.input + c.cacheRead + c.cacheWrite, 0);
  t.cacheEfficiency = input > 0 ? read / input : null;
  t.sttSeconds = Math.round(t.sttSeconds * 10) / 10;
  t.deepgramUsd = Math.round(deepgramUsd(t.sttSeconds, t.ttsChars) * 10_000) / 10_000;
  return t;
}

const GROUPED = `SELECT interview_id, purpose,
    SUM(input) AS input, SUM(cache_read) AS cache_read, SUM(cache_write) AS cache_write,
    SUM(output) AS output, SUM(stt_seconds) AS stt_seconds, SUM(tts_chars) AS tts_chars
  FROM usage %WHERE% GROUP BY interview_id, purpose`;

/**
 * Token and voice usage (F5.6), from the `usage` table: every Claude call and every recording /
 * spoken reply writes a row there. Rows of deleted interviews keep counting towards the totals
 * (their `interview_id` is cleared), so the credit estimate never goes back up.
 */
export function usageReport(db: Database, opts: { startUsd: number; now?: number }): UsageResponse {
  const now = opts.now ?? Date.now();
  const since = new Date(now - 7 * 86_400_000).toISOString();
  const allGroups = db.prepare<[], Group>(GROUPED.replace('%WHERE%', '')).all();
  const weekGroups = db
    .prepare<[string], Group>(GROUPED.replace('%WHERE%', 'WHERE created_at >= ?'))
    .all(since);

  const allTime = emptyTotals();
  const last7Days = emptyTotals();
  for (const g of allGroups) add(allTime, g);
  for (const g of weekGroups) add(last7Days, g);

  const perInterview = new Map<string, UsageTotals>();
  for (const g of allGroups) {
    if (!g.interview_id) continue;
    const t = perInterview.get(g.interview_id) ?? emptyTotals();
    add(t, g);
    perInterview.set(g.interview_id, t);
  }
  const meta = db
    .prepare<[], { id: string; type: string; tech: string | null; lesson: string | null; at: string }>(
      `SELECT id, type, json_extract(config_json, '$.tech') AS tech,
              CASE WHEN kind = 'lesson' THEN json_extract(config_json, '$.lesson.topic') END AS lesson,
              COALESCE(started_at, created_at) AS at
         FROM interviews`,
    )
    .all()
    .filter((m) => perInterview.has(m.id));

  finish(allTime);
  finish(last7Days);
  const usedUsd = allTime.deepgramUsd;
  return {
    last7Days,
    allTime,
    credit: {
      startUsd: opts.startUsd,
      usedUsd,
      remainingUsd: Math.round((opts.startUsd - usedUsd) * 100) / 100,
    },
    interviews: meta
      .map((m) => ({
        interviewId: m.id,
        type: m.type as InterviewType,
        ...(m.tech ? { tech: m.tech } : {}),
        ...(m.lesson !== null ? { lesson: m.lesson } : {}),
        at: m.at,
        totals: finish(perInterview.get(m.id)!),
      }))
      .sort((a, b) => b.at.localeCompare(a.at)),
  };
}

/** One interview's usage (the report's Usage section, F5.6). */
export function usageFor(db: Database, interviewId: string): UsageTotals {
  const t = emptyTotals();
  for (const g of db
    .prepare<[string], Group>(GROUPED.replace('%WHERE%', 'WHERE interview_id = ?'))
    .all(interviewId))
    add(t, g);
  return finish(t);
}
