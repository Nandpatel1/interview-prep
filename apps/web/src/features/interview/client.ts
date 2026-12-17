import {
  AUDIO_KIND_TTS,
  decodeAudioFrame,
  type ClockState,
  type EvaluationStatus,
  type InterviewInfo,
  type BoardItem,
  type ClientMessage,
  type ErrorCode,
  type LessonPlan,
  type LessonReaction,
  type PendingBoardItem,
  type ServerMessage,
  type TranscriptTurn,
  type TurnMetrics,
} from '@ip/shared';
import { unlockAudio } from '@/audio/context';
import { MicCapture, type MicError } from '@/audio/mic';
import { PcmPlayer } from '@/audio/player';

export type Phase = 'idle' | 'recording' | 'transcribing' | 'thinking' | 'speaking';
export type Connection = 'connecting' | 'open' | 'reconnecting' | 'missing';
export type MicState = 'unknown' | 'ready' | MicError;

export interface StreamingReply {
  replyId: number;
  text: string;
  /** Characters of `text` to show (paced roughly with the voice). */
  shown: number;
  done: boolean;
}

export interface InterviewSnapshot {
  connection: Connection;
  phase: Phase;
  mic: MicState;
  transcript: TranscriptTurn[];
  partial: string;
  streaming: StreamingReply | null;
  recordingSince: number | null;
  metrics: TurnMetrics[];
  /** Null until the server has sent `session.ready`. */
  interview: InterviewInfo | null;
  /** Server clock, plus when we received it (performance.now) so the UI can interpolate. */
  clock: (ClockState & { at: number }) | null;
  /** The interviewer's board, oldest first. */
  board: BoardItem[];
  /** Last batch of starter files from the interviewer (`seq` changes with every batch). */
  seeded: { paths: string[]; seq: number } | null;
  /** Scoring of the finished interview (Phase 4). */
  evaluation: EvaluationStatus;
  /** Deepgram failed (F7.4): voice output and/or input is down; cleared when it works again. */
  voiceDown: { tts: boolean; stt: boolean };
  /** Lessons (Phase 8): the roadmap, demos being built, and the notes written at the end. */
  plan: LessonPlan | null;
  pending: PendingBoardItem[];
  lessonNotes: 'writing' | 'done' | 'failed' | null;
  /**
   * The walkthrough frame the teacher is talking about right now (`[step N]` cues, applied in time
   * with the voice). `seq` changes with every cue, so the board can react to repeats.
   */
  focus: { itemId: string; step: number; seq: number } | null;
}

export interface Notice {
  tone: 'info' | 'warning' | 'danger';
  title: string;
  description?: string;
  code?: ErrorCode | 'stt_empty' | 'reconnecting';
}

/** Speaking rate used to reveal interviewer text in step with the voice (~165 wpm). */
const REVEAL_CHARS_PER_S = 15;
const MAX_METRICS = 30;

/**
 * Everything the interview room needs, outside React: socket (with reconnect), mic, player
 * and turn state. React subscribes via `useSyncExternalStore`.
 */
