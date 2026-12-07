import { performance } from 'node:perf_hooks';
import { encodeAudioFrame, type ServerMessage, type TranscriptTurn, type TurnMetrics } from '@ip/shared';
import type { Repos } from '../db/repos/index.js';
import type { ClaudeConversation } from '../claude/conversation.js';
import { type TurnUsage } from '../claude/conversation.js';
import type { ClaudeFailure } from '../claude/errors.js';
import { SpeechChunker } from '../voice/chunker.js';
import { buildKeyterms } from '../voice/keyterms.js';
import type { SttProvider, SttSession } from '../voice/stt.js';
import type { DeepgramTts } from '../voice/tts.js';

export interface SessionClient {
  send(msg: ServerMessage): void;
  sendBinary(data: Uint8Array): void;
}

export interface SessionDeps {
  interviewId: string;
  repos: Repos;
  stt: SttProvider;
  /** Builds the TTS client; injected so tests can fake it. */
  createTts: (
    events: ConstructorParameters<typeof DeepgramTts>[2],
  ) => Pick<DeepgramTts, 'warm' | 'speak' | 'clear' | 'close' | 'hasPending'>;
  /** Builds the Claude conversation; injected so tests can fake it. */
  createConversation: (
    events: ConstructorParameters<typeof ClaudeConversation>[1],
  ) => Pick<ClaudeConversation, 'start' | 'send' | 'interrupt' | 'close'>;
  /** Extra STT keyterms for this interview (e.g. the chosen technology). */
  keyterms?: string[];
  log?: (msg: string) => void;
}

interface Reply {
  id: number;
  text: string;
  chunker: SpeechChunker;
  startedAt: string;
  textDone: boolean;
  interrupted: boolean;
  speechDone: boolean;
  ttsChars: number;
  seq: number;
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

/**
 * One live interview (F1.4): owns the Claude session, STT for each push-to-talk recording,
 * and a warm TTS socket. Survives browser reconnects; the client is attached/detached.
 */
export class InterviewSession {
  private client: SessionClient | null = null;
  private recording: SttSession | null = null;
  private reply: Reply | null = null;
  private nextReplyId = 1;
  private lastInterviewerText = '';
  private readonly claude: ReturnType<SessionDeps['createConversation']>;
  private readonly tts: ReturnType<SessionDeps['createTts']>;

  constructor(private readonly deps: SessionDeps) {
    this.claude = deps.createConversation({
      onSessionId: (id) => deps.repos.interviews.setSdkSession(deps.interviewId, id),
      onTextDelta: (t) => this.onTextDelta(t),
      onTurnEnd: (r) => this.onTurnEnd(r.usage, r.failure),
    });
    this.tts = deps.createTts({
      onAudio: (id, pcm) => this.onAudio(id, pcm),
      onDrained: (id) => this.onDrained(id),
      onError: (err) =>
        this.send({ type: 'error', code: 'tts_failed', message: `Voice output failed: ${err.message}` }),
    });
    const transcript = deps.repos.turns.transcript(deps.interviewId);
    this.lastInterviewerText = [...transcript].reverse().find((t) => t.role === 'interviewer')?.text ?? '';
  }

  // ---- client lifecycle -------------------------------------------------------------------

  attach(client: SessionClient): void {
    this.client = client;
    client.send({
      type: 'session.ready',
      interviewId: this.deps.interviewId,
      transcript: this.deps.repos.turns.transcript(this.deps.interviewId),
    });
    // Warm both expensive connections while the candidate gets ready.
    this.claude.start();
    this.tts.warm();
  }

  detach(client: SessionClient): void {
    if (this.client !== client) return;
    this.client = null;
    this.recording?.cancel();
    this.recording = null;
    this.tts.clear();
  }

  get attached(): boolean {
    return this.client !== null;
  }

  dispose(): void {
    this.recording?.cancel();
    this.claude.close();
    this.tts.close();
  }

  // ---- candidate input --------------------------------------------------------------------

  pttStart(): void {
    this.bargeIn();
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
    await this.candidateTurn(text, stop, performance.now());
  }

