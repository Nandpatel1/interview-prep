import { performance } from 'node:perf_hooks';
import {
  encodeAudioFrame,
  type BoardItem,
  type EndReason,
  type EvaluationStatus,
  type InterviewStatus,
  type ServerMessage,
  type TranscriptTurn,
  type TurnMetrics,
} from '@ip/shared';
import type { Repos } from '../db/repos/index.js';
import { toInfo, type InterviewRow } from '../db/repos/interviews.js';
import type { ClaudeConversation } from '../claude/conversation.js';
import { type TurnUsage } from '../claude/conversation.js';
import type { ClaudeFailure } from '../claude/errors.js';
import type { OneShot } from '../claude/oneshot.js';
import { SpeechChunker } from '../voice/chunker.js';
import { buildKeyterms } from '../voice/keyterms.js';
import type { SttProvider, SttSession } from '../voice/stt.js';
import type { DeepgramTts } from '../voice/tts.js';
import { InterviewClock } from './clock.js';
import { COMPACT_AT_TOKENS, compactedPreamble, KEEP_TURNS, writeNotes } from './compactor.js';
import { canTransition, isFinished } from './state.js';
import type { InterviewToolHandlers, ToolPhase } from './tools.js';
import type { InterviewWorkspace } from '../workspace/service.js';
import { WorkspaceError } from '../workspace/store.js';
import { DEBRIEF_OPENING, DEBRIEF_REOPENING, writeTakeaways } from '../evaluation/debrief.js';

export interface SessionClient {
  send(msg: ServerMessage): void;
  sendBinary(data: Uint8Array): void;
}

type Conversation = Pick<ClaudeConversation, 'start' | 'send' | 'interrupt' | 'close'>;
type SendOpts = { system?: boolean; stop?: number | null; final?: number; retry?: boolean };

export interface SessionDeps {
  interviewId: string;
  repos: Repos;
  stt: SttProvider;
  /** Builds the TTS client; injected so tests can fake it. */
  createTts: (
    events: ConstructorParameters<typeof DeepgramTts>[2],
  ) => Pick<DeepgramTts, 'warm' | 'speak' | 'clear' | 'close' | 'hasPending'>;
  /**
   * Builds a Claude conversation with the interview's system prompt and tools. `resume` is the SDK
   * session to continue, or null for a fresh one (first start, or after compaction).
   */
  createConversation: (
    events: ConstructorParameters<typeof ClaudeConversation>[1],
    opts: { resume: string | null; tools: InterviewToolHandlers; phase: ToolPhase },
  ) => Conversation;
  /** Evaluation of the finished interview (Phase 4). Without it, nothing is scored. */
  evaluation?: {
    status(interviewId: string): EvaluationStatus;
    ensure(interviewId: string): EvaluationStatus;
  };
  /** The candidate's files and whiteboard (Phase 3). Without it, workspace tools say so. */
  workspace?: InterviewWorkspace;
  /** Haiku calls (compaction notes). Without it, compaction is off. */
  oneShot?: OneShot;
  /** Memory (Phase 6): recall for the interviewer, and writing the discussion into memory. */
  memory?: {
    recall(interviewId: string, query: string): { text: string; hits: number; tokens: number };
    afterDiscussion(interviewId: string): void;
  };
  /** Extra STT keyterms for this interview (e.g. the chosen technology). */
  keyterms?: string[];
  /** Context size (tokens) that triggers compaction between turns (F2.10). */
  compactAtTokens?: number;
  /** Wall clock for the interview timer; injectable for tests. */
  now?: () => number;
  log?: (msg: string) => void;
}

interface Reply {
  id: number;
  text: string;
  /** Held-back tail that may be the start of a `[hint]` tag. */
  hold: string;
  hint: boolean;
  /** end_interview was called: anything written after it is dropped (it's the last line). */
  closed: boolean;
  chunker: SpeechChunker;
  /** Text actually sent to TTS, in order. */
  spoken: string[];
  startedAt: string;
  textDone: boolean;
  interrupted: boolean;
  speechDone: boolean;
  /** Saved to the transcript (once both text and speech are done). */
  saved: boolean;
  usage: TurnUsage | null;
  failed: boolean;
  ttsChars: number;
  seq: number;
  /** Wall-clock ms when audio started going out, and when the candidate cut in. */
  audioAt?: number;
  cutAt?: number;
  t: {
    stop: number | null;
    final: number | null;
    sent: number;
    firstDelta?: number;
    firstSentence?: number;
    firstAudio?: number;
  };
  done: Promise<void>;
  resolve: () => void;
}

/** How long to wait for Claude to acknowledge an interrupt before moving on. */
const INTERRUPT_TIMEOUT_MS = 5000;
/** How long a candidate turn waits for a running compaction before using the old session. */
const COMPACTION_WAIT_MS = 8000;
/** If the closing line never finishes (Claude down, socket gone), end anyway. */
const CLOSING_TIMEOUT_MS = 30_000;
/** Speaking rate used to estimate how much of an interrupted reply was heard (~165 wpm). */
const SPOKEN_CHARS_PER_S = 15;
/** Pauses longer than this get a note to the interviewer on resume. */
const LONG_PAUSE_MS = 60_000;
const HINT_TAG = '[hint]';
const SHARE_NOTE = '(candidate shared their workspace)';

