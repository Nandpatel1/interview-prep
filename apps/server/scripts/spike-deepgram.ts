/**
 * F0.5 — Deepgram spike: Aura-2 streaming TTS + Nova-3 streaming STT + voice samples.
 *
 *   npm run spike:deepgram -w @ip/server            # everything
 *   npm run spike:deepgram -w @ip/server -- --skip-voices
 *
 * Writes to data/spike/: tts.wav, voices/*.wav and voices/index.html (open it to compare voices).
 * The API key is read from .env and never printed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import WebSocket from 'ws';
import { loadEnvFile, parseConfig } from '../src/config.js';

loadEnvFile();
const parsed = parseConfig(process.env);
if (!parsed.ok) {
  console.error(`✖ ${parsed.message}`);
  process.exit(1);
}
const KEY = parsed.config.deepgramApiKey;
const OUT = path.join(parsed.config.dataDir, 'spike');
const auth = { Authorization: `Token ${KEY}` };

// Published list prices (USD), used for the cost estimate printed at the end.
const PRICE = { ttsPer1kChars: 0.03, sttPerMin: 0.0077, keytermPerMin: 0.0013 };

const TTS_RATE = 24_000; // Aura-2 linear16 output
const STT_RATE = 16_000; // what the browser will send (F1.1)

const SENTENCES = [
  'Okay, thanks for walking me through the requirements.',
  "Let's talk about caching: where would you put Redis, and what happens when a hot key expires?",
  'Also, how would you keep the Kafka consumers idempotent if a message is delivered twice?',
];

const VOICES: { id: string; label: string; note: string }[] = [
  { id: 'aura-2-athena-en', label: 'Athena', note: 'female · American · calm, smooth, professional' },
  { id: 'aura-2-hera-en', label: 'Hera', note: 'female · American · smooth, warm, professional' },
  { id: 'aura-2-vesta-en', label: 'Vesta', note: 'female · American · natural, patient, empathetic' },
  { id: 'aura-2-juno-en', label: 'Juno', note: 'female · American · natural, engaging, breathy' },
  { id: 'aura-2-orion-en', label: 'Orion', note: 'male · American · approachable, calm, polite' },
  { id: 'aura-2-arcas-en', label: 'Arcas', note: 'male · American · natural, smooth, clear' },
  { id: 'aura-2-pluto-en', label: 'Pluto', note: 'male · American · smooth, calm, empathetic' },
  { id: 'aura-2-draco-en', label: 'Draco', note: 'male · British · warm, approachable, baritone' },
];
const VOICE_LINE =
  "Hi, thanks for joining today. I'd like you to design a URL shortener. Take a moment to think, then walk me through your requirements first. There's no rush.";

let ttsChars = 0;
let sttSeconds = 0;

// ---- helpers ------------------------------------------------------------------------------
function wav(pcm: Buffer, rate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** Linear-interpolation resample of 16-bit mono PCM. Good enough for a spike. */
function resample(pcm: Buffer, from: number, to: number): Buffer {
  const src = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
  const n = Math.floor((src.length * to) / from);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * from) / to;
    const i0 = Math.floor(x);
    const i1 = Math.min(i0 + 1, src.length - 1);
    out[i] = Math.round(src[i0]! + (src[i1]! - src[i0]!) * (x - i0));
  }
  return Buffer.from(out.buffer);
}

const open = (url: string) =>
  new Promise<WebSocket>((resolve, reject) => {
    const ws = new WebSocket(url, { headers: auth });
    ws.once('open', () => resolve(ws));
    ws.once('unexpected-response', (_req, res) =>
      reject(new Error(`Deepgram refused the socket: HTTP ${res.statusCode}`)),
    );
    ws.once('error', reject);
  });

const ms = (n: number) => `${Math.round(n)} ms`;

// ---- 1. streaming TTS ---------------------------------------------------------------------
async function ttsStreaming(): Promise<Buffer> {
  console.log('\n▶ Aura-2 streaming TTS (aura-2-thalia-en, linear16 @ 24 kHz)');
  const tConnect = performance.now();
  const ws = await open(
    `wss://api.deepgram.com/v1/speak?model=aura-2-thalia-en&encoding=linear16&sample_rate=${TTS_RATE}`,
  );
  console.log(`  socket open: ${ms(performance.now() - tConnect)}`);

  const chunks: Buffer[] = [];
  const ttfb: number[] = [];
  for (const sentence of SENTENCES) {
    const t0 = performance.now();
    let first: number | null = null;
    await new Promise<void>((resolve, reject) => {
      const onMsg = (data: WebSocket.RawData, isBinary: boolean) => {
        if (isBinary) {
          first ??= performance.now() - t0;
          chunks.push(data as Buffer);
          return;
        }
        const msg = JSON.parse(data.toString()) as { type: string; description?: string };
        if (msg.type === 'Flushed') {
          ws.off('message', onMsg);
          resolve();
        } else if (msg.type === 'Error' || msg.type === 'Warning') {
          console.log(`  ${msg.type}: ${msg.description ?? ''}`);
          if (msg.type === 'Error') reject(new Error(msg.description));
        }
      };
      ws.on('message', onMsg);
      ws.send(JSON.stringify({ type: 'Speak', text: sentence }));
      ws.send(JSON.stringify({ type: 'Flush' }));
    });
    ttsChars += sentence.length;
    ttfb.push(first ?? NaN);
    console.log(
      `  "${sentence.slice(0, 48)}…" → first audio ${ms(first ?? NaN)}, done ${ms(performance.now() - t0)}`,
    );
  }
  ws.send(JSON.stringify({ type: 'Close' }));
  ws.close();

  const pcm = Buffer.concat(chunks);
  fs.writeFileSync(path.join(OUT, 'tts.wav'), wav(pcm, TTS_RATE));
  const sorted = [...ttfb].sort((a, b) => a - b);
  console.log(
    `  audio: ${(pcm.length / 2 / TTS_RATE).toFixed(1)} s → data/spike/tts.wav · median first-audio ${ms(sorted[1]!)}`,
  );
  return pcm;
}

