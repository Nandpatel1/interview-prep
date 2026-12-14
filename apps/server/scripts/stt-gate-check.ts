/**
 * A/B check for the STT silence gate against real Deepgram (macOS: uses `say` for speech).
 * Streams the same recording (speech, room noise, short and long thinking pauses, a soft-spoken
 * sentence) through `DeepgramStt` twice in parallel, gate on and gate off, at real-time pace like
 * the browser does. Reports seconds sent (= billed), time to the final transcript after stop,
 * and word error rate (WER) against the script. Each trial uses fresh room noise. ~1 cent/trial.
 *
 *   npm run check:stt-gate -w @ip/server
 *   NOISE_DB=-50 npm run check:stt-gate -w @ip/server   # a noisy room
 *   TRIALS=4 npm run check:stt-gate -w @ip/server       # average over several noise samples
 *   BASELINE=1 npm run check:stt-gate -w @ip/server     # gate off on both sides
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MIC_SAMPLE_RATE } from '@ip/shared';
import { loadEnvFile } from '../src/config.js';
import { DeepgramStt } from '../src/voice/stt.js';

loadEnvFile();
const key = process.env.DEEPGRAM_API_KEY;
if (!key) throw new Error('DEEPGRAM_API_KEY is not set');
const noiseDb = Number(process.env.NOISE_DB ?? -65);
const trials = Number(process.env.TRIALS ?? 1);
const baseline = process.env.BASELINE === '1';

const RATE = MIC_SAMPLE_RATE;
const FRAME_BYTES = (RATE / 10) * 2; // 100 ms, like the browser worklet
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stt-gate-'));

function say(text: string, gain: number, voice = 'Samantha'): Buffer {
  const file = path.join(dir, `${Math.random().toString(36).slice(2)}.wav`);
  execFileSync('say', ['-v', voice, '-o', file, `--data-format=LEI16@${RATE}`, text]);
  const pcm = fs.readFileSync(file).subarray(44);
  for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(Math.round(pcm.readInt16LE(i) * gain), i);
  return pcm;
}
const pause = (s: number) => Buffer.alloc(Math.round(s * RATE) * 2);

// What a candidate might say, pauses included. Normal speech ~-25 dBFS, the soft line ~-45.
const lines: [text: string, gain: number, voice: string, pauseAfter: number][] = [
  ['So for the cache layer I would put Redis in front of PostgreSQL.', 0.35, 'Samantha', 0.4],
  ['Each key gets a TTL of five minutes.', 0.35, 'Daniel', 6], // thinking
  ['Actually the hot keys need sharding, otherwise one node takes every read.', 0.35, 'Samantha', 1.1],
  ['And writes go through Kafka so the consumers stay idempotent.', 0.35, 'Daniel', 14], // > 12 s idle timeout
  ['I think that covers the read path.', 0.035, 'Samantha', 2], // soft, trailing off
];
const clean = Buffer.concat([pause(0.3), ...lines.flatMap(([t, g, v, p]) => [say(t, g, v), pause(p)])]);
const reference = lines.map(([t]) => t).join(' ');

/** Room noise after browser noise suppression, fresh per trial, on top of everything. */
function withNoise(): Buffer {
  const b = Buffer.from(clean);
  const amp = 32768 * 10 ** (noiseDb / 20) * 1.7;
  for (let i = 0; i < b.length; i += 2) {
    const n = Math.round((Math.random() * 2 - 1) * amp);
    b.writeInt16LE(Math.max(-32768, Math.min(32767, b.readInt16LE(i) + n)), i);
  }
  return b;
}

async function run(audio: Buffer, gate: boolean) {
  const stt = new DeepgramStt(key!, { gate });
  const s = stt.start({
    keyterms: ['Redis', 'PostgreSQL', 'Kafka', 'TTL', 'idempotent', 'sharding'],
    onPartial: () => {},
  });
  const t0 = performance.now();
  for (let i = 0; i < audio.length; i += FRAME_BYTES) {
    s.pushAudio(audio.subarray(i, i + FRAME_BYTES));
    const due = t0 + ((i + FRAME_BYTES) / FRAME_BYTES) * 100;
    await new Promise((r) => setTimeout(r, Math.max(0, due - performance.now())));
  }
  const stop = performance.now();
  const r = await s.finalize();
  return { ...r, finalizeMs: Math.round(performance.now() - stop), wer: wer(reference, r.text) };
}

const words = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9' ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

function wer(ref: string, hyp: string): number {
  const a = words(ref);
  const b = words(hyp);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]! / a.length;
}

console.log(
  `Recording ${(clean.length / 2 / RATE).toFixed(1)} s · room noise ${noiseDb} dBFS · ${trials} trial(s)`,
);
const labels = baseline ? ['OFF', 'OFF'] : ['ON ', 'OFF'];
const tally = labels.map(() => ({ wer: 0, sent: 0, finalizeMs: 0 }));
for (let t = 1; t <= trials; t++) {
  const audio = withNoise();
  const rs = await Promise.all([run(audio, !baseline), run(audio, false)]);
  const same = words(rs[0]!.text).join(' ') === words(rs[1]!.text).join(' ');
  console.log(`\nTrial ${t}: transcripts ${same ? 'identical' : 'differ'}`);
  rs.forEach((r, i) => {
    tally[i]!.wer += r.wer / trials;
    tally[i]!.sent += r.audioSeconds / trials;
    tally[i]!.finalizeMs += r.finalizeMs / trials;
    console.log(
      `  gate ${labels[i]} WER ${(100 * r.wer).toFixed(1)}% · sent ${r.audioSeconds.toFixed(1)} s · final ${r.finalizeMs} ms │ ${r.text}`,
    );
  });
}
console.log('\nAverage:');
tally.forEach((x, i) =>
  console.log(
    `  gate ${labels[i]} WER ${(100 * x.wer).toFixed(1)}% · sent ${x.sent.toFixed(1)} s · final transcript ${x.finalizeMs.toFixed(0)} ms after stop`,
  ),
);
fs.rmSync(dir, { recursive: true, force: true });
