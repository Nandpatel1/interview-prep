import WebSocket from 'ws';
import { TTS_SAMPLE_RATE } from '@ip/shared';
import { openDeepgramSocket, waitOpen } from './deepgram.js';

export interface TtsEvents {
  /** Audio for a reply, in order. 16-bit mono PCM @ 24 kHz. */
  onAudio: (replyId: number, pcm: Buffer) => void;
  /** All chunks queued so far for this reply have been synthesised. */
  onDrained: (replyId: number) => void;
  onError: (err: Error) => void;
}

/** `model=…[&speed=…]` for Deepgram's /speak (REST and streaming). */
export function speakQuery(voice: string, speed = 1): string {
  return `model=${encodeURIComponent(voice)}${speed !== 1 ? `&speed=${speed}` : ''}`;
}

/**
 * Deepgram Aura-2 streaming TTS (F1.5). One warm socket per interview: opening one costs
 * ~1.3 s (F0.5), so we connect early (`warm()`) and reuse it. Each chunk is sent as
 * Speak + Flush; audio between flushes belongs to the oldest pending chunk.
 */
export class DeepgramTts {
  private ws: WebSocket | null = null;
  private ready: Promise<void> | null = null;
  private pending: number[] = []; // replyId per in-flight chunk, in order
  private discarding = false; // after Clear, drop audio until Cleared
  private sendChain: Promise<void> = Promise.resolve();

  constructor(
    private readonly apiKey: string,
    private voice: string,
    private readonly events: TtsEvents,
    /** Aura-2 speaking speed (0.7–1.5); 1 sends no parameter. */
    private readonly speed = 1,
  ) {}

  setVoice(voice: string) {
    if (voice === this.voice) return;
    this.voice = voice;
    this.close();
  }

  /** Opens the socket in the background if it isn't open. */
  warm(): void {
    void this.connect().catch(() => {});
  }

  speak(replyId: number, text: string): void {
    this.pending.push(replyId);
    this.sendChain = this.sendChain
      .then(() => this.connect())
      .then(() => {
        this.ws!.send(JSON.stringify({ type: 'Speak', text }));
        this.ws!.send(JSON.stringify({ type: 'Flush' }));
      })
      .catch((err: Error) => {
        this.pending = this.pending.filter((id) => id !== replyId);
        this.events.onError(err);
        this.events.onDrained(replyId);
      });
  }

  hasPending(replyId: number): boolean {
    return this.pending.includes(replyId);
  }

  /** Barge-in: drop everything queued or in flight. */
  clear(): void {
    if (this.pending.length === 0) return;
    this.pending = [];
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.discarding = true;
      this.ws.send(JSON.stringify({ type: 'Clear' }));
    }
  }

  close(): void {
    const ws = this.ws;
    this.ws = null;
    this.ready = null;
    this.pending = [];
    if (ws) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'Close' }));
      ws.close();
    }
  }

  private connect(): Promise<void> {
    if (this.ws && this.ready && this.ws.readyState <= WebSocket.OPEN) return this.ready;
    const ws = openDeepgramSocket(
      this.apiKey,
      `/speak?${speakQuery(this.voice, this.speed)}&encoding=linear16&sample_rate=${TTS_SAMPLE_RATE}`,
    );
    this.ws = ws;
    this.discarding = false;
    ws.on('message', (data, isBinary) => this.onMessage(data as Buffer, isBinary));
    ws.on('error', () => {});
    ws.on('close', () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.ready = null;
      // Anything still pending will never be flushed on this socket.
      for (const id of new Set(this.pending.splice(0))) this.events.onDrained(id);
    });
    this.ready = waitOpen(ws);
    return this.ready;
  }

  private onMessage(data: Buffer, isBinary: boolean) {
    if (isBinary) {
      if (this.discarding) return;
      const replyId = this.pending[0];
      if (replyId !== undefined) this.events.onAudio(replyId, data);
      return;
    }
    const msg = JSON.parse(data.toString()) as { type: string; description?: string };
    if (msg.type === 'Cleared') {
      this.discarding = false;
    } else if (msg.type === 'Flushed') {
      if (this.discarding) return;
      const id = this.pending.shift();
      if (id !== undefined && !this.pending.includes(id)) this.events.onDrained(id);
    } else if (msg.type === 'Error') {
      this.events.onError(new Error(msg.description ?? 'Deepgram TTS error'));
    }
  }
}