const OPENING_NOTE = '(the candidate has joined the call — open the interview)';
const BUTTON_END_NOTE =
  '(candidate ended the interview — say a one-sentence goodbye, no new questions, no feedback; the interview is already ended, no tool call needed)';
const HARD_STOP_NOTE =
  '(hard time limit reached — say one short closing sentence now, no questions, no feedback; the interview is already ended, no tool call needed)';

/**
 * One live interview (F1.4, Phase 2): owns the Claude session, STT for each push-to-talk
 * recording, a warm TTS socket, the interview clock and the status machine (architecture §7).
 * Survives browser reconnects; the client is attached/detached.
 */
export class InterviewSession {
  private client: SessionClient | null = null;
  private recording: SttSession | null = null;
  private reply: Reply | null = null;
  private nextReplyId = 1;
  private lastInterviewerText = '';
  private claude: Conversation;
  private readonly tts: ReturnType<SessionDeps['createTts']>;
  private readonly row: InterviewRow;
  private readonly clock: InterviewClock;
  private readonly now: () => number;
  /** Set once the interview is ending; it ends when reply `afterReply` (the closing line) is done. */
  private ending: { reason: EndReason; afterReply: number; timer?: NodeJS.Timeout } | null = null;
  private hardStopTimer: NodeJS.Timeout | undefined;
  private pausedAt: number | null = null;
  /** The last message sent to Claude, so it can be re-sent after a usage-limit pause (F7.4). */
  private lastSent: { text: string; opts: SendOpts; notes: string[]; preamble: string | null } | null = null;
  /** Set when Claude's usage limit paused the interview: re-sent on resume. */
  private retryOnResume: { text: string; opts: SendOpts } | null = null;
  private pendingNotes: string[] = [];
  /** Compaction: running job, and the preamble to put before the next message. */
  private compacting: Promise<void> | null = null;
  private compactionSeq = 0;
  private compactedTurns = 0;
  private preamble: string | null = null;
  /** Debrief compaction notes live only in memory (the debrief SDK session carries the rest). */
  private debriefNotes: string | null = null;
  private disposed = false;
  /** Interview, or the post-interview discussion with the mentor (F4.5). */
  private phase: ToolPhase;

  constructor(private readonly deps: SessionDeps) {
    const row = deps.repos.interviews.get(deps.interviewId);
    if (!row) throw new Error(`interview ${deps.interviewId} not found`);
    this.row = row;
    this.now = deps.now ?? Date.now;
    this.phase = row.status === 'debrief' ? 'debrief' : 'interview';
    this.clock = new InterviewClock(row.elapsedMs, row.config.durationMin * 60_000, this.now);
    this.claude = this.newConversation(this.phase === 'debrief' ? row.debriefSessionId : row.sdkSessionId);
    this.tts = deps.createTts({
      onAudio: (id, pcm) => this.onAudio(id, pcm),
      onDrained: (id) => this.onDrained(id),
      onError: (err) =>
        this.send({ type: 'error', code: 'tts_failed', message: `Voice output failed: ${err.message}` }),
    });
    const transcript = deps.repos.turns.transcript(deps.interviewId, this.phase);
    this.lastInterviewerText = [...transcript].reverse().find((t) => t.role === 'interviewer')?.text ?? '';
    // The server stopped during the closing line: the interview is over.
    if (row.status === 'wrapping') {
      this.ending = { reason: row.endReason ?? 'interviewer', afterReply: 0 };
      this.finishEnding();
    }
  }

  get status(): InterviewStatus {
    return this.row.status;
  }

  private newConversation(resume: string | null): Conversation {
    const phase = this.phase;
    return this.deps.createConversation(
      {
        onSessionId: (id) =>
          phase === 'debrief'
            ? this.deps.repos.interviews.setDebriefSession(this.deps.interviewId, id)
            : this.deps.repos.interviews.setSdkSession(this.deps.interviewId, id),
        onTextDelta: (t) => this.onTextDelta(t),
        onTurnEnd: (r) => this.onTurnEnd(r.usage, r.failure),
      },
      {
        resume,
        tools: {
          endInterview: (reason) => this.onEndTool(reason),
          showOnBoard: (item) => this.showOnBoard(item),
          readWorkspace: (paths) => this.readWorkspace(paths),
          seedWorkspace: (files) => this.seedWorkspace(files),
          endDiscussion: () => this.onEndTool('interviewer'),
          recallMemory: (query) => this.recallMemory(query),
        },
        phase,
      },
    );
  }

  private readyMessage(): ServerMessage {
    const id = this.deps.interviewId;
    return {
      type: 'session.ready',
      interviewId: id,
      interview: toInfo(this.row),
      clock: this.clock.state(),
      transcript: this.deps.repos.turns.transcript(id, this.phase),
      board: this.deps.repos.board.list(id),
      evaluation: this.deps.evaluation?.status(id) ?? { state: 'pending' },
    };
  }

