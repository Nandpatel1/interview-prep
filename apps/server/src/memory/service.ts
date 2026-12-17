import type { Database } from 'better-sqlite3';
import type { InterviewConfig, InterviewType } from '@ip/shared';
import type { Repos } from '../db/repos/index.js';
import { appliesTo } from '../db/repos/memory.js';
import type { OneShot } from '../claude/oneshot.js';
import type { TurnUsage } from '../claude/conversation.js';
import { estimateTokens, TYPE_LABELS } from '../interview/prompt.js';
import { typeSummaries } from '../stats/progress.js';
import { writeDiscussionMemory, writeInterviewMemory } from './writer.js';
import { applyConsolidation, planConsolidation, type ConsolidationResult } from './consolidate.js';
import { rewriteProfile } from './profile.js';
import { buildBrief, QUESTION_INTERVIEWS } from './brief.js';

export interface MemoryServiceDeps {
  db: Database;
  repos: Repos;
  oneShot: OneShot;
  log?: (msg: string) => void;
}

/** recall_memory returns at most this much (architecture §6). */
export const RECALL_MAX_TOKENS = 300;
const RECALL_HITS = 3;
/** Remembered items shown to the writer (most important first), ~15 tokens each. */
const KNOWN_ITEMS = 25;

const SOURCE_LABEL: Record<string, string> = {
  digest: 'summary',
  debrief: 'discussion',
  transcript: 'transcript',
};

/**
 * Writes and consolidates memory in the background (F6.2/F6.3), one job at a time so two
 * consolidations never race. Builds the pre-interview brief (F6.4) and answers recall (F6.5).
 * A failed job leaves no partial memory (the database writes run in one transaction after all
 * model calls); the interview shows up as "not in memory yet" on /memory and can be added again.
 */
export class MemoryService {
  private chain: Promise<void> = Promise.resolve();
  private pending = new Set<string>();

  constructor(private readonly deps: MemoryServiceDeps) {}

  /** Interviews queued or being written right now. */
  get writing(): number {
    return this.pending.size;
  }

  /** Wait for queued work (tests, shutdown). */
  idle(): Promise<void> {
    return this.chain;
  }

  /** After the evaluation is saved: write this interview into memory (once). */
  afterEvaluation(interviewId: string): void {
    this.enqueue(interviewId, () => this.writeInterview(interviewId));
  }

  /** After discussion takeaways are saved: fold them in (or write the whole interview if not yet). */
  afterDiscussion(interviewId: string): void {
    this.enqueue(`${interviewId}:discussion`, () =>
      this.deps.repos.memory.digest(interviewId)
        ? this.writeDiscussion(interviewId)
        : this.writeInterview(interviewId),
    );
  }

  /** Scored interviews missing from memory (from before Phase 6, or a failed write). */
  catchUp(): number {
    const ids = this.deps.repos.memory.missing();
    for (const id of ids) this.afterEvaluation(id);
    return ids.length;
  }

  private enqueue(key: string, job: () => Promise<void>): void {
    if (this.pending.has(key)) return;
    this.pending.add(key);
    this.chain = this.chain
      .then(job)
      .catch((err: unknown) => this.log(`[${key}] memory failed: ${(err as Error).message}`))
      .finally(() => this.pending.delete(key));
  }

  private log(m: string) {
    this.deps.log?.(m);
  }

  private record(interviewId: string, usage: TurnUsage[]) {
    for (const u of usage) this.deps.repos.usage.record({ interviewId, ...u, purpose: 'background' });
  }

  private async writeInterview(interviewId: string): Promise<void> {
    const { repos, oneShot } = this.deps;
    const row = repos.interviews.get(interviewId);
    const evaluation = repos.evaluations.get(interviewId);
    if (!row || !evaluation || evaluation.report.insufficient) return;
    if (!repos.memory.inMemory(interviewId) || repos.memory.digest(interviewId)) return;
    const at = row.startedAt ?? row.createdAt;
    const t0 = Date.now();

    const written = await writeInterviewMemory(oneShot, {
      config: row.config,
      at,
      known: this.known(row.config.type),
      report: evaluation.report,
      turns: repos.turns.log(interviewId, 'interview'),
      notes: row.compactionMd,
      takeaways: row.debriefMd,
    });
    const plan = await planConsolidation(repos.memory, oneShot, {
      interviewId,
      type: row.config.type,
      at,
      items: written.output.items,
      questions: written.output.questions,
      report: evaluation.report,
    });
    this.record(interviewId, [...written.usage, ...plan.usage]);
    // The interview may have been deleted or forgotten while Haiku was writing.
    if (!repos.memory.inMemory(interviewId)) return;
    const result = this.deps.db.transaction(() => {
      repos.memory.saveDigest({
        interviewId,
        type: row.config.type,
        digestMd: written.output.digest,
        questions: written.output.questions,
        debriefMd: row.debriefMd,
        createdAt: new Date().toISOString(),
      });
      return applyConsolidation(repos.memory, plan);
    })();
    this.log(
      `[${interviewId}] memory written in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${summary(result)}`,
    );
    await this.refreshProfile(interviewId);
  }

