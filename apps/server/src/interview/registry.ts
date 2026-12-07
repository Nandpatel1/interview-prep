import fs from 'node:fs';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config.js';
import { repos as makeRepos } from '../db/repos/index.js';
import { ClaudeConversation } from '../claude/conversation.js';
import { DeepgramStt } from '../voice/stt.js';
import { DeepgramTts } from '../voice/tts.js';
import { InterviewSession } from './session.js';

const PLACEHOLDER_PROMPT = fs.readFileSync(new URL('../prompts/placeholder.md', import.meta.url), 'utf8');

/** Sessions stay alive this long after the browser disconnects (reloads, network blips). */
const IDLE_DISPOSE_MS = 10 * 60_000;

export class SessionRegistry {
  private sessions = new Map<string, { session: InterviewSession; timer?: NodeJS.Timeout }>();
  private readonly repos;
  private readonly stt;

  constructor(
    private readonly config: Config,
    db: Database,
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
    // Phase 1 playground: /interview/test (or test-<anything>) works without the setup screen.
    if (!interview && /^test(-[\w-]{1,40})?$/.test(interviewId)) {
      interview = this.repos.interviews.create('mixed', { playground: true }, interviewId);
    }
    if (!interview) return undefined;

    const settings = this.repos.settings.get();
    const apiKey = this.config.deepgramApiKey;
    const session = new InterviewSession({
      interviewId,
      repos: this.repos,
      stt: this.stt,
      createTts: (events) => new DeepgramTts(apiKey, settings.voice, events),
      createConversation: (events) =>
        new ClaudeConversation(
          {
            systemPrompt: PLACEHOLDER_PROMPT,
            model: settings.interviewerModel,
            effort: settings.interviewerEffort,
            resume: interview.sdkSessionId,
          },
          events,
        ),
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