  // ---- client lifecycle -------------------------------------------------------------------

  attach(client: SessionClient): void {
    this.client = client;
    client.send(this.readyMessage());
    // After a server restart nothing is evaluating yet: opening the room starts it again.
    if (this.row.status === 'evaluating') this.deps.evaluation?.ensure(this.deps.interviewId);
    if (isFinished(this.row.status) && this.row.status !== 'debrief') return;
    // Warm both expensive connections while the candidate gets ready.
    this.claude.start();
    this.tts.warm();
    if (this.row.status === 'live') this.startClock();
  }

  detach(client: SessionClient): void {
    if (this.client !== client) return;
    this.client = null;
    this.recording?.cancel();
    this.recording = null;
    this.bargeIn(); // nobody is listening any more
    this.stopClock();
  }

  get attached(): boolean {
    return this.client !== null;
  }

  dispose(): void {
    this.disposed = true;
    this.stopClock();
    clearTimeout(this.ending?.timer);
    this.recording?.cancel();
    this.claude.close();
    this.tts.close();
  }

  // ---- interview lifecycle (F2.7, F2.8) ---------------------------------------------------

  /** The candidate pressed Begin: the interviewer opens. */
  async start(): Promise<void> {
    const s = this.row.status;
    const reopening = s === 'connecting' && !this.reply && !this.lastInterviewerText;
    if (s !== 'setup' && !reopening) return this.badState('The interview has already started.');
    if (s === 'setup') this.transition('connecting');
    await this.sendToInterviewer(OPENING_NOTE, { system: true });
  }

  pause(): void {
    if (this.row.status !== 'live') return this.badState('Only a live interview can be paused.');
    const cutOff = this.reply !== null && !this.reply.speechDone;
    this.bargeIn();
    this.pttCancel();
    this.stopClock();
    this.pausedAt = this.now();
    if (cutOff) this.pendingNotes.push('(the candidate paused the interview while you were speaking)');
    this.transition('paused');
  }

  async resume(): Promise<void> {
    if (this.row.status !== 'paused') return this.badState('The interview is not paused.');
    if (this.pausedAt !== null && this.now() - this.pausedAt >= LONG_PAUSE_MS)
      this.pendingNotes.push('(resumed after a break)');
    this.pausedAt = null;
    this.transition('live');
    this.startClock();
    // F7.4: Claude's usage limit cut the last reply; ask again now that the candidate is back.
    const retry = this.retryOnResume;
    this.retryOnResume = null;
    if (retry) await this.sendToInterviewer(retry.text, { ...retry.opts, retry: true });
  }

  /** Claude's usage limit was hit mid-interview: stop the clock and keep the message to re-send. */
  private pauseForUsageLimit(): void {
    const last = this.lastSent;
    if (!last) return;
    this.retryOnResume = { text: last.text, opts: last.opts };
    // Put back what that message carried, so the re-send says the same thing.
    this.pendingNotes.unshift(...last.notes);
    if (last.preamble && !this.preamble) this.preamble = last.preamble;
    this.pttCancel();
    this.stopClock();
    this.pausedAt = this.now();
    this.transition('paused');
  }

  /** "End interview" button (after the confirm dialog). */
  async endByCandidate(): Promise<void> {
    if (this.row.status === 'debrief') return this.endDebrief();
    if (isFinished(this.row.status)) return;
    if (this.row.status === 'setup') return this.badState('The interview has not started.');
    await this.serverEnd('candidate_button', BUTTON_END_NOTE);
  }

  /** The server closes the interview itself (button or time cap): silence, then a goodbye. */
  private async serverEnd(reason: EndReason, note: string): Promise<void> {
    this.bargeIn();
    this.pttCancel();
    this.requestEnd(reason, false);
    await this.sendToInterviewer(note, { system: true });
  }

  /** The interviewer called end_interview: its closing line is done; stop it writing more. */
  private onEndTool(reason: EndReason): void {
    const r = this.reply;
    if (r && !r.textDone) {
      r.closed = true;
      // Let the tool result reach the CLI first, then stop the turn (no monologue after it). The
      // closing line is complete at this point, so don't wait for the CLI to confirm: an interrupt
      // after a tool result may never produce a turn result (seen in Phase 4 runs).
      setTimeout(() => {
        if (r.textDone) return;
        void this.claude.interrupt();
        this.completeReply(r, null, null);
      }, 100).unref?.();
    }
    this.requestEnd(reason, true);
  }

  /**
   * Moves to `wrapping`. Called by `end_interview` (mid-reply) or by the server. The interview is
   * finished once the current/next reply has been spoken (finishEnding).
   */
  private requestEnd(reason: EndReason, fromTool: boolean): void {
    if (this.ending) return;
    const debrief = this.phase === 'debrief';
    if (debrief ? this.row.status !== 'debrief' : isFinished(this.row.status)) return;
    if (!debrief && !canTransition(this.row.status, 'wrapping')) return;
    // From the end_interview tool: the reply being written is the closing line.
    // From the server: the next reply (the goodbye it is about to ask for) is.
    const afterReply = fromTool && this.reply ? this.reply.id : this.nextReplyId;
    this.ending = { reason, afterReply };
    this.recording?.cancel();
    this.recording = null;
    if (!debrief) this.transition('wrapping');
    this.ending.timer = setTimeout(() => this.finishEnding(), CLOSING_TIMEOUT_MS);
    this.ending.timer.unref?.();
  }