  async textAnswer(text: string): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.bargeIn();
    const now = performance.now();
    await this.candidateTurn(trimmed, null, now);
  }

  /** "Stop speaking": silence the interviewer (and stop generating if it still is). */
  stopSpeaking(): void {
    this.bargeIn();
  }

  // ---- turn flow --------------------------------------------------------------------------

  /** Cuts the interviewer off: stops generation and drops queued audio. */
  private bargeIn(): void {
    const r = this.reply;
    if (!r) return;
    if (!r.textDone && !r.interrupted) {
      r.interrupted = true;
      void this.claude.interrupt();
    }
    this.tts.clear();
    if (!r.speechDone) this.finishSpeech(r);
  }

  private async candidateTurn(text: string, stop: number | null, final: number): Promise<void> {
    const startedAt = new Date().toISOString();
    const turn = this.deps.repos.turns.add({
      interviewId: this.deps.interviewId,
      role: 'candidate',
      text,
      startedAt,
      endedAt: startedAt,
    });
    this.send({ type: 'stt.final', turn });

    // Only one reply in flight: wait for an interrupted one to wind down first.
    const prev = this.reply;
    if (prev && !prev.textDone) {
      await Promise.race([prev.done, new Promise((r) => setTimeout(r, INTERRUPT_TIMEOUT_MS))]);
    }

    let resolve!: () => void;
    const done = new Promise<void>((r) => (resolve = r));
    const reply: Reply = {
      id: this.nextReplyId++,
      text: '',
      chunker: new SpeechChunker(),
      startedAt: new Date().toISOString(),
      textDone: false,
      interrupted: false,
      speechDone: false,
      ttsChars: 0,
      seq: 0,
      t: { stop, final, sent: performance.now() },
      done,
      resolve,
    };
    this.reply = reply;
    this.send({ type: 'interviewer.state', state: 'thinking', replyId: reply.id });
    this.claude.send(text);
  }

  private onTextDelta(delta: string): void {
    const r = this.reply;
    if (!r || r.textDone) return;
    r.text += delta;
    r.t.firstDelta ??= performance.now();
    if (r.interrupted) return;
    this.send({ type: 'interviewer.delta', replyId: r.id, text: delta });
    for (const chunk of r.chunker.push(delta)) this.speak(r, chunk);
  }

  private speak(r: Reply, chunk: string): void {
    r.t.firstSentence ??= performance.now();
    r.ttsChars += chunk.length;
    this.tts.speak(r.id, chunk);
  }

  private onTurnEnd(usage: TurnUsage | null, failure: ClaudeFailure | null): void {
    const r = this.reply;
    if (!r || r.textDone) return;
    if (!r.interrupted) for (const chunk of r.chunker.end()) this.speak(r, chunk);
    r.textDone = true;

    const { repos, interviewId } = this.deps;
    if (usage) repos.usage.record({ interviewId, ...usage });
    if (r.ttsChars) repos.usage.record({ interviewId, model: 'deepgram-aura-2', ttsChars: r.ttsChars });

    if (r.text.trim()) {
      const turn: TranscriptTurn = repos.turns.add({
        interviewId,
        role: 'interviewer',
        text: r.text.trim(),
        startedAt: r.startedAt,
        endedAt: new Date().toISOString(),
        usage,
        interrupted: r.interrupted,
      });
      this.lastInterviewerText = turn.text;
      this.send({ type: 'interviewer.done', replyId: r.id, turn });
    }
    if (failure && !r.interrupted) {
      this.send({ type: 'error', code: failure.code, message: failure.message });
    }
    if (r.interrupted || !this.tts.hasPending(r.id)) this.finishSpeech(r);
    r.resolve();
  }

  // ---- audio out --------------------------------------------------------------------------

  private onAudio(replyId: number, pcm: Buffer): void {
    const r = this.reply;
    if (!r || r.id !== replyId || r.interrupted || r.speechDone) return;
    if (r.t.firstAudio === undefined) {
      r.t.firstAudio = performance.now();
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