// ---- 2. streaming STT ---------------------------------------------------------------------
async function sttStreaming(pcm24k: Buffer): Promise<void> {
  const keyterms = ['Redis', 'Kafka', 'idempotency', 'idempotent'];
  console.log(`\n▶ Nova-3 streaming STT (16 kHz, keyterms: ${keyterms.join(', ')})`);
  const pcm = resample(pcm24k, TTS_RATE, STT_RATE);
  const params = new URLSearchParams({
    model: 'nova-3',
    encoding: 'linear16',
    sample_rate: String(STT_RATE),
    channels: '1',
    interim_results: 'true',
    smart_format: 'true',
    punctuate: 'true',
  });
  for (const k of keyterms) params.append('keyterm', k);
  const ws = await open(`wss://api.deepgram.com/v1/listen?${params}`);

  const finals: string[] = [];
  let tFinalize = 0;
  const done = new Promise<number>((resolve) => {
    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString()) as {
        type: string;
        is_final?: boolean;
        from_finalize?: boolean;
        channel?: { alternatives: { transcript: string }[] };
      };
      if (msg.type !== 'Results') return;
      const text = msg.channel?.alternatives[0]?.transcript ?? '';
      if (msg.is_final) {
        if (text) finals.push(text);
        if (text) console.log(`  final:   ${text}`);
      } else if (text) {
        console.log(`  \x1b[2mpartial: ${text}\x1b[0m`);
      }
      if (msg.from_finalize) resolve(performance.now() - tFinalize);
    });
  });

  // Stream like a live mic: 100 ms frames in real time.
  const frame = (STT_RATE / 10) * 2;
  for (let off = 0; off < pcm.length; off += frame) {
    ws.send(pcm.subarray(off, off + frame));
    await new Promise((r) => setTimeout(r, 100));
  }
  sttSeconds += pcm.length / 2 / STT_RATE;
  tFinalize = performance.now();
  ws.send(JSON.stringify({ type: 'Finalize' }));
  const finalizeMs = await Promise.race([done, new Promise<number>((r) => setTimeout(() => r(NaN), 5000))]);
  ws.send(JSON.stringify({ type: 'CloseStream' }));
  ws.close();

  const transcript = finals.join(' ');
  console.log(`  Finalize → final result: ${ms(finalizeMs)}`);
  const hits = keyterms.filter((k) => transcript.toLowerCase().includes(k.toLowerCase()));
  console.log(`  keyterms recognised: ${hits.join(', ') || 'none'}`);
}

// ---- 3. voice samples ---------------------------------------------------------------------
async function voiceSamples(): Promise<void> {
  console.log(`\n▶ Rendering ${VOICES.length} voices → data/spike/voices/`);
  const dir = path.join(OUT, 'voices');
  fs.mkdirSync(dir, { recursive: true });
  await Promise.all(
    VOICES.map(async (v) => {
      const t0 = performance.now();
      const res = await fetch(
        `https://api.deepgram.com/v1/speak?model=${v.id}&encoding=linear16&sample_rate=${TTS_RATE}&container=wav`,
        {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: VOICE_LINE }),
        },
      );
      if (!res.ok) throw new Error(`${v.id}: HTTP ${res.status}`);
      fs.writeFileSync(path.join(dir, `${v.label.toLowerCase()}.wav`), Buffer.from(await res.arrayBuffer()));
      ttsChars += VOICE_LINE.length;
      console.log(`  ${v.label.padEnd(7)} ${v.note}  (${ms(performance.now() - t0)})`);
    }),
  );
  const rows = VOICES.map(
    (v) =>
      `<li><div><b>${v.label}</b><span>${v.note}</span></div><audio controls preload="auto" src="${v.label.toLowerCase()}.wav"></audio></li>`,
  ).join('\n');
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Aura-2 voices</title>
<style>body{background:#0b0d12;color:#e7eaf0;font:15px/1.5 system-ui;max-width:720px;margin:48px auto;padding:0 24px}
h1{font-weight:600;letter-spacing:-.02em}p{color:#8a93a6}ul{list-style:none;padding:0}
li{display:flex;align-items:center;justify-content:space-between;gap:16px;background:#12151c;border:1px solid #232838;border-radius:14px;padding:14px 18px;margin:10px 0}
li span{display:block;color:#8a93a6;font-size:13px}audio{height:36px}</style>
<h1>Pick the interviewer's voice</h1><p>“${VOICE_LINE}”</p><ul>${rows}</ul>`,
  );
}

// ---- run ------------------------------------------------------------------------------------
fs.mkdirSync(OUT, { recursive: true });
try {
  const pcm = await ttsStreaming();
  await sttStreaming(pcm);
  if (!process.argv.includes('--skip-voices')) await voiceSamples();
} catch (err) {
  console.error(`\n✖ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}

const ttsCost = (ttsChars / 1000) * PRICE.ttsPer1kChars;
const sttCost = (sttSeconds / 60) * (PRICE.sttPerMin + PRICE.keytermPerMin);
console.log(
  `\nusage this run: ${ttsChars} TTS chars ($${ttsCost.toFixed(4)}) · ${sttSeconds.toFixed(1)} s STT ($${sttCost.toFixed(4)})`,
);
if (!process.argv.includes('--skip-voices')) console.log(`open ${path.join(OUT, 'voices', 'index.html')}`);