  private finishEnding(): void {
    if (this.phase === 'debrief') return this.finishDebrief();
    if (!this.ending || this.row.status !== 'wrapping') return;
    clearTimeout(this.ending.timer);
    this.stopClock();
    const at = new Date(this.now()).toISOString();
    this.deps.repos.interviews.markEnded(this.deps.interviewId, this.ending.reason, at);
    this.row.endedAt = at;
    this.row.endReason = this.ending.reason;
    this.transition('evaluating');
    this.claude.close();
    this.tts.close();
    this.ending = null;
    this.deps.evaluation?.ensure(this.deps.interviewId); // F4.1: scoring starts by itself
  }

  /**
   * The status changed outside this session (evaluation finished, "Not now" closed it): pick it
   * up and tell the browser.
   */
  refresh(evaluation?: EvaluationStatus): void {
    const status = this.deps.repos.interviews.get(this.deps.interviewId)?.status;
    if (evaluation) this.send({ type: 'evaluation', evaluation });
    if (!status || status === this.row.status) return;
    this.row.status = status;
    this.send({ type: 'state.changed', interview: toInfo(this.row), clock: this.clock.state() });
  }

  // ---- post-interview discussion (F4.5) ---------------------------------------------------

  /** Start the discussion with the mentor, right after the report or any time later. */
  async startDebrief(): Promise<void> {
    const s = this.row.status;
    if (s === 'debrief') return this.badState('The discussion is already running.');
    if (s !== 'report' && s !== 'closed') return this.badState('The report is not ready yet.');
    if (!this.deps.repos.evaluations.get(this.deps.interviewId))
      return this.badState('The report is not ready yet.');
    const id = this.deps.interviewId;
    const fresh = this.deps.repos.interviews.get(id);
    this.claude.close();
    this.phase = 'debrief';
    this.reply = null;
    this.ending = null;
    this.pendingNotes = [];
    this.compacting = null;
    this.compactionSeq++;
    this.compactedTurns = 0;
    this.preamble = null;
    this.debriefNotes = null;
    const earlier = this.deps.repos.turns.transcript(id, 'debrief');
    this.lastInterviewerText = [...earlier].reverse().find((t) => t.role === 'interviewer')?.text ?? '';
    this.claude = this.newConversation(fresh?.debriefSessionId ?? null);
    this.transition('debrief');
    this.send(this.readyMessage()); // the room switches to the discussion's transcript
    this.claude.start();
    this.tts.warm();
    this.log(earlier.length ? 'discussion resumed' : 'discussion started');
    await this.sendToInterviewer(earlier.length ? DEBRIEF_REOPENING : DEBRIEF_OPENING, { system: true });
  }

  /** "End discussion" button: stop right away (no goodbye needed). */
  endDebrief(): void {
    if (this.row.status !== 'debrief') return;
    this.bargeIn();
    this.pttCancel();
    this.ending ??= { reason: 'candidate_button', afterReply: this.nextReplyId };
    this.finishDebrief();
  }

  private finishDebrief(): void {
    if (this.row.status !== 'debrief') return;
    clearTimeout(this.ending?.timer);
    this.ending = null;
    this.transition('closed');
    this.claude.close();
    this.tts.close();
    void this.saveTakeaways();
  }

  /** F4.6: Haiku notes of the whole discussion so far, merged with earlier ones. */
  private async saveTakeaways(): Promise<void> {
    const { repos, interviewId, oneShot } = this.deps;
    const turns = repos.turns.log(interviewId, 'debrief');
    if (!oneShot || !turns.some((t) => t.role === 'candidate')) return;
    try {
      const previous = repos.interviews.get(interviewId)?.debriefMd ?? null;
      const { text, usage } = await writeTakeaways(oneShot, previous, turns);
      repos.usage.record({ interviewId, ...usage, purpose: 'background' });
      if (text.trim()) {
        repos.interviews.setDebriefTakeaways(interviewId, text.trim());
        this.deps.memory?.afterDiscussion(interviewId);
      }
      this.log('takeaways saved');
    } catch (err) {
      this.log(`takeaways failed: ${(err as Error).message}`);
    }
  }

  private transition(to: InterviewStatus): void {
    if (!canTransition(this.row.status, to)) {
      this.deps.log?.(`ignored transition ${this.row.status} → ${to}`);
      return;
    }
    this.row.status = to;
    this.deps.repos.interviews.setStatus(this.deps.interviewId, to);
    this.send({ type: 'state.changed', interview: toInfo(this.row), clock: this.clock.state() });
  }

  private goLive(): void {
    if (this.row.status !== 'connecting') return;
    const at = new Date(this.now()).toISOString();
    this.deps.repos.interviews.markStarted(this.deps.interviewId, at);
    this.row.startedAt ??= at;
    this.transition('live');
    if (this.client) this.startClock();
  }

