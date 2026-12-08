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
  ) {
    this.repos = makeRepos(db);
    this.stt = new DeepgramStt(config.deepgramApiKey);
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
    // Built once per interview and never changed: the prompt cache depends on it (F2.5).
    const systemPrompt = buildSystemPrompt({ config, toolGuide: toolGuide(config.type), resumeMd });
    const apiKey = this.config.deepgramApiKey;

    const session = new InterviewSession({
      interviewId,
      repos: this.repos,
      stt: this.stt,
      oneShot: this.oneShot,
      workspace: new InterviewWorkspace(this.config.dataDir, interviewId, this.repos),
      compactAtTokens: this.config.compactAtTokens,
      keyterms: config.tech ? config.tech.split(/[\s,/]+/).filter((w) => w.length > 1) : [],
      log: (m) => console.log(`  · [${interviewId}] ${m}`),
      createTts: (events) => new DeepgramTts(apiKey, settings.voice, events),
      createConversation: (events, { resume, tools }) => {
        const t = interviewTools(config.type, tools);
        return new ClaudeConversation(
          {
            systemPrompt,
            model: settings.interviewerModel,
            effort: settings.interviewerEffort,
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
