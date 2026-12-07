import { TTS_SAMPLE_RATE } from '@ip/shared';
import { analyserLevel, audioContext } from './context';

/** Small jitter buffer before the first chunk of a reply starts. */
const START_DELAY_S = 0.06;

/**
 * Gapless playback of streamed 24 kHz PCM (F1.6). Chunks are scheduled back to back on the
 * AudioContext clock, so there are no gaps or clicks between them. `stop()` silences instantly.
 */
export class PcmPlayer {
  private analyser: AnalyserNode | null = null;
  private levelBuf = new Float32Array(1024);
  private sources = new Set<AudioBufferSourceNode>();
  private nextTime = 0;
  private replyId = 0;
  private stopped = new Set<number>();
  private playedSeconds = 0;
  private startedAt = 0;

  constructor(
    private readonly events: {
      /** First audio of a reply is audible (perf-clock ms timestamp). */
      onStart: (replyId: number, atMs: number) => void;
      /** All scheduled audio for the reply has finished playing. */
      onIdle: (replyId: number) => void;
    },
  ) {}

  /** Seconds of the current reply heard so far (drives the transcript reveal). */
  get position(): number {
    return this.startedAt ? Math.max(0, audioContext().currentTime - this.startedAt) : 0;
  }

  get playing(): boolean {
    return this.sources.size > 0;
  }

  push(replyId: number, pcm: ArrayBuffer): void {
    if (this.stopped.has(replyId) || replyId < this.replyId) return;
    const ctx = audioContext();
    if (!this.analyser) {
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.connect(ctx.destination);
    }
    if (replyId !== this.replyId) {
      this.replyId = replyId;
      this.playedSeconds = 0;
      this.startedAt = 0;
    }
    const samples = new Int16Array(pcm);
    if (samples.length === 0) return;
    const buffer = ctx.createBuffer(1, samples.length, TTS_SAMPLE_RATE);
    const ch = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) ch[i] = samples[i]! / 0x8000;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.analyser);
    const first = !this.startedAt;
    // After an underrun (queue empty), leave a little headroom again instead of starting in the past.
    const at = Math.max(this.nextTime, ctx.currentTime + (this.sources.size === 0 ? START_DELAY_S : 0));
    src.start(at);
    this.nextTime = at + buffer.duration;
    this.sources.add(src);

    if (first) {
      this.startedAt = at;
      const wallMs = performance.now() + (at - ctx.currentTime) * 1000;
      const id = replyId;
      setTimeout(() => this.events.onStart(id, wallMs), Math.max(0, (at - ctx.currentTime) * 1000));
    }
    src.onended = () => {
      this.sources.delete(src);
      this.playedSeconds += buffer.duration;
      if (this.sources.size === 0 && !this.stopped.has(replyId)) this.events.onIdle(replyId);
    };
  }

  /** Stop instantly (barge-in / "stop speaking"); later frames of this reply are dropped. */
  stop(): void {
    if (this.replyId) this.stopped.add(this.replyId);
    for (const s of this.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear();
    this.nextTime = 0;
  }

  /** Current output level, 0–1 (drives the interviewer orb). */
  level(): number {
    return this.analyser && this.sources.size ? analyserLevel(this.analyser, this.levelBuf) : 0;
  }
}