  private badState(message: string): void {
    this.send({ type: 'error', code: 'bad_state', message });
  }

  // ---- clock (F2.6) -----------------------------------------------------------------------

  private startClock(): void {
    if (this.clock.running || this.row.status !== 'live') return;
    this.clock.start();
    this.scheduleHardStop();
    this.send({ type: 'clock', clock: this.clock.state() });
  }

  private stopClock(): void {
    clearTimeout(this.hardStopTimer);
    if (!this.clock.running) return;
    this.clock.stop();
    this.deps.repos.interviews.setElapsed(this.deps.interviewId, this.clock.elapsed());
    this.send({ type: 'clock', clock: this.clock.state() });
  }

  private scheduleHardStop(delay = this.clock.untilHardStop()): void {
    clearTimeout(this.hardStopTimer);
    this.hardStopTimer = setTimeout(() => this.onHardStop(), Math.max(0, delay));
    this.hardStopTimer.unref?.();
  }

  private onHardStop(): void {
    if (this.row.status !== 'live' || this.ending) return;
    // Don't cut the candidate or the interviewer off mid-sentence; check again shortly.
    const busy = this.recording !== null || (this.reply !== null && !this.reply.speechDone);
    if (busy) return this.scheduleHardStop(3000);
    void this.serverEnd('time_cap', HARD_STOP_NOTE);
  }

  // ---- candidate input --------------------------------------------------------------------

  /** Talking is allowed while live, or over the opening line (which makes it live). */
  private canTalk(): boolean {
    const s = this.row.status;
    if (s === 'live' || s === 'connecting' || s === 'debrief') return true;
    this.badState(s === 'paused' ? 'The interview is paused.' : 'The interview is over.');
    return false;
  }

  pttStart(): void {
    if (!this.canTalk()) return;
    this.bargeIn();
    this.goLive();
    this.tts.warm();
    this.recording?.cancel();
    this.recording = this.deps.stt.start({
      keyterms: buildKeyterms(this.deps.keyterms, this.lastInterviewerText),
      onPartial: (text) => this.send({ type: 'stt.partial', text }),
    });
  }

  pushAudio(pcm: Buffer): void {
    this.recording?.pushAudio(pcm);
  }

  pttCancel(): void {
    this.recording?.cancel();
    this.recording = null;
  }

  async pttStop(): Promise<void> {
    const rec = this.recording;
    this.recording = null;
    if (!rec) return;
    const stop = performance.now();
    let text: string;
    try {
      const r = await rec.finalize();
      text = r.text;
      if (r.audioSeconds > 0) {
        this.deps.repos.usage.record({
          interviewId: this.deps.interviewId,
          model: 'deepgram-nova-3',
          sttSeconds: r.audioSeconds,
          purpose: this.phase,
        });
      }
    } catch (err) {
      this.send({
        type: 'error',
        code: 'stt_failed',
        message: `Couldn't transcribe that: ${(err as Error).message}. Try again or type your answer.`,
      });
      return;
    }
    if (!text.trim()) {
      this.send({ type: 'stt.empty' });
      return;
    }
    if (!this.canTalkQuietly()) return;
    await this.candidateTurn(text, stop, performance.now());
  }

  private canTalkQuietly(): boolean {
    const s = this.row.status;
    return s === 'live' || s === 'connecting' || s === 'debrief';
  }

