import WebSocket from 'ws';
import { MIC_SAMPLE_RATE } from '@ip/shared';
import { openDeepgramSocket, waitOpen } from './deepgram.js';

/**
 * Speech-to-text behind a small interface (F1.3), so a local engine (e.g. Parakeet via MLX)
 * can replace Deepgram later without touching the session code.
 */
export interface SttResult {
  text: string;
  /** Seconds of audio sent (for usage accounting). */
  audioSeconds: number;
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

/** Deepgram Nova-3 streaming. One socket per recording, opened when recording starts. */
export class DeepgramStt implements SttProvider {
  constructor(private readonly apiKey: string) {}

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
    const ws = openDeepgramSocket(this.apiKey, `/listen?${params}`);
    const opened = waitOpen(ws);
    opened.catch(() => {}); // surfaced by finalize()

    const queue: Buffer[] = [];
    const finals: string[] = [];
    let bytes = 0;
    let done = false;
    let onFinalized: (() => void) | null = null;

    ws.on('open', () => {
      for (const b of queue.splice(0)) ws.send(b);
    });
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
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'CloseStream' }));
      ws.close();
    };

    return {
      pushAudio(pcm) {
        if (done) return;
        bytes += pcm.length;
        if (ws.readyState === WebSocket.OPEN) ws.send(pcm);
        else queue.push(pcm);
      },
      async finalize() {
        const audioSeconds = bytes / 2 / MIC_SAMPLE_RATE;
        if (bytes === 0) {
          close();
          return { text: '', audioSeconds };
        }
        try {
          await opened;
          for (const b of queue.splice(0)) ws.send(b);
          await new Promise<void>((resolve) => {
            const t = setTimeout(resolve, FINALIZE_TIMEOUT_MS);
            onFinalized = () => (clearTimeout(t), resolve());
            ws.send(JSON.stringify({ type: 'Finalize' }));
          });
          return { text: finals.join(' ').trim(), audioSeconds };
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
