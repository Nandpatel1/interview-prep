/**
 * Phase 1 smoke test against a running server (`npm run dev`): acts like the browser.
 * Streams a WAV as "mic" audio over the interview socket, then records what comes back.
 *
 *   npx tsx apps/server/scripts/smoke-voice.ts [file.wav] [--text "typed answer"] [--barge] [--id test-x]
 *
 * Writes the interviewer's audio to data/spike/reply-<n>.wav.
 */
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import WebSocket from 'ws';
import { decodeAudioFrame, MIC_SAMPLE_RATE, TTS_SAMPLE_RATE, type ServerMessage } from '@ip/shared';
import { REPO_ROOT } from '../src/paths.js';

const args = process.argv.slice(2);
const textIdx = args.indexOf('--text');
const typed = textIdx >= 0 ? args[textIdx + 1] : undefined;
const barge = args.includes('--barge');
const idIdx = args.indexOf('--id');
const interviewId = idIdx >= 0 ? args[idIdx + 1]! : 'test';
const wavPath = args.find((a) => a.endsWith('.wav')) ?? path.join(REPO_ROOT, 'data/spike/tts.wav');
const OUT = path.join(REPO_ROOT, 'data/spike');
const port = process.env.PORT ?? '4317';

function readWavAs16k(file: string): Buffer {
  const buf = fs.readFileSync(file);
  const rate = buf.readUInt32LE(24);
  const pcm = buf.subarray(44);
  const src = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
  const n = Math.floor((src.length * MIC_SAMPLE_RATE) / rate);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++)
    out[i] = src[Math.min(src.length - 1, Math.round((i * rate) / MIC_SAMPLE_RATE))]!;
  return Buffer.from(out.buffer);
}

const wav = (pcm: Buffer, rate: number) => {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
};

const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?interviewId=${interviewId}`);
const t0 = performance.now();
const at = () => `${String(Math.round(performance.now() - t0)).padStart(6)} ms`;
let stopAt = 0;
let firstAudio = 0;
const audio = new Map<number, Buffer[]>();
let resolveDone!: () => void;
const done = new Promise<void>((r) => (resolveDone = r));
let bargeSent = false;
// Phase 2: a fresh interview starts in `setup`; Begin first and let the opening line play.
let opening = false;
let resolveReady!: (status: string) => void;
const ready = new Promise<string>((r) => (resolveReady = r));
let resolveOpened!: () => void;
const opened = new Promise<void>((r) => (resolveOpened = r));

ws.on('message', (data, isBinary) => {
  if (isBinary) {
    const f = decodeAudioFrame(new Uint8Array(data as Buffer).slice().buffer);
    if (!firstAudio) {
      firstAudio = performance.now();
      console.log(`${at()}  ♪ first audio frame (stop → audio: ${Math.round(firstAudio - stopAt)} ms)`);
    }
    const list = audio.get(f.replyId) ?? [];
    list.push(Buffer.from(f.pcm));
    audio.set(f.replyId, list);
    if (barge && !bargeSent && list.length === 3) {
      bargeSent = true;
      console.log(`${at()}  ✋ barge-in: ptt.start then cancel`);
      ws.send(JSON.stringify({ type: 'ptt.start' }));
      setTimeout(() => ws.send(JSON.stringify({ type: 'ptt.cancel' })), 300);
      setTimeout(resolveDone, 2500);
    }
    return;
  }
  const m = JSON.parse(data.toString()) as ServerMessage;
  switch (m.type) {
    case 'session.ready':
      console.log(`${at()}  ready (${m.interview.status}, ${m.transcript.length} earlier turns)`);
      resolveReady(m.interview.status);
      break;
    case 'stt.partial':
      console.log(`${at()}  \x1b[2m… ${m.text}\x1b[0m`);
      break;
    case 'stt.final':
      console.log(`${at()}  you: ${m.turn.text}`);
      break;
    case 'interviewer.done':
      console.log(`${at()}  interviewer: ${m.turn.text}${m.turn.interrupted ? '  [cut off]' : ''}`);
      break;
    case 'turn.metrics':
      console.log(`${at()}  metrics ${JSON.stringify(m.metrics)}`);
      break;
    case 'tts.done':
      console.log(`${at()}  tts.done`);
      if (opening) {
        opening = false;
        resolveOpened();
      } else if (!barge) resolveDone();
      break;
    case 'error':
      console.log(`${at()}  ✖ ${m.code}: ${m.message}`);
      resolveDone();
      break;
    case 'stt.empty':
      console.log(`${at()}  (empty recording)`);
      resolveDone();
      break;
  }
});

ws.on('open', async () => {
  if ((await ready) === 'setup') {
    opening = true;
    console.log(`${at()}  ▶ interview.start`);
    ws.send(JSON.stringify({ type: 'interview.start' }));
    await opened;
    audio.clear();
    firstAudio = 0;
  }
  await new Promise((r) => setTimeout(r, 1500)); // a human pause before answering
  if (typed) {
    stopAt = performance.now();
    console.log(`${at()}  ⌨ text.answer`);
    ws.send(JSON.stringify({ type: 'text.answer', text: typed }));
    return;
  }
  const pcm = readWavAs16k(wavPath);
  console.log(
    `${at()}  ● ptt.start, streaming ${(pcm.length / 2 / MIC_SAMPLE_RATE).toFixed(1)} s of audio in real time`,
  );
  ws.send(JSON.stringify({ type: 'ptt.start' }));
  const frame = (MIC_SAMPLE_RATE / 10) * 2;
  for (let o = 0; o < pcm.length; o += frame) {
    ws.send(pcm.subarray(o, o + frame));
    await new Promise((r) => setTimeout(r, 100));
  }
  stopAt = performance.now();
  console.log(`${at()}  ■ ptt.stop`);
  ws.send(JSON.stringify({ type: 'ptt.stop' }));
});

await Promise.race([done, new Promise((r) => setTimeout(r, 60_000))]);
for (const [id, chunks] of audio) {
  const pcm = Buffer.concat(chunks);
  const file = path.join(OUT, `reply-${id}.wav`);
  fs.writeFileSync(file, wav(pcm, TTS_SAMPLE_RATE));
  console.log(`saved ${(pcm.length / 2 / TTS_SAMPLE_RATE).toFixed(1)} s → ${path.relative(REPO_ROOT, file)}`);
}
ws.close();
process.exit(0);
