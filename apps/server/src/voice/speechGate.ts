/**
 * Silence gate for speech-to-text. Deepgram bills streaming STT by the seconds of audio *sent*,
 * not by how long the socket is open (measured 2026-12-09: 8 s of pause sent = 18 s billed, the
 * same pause skipped with KeepAlive = 10 s billed, identical transcript). While recording, the
 * candidate often pauses to think, so long silences are held back instead of streamed.
 *
 * Built to never lose speech; when in doubt it sends:
 * - **Low thresholds.** The room's noise level is tracked continuously. A chunk counts as sound
 *   if two 10 ms blocks are 10 dB over it (a word onset) *or* half its blocks are just 3 dB over
 *   it (soft speech in a noisy room). Neither ever needs more than -40 dBFS; normal speech is
 *   ~-25. Breaths and most clicks count as sound too: they cost a little, nothing quiet is lost.
 * - **Pre-roll.** The last `prerollMs` of held-back audio is sent ahead of the sound that opens
 *   the gate, so soft word onsets ("f", "h", "s") reach Deepgram intact.
 * - **Hangover.** After the last sound the gate stays open for `hangoverMs`, so trailing sounds
 *   and every normal pause between words and sentences are sent exactly as spoken.
 *
 * So any pause shorter than hangover + pre-roll (~1.3 s) reaches Deepgram untouched, and longer
 * ones are shortened to ~1.3 s, still a clear sentence break. Only the middle of long pauses is
 * dropped.
 */

export interface SpeechGateOptions {
  sampleRate: number;
  /** Silence kept ahead of a sound (ms). */
  prerollMs?: number;
  /** Silence still sent after the last sound (ms). */
  hangoverMs?: number;
}

const BLOCK_MS = 10;
/** Loud rule: this many 10 ms blocks (a lone tick is one)… */
const LOUD_BLOCKS = 2;
/** …this far above the noise level. */
const LOUD_MARGIN_DB = 10;
/** Sustained rule: this many blocks (half a 100 ms chunk)… */
const SOFT_BLOCKS = 5;
/** …this far above the noise level. */
const SOFT_MARGIN_DB = 3;
/** A threshold never needs more than this (a too-high noise estimate can't hide speech)… */
const MAX_THRESHOLD_DB = -40;
/** …and never less (digital near-silence never opens the gate). */
const MIN_THRESHOLD_DB = -60;
/** Starting guess for a quiet room after browser noise suppression. Falls at once if lower. */
const INITIAL_FLOOR_DB = -60;
/** How fast the noise estimate climbs toward a louder room (dB per second). */
const FLOOR_RISE_DB_PER_S = 3;
const SILENCE_DB = -100;

const toDb = (meanSquare: number) => (meanSquare > 0 ? 10 * Math.log10(meanSquare / 32768 ** 2) : SILENCE_DB);
const clampThreshold = (db: number) => Math.min(MAX_THRESHOLD_DB, Math.max(MIN_THRESHOLD_DB, db));

export class SpeechGate {
  private readonly blockSamples: number;
  private readonly bytesPerMs: number;
  private readonly prerollMs: number;
  private readonly hangoverMs: number;

  private floorDb = INITIAL_FLOOR_DB;
  private open = false;
  private quietMs = 0;
  private held: Buffer[] = [];
  private heldMs = 0;

  constructor({ sampleRate, prerollMs = 500, hangoverMs = 800 }: SpeechGateOptions) {
    this.blockSamples = Math.round((sampleRate * BLOCK_MS) / 1000);
    this.bytesPerMs = (sampleRate * 2) / 1000;
    this.prerollMs = prerollMs;
    this.hangoverMs = hangoverMs;
  }

  /** Feeds one chunk of 16-bit mono PCM; returns the chunks to send now, in order. */
  push(pcm: Buffer): Buffer[] {
    const ms = pcm.length / this.bytesPerMs;
    if (this.hasSound(pcm, ms)) {
      this.quietMs = 0;
      if (this.open) return [pcm];
      this.open = true;
      const out = [...this.held, pcm];
      this.held = [];
      this.heldMs = 0;
      return out;
    }
    if (this.open) {
      this.quietMs += ms;
      if (this.quietMs >= this.hangoverMs) this.open = false;
      return [pcm];
    }
    this.held.push(pcm);
    this.heldMs += ms;
    // Keep at least `prerollMs` held, never much more.
    while (this.held.length > 1 && this.heldMs - this.held[0]!.length / this.bytesPerMs >= this.prerollMs) {
      this.heldMs -= this.held.shift()!.length / this.bytesPerMs;
    }
    return [];
  }

  private hasSound(pcm: Buffer, ms: number): boolean {
    const samples = pcm.length >> 1;
    const loudAt = clampThreshold(this.floorDb + LOUD_MARGIN_DB);
    const softAt = clampThreshold(this.floorDb + SOFT_MARGIN_DB);
    let loud = 0;
    let soft = 0;
    let blocks = 0;
    let total = 0;
    for (let start = 0; start < samples; start += this.blockSamples) {
      const end = Math.min(samples, start + this.blockSamples);
      let sumSq = 0;
      for (let i = start; i < end; i++) {
        const s = pcm.readInt16LE(i * 2);
        sumSq += s * s;
      }
      total += sumSq;
      blocks++;
      const db = toDb(sumSq / (end - start));
      if (db > loudAt) loud++;
      if (db > softAt) soft++;
    }
    if (blocks === 0) return false;
    // Noise level: the chunk's average, tracked from below. It drops to any quieter chunk at once
    // and creeps up slowly otherwise, so pauses between words keep it low while a steadily
    // louder room raises it within seconds.
    const chunkDb = toDb(total / samples);
    this.floorDb = chunkDb < this.floorDb ? chunkDb : this.floorDb + (FLOOR_RISE_DB_PER_S * ms) / 1000;
    return loud >= Math.min(LOUD_BLOCKS, blocks) || soft >= Math.min(SOFT_BLOCKS, blocks);
  }
}
