import WebSocket from 'ws';
import { MIC_SAMPLE_RATE } from '@ip/shared';
import { DEEPGRAM_WS, openDeepgramSocket, waitOpen } from './deepgram.js';
import { SpeechGate } from './speechGate.js';

/**
 * Speech-to-text behind a small interface (F1.3), so a local engine (e.g. Parakeet via MLX)
 * can replace Deepgram later without touching the session code.
 */
export interface SttResult {
  text: string;
  /** Seconds of audio sent to the provider, which is what it bills (usage accounting). */
  audioSeconds: number;
  /** Seconds recorded, including the silence the gate held back (when the provider gates). */
  recordedSeconds?: number;
}

export interface SttSession {
  pushAudio(pcm: Buffer): void;
  /** Stop listening and resolve with the final transcript. */
  finalize(): Promise<SttResult>;
  /** Abort without a result (push-to-talk cancelled). */
  cancel(): void;
}

export interface SttStartOptions {
  keyterms: string[];
  onPartial: (text: string) => void;
}

export interface SttProvider {
  start(opts: SttStartOptions): SttSession;
}

interface DgResult {
  type: string;
  is_final?: boolean;
  from_finalize?: boolean;
  channel?: { alternatives: { transcript: string }[] };
}

const FINALIZE_TIMEOUT_MS = 3000;
/** Deepgram closes a socket after ~12 s without a frame; it asks for a KeepAlive every 3–5 s. */
const KEEPALIVE_MS = 3000;

export interface DeepgramSttOptions {
  /** Hold back long silences (default on; see speechGate.ts). Off only for A/B checks. */
  gate?: boolean;
  /** Socket base URL, for tests. */
  baseUrl?: string;
  /** For tests. */
  keepAliveMs?: number;
}

/**
 * Deepgram Nova-3 streaming. One socket per recording, opened when recording starts.
 * Audio passes through a `SpeechGate`: long pauses aren't streamed (Deepgram bills audio sent),
 * and KeepAlive text frames (not billed) hold the socket open meanwhile.
 */
export class DeepgramStt implements SttProvider {
  private readonly gate: boolean;
  private readonly baseUrl: string;
  private readonly keepAliveMs: number;

  constructor(
    private readonly apiKey: string,
    { gate = true, baseUrl = DEEPGRAM_WS, keepAliveMs = KEEPALIVE_MS }: DeepgramSttOptions = {},
  ) {
    this.gate = gate;
    this.baseUrl = baseUrl;
    this.keepAliveMs = keepAliveMs;
  }

  start({ keyterms, onPartial }: SttStartOptions): SttSession {
    const params = new URLSearchParams({
      model: 'nova-3',
      encoding: 'linear16',
      sample_rate: String(MIC_SAMPLE_RATE),
      channels: '1',
      interim_results: 'true',
      smart_format: 'true',
    });
    for (const k of keyterms) params.append('keyterm', k);
    const ws = openDeepgramSocket(this.apiKey, `/listen?${params}`, this.baseUrl);
    const gate = this.gate ? new SpeechGate({ sampleRate: MIC_SAMPLE_RATE }) : null;
    const opened = waitOpen(ws);
    opened.catch(() => {}); // surfaced by finalize()

    const queue: Buffer[] = [];
    const finals: string[] = [];
    let recordedBytes = 0;
    let sentBytes = 0;
    let done = false;
    let onFinalized: (() => void) | null = null;
    let lastFrameAt = 0;

    const sendNow = (b: Buffer) => {
      ws.send(b);
      lastFrameAt = Date.now();
    };
    ws.on('open', () => {
      lastFrameAt = Date.now();
      for (const b of queue.splice(0)) sendNow(b);
    });
    // While the gate holds silence back, keep the socket alive with (unbilled) KeepAlive frames.
    const keepAliveMs = this.keepAliveMs;
    const keepAlive = setInterval(
      () => {
        if (ws.readyState !== WebSocket.OPEN || Date.now() - lastFrameAt < keepAliveMs) return;
        ws.send(JSON.stringify({ type: 'KeepAlive' }));
        lastFrameAt = Date.now();
      },
      Math.min(500, keepAliveMs / 2),
    );
    ws.on('close', () => clearInterval(keepAlive));
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const msg = JSON.parse(data.toString()) as DgResult;
      if (msg.type !== 'Results') return;
      const text = msg.channel?.alternatives[0]?.transcript?.trim() ?? '';
      if (msg.is_final) {
        if (text) finals.push(text);
        if (finals.length) onPartial(finals.join(' '));
      } else if (text) {
        onPartial([...finals, text].join(' '));
      }
      if (msg.from_finalize) onFinalized?.();
    });
    ws.on('error', () => {}); // handled via opened / finalize timeout

    const close = () => {
      done = true;
      clearInterval(keepAlive);
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'CloseStream' }));
      ws.close();
    };

    return {
      pushAudio(pcm) {
        if (done) return;
        recordedBytes += pcm.length;
        for (const b of gate ? gate.push(pcm) : [pcm]) {
          sentBytes += b.length;
          if (ws.readyState === WebSocket.OPEN) sendNow(b);
          else queue.push(b);
        }
      },
      async finalize() {
        const seconds = (n: number) => n / 2 / MIC_SAMPLE_RATE;
        const empty = { text: '', audioSeconds: seconds(sentBytes), recordedSeconds: seconds(recordedBytes) };
        // Nothing but silence (or nothing at all) was recorded: no words to wait for.
        if (sentBytes === 0) {
          close();
          return empty;
        }
        try {
          await opened;
          for (const b of queue.splice(0)) sendNow(b);
          await new Promise<void>((resolve) => {
            const t = setTimeout(resolve, FINALIZE_TIMEOUT_MS);
            onFinalized = () => (clearTimeout(t), resolve());
            ws.send(JSON.stringify({ type: 'Finalize' }));
          });
          return { ...empty, text: finals.join(' ').trim() };
        } finally {
          close();
        }
      },
      cancel() {
        close();
      },
    };
  }
}