  async textAnswer(text: string): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed || !this.canTalk()) return;
    this.bargeIn();
    this.goLive();
    await this.candidateTurn(trimmed, null, performance.now());
  }

  /** "Stop speaking": silence the interviewer (and stop generating if it still is). */
  stopSpeaking(): void {
    this.bargeIn();
  }

  // ---- board & workspace (Phase 3) -------------------------------------------------------

  /** Share button / ⌘↵: the interviewer reads the workspace now, or with the next answer. */
  share(): void {
    if (!this.canTalk()) return;
    const busy = this.recording !== null || (this.reply !== null && !this.reply.speechDone);
    if (busy) {
      if (!this.pendingNotes.includes(SHARE_NOTE)) this.pendingNotes.push(SHARE_NOTE);
      this.send({ type: 'workspace.shared', when: 'next_turn' });
      return;
    }
    this.send({ type: 'workspace.shared', when: 'now' });
    void this.sendToInterviewer(SHARE_NOTE, { system: true });
  }

  private showOnBoard(input: Omit<BoardItem, 'id' | 'createdAt'>): string {
    if (isFinished(this.row.status) && this.row.status !== 'debrief') return 'The interview is over.';
    const item = this.deps.repos.board.add(this.deps.interviewId, input, new Date(this.now()), this.phase);
    this.send({ type: 'board.item', item });
    this.log(`board: ${item.kind} "${item.title}" (${item.content.length} chars)`);
    return 'Shown on the board.';
  }

  private readWorkspace(paths?: string[]): string {
    const ws = this.deps.workspace;
    if (!ws) return 'There is no workspace in this interview.';
    const r = ws.read(paths);
    const { full, diffs, unchanged, omitted } = r.stats;
    // Token log (F3.5): shows the diff approach working across reads.
    const note = `(read_workspace: ${full} full, ${diffs} diffs, ${unchanged} unchanged${omitted ? `, ${omitted} omitted` : ''} · ~${r.tokens} tokens)`;
    this.deps.repos.turns.add({
      interviewId: this.deps.interviewId,
      role: 'system',
      text: note,
      phase: this.phase,
      startedAt: new Date(this.now()).toISOString(),
    });
    this.log(note);
    return r.text;
  }

  /** F6.5: past-interview snippets; each call is logged with its size (token audit). */
  private recallMemory(query: string): string {
    const memory = this.deps.memory;
    if (!memory) return 'Nothing relevant from past interviews.';
    const r = memory.recall(this.deps.interviewId, query);
    const note = `(recall_memory "${query.replace(/\s+/g, ' ').slice(0, 80)}": ${r.hits} results · ~${r.tokens} tokens)`;
    this.deps.repos.turns.add({
      interviewId: this.deps.interviewId,
      role: 'system',
      text: note,
      phase: this.phase,
      startedAt: new Date(this.now()).toISOString(),
    });
    this.log(note);
    return r.text;
  }

  private seedWorkspace(files: { path: string; content: string }[]): string {
    const ws = this.deps.workspace;
    if (!ws) return 'There is no workspace in this interview.';
    if (isFinished(this.row.status)) return 'The interview is over.';
    try {
      const { created, skipped } = ws.seed(files);
      if (created.length) this.send({ type: 'workspace.seeded', paths: created });
      this.log(`seeded ${created.join(', ') || 'nothing'}`);
      return [
        created.length ? `Created: ${created.join(', ')}.` : 'No files created.',
        skipped.length ? `Skipped (already exist): ${skipped.join(', ')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    } catch (err) {
      if (err instanceof WorkspaceError) return `Not seeded: ${err.message}`;
      throw err;
    }
  }

  private log(msg: string): void {
    this.deps.log?.(msg);
  }

  // ---- turn flow --------------------------------------------------------------------------

  /** Cuts the interviewer off: stops generation and drops queued audio. */
  private bargeIn(): void {
    const r = this.reply;
    if (!r) return;
    if (!r.speechDone) {
      r.cutAt ??= this.now();
      // Stop generating if it still is; either way the candidate didn't hear all of it.
      if (!r.textDone && !r.interrupted) void this.claude.interrupt();
      r.interrupted = true;
    }
    this.tts.clear();
    if (!r.speechDone) this.finishSpeech(r);
  }

  private async candidateTurn(text: string, stop: number | null, final: number): Promise<void> {
    const startedAt = new Date(this.now()).toISOString();
    const turn = this.deps.repos.turns.add({
      interviewId: this.deps.interviewId,
      role: 'candidate',
      text,
      phase: this.phase,
      startedAt,
      endedAt: startedAt,
    });
    this.send({ type: 'stt.final', turn });
    await this.sendToInterviewer(text, { stop, final });
  }

  /**
   * Everything the interviewer receives goes through here: clock tag, pacing notes, the
   * compaction preamble, and the one-reply-at-a-time rule.
   */
  private async sendToInterviewer(text: string, opts: SendOpts = {}): Promise<void> {
    // Only one reply in flight: wait for an interrupted one to wind down first.
    const prev = this.reply;
    if (prev && !prev.textDone) {
      await Promise.race([prev.done, new Promise((r) => setTimeout(r, INTERRUPT_TIMEOUT_MS))]);
    }
    const compacting = this.compacting;
    if (compacting) {
      const finished = await Promise.race([
        compacting.then(() => true),
        new Promise<boolean>((r) => setTimeout(() => r(false), COMPACTION_WAIT_MS)),
      ]);
      if (!finished) this.compactionSeq++; // too slow: abandon it and keep the current session
    }
    if (this.disposed) return;

    const debrief = this.phase === 'debrief';
    const notes = [...this.pendingNotes.splice(0)];
    if (!opts.system && !this.ending && !debrief) {
      const nudge = this.clock.nudge();
      if (nudge) notes.push(nudge);
    }
    const now = new Date(this.now()).toISOString();
    // A re-send (after a usage-limit pause) already logged its system text the first time.
    for (const n of opts.system && !opts.retry ? [text, ...notes] : notes) {
      this.deps.repos.turns.add({
        interviewId: this.deps.interviewId,
        role: 'system',
        text: n,
        phase: this.phase,
        startedAt: now,
      });
    }
    if (this.clock.running)
      this.deps.repos.interviews.setElapsed(this.deps.interviewId, this.clock.elapsed());

    // No clock in the discussion (F4.5).
    let message = `${debrief ? '' : `${this.clock.tag()} `}${text}${notes.length ? `\n${notes.join('\n')}` : ''}`;
    const preamble = this.preamble;
    if (preamble) {
      message = `${preamble}\n\n${message}`;
      this.preamble = null;
    }
    const { retry: _r, ...plain } = opts;
    this.lastSent = { text, opts: plain, notes, preamble };

    let resolve!: () => void;
    const done = new Promise<void>((r) => (resolve = r));
    const reply: Reply = {
      id: this.nextReplyId++,
      text: '',
      hold: '',
      hint: false,
      closed: false,
      chunker: new SpeechChunker(),
      spoken: [],
      startedAt: new Date(this.now()).toISOString(),
      textDone: false,
      interrupted: false,
      speechDone: false,
      saved: false,
      usage: null,
      failed: false,
      ttsChars: 0,
      seq: 0,
      t: { stop: opts.stop ?? null, final: opts.final ?? null, sent: performance.now() },
      done,
      resolve,
    };
    this.reply = reply;
    this.send({ type: 'interviewer.state', state: 'thinking', replyId: reply.id });
    this.claude.send(message);
  }

  /** Removes `[hint]` tags (logged, never spoken), holding back a tail that may be one. */
  private filterHint(r: Reply, delta: string): string {
    let s = r.hold + delta;
    r.hold = '';
    s = s.replace(/\[hint\]\s*/gi, () => {
      r.hint = true;
      return '';
    });
    const open = s.lastIndexOf('[');
    if (open !== -1) {
      const tail = s.slice(open).toLowerCase();
      if (tail.length < HINT_TAG.length && HINT_TAG.startsWith(tail)) {
        r.hold = s.slice(open);
        s = s.slice(0, open);
      }
    }
    return s;
  }

  private onTextDelta(delta: string): void {
    const r = this.reply;
    if (!r || r.textDone || r.closed) return;
    r.t.firstDelta ??= performance.now();
    const text = this.filterHint(r, delta);
    if (!text) return;
    r.text += text;
    if (r.interrupted) return;
    this.send({ type: 'interviewer.delta', replyId: r.id, text });
    for (const chunk of r.chunker.push(text)) this.speak(r, chunk);
  }

  private speak(r: Reply, chunk: string): void {
    r.t.firstSentence ??= performance.now();
    r.ttsChars += chunk.length;
    r.spoken.push(chunk);
    this.tts.speak(r.id, chunk);
  }

  private onTurnEnd(usage: TurnUsage | null, failure: ClaudeFailure | null): void {
    const r = this.reply;
    if (!r) return;
    if (r.textDone) {
      // A closing reply was completed locally; its usage can still arrive afterwards.
      if (r.closed && usage && !r.usage) {
        r.usage = usage;
        this.deps.repos.usage.record({ interviewId: this.deps.interviewId, ...usage, purpose: this.phase });
      }
      return;
    }
    this.completeReply(r, usage, failure);
  }

  /** The reply's text is final: flush speech, record usage, save once spoken. */
  private completeReply(r: Reply, usage: TurnUsage | null, failure: ClaudeFailure | null): void {
    if (r.textDone) return;
    if (r.hold) {
      r.text += r.hold;
      if (!r.interrupted) {
        this.send({ type: 'interviewer.delta', replyId: r.id, text: r.hold });
        r.chunker.push(r.hold).forEach((c) => this.speak(r, c));
      }
      r.hold = '';
    }
    if (!r.interrupted) for (const chunk of r.chunker.end()) this.speak(r, chunk);
    r.textDone = true;
    r.usage = usage;
    r.failed = failure !== null && !r.closed;

    const { repos, interviewId } = this.deps;
    if (usage) repos.usage.record({ interviewId, ...usage, purpose: this.phase });
    if (failure && !r.interrupted && !r.closed) {
      const pause = failure.code === 'claude_usage_limit' && this.row.status === 'live' && !this.ending;
      this.send({
        type: 'error',
        code: failure.code,
        message: pause
          ? "You've hit your Claude usage limit, so the interview is paused and the clock stopped. Resume when your limit resets; your last answer will be sent again."
          : failure.message,
      });
      if (pause) this.pauseForUsageLimit();
    }
    if (!r.speechDone && !this.tts.hasPending(r.id)) this.finishSpeech(r);
    else this.saveReply(r); // already cut off; otherwise saved once the audio drains
    r.resolve();
  }

  /**
   * Saves the interviewer's turn once its text is complete AND it has been spoken (or cut off),
   * so the transcript holds what the candidate actually heard (F2.9).
   */
  private saveReply(r: Reply): void {
    if (r.saved || !r.textDone || !r.speechDone) return;
    r.saved = true;
    const { repos, interviewId } = this.deps;
    if (r.ttsChars)
      repos.usage.record({
        interviewId,
        model: 'deepgram-aura-2',
        ttsChars: r.ttsChars,
        purpose: this.phase,
      });
    const text = this.heardText(r);
    if (text) {
      const turn: TranscriptTurn = repos.turns.add({
        interviewId,
        role: 'interviewer',
        phase: this.phase,
        text,
        startedAt: r.startedAt,
        endedAt: new Date(this.now()).toISOString(),
        usage: r.usage,
        interrupted: r.interrupted,
      });
      this.lastInterviewerText = turn.text;
      if (r.hint)
        repos.turns.add({
          interviewId,
          role: 'system',
          text: '(hint given)',
          phase: this.phase,
          startedAt: r.startedAt,
        });
      this.send({ type: 'interviewer.done', replyId: r.id, turn });
    }
    if (this.ending && r.id >= this.ending.afterReply) return this.finishEnding(); // closing line done
    if (r.usage && !r.failed) this.maybeCompact(r.usage);
  }

  /**
   * What the candidate actually heard (F2.9). A reply cut off by barge-in is trimmed to roughly
   * the words spoken before the cut, estimated from how long its audio had been playing.
   */
  private heardText(r: Reply): string {
    if (!r.interrupted) return r.text.trim();
    if (r.audioAt === undefined) return '';
    const said = r.spoken.join(' ');
    const n = Math.round((((r.cutAt ?? this.now()) - r.audioAt) / 1000) * SPOKEN_CHARS_PER_S);
    if (n >= said.length) return said;
    const cut = said.lastIndexOf(' ', n);
    return `${said.slice(0, cut > 0 ? cut : n)} …`;
  }

  // ---- compaction (F2.10) -----------------------------------------------------------------

  private maybeCompact(usage: TurnUsage): void {
    const { oneShot } = this.deps;
    const limit = this.deps.compactAtTokens ?? COMPACT_AT_TOKENS;
    const context = usage.input + usage.cacheRead + usage.cacheWrite + usage.output;
    if (!oneShot || this.compacting || this.ending || context < limit) return;
    this.compact(oneShot);
  }

  /** Forces a compaction now (tests and the compaction check script). */
  compactNow(): Promise<void> {
    if (!this.deps.oneShot) return Promise.resolve();
    return this.compacting ?? this.compact(this.deps.oneShot);
  }

  private compact(oneShot: OneShot): Promise<void> {
    const { repos, interviewId } = this.deps;
    const phase = this.phase;
    const seq = ++this.compactionSeq;
    const log = repos.turns.log(interviewId, phase);
    const since = log.slice(this.compactedTurns);
    const recent = log.filter((t) => t.role !== 'system').slice(-KEEP_TURNS);
    const previous =
      phase === 'debrief' ? this.debriefNotes : (repos.interviews.get(interviewId)?.compactionMd ?? null);
    this.deps.log?.(`compacting ${since.length} turns`);
    const job = writeNotes(oneShot, previous, since, phase)
      .then(({ notes, usage }) => {
        repos.usage.record({ interviewId, ...usage, purpose: 'background' });
        if (seq !== this.compactionSeq || this.disposed || this.ending || phase !== this.phase) return;
        if (phase === 'debrief') this.debriefNotes = notes;
        else repos.interviews.setCompaction(interviewId, notes);
        this.compactedTurns = log.length;
        const old = this.claude;
        this.claude = this.newConversation(null);
        this.claude.start();
        old.close();
        this.preamble = compactedPreamble(notes, recent, phase);
      })
      .catch((err: Error) => this.deps.log?.(`compaction failed: ${err.message}`))
      .finally(() => {
        if (this.compacting === job) this.compacting = null;
      });
    this.compacting = job;
    return job;
  }

  // ---- audio out --------------------------------------------------------------------------

  private onAudio(replyId: number, pcm: Buffer): void {
    const r = this.reply;
    if (!r || r.id !== replyId || r.speechDone) return;
    if (r.t.firstAudio === undefined) {
      r.t.firstAudio = performance.now();
      r.audioAt = this.now();
      this.goLive(); // F2.6: the clock starts with the interviewer's first words
      this.send({ type: 'interviewer.state', state: 'speaking', replyId });
      this.send({ type: 'turn.metrics', metrics: this.metrics(r) });
    }
    this.client?.sendBinary(encodeAudioFrame(replyId, r.seq++, pcm));
  }

  private onDrained(replyId: number): void {
    const r = this.reply;
    if (r && r.id === replyId && r.textDone) this.finishSpeech(r);
  }

  private finishSpeech(r: Reply): void {
    if (r.speechDone) return;
    r.speechDone = true;
    this.send({ type: 'tts.done', replyId: r.id });
    this.send({ type: 'interviewer.state', state: 'idle', replyId: r.id });
    // No audio at all (voice failed): don't leave the interview stuck before it starts.
    if (r.textDone && !r.interrupted && r.text.trim()) this.goLive();
    this.saveReply(r);
  }

  private metrics(r: Reply): TurnMetrics {
    const d = (a: number | null | undefined, b: number | null | undefined) =>
      a == null || b == null ? null : Math.round(b - a);
    return {
      replyId: r.id,
      stopToFinal: d(r.t.stop, r.t.final),
      finalToFirstDelta: d(r.t.final ?? r.t.sent, r.t.firstDelta),
      firstDeltaToSentence: d(r.t.firstDelta, r.t.firstSentence),
      sentenceToFirstAudio: d(r.t.firstSentence, r.t.firstAudio),
      // Filled in by the browser, which knows when playback really starts.
      firstAudioToPlayback: null,
      total: null,
    };
  }

  private send(msg: ServerMessage): void {
    this.client?.send(msg);
  }
}
