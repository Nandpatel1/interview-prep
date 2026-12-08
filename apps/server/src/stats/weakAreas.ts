import type { InterviewType, WeakArea } from '@ip/shared';
import type { ScoredInterview } from '../db/repos/history.js';
import type { Repos } from '../db/repos/index.js';
import { rank } from '../memory/brief.js';

/**
 * Where the dashboard's "weak areas" come from (F5.4). Phase 6 replaces the implementation with
 * memory items; the panel and the route only know this interface.
 */
export interface WeakAreaSource {
  top(limit: number): WeakArea[];
}

/** How many recent scored interviews are looked at. */
const WINDOW = 10;
/** Dimension scores at or below this are "below the bar" (score anchors, prompts/evaluation.md). */
const WEAK = 2;
/** A theme whose latest assessment reached this is treated as fixed. */
const RESOLVED = 4;
const FOCUS_MAX = 300;

const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Recurring rubric dimensions scored below the bar across recent evaluations. A theme drops off
 * once its latest assessment is strong again. Ranked by how often it appeared, then recency.
 */
export function weakAreasFromEvaluations(all: ScoredInterview[], limit: number): WeakArea[] {
  const recent = all.filter((s) => s.overall !== null).slice(-WINDOW);
  const themes = new Map<
    string,
    {
      name: string;
      count: number;
      lastSeen: string;
      advice: string;
      practiceType: InterviewType;
      types: Set<InterviewType>;
      latestScore: number;
      latestAt: string;
    }
  >();
  for (const s of recent) {
    for (const d of s.dimensions) {
      if (d.score === null) continue;
      const key = d.name.trim().toLowerCase();
      const t = themes.get(key);
      const weak = d.score <= WEAK;
      if (!t) {
        if (!weak) continue;
        themes.set(key, {
          name: d.name,
          count: 1,
          lastSeen: s.at,
          advice: d.advice,
          practiceType: s.row.config.type,
          types: new Set([s.row.config.type]),
          latestScore: d.score,
          latestAt: s.at,
        });
        continue;
      }
      // Oldest first, so each later assessment replaces the "latest" one.
      t.latestScore = d.score;
      t.latestAt = s.at;
      if (weak) {
        t.count += 1;
        t.lastSeen = s.at;
        t.advice = d.advice || t.advice;
        t.practiceType = s.row.config.type;
        t.types.add(s.row.config.type);
      }
    }
  }
  return [...themes.entries()]
    .filter(([, t]) => t.latestScore < RESOLVED)
    .sort(([, a], [, b]) => b.count - a.count || b.lastSeen.localeCompare(a.lastSeen))
    .slice(0, limit)
    .map(([key, t]) => {
      const theme = sentenceCase(t.name);
      const focus = `${theme}. ${t.advice}`.trim();
      return {
        key,
        theme,
        advice: t.advice,
        count: t.count,
        lastSeen: t.lastSeen,
        types: [...t.types],
        practice: {
          type: t.practiceType,
          focus: focus.length > FOCUS_MAX ? `${focus.slice(0, FOCUS_MAX - 1).trimEnd()}…` : focus,
        },
      };
    });
}

export const evaluationWeakAreas = (load: () => ScoredInterview[]): WeakAreaSource => ({
  top: (limit) => weakAreasFromEvaluations(load(), limit),
});

/**
 * F5.4 from memory (Phase 6): the interviewer's active weak spots, ranked like the brief ranks
 * them (importance × recency). The advice is the latest evaluation advice for the item's rubric
 * dimension, when it has one.
 */
export function memoryWeakAreas(repos: Pick<Repos, 'memory' | 'history' | 'interviews'>): WeakAreaSource {
  return {
    top(limit) {
      const now = Date.now();
      const weak = repos.memory
        .items('active')
        .filter((i) => i.kind === 'weakness')
        .sort((a, b) => rank(b, now) - rank(a, now))
        .slice(0, limit);
      if (!weak.length) return [];
      const scored = repos.history.all().filter((s) => s.overall !== null);
      return weak.map((i) => {
        const tags = i.typeTags.filter((t): t is InterviewType => t !== '*');
        const lastType = i.lastInterviewId ? repos.interviews.get(i.lastInterviewId)?.config.type : undefined;
        const type = lastType ?? tags[0] ?? 'mixed';
        const dim = i.dimension?.toLowerCase();
        let advice = '';
        if (dim)
          for (let k = scored.length - 1; k >= 0 && !advice; k--) {
            const d = scored[k]!.dimensions.find((x) => x.name.toLowerCase() === dim && x.score !== null);
            if (d && d.score! <= 3) advice = d.advice;
          }
        const focus = `${i.text}${advice ? ` ${advice}` : ''}`.trim();
        return {
          key: i.id,
          theme: i.text,
          advice,
          count: i.evidenceCount,
          lastSeen: i.lastSeen,
          types: tags.length ? tags : [type],
          practice: {
            type,
            focus: focus.length > FOCUS_MAX ? `${focus.slice(0, FOCUS_MAX - 1).trimEnd()}…` : focus,
          },
        };
      });
    },
  };
}

/** Memory first; the evaluation-based themes until memory has any weak spots. */
export const combinedWeakAreas = (primary: WeakAreaSource, fallback: WeakAreaSource): WeakAreaSource => ({
  top(limit) {
    const fromMemory = primary.top(limit);
    return fromMemory.length ? fromMemory : fallback.top(limit);
  },
});
