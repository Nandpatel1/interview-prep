// AudioWorklet: mic → 16 kHz mono 16-bit PCM frames of ~100 ms, plus an input level (F1.1).
// Plain JS on purpose: worklets are loaded by URL and run outside the bundler.
const TARGET_RATE = 16000;
const FRAME_SAMPLES = 1600; // 100 ms @ 16 kHz

class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / TARGET_RATE; // `sampleRate` is the context rate (global in worklet scope)
    this.pos = 0; // fractional read position into the incoming stream
    this.prev = 0; // last input sample, for interpolation across blocks
    this.out = new Int16Array(FRAME_SAMPLES);
    this.n = 0;
    this.sumSq = 0;
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    // Linear-interpolation resample to 16 kHz. Mic input is already low-passed enough for speech STT.
    while (this.pos < ch.length) {
      const i = Math.floor(this.pos);
      const frac = this.pos - i;
      const a = i === 0 ? this.prev : ch[i - 1];
      const b = ch[i];
      const s = Math.max(-1, Math.min(1, a + (b - a) * frac));
      this.sumSq += s * s;
      this.out[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.n === FRAME_SAMPLES) {
        const level = Math.sqrt(this.sumSq / FRAME_SAMPLES);
        this.port.postMessage({ pcm: this.out.buffer, level }, [this.out.buffer]);
        this.out = new Int16Array(FRAME_SAMPLES);
        this.n = 0;
        this.sumSq = 0;
      }
      this.pos += this.ratio;
    }
    this.pos -= ch.length;
    this.prev = ch[ch.length - 1];
    return true;
  }
}

registerProcessor('pcm-capture', PcmCapture);
