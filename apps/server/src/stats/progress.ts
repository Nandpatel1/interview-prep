import {
  INTERVIEW_TYPES,
  type DimensionAverage,
  type HistoryItem,
  type InterviewStatus,
  type InterviewType,
  type ScorePoint,
  type Trend,
  type TypeSummary,
} from '@ip/shared';
import type { ScoredInterview } from '../db/repos/history.js';
import { toInfo } from '../db/repos/interviews.js';
import { rubricFor } from '../interview/prompt.js';

/** Interviews that have ended (scored or not). */
export const FINISHED: ReadonlySet<InterviewStatus> = new Set(['evaluating', 'report', 'debrief', 'closed']);

/** Sparkline length on the type cards (F5.1). */
const SPARK = 10;
/** "Last 5" in the dimension comparison (F5.2). */
const RECENT = 5;
/** A trend arrow needs the latest score to move at least this much against the previous 3. */
const TREND_STEP = 3;

const DAY = 86_400_000;

export const isFinished = (s: ScoredInterview) => FINISHED.has(s.row.status);

const point = (s: ScoredInterview): ScorePoint => ({
  id: s.row.id,
  at: s.at,
  overall: s.overall!,
  level: s.row.config.level,
  hireSignal: s.hireSignal,
});

/** Scored interviews (no "insufficient" reports), oldest first. */
export const scorePoints = (list: ScoredInterview[]): ScorePoint[] =>
  list.filter((s) => s.overall !== null).map(point);

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round1 = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);

/** Latest score against the mean of the (up to) 3 scores before it. */
export function trend(scores: number[]): Trend | null {
  if (scores.length < 2) return null;
  const latest = scores[scores.length - 1]!;
  const before = mean(scores.slice(-4, -1))!;
  if (latest - before >= TREND_STEP) return 'up';
  if (before - latest >= TREND_STEP) return 'down';
  return 'flat';
}

/** One dashboard card (F5.1); `list` holds finished interviews of a single type, oldest first. */
export function typeSummary(type: InterviewType, list: ScoredInterview[]): TypeSummary | null {
  if (!list.length) return null;
  const points = scorePoints(list);
  const scores = points.map((p) => p.overall);
  const avg = mean(scores);
  return {
    type,
    count: list.length,
    latest: scores.at(-1) ?? null,
    best: scores.length ? Math.max(...scores) : null,
    average: avg === null ? null : Math.round(avg),
    recent: points.slice(-SPARK),
    trend: trend(scores),
    lastAt: list[list.length - 1]!.at,
  };
}

/** Type cards, most recently practised first. */
export function typeSummaries(all: ScoredInterview[]): TypeSummary[] {
  const finished = all.filter(isFinished);
  return INTERVIEW_TYPES.map((t) =>
    typeSummary(
      t,
      finished.filter((s) => s.row.config.type === t),
    ),
  )
    .filter((x): x is TypeSummary => x !== null)
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

export function headlineStats(all: ScoredInterview[], now = Date.now()) {
  const finished = all.filter(isFinished);
  const scores = scorePoints(finished).map((p) => p.overall);
  const avg = mean(scores);
  return {
    interviews: finished.length,
    last7Days: finished.filter((s) => now - Date.parse(s.at) < 7 * DAY).length,
    averageScore: avg === null ? null : Math.round(avg),
  };
}

/**
 * Average 1–5 score per rubric dimension for one type (F5.2): the last 5 scored interviews
 * against all of them. Unassessed dimensions (null) don't count. Rubric order first.
 */
export function dimensionAverages(type: InterviewType, list: ScoredInterview[]): DimensionAverage[] {
  const scored = list.filter((s) => s.overall !== null);
  const recent = scored.slice(-RECENT);
  const names = [...rubricFor(type)];
  for (const s of scored) for (const d of s.dimensions) if (!names.includes(d.name)) names.push(d.name);
  const scoresOf = (from: ScoredInterview[], name: string) =>
    from.flatMap((s) => s.dimensions.filter((d) => d.name === name && d.score !== null).map((d) => d.score!));
  return names
    .map((name) => {
      const r = scoresOf(recent, name);
      const a = scoresOf(scored, name);
      return {
        name,
        recent: round1(mean(r)),
        recentCount: r.length,
        allTime: round1(mean(a)),
        allTimeCount: a.length,
      };
    })
    .filter((d) => d.allTimeCount > 0);
}

/** `/history` rows, newest first (F5.3). */
export function historyItems(all: ScoredInterview[]): HistoryItem[] {
  return all
    .map((s) => {
      const started = s.row.startedAt ? Date.parse(s.row.startedAt) : null;
      const ended = s.row.endedAt ? Date.parse(s.row.endedAt) : null;
      return {
        interview: toInfo(s.row),
        durationMs: started !== null && ended !== null ? ended - started : null,
        overall: s.overall,
        hireSignal: s.hireSignal,
        insufficient: s.insufficient,
      };
    })
    .reverse();
}
