import { describe, expect, it } from 'vitest';
import { SpeechGate } from './speechGate.js';

const RATE = 16000;
const FRAME = 1600; // 100 ms, like the browser's worklet

/** A 100 ms frame: a tone at `db` dBFS, or noise at `db` when `noise` is set. */
function frame(db: number | null, { noise = false, tag = 0 } = {}): Buffer {
  const b = Buffer.alloc(FRAME * 2);
  if (db === null) return b;
  const amp = 32768 * 10 ** (db / 20) * Math.SQRT2; // RMS → peak for a sine
  for (let i = 0; i < FRAME; i++) {
    const v = noise ? (Math.random() * 2 - 1) * amp * 1.22 : amp * Math.sin((2 * Math.PI * 220 * i) / RATE);
    b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v))), i * 2);
  }
  if (tag) b.writeInt16LE(tag, 0); // identify frames without changing their level
  return b;
}

const speech = (n: number, db = -25) => Array.from({ length: n }, () => frame(db));
const quiet = (n: number, db = -70) => Array.from({ length: n }, () => frame(db, { noise: true }));

/** Runs frames through a gate; returns which input indexes were sent, in send order. */
function run(frames: Buffer[], gate = new SpeechGate({ sampleRate: RATE })): number[] {
  const index = new Map(frames.map((f, i) => [f, i]));
  return frames.flatMap((f) => gate.push(f)).map((f) => index.get(f)!);
}

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

describe('SpeechGate', () => {
  it('sends continuous speech untouched and in order', () => {
    expect(run(speech(30))).toEqual(range(0, 30));
  });

  it('holds back silence that comes before any speech', () => {
    expect(run(quiet(40))).toEqual([]);
  });

  it('sends 500 ms of pre-roll before the first sound, so word onsets are not clipped', () => {
    const frames = [...quiet(20), ...speech(5)];
    expect(run(frames)).toEqual(range(15, 25));
  });

  it('sends pauses shorter than ~1.3 s exactly as spoken', () => {
    // 1.2 s pause: 0.8 s hangover + the rest comes back as pre-roll for the next word.
    const frames = [...speech(10), ...quiet(12), ...speech(10)];
    expect(run(frames)).toEqual(range(0, 32));
  });

  it('shortens a long thinking pause to hangover + pre-roll (~1.3 s)', () => {
    const frames = [...speech(10), ...quiet(100), ...speech(10)]; // a 10 s pause
    const sent = run(frames);
    expect(sent).toEqual([...range(0, 18), ...range(105, 120)]);
    // 13 frames of pause reach Deepgram instead of 100: 3.3 s billed instead of 12.
    expect(sent.length).toBe(33);
  });

  it('never drops soft speech in a quiet room (-50 dBFS vs a -70 dBFS floor)', () => {
    const frames = [...quiet(30), ...speech(5, -50), ...quiet(30), ...speech(5, -50)];
    const sent = new Set(run(frames));
    for (const i of [...range(30, 35), ...range(65, 70)]) expect(sent.has(i)).toBe(true);
  });

  it('never drops soft speech in a noisy room (only 5 dB over -50 dBFS noise)', () => {
    const noisy = (n: number) => quiet(n, -50);
    const softInNoise = (n: number) =>
      speech(n, -45).map((f) => {
        const nz = noisy(1)[0]!;
        const out = Buffer.alloc(f.length);
        for (let j = 0; j < f.length; j += 2) out.writeInt16LE(f.readInt16LE(j) + nz.readInt16LE(j), j);
        return out;
      });
    const frames = [...noisy(100), ...softInNoise(10), ...noisy(30)];
    const sent = new Set(run(frames));
    expect(sent.has(90)).toBe(false); // the noise alone is held back by then
    for (const i of range(100, 110)) expect(sent.has(i)).toBe(true);
  });

  it('adapts to a louder room, then still opens for speech', () => {
    // Steady -48 dBFS noise (fan, no suppression): sent at first, held back once the floor catches up.
    const frames = [...quiet(150, -48), ...speech(5, -30), ...quiet(10, -48)];
    const sent = new Set(run(frames));
    expect(sent.has(140)).toBe(false); // after 14 s of steady noise it is not streamed
    for (const i of range(150, 155)) expect(sent.has(i)).toBe(true);
  });

  it('never needs more than -40 dBFS to count as sound, even in a noisy room', () => {
    const frames = [...quiet(300, -45), ...speech(3, -38)];
    const sent = new Set(run(frames));
    for (const i of range(300, 303)) expect(sent.has(i)).toBe(true);
  });

  it('ignores digital silence and a single 10 ms tick, but not a 20 ms sound', () => {
    const gate = new SpeechGate({ sampleRate: RATE });
    for (let i = 0; i < 10; i++) expect(gate.push(frame(null))).toEqual([]);
    const tick = frame(null);
    for (let i = 0; i < 160; i++) tick.writeInt16LE(8000, i * 2);
    expect(gate.push(tick)).toEqual([]);
    const blip = frame(null);
    for (let i = 0; i < 320; i++) blip.writeInt16LE(i % 2 ? 8000 : -8000, i * 2);
    expect(gate.push(blip).length).toBeGreaterThan(0);
  });

  it('handles chunks of any size', () => {
    const gate = new SpeechGate({ sampleRate: RATE });
    const odd = frame(-25).subarray(0, 250); // 125 samples, under one 10 ms block
    expect(gate.push(odd)).toEqual([odd]);
  });
});
