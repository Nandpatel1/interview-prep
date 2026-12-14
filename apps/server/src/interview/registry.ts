import type { Database } from 'better-sqlite3';
import type { InterviewConfig } from '@ip/shared';
import type { Config } from '../config.js';
import { repos as makeRepos } from '../db/repos/index.js';
import { ClaudeConversation } from '../claude/conversation.js';
import { runOneShot, type OneShot } from '../claude/oneshot.js';
import { DeepgramStt } from '../voice/stt.js';
import { DeepgramTts } from '../voice/tts.js';
import { InterviewSession } from './session.js';
import { buildSystemPrompt, usesResume } from './prompt.js';
import { interviewTools, toolGuide, TOOL_SERVER } from './tools.js';
import { InterviewWorkspace } from '../workspace/service.js';
import { fakeConversation, fakeStt, fakeTts } from '../fake/providers.js';
import type { EvaluationService } from '../evaluation/service.js';
import { buildDebriefPrompt } from '../evaluation/debrief.js';
import { interviewerFor } from './interviewer.js';
import type { MemoryService } from '../memory/service.js';

/** Sessions stay alive this long after the browser disconnects (reloads, network blips). */
const IDLE_DISPOSE_MS = 10 * 60_000;

/** `/interview/test` and `test-*` work without the setup screen (Phase 1 playground). */
const PLAYGROUND_ID = /^test(-[\w-]{1,40})?$/;
const PLAYGROUND: InterviewConfig = { type: 'mixed', level: 'mid', durationMin: 30, playground: true };

export class SessionRegistry {
  private sessions = new Map<string, { session: InterviewSession; timer?: NodeJS.Timeout }>();
  private readonly repos;
  private readonly stt;

  constructor(
    private readonly config: Config,
    db: Database,
    private readonly oneShot: OneShot = runOneShot,
    private readonly evaluations?: EvaluationService,
    private readonly memory?: MemoryService,
  ) {
    this.repos = makeRepos(db);
    // Fake voice/Claude only for the end-to-end test (F7.7).
    this.stt = config.fake?.voice ? fakeStt : new DeepgramStt(config.deepgramApiKey);
    // Evaluation finished/failed: tell the room if it's open.
    evaluations?.onChange((id, status) => this.sessions.get(id)?.session.refresh(status));
  }

  /** The interview's status changed outside a session (REST): update an open room. */
  refresh(interviewId: string): void {
    this.sessions.get(interviewId)?.session.refresh();
  }

  /**
   * The mentor's system prompt (F4.5). Only built once the interview is scored; everything in it
   * is fixed by then, so it is the same bytes on every turn and after a restart (cache, resume).
   */
  private debriefPrompt(interviewId: string): string {
    const row = this.repos.interviews.get(interviewId);
    const evaluation = this.repos.evaluations.get(interviewId);
    if (!row || !evaluation) throw new Error('The report is not ready yet.');
    return buildDebriefPrompt({
      config: row.config,
      report: evaluation.report,
      turns: this.repos.turns.log(interviewId, 'interview'),
      notes: row.compactionMd,
      toolGuide: toolGuide(row.config.type, 'debrief'),
    });
  }

  /** Returns the live session for an interview, creating it if needed; undefined if no such interview. */
  get(interviewId: string): InterviewSession | undefined {
    const existing = this.sessions.get(interviewId);
    if (existing) {
      clearTimeout(existing.timer);
      return existing.session;
    }
    let interview = this.repos.interviews.get(interviewId);
    if (!interview && PLAYGROUND_ID.test(interviewId)) {
      interview = this.repos.interviews.create(PLAYGROUND, interviewId);
    }
    if (!interview) return undefined;

    const { config } = interview;
    const settings = this.repos.settings.get();
    const resumeMd =
      usesResume(config.type) && config.resumeId
        ? this.repos.resumes.get(config.resumeId)?.condensedMd
        : undefined;
    const brief = this.briefFor(interview);
    const toolOpts = { memory: brief !== '' };
    // Built once per interview and never changed: the prompt cache depends on it (F2.5).
    const systemPrompt = buildSystemPrompt({
      config,
      toolGuide: toolGuide(config.type, 'interview', toolOpts),
      brief,
      resumeMd,
    });
    const apiKey = this.config.deepgramApiKey;

    const session = new InterviewSession({
      interviewId,
      repos: this.repos,
      stt: this.stt,
      oneShot: this.oneShot,
      evaluation: this.evaluations,
      memory: this.memory,
      workspace: new InterviewWorkspace(this.config.dataDir, interviewId, this.repos),
      compactAtTokens: this.config.compactAtTokens,
      keyterms: config.tech ? config.tech.split(/[\s,/]+/).filter((w) => w.length > 1) : [],
      log: (m) => console.log(`  · [${interviewId}] ${m}`),
      createTts: (events) =>
        this.config.fake?.voice
          ? fakeTts(events)
          : new DeepgramTts(apiKey, settings.voice, events, settings.voiceSpeed),
      createConversation: (events, { resume, tools, phase }) => {
        const t = interviewTools(config.type, tools, phase, toolOpts);
        const debrief = phase === 'debrief';
        if (this.config.fake?.claude) return fakeConversation(events);
        return new ClaudeConversation(
          {
            systemPrompt: debrief ? this.debriefPrompt(interviewId) : systemPrompt,
            // The interview's own model and effort (the discussion runs at medium, F4.5).
            ...interviewerFor(config, settings, phase),
            resume,
            mcpServers: { [TOOL_SERVER]: t.server },
            allowedTools: t.allowedTools,
          },
          events,
        );
      },
    });
    this.sessions.set(interviewId, { session });
    return session;
  }

  /**
   * The memory brief (F6.4), built the first time the room opens before the interview starts and
   * stored, so a restart rebuilds the same prompt. Interviews already underway or finished when
   * memory arrived keep running without one.
   */
  private briefFor(interview: {
    id: string;
    status: string;
    briefMd: string | null;
    config: InterviewConfig;
  }): string {
    if (interview.briefMd !== null) return interview.briefMd;
    if (interview.config.playground) return '';
    const brief =
      interview.status === 'setup' && this.memory ? this.memory.briefFor(interview.id, interview.config) : '';
    this.repos.interviews.setBrief(interview.id, brief);
    return brief;
  }

  /** A browser is connected to this interview's room right now. */
  isAttached(interviewId: string): boolean {
    return this.sessions.get(interviewId)?.session.attached ?? false;
  }

  /** Any room is open in a browser right now (blocks "Delete all data", F7.2). */
  anyAttached(): boolean {
    return [...this.sessions.values()].some((e) => e.session.attached);
  }

  /** Disposes the interview's session, if any (before deleting the interview, F5.5). */
  drop(interviewId: string): void {
    const entry = this.sessions.get(interviewId);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.session.dispose();
    this.sessions.delete(interviewId);
  }

  /** Call when a client disconnects: dispose the session later if nobody comes back. */
  release(interviewId: string): void {
    const entry = this.sessions.get(interviewId);
    if (!entry || entry.session.attached) return;
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      if (entry.session.attached) return;
      entry.session.dispose();
      this.sessions.delete(interviewId);
    }, IDLE_DISPOSE_MS);
    entry.timer.unref();
  }

  disposeAll(): void {
    for (const { session, timer } of this.sessions.values()) {
      clearTimeout(timer);
      session.dispose();
    }
    this.sessions.clear();
  }
}