  private async writeDiscussion(interviewId: string): Promise<void> {
    const { repos, oneShot } = this.deps;
    const row = repos.interviews.get(interviewId);
    const digest = repos.memory.digest(interviewId);
    if (!row?.debriefMd || !digest || digest.debriefMd === row.debriefMd) return;
    if (!repos.memory.inMemory(interviewId)) return;
    const at = row.startedAt ?? row.createdAt;
    const written = await writeDiscussionMemory(oneShot, {
      config: row.config,
      at,
      digest: digest.digestMd,
      questions: digest.questions,
      takeaways: row.debriefMd,
      known: this.known(row.config.type),
    });
    const plan = await planConsolidation(repos.memory, oneShot, {
      interviewId,
      type: row.config.type,
      at,
      items: written.output.items,
      questions: [],
    });
    this.record(interviewId, [...written.usage, ...plan.usage]);
    if (!repos.memory.inMemory(interviewId)) return;
    const result = this.deps.db.transaction(() => {
      repos.memory.saveDigest({ ...digest, digestMd: written.output.digest, debriefMd: row.debriefMd });
      return applyConsolidation(repos.memory, plan);
    })();
    this.log(`[${interviewId}] discussion added to memory: ${summary(result)}`);
    if (result.added || result.merged) await this.refreshProfile(interviewId);
  }

  /** Remembered facts of this type the writer should reuse word for word when they recur. */
  private known(type: InterviewType): string[] {
    return this.deps.repos.memory
      .items('active')
      .filter((i) => i.kind !== 'question_asked' && appliesTo(i.typeTags, type))
      .slice(0, KNOWN_ITEMS)
      .map((i) => i.text);
  }

  /** F6.3: the profile is rewritten after each consolidation; a failure keeps the old one. */
  private async refreshProfile(interviewId: string): Promise<void> {
    const { repos, oneShot } = this.deps;
    try {
      const { md, usage } = await rewriteProfile(oneShot, {
        current: repos.memory.profile().md,
        items: repos.memory.items('active'),
        types: typeSummaries(repos.history.all().filter((s) => !s.row.config.playground)),
      });
      this.record(interviewId, [usage]);
      if (md.trim()) repos.memory.setProfile(md.trim());
    } catch (err) {
      this.log(`[${interviewId}] profile rewrite failed: ${(err as Error).message}`);
    }
  }

  /** The brief for a new interview (F6.4): '' when nothing is remembered yet. */
  briefFor(interviewId: string, config: InterviewConfig): string {
    if (config.playground) return '';
    const { repos } = this.deps;
    const last = repos.history
      .all()
      .filter(
        (s) =>
          s.row.id !== interviewId &&
          s.overall !== null &&
          (config.type === 'mixed' || s.row.config.type === config.type) &&
          repos.memory.inMemory(s.row.id),
      )
      .at(-1);
    const improvement = last ? (repos.evaluations.get(last.row.id)?.report.improvements[0] ?? null) : null;
    return buildBrief({
      type: config.type,
      profile: repos.memory.profile().md,
      items: repos.memory.items('active'),
      pastQuestions: repos.memory.pastQuestions(config.type, QUESTION_INTERVIEWS),
      last: last ? { at: last.at, overall: last.overall!, improvement } : null,
    });
  }

  /** F6.5: top snippets from past interviews, ≤ 300 tokens; never the current interview. */
  recall(interviewId: string, query: string): { text: string; hits: number; tokens: number } {
    const hits = this.deps.repos.memory.search(query, interviewId, RECALL_HITS);
    if (!hits.length) {
      const text = 'Nothing relevant from past interviews.';
      return { text, hits: 0, tokens: estimateTokens(text) };
    }
    const lines: string[] = [];
    let used = 0;
    for (const h of hits) {
      // Lesson notes (Phase 8) say what the candidate studied, not how an interview went.
      const head =
        h.source === 'lesson'
          ? `[${h.at.slice(0, 10)} · lesson notes]`
          : `[${h.at.slice(0, 10)} · ${TYPE_LABELS[h.type]} · ${SOURCE_LABEL[h.source] ?? h.source}]`;
      let line = `${head} ${h.snippet.replace(/\s+/g, ' ').trim()}`;
      const room = (RECALL_MAX_TOKENS - used) * 4;
      if (room < 80) break;
      if (line.length > room) line = `${line.slice(0, room - 1)}…`;
      used += estimateTokens(line);
      lines.push(line);
    }
    const text = lines.join('\n');
    return { text, hits: lines.length, tokens: estimateTokens(text) };
  }
}

const summary = (r: ConsolidationResult) =>
  `${r.added} added, ${r.merged} merged, ${r.resolved} resolved, ${r.archived} archived`;
