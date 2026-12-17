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
import { fakeConversation, fakeLessonConversation, fakeStt, fakeTts } from '../fake/providers.js';
import type { EvaluationService } from '../evaluation/service.js';
import { buildDebriefPrompt } from '../evaluation/debrief.js';
import { interviewerFor } from './interviewer.js';
import type { MemoryService } from '../memory/service.js';
import type { LessonService } from '../lesson/service.js';
import { buildLessonPrompt, memoryNote, sourceExcerpt } from '../lesson/prompt.js';
import type { InterviewRow } from '../db/repos/interviews.js';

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
    private readonly lessons?: LessonService,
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

  /**
   * The teacher's system prompt (F8.2): built from the lesson's own settings, the memory note
   * stored when it was first opened, and the scorecard of the interview it follows up on. All
   * fixed once the lesson exists, so the prompt is the same bytes every turn (cache, resume).
   */
  private lessonPrompt(row: InterviewRow): string {
    const spec = row.config.lesson!;
    let source = '';
    if (spec.sourceInterviewId) {
      const from = this.repos.interviews.get(spec.sourceInterviewId);
      const evaluation = this.repos.evaluations.get(spec.sourceInterviewId);
      if (from && evaluation && !evaluation.report.insufficient)
        source = sourceExcerpt(evaluation.report, from.config, from.startedAt ?? from.createdAt);
    }
    return buildLessonPrompt({
      spec,
      durationMin: row.config.durationMin,
      level: row.config.level,
      toolGuide: toolGuide(row.config.type, 'lesson'),
      memory: this.lessonMemory(row),
      source,
    });
  }

  /**
   * What memory knows that matters for this topic: the profile, related weak spots and earlier
   * lessons on similar topics. Built once, before the lesson starts, and stored (`brief_md`).
   */
  private lessonMemory(row: InterviewRow): string {
    if (row.briefMd !== null) return row.briefMd;
    let note = '';
    if (row.status === 'setup') {
      const topic = row.config.lesson?.topic ?? '';
      const words = topicWords(topic);
      note = memoryNote({
        profile: this.repos.memory.profile().md,
        weaknesses: this.repos.memory
          .similar('weakness', topic, 3)
          .filter((i) => i.status === 'active')
          .map((i) => i.text),
        pastLessons: this.repos.interviews
          .lessons()
          .filter((l) => l.id !== row.id && l.lessonNotesMd)
          .filter((l) => [...topicWords(l.config.lesson?.topic ?? '')].some((w) => words.has(w)))
          .map((l) => ({ topic: l.config.lesson!.topic, at: l.startedAt ?? l.createdAt })),
      });
    }
    this.repos.interviews.setBrief(row.id, note);
    row.briefMd = note;
    return note;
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
    const lesson = interview.kind === 'lesson';
    const settings = this.repos.settings.get();
    const resumeMd =
      usesResume(config.type) && config.resumeId
        ? this.repos.resumes.get(config.resumeId)?.condensedMd
        : undefined;
    const brief = lesson ? '' : this.briefFor(interview);
    const toolOpts = { memory: brief !== '' };
    // Built once per interview and never changed: the prompt cache depends on it (F2.5).
    const systemPrompt = lesson
      ? this.lessonPrompt(interview)
      : buildSystemPrompt({
          config,
          toolGuide: toolGuide(config.type, 'interview', toolOpts),
          brief,
          resumeMd,
        });
    const keyterms = lesson
      ? [...topicWords(config.lesson?.topic ?? '')]
      : config.tech
        ? config.tech.split(/[\s,/]+/).filter((w) => w.length > 1)
        : [];
    const apiKey = this.config.deepgramApiKey;

    const session = new InterviewSession({
      interviewId,
      repos: this.repos,
      stt: this.stt,
      oneShot: this.oneShot,
      evaluation: this.evaluations,
      memory: this.memory,
      lesson: this.lessons,
      workspace: new InterviewWorkspace(this.config.dataDir, interviewId, this.repos),
      compactAtTokens: this.config.compactAtTokens,
      keyterms,
      log: (m) => console.log(`  · [${interviewId}] ${m}`),
      createTts: (events) =>
        this.config.fake?.voice
          ? fakeTts(events)
          : new DeepgramTts(apiKey, settings.voice, events, settings.voiceSpeed),
      createConversation: (events, { resume, tools, phase }) => {
        const t = interviewTools(config.type, tools, phase, toolOpts);
        const debrief = phase === 'debrief';
        if (this.config.fake?.claude)
          return phase === 'lesson' ? fakeLessonConversation(events, tools) : fakeConversation(events);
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

const STOP = new Set(['the', 'and', 'for', 'with', 'how', 'what', 'why', 'from', 'into', 'about', 'vs']);
/** Lower-case content words of a topic (similar-lesson matching, STT keyterms). */
function topicWords(topic: string): Set<string> {
  return new Set(
    topic
      .toLowerCase()
      .split(/[^\p{L}\p{N}+#.]+/u)
      .map((w) => w.replace(/^\.+|\.+$/g, ''))
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}
