import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import { DeepgramStt } from './stt.js';

const FRAME = 1600; // 100 ms at 16 kHz
const silence = () => Buffer.alloc(FRAME * 2);
function speech(): Buffer {
  const b = Buffer.alloc(FRAME * 2);
  for (let i = 0; i < FRAME; i++) b.writeInt16LE(Math.round(6000 * Math.sin(i / 3)), i * 2);
  return b;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A stand-in for Deepgram's /listen socket: records frames, answers Finalize with a final. */
let server: WebSocketServer;
let url: string;
let received: { audioBytes: number; texts: string[] };

beforeEach(async () => {
  received = { audioBytes: 0, texts: [] };
  server = new WebSocketServer({ port: 0 });
  await new Promise<void>((r) => server.once('listening', () => r()));
  url = `ws://127.0.0.1:${(server.address() as { port: number }).port}`;
  server.on('connection', (ws: WebSocket) => {
    ws.on('message', (data, isBinary) => {
      if (isBinary) return void (received.audioBytes += (data as Buffer).length);
      const msg = JSON.parse(data.toString()) as { type: string };
      received.texts.push(msg.type);
      if (msg.type === 'Finalize')
        ws.send(
          JSON.stringify({
            type: 'Results',
            is_final: true,
            from_finalize: true,
            channel: { alternatives: [{ transcript: 'I would use Redis.' }] },
          }),
        );
    });
  });
});
afterEach(() => new Promise<void>((r) => server.close(() => r())));

describe('DeepgramStt with the silence gate', () => {
  it('streams speech, holds back a long pause, keeps the socket alive meanwhile', async () => {
    const stt = new DeepgramStt('k'.repeat(40), { baseUrl: url, keepAliveMs: 100 });
    const s = stt.start({ keyterms: [], onPartial: () => {} });
    for (let i = 0; i < 10; i++) s.pushAudio(speech()); // 1 s of speech
    for (let i = 0; i < 50; i++) {
      s.pushAudio(silence()); // 5 s of thinking, at real-time-ish pace
      if (i % 10 === 0) await sleep(60);
    }
    await sleep(250); // long enough with no audio for KeepAlives
    for (let i = 0; i < 10; i++) s.pushAudio(speech());
    const r = await s.finalize();
    await sleep(50); // let the last frames land

    expect(r.text).toBe('I would use Redis.');
    expect(r.recordedSeconds).toBeCloseTo(7, 5);
    // 2 s speech + 0.8 s hangover + 0.5 s pre-roll; the other 3.7 s of pause stayed home.
    expect(r.audioSeconds).toBeCloseTo(3.3, 5);
    expect(received.audioBytes).toBe(3.3 * 16000 * 2);
    expect(received.texts).toContain('KeepAlive');
    expect(received.texts.slice(-2)).toEqual(['Finalize', 'CloseStream']);
  });

  it('returns no text and bills nothing when only silence was recorded', async () => {
    const stt = new DeepgramStt('k'.repeat(40), { baseUrl: url });
    const s = stt.start({ keyterms: [], onPartial: () => {} });
    for (let i = 0; i < 30; i++) s.pushAudio(silence());
    await sleep(100);
    const r = await s.finalize();
    await sleep(50); // let the last frames land
    expect(r).toEqual({ text: '', audioSeconds: 0, recordedSeconds: 3 });
    expect(received.audioBytes).toBe(0);
    expect(received.texts).not.toContain('Finalize');
  });

  it('sends everything when the gate is off (A/B checks)', async () => {
    const stt = new DeepgramStt('k'.repeat(40), { baseUrl: url, gate: false });
    const s = stt.start({ keyterms: [], onPartial: () => {} });
    for (let i = 0; i < 10; i++) s.pushAudio(speech());
    for (let i = 0; i < 50; i++) s.pushAudio(silence());
    const r = await s.finalize();
    await sleep(50); // let the last frames land
    expect(r.audioSeconds).toBeCloseTo(6, 5);
    expect(received.audioBytes).toBe(6 * 16000 * 2);
  });
});