export class InterviewClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<() => void>();
  private noticeListeners = new Set<(n: Notice) => void>();
  private retry = 0;
  private retryTimer: number | undefined;
  private disposed = false;
  private revealTimer: number | undefined;
  private stopPressedAt: number | null = null;
  private pendingMetrics = new Map<number, TurnMetrics>();
  private firstFrameAt = new Map<number, number>();
  private ttsDone = new Set<number>();
  readonly mic: MicCapture;
  readonly player: PcmPlayer;

  snap: InterviewSnapshot = {
    connection: 'connecting',
    phase: 'idle',
    mic: 'unknown',
    transcript: [],
    partial: '',
    streaming: null,
    recordingSince: null,
    metrics: [],
    interview: null,
    clock: null,
    board: [],
    seeded: null,
    evaluation: { state: 'pending' },
    voiceDown: { tts: false, stt: false },
    plan: null,
    pending: [],
    lessonNotes: null,
    focus: null,
  };
  /** Cues waiting for the voice to reach them. */
  private cues: { replyId: number; at: number; itemId: string; step: number }[] = [];

  constructor(
    readonly interviewId: string,
    private micDeviceId: string | null,
  ) {
    this.mic = new MicCapture((pcm) => this.sendBinary(pcm));
    this.player = new PcmPlayer({
      onStart: (replyId, atMs) => this.onPlaybackStart(replyId, atMs),
      onIdle: (replyId) => {
        if (this.ttsDone.has(replyId) && this.snap.phase === 'speaking') this.set({ phase: 'idle' });
      },
    });
    this.connect();
    this.revealTimer = window.setInterval(() => this.tickReveal(), 80);
  }

  // ---- store plumbing ---------------------------------------------------------------------

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getSnapshot = () => this.snap;

  onNotice(fn: (n: Notice) => void): () => void {
    this.noticeListeners.add(fn);
    return () => void this.noticeListeners.delete(fn);
  }

  private set(patch: Partial<InterviewSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }

  private notify(n: Notice) {
    for (const l of this.noticeListeners) l(n);
  }

  // ---- socket -----------------------------------------------------------------------------

  private connect() {
    if (this.disposed) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(
      `${proto}://${location.host}/ws?interviewId=${encodeURIComponent(this.interviewId)}`,
    );
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.set({ connection: 'open' });
    };
    ws.onmessage = (e) => {
      if (e.data instanceof ArrayBuffer) this.onAudio(e.data);
      else this.onMessage(JSON.parse(e.data as string) as ServerMessage);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws || this.disposed) return;
      this.ws = null;
      if (e.code === 4404) {
        this.set({ connection: 'missing' });
        return;
      }
      // Interrupted mid-recording: nothing was sent, so just reset.
      if (this.snap.phase === 'recording' || this.snap.phase === 'transcribing') {
        this.mic.stopRecording();
        this.set({ phase: 'idle', recordingSince: null, partial: '' });
      }
      this.set({ connection: 'reconnecting' });
      if (this.retry === 1)
        this.notify({
          tone: 'warning',
          title: 'Connection lost',
          description: 'Reconnecting…',
          code: 'reconnecting',
        });
      const delay = Math.min(8000, 400 * 2 ** this.retry++);
      this.retryTimer = window.setTimeout(() => this.connect(), delay);
    };
  }

  private send(msg: ClientMessage) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private sendBinary(data: ArrayBuffer) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(data);
  }

  private onMessage(msg: ServerMessage) {
    switch (msg.type) {
      case 'session.ready':
        this.set({
          transcript: msg.transcript,
          streaming: null,
          interview: msg.interview,
          clock: { ...msg.clock, at: performance.now() },
          board: msg.board,
          evaluation: msg.evaluation,
          ...(msg.lesson ? { plan: msg.lesson.plan, pending: msg.lesson.pending } : {}),
        });
        break;
      case 'board.updated':
        this.set({ board: this.snap.board.map((b) => (b.id === msg.item.id ? msg.item : b)) });
        break;
      case 'board.cue':
        this.cues.push(msg);
        this.tickReveal();
        break;
      case 'board.pending':
        this.set({ pending: msg.pending });
        break;
      case 'lesson.plan':
        this.set({ plan: msg.plan });
        break;
      case 'lesson.notes':
        this.set({ lessonNotes: msg.state });
        break;
      case 'evaluation':
        this.set({ evaluation: msg.evaluation });
        break;
      case 'board.item':
        this.set({ board: [...this.snap.board, msg.item] });
        break;
      case 'workspace.seeded': {
        const n = msg.paths.length;
        this.set({ seeded: { paths: msg.paths, seq: (this.snap.seeded?.seq ?? 0) + 1 } });
        this.notify({
          tone: 'info',
          title: `The interviewer added ${n} file${n === 1 ? '' : 's'}`,
          description: msg.paths.slice(0, 4).join(', ') + (n > 4 ? ` and ${n - 4} more` : ''),
        });
        break;
      }
      case 'workspace.shared':
        this.notify(
          msg.when === 'now'
            ? { tone: 'info', title: 'Shared with the interviewer' }
            : {
                tone: 'info',
                title: 'Shared',
                description: 'The interviewer will look with your next answer.',
              },
        );
        break;
      case 'state.changed':
        this.set({ interview: msg.interview, clock: { ...msg.clock, at: performance.now() } });
        if (msg.interview.status === 'paused' || msg.interview.status === 'wrapping') {
          if (this.snap.phase === 'recording') {
            this.mic.stopRecording();
            this.set({ phase: 'idle', recordingSince: null, partial: '' });
          }
        }
        if (msg.interview.status === 'paused') this.player.stop();
        break;
      case 'clock':
        this.set({ clock: { ...msg.clock, at: performance.now() } });
        break;
      case 'stt.partial':
        if (this.snap.voiceDown.stt) this.set({ voiceDown: { ...this.snap.voiceDown, stt: false } });
        if (this.snap.phase === 'recording' || this.snap.phase === 'transcribing')
          this.set({ partial: msg.text });
        break;
      case 'stt.final':
        this.set({ transcript: [...this.snap.transcript, msg.turn], partial: '', phase: 'thinking' });
        break;
      case 'stt.empty':
        this.set({ partial: '', phase: 'idle' });
        this.notify({
          tone: 'info',
          title: "Didn't catch that",
          description: 'Try again a little closer to the mic.',
          code: 'stt_empty',
        });
        break;
      case 'interviewer.state':
        if (msg.state === 'thinking' && this.snap.phase !== 'recording') {
          this.set({
            phase: 'thinking',
            streaming: { replyId: msg.replyId ?? 0, text: '', shown: 0, done: false },
          });
        }
        break;
      case 'interviewer.delta': {
        const s = this.snap.streaming;
        if (s && s.replyId === msg.replyId) this.set({ streaming: { ...s, text: s.text + msg.text } });
        break;
      }
      case 'interviewer.done': {
        const s = this.snap.streaming;
        const transcript = [...this.snap.transcript, msg.turn];
        if (s && s.replyId === msg.replyId) {
          // Keep revealing in step with the voice; moved into the transcript once fully shown.
          this.set({ transcript, streaming: { ...s, text: msg.turn.text, done: true } });
        } else this.set({ transcript });
        break;
      }
      case 'tts.done':
        this.ttsDone.add(msg.replyId);
        if (!this.player.playing && this.snap.phase !== 'recording' && this.snap.phase !== 'transcribing') {
          this.set({ phase: 'idle' });
        }
        break;
      case 'turn.metrics':
        this.pendingMetrics.set(msg.metrics.replyId, msg.metrics);
        break;
      case 'error':
        if (msg.code === 'tts_failed' || msg.code === 'stt_failed') {
          const key = msg.code === 'tts_failed' ? 'tts' : 'stt';
          const already = this.snap.voiceDown[key];
          this.set({ voiceDown: { ...this.snap.voiceDown, [key]: true } });
          if (key === 'stt' && this.snap.phase === 'transcribing') this.set({ phase: 'idle' });
          if (already) break; // the banner already says so; don't toast every reply
        }
        this.notify({
          tone: msg.code === 'bad_state' ? 'warning' : 'danger',
          title: msg.message,
          code: msg.code,
        });
        if (msg.code.startsWith('claude') && this.snap.phase === 'thinking') this.set({ phase: 'idle' });
        break;
    }
  }

  private onAudio(buf: ArrayBuffer) {
    const f = decodeAudioFrame(buf);
    if (f.kind !== AUDIO_KIND_TTS) return;
    if (this.snap.phase === 'recording') return; // barge-in already happened
    if (this.snap.voiceDown.tts) this.set({ voiceDown: { ...this.snap.voiceDown, tts: false } });
    if (!this.firstFrameAt.has(f.replyId)) this.firstFrameAt.set(f.replyId, performance.now());
    this.player.push(f.replyId, f.pcm);
  }

  private onPlaybackStart(replyId: number, atMs: number) {
    if (this.snap.phase === 'recording') return;
    this.set({ phase: 'speaking' });
    const m = this.pendingMetrics.get(replyId);
    if (!m) return;
    this.pendingMetrics.delete(replyId);
    const done: TurnMetrics = {
      ...m,
      firstAudioToPlayback: this.firstFrameAt.has(replyId)
        ? Math.round(atMs - this.firstFrameAt.get(replyId)!)
        : null,
      total: this.stopPressedAt === null ? null : Math.round(atMs - this.stopPressedAt),
    };
    this.stopPressedAt = null;
    this.firstFrameAt.delete(replyId);
    this.set({ metrics: [...this.snap.metrics, done].slice(-MAX_METRICS) });
  }

  /** Applies walkthrough cues the voice has reached (or that belong to a reply no longer playing). */
  private applyCues() {
    if (!this.cues.length) return;
    const s = this.snap.streaming;
    const due = this.cues.filter((c) => !s || c.replyId !== s.replyId || c.at <= s.shown);
    if (!due.length) return;
    this.cues = this.cues.filter((c) => !due.includes(c));
    const last = due.at(-1)!;
    this.set({ focus: { itemId: last.itemId, step: last.step, seq: (this.snap.focus?.seq ?? 0) + 1 } });
  }

  /** The learner cut in: cues the teacher never got to are dropped, not jumped to. */
  private dropCues() {
    this.cues = [];
  }

  /** Reveal interviewer text roughly as fast as it is spoken. */
  private tickReveal() {
    const s = this.snap.streaming;
    if (!s) return this.applyCues();
    const len = s.text.length;
    const target = this.player.playing
      ? Math.min(len, Math.ceil(this.player.position * REVEAL_CHARS_PER_S) + 12)
      : this.ttsDone.has(s.replyId)
        ? len // voice finished (or failed): show everything
        : s.shown;
    let shown = Math.max(s.shown, target);
    if (shown < len) {
      // Never cut a word in half: reveal up to the end of the current word.
      const space = s.text.slice(shown).search(/\s/);
      if (space !== -1) shown += space;
      else if (s.done) shown = len;
      else shown = Math.max(s.shown, s.text.lastIndexOf(' ', shown)); // last word still streaming
    }
    if (s.done && shown >= len) this.set({ streaming: null });
    else if (shown !== s.shown) this.set({ streaming: { ...s, shown } });
    this.applyCues();
  }

  // ---- push-to-talk -----------------------------------------------------------------------

  /** Asks for mic access (called from a user gesture). */
  async enableMic(): Promise<boolean> {
    await unlockAudio();
    try {
      await this.mic.open(this.micDeviceId);
      this.set({ mic: 'ready' });
      return true;
    } catch (err) {
      this.set({ mic: ((err as { kind?: MicError }).kind ?? 'unknown') as MicState });
      return false;
    }
  }

  async setMicDevice(deviceId: string | null) {
    this.micDeviceId = deviceId;
    if (this.mic.isOpen) await this.enableMic();
  }

  /** Toggle: first press starts recording, second press stops and sends. */
  async togglePtt() {
    if (this.snap.phase === 'recording') this.stopPtt();
    else await this.startPtt();
  }

  /** Talking is possible before the interview is over (not paused), and in the discussion. */
  get canTalk(): boolean {
    const s = this.snap.interview?.status;
    return (
      this.snap.connection === 'open' && (s === 'live' || s === 'connecting' || s === 'debrief' || s === 'lesson')
    );
  }

  /** Elapsed interview time right now (interpolated between server updates). */
  elapsedMs(): number {
    const c = this.snap.clock;
    if (!c) return 0;
    return c.elapsedMs + (c.running ? performance.now() - c.at : 0);
  }

  // ---- interview lifecycle ----------------------------------------------------------------

  /** Begin: unlocks audio, opens the mic, and asks the interviewer to open. */
  async begin() {
    await unlockAudio();
    this.send({ type: 'interview.start' });
    this.set({ phase: 'thinking' });
    // Ask for the mic while the interviewer opens; never hold the opening up on the prompt.
    if (!this.mic.isOpen) void this.enableMic();
  }

  pause() {
    if (this.snap.phase === 'recording') this.cancelPtt();
    this.player.stop();
    this.send({ type: 'interview.pause' });
  }

  resume() {
    void unlockAudio();
    this.send({ type: 'interview.resume' });
  }

  /** Share button / ⌘↵ (F3.5). Save the workspace first so the interviewer reads the latest. */
  share() {
    this.send({ type: 'workspace.share' });
  }

  end() {
    if (this.snap.phase === 'recording') this.cancelPtt();
    this.player.stop();
    this.send({ type: 'interview.end' });
  }

  /** Start (or reopen) the post-interview discussion; the mentor speaks first (F4.5). */
  async startDebrief() {
    await unlockAudio();
    this.send({ type: 'debrief.start' });
    this.set({ phase: 'thinking', transcript: [], streaming: null });
    if (!this.mic.isOpen) void this.enableMic();
  }

  endDebrief() {
    if (this.snap.phase === 'recording') this.cancelPtt();
    this.player.stop();
    this.send({ type: 'debrief.end' });
    this.set({ phase: 'idle' });
  }

  async startPtt() {
    if (!this.canTalk) return;
    if (!this.mic.isOpen && !(await this.enableMic())) return;
    await unlockAudio();
    this.player.stop(); // barge-in: silence the interviewer immediately
    this.dropCues();
    const s = this.snap.streaming;
    this.set({
      phase: 'recording',
      recordingSince: Date.now(),
      partial: '',
      streaming: s ? { ...s, shown: s.text.length, done: true } : null,
    });
    this.send({ type: 'ptt.start' });
    this.mic.startRecording();
  }

  stopPtt() {
    if (this.snap.phase !== 'recording') return;
    this.mic.stopRecording();
    this.stopPressedAt = performance.now();
    this.send({ type: 'ptt.stop' });
    this.set({ phase: 'transcribing', recordingSince: null });
  }

  cancelPtt() {
    if (this.snap.phase !== 'recording') return;
    this.mic.stopRecording();
    this.send({ type: 'ptt.cancel' });
    this.set({ phase: 'idle', recordingSince: null, partial: '' });
  }

  stopSpeaking() {
    this.player.stop();
    this.dropCues();
    this.send({ type: 'tts.stop' });
    const s = this.snap.streaming;
    this.set({ phase: 'idle', streaming: s ? { ...s, shown: s.text.length, done: true } : null });
  }

  async sendText(text: string) {
    const t = text.trim();
    if (!t || !this.canTalk) return false;
    await unlockAudio();
    this.player.stop();
    this.stopPressedAt = performance.now();
    this.send({ type: 'text.answer', text: t });
    this.set({ phase: 'thinking' });
    return true;
  }

  // ---- lessons (Phase 8) ------------------------------------------------------------------

  /** A reaction chip: cuts the teacher off, like a raised hand (F8.4). */
  async react(reaction: LessonReaction) {
    if (!this.canTalk || this.snap.phase === 'recording') return;
    await unlockAudio();
    this.player.stop();
    this.dropCues();
    const s = this.snap.streaming;
    this.send({ type: 'lesson.react', reaction });
    this.set({ phase: 'thinking', streaming: s ? { ...s, shown: s.text.length, done: true } : null });
  }

  answerQuiz(itemId: string, choice: number) {
    this.send({ type: 'quiz.answer', itemId, choice });
  }

  /** "Ask about this": the next thing you say is about this board item (null to clear). */
  point(itemId: string | null, step?: number) {
    this.send({ type: 'board.point', itemId, ...(step !== undefined ? { step } : {}) });
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.retryTimer);
    clearInterval(this.revealTimer);
    this.ws?.close();
    this.mic.close();
    this.player.stop();
  }
}
