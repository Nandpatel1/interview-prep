/**
 * One shared AudioContext for capture and playback. Browsers only allow audio after a user
 * gesture, so `unlockAudio()` is called from the first click / key press (F1.6).
 */
let ctx: AudioContext | null = null;

export function audioContext(): AudioContext {
  ctx ??= new AudioContext({ latencyHint: 'interactive' });
  return ctx;
}

export async function unlockAudio(): Promise<void> {
  const c = audioContext();
  if (c.state !== 'running') await c.resume().catch(() => {});
}

/** RMS level (0–1) of an analyser's current time-domain window. */
export function analyserLevel(a: AnalyserNode, buf: Float32Array<ArrayBuffer>): number {
  a.getFloatTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i]! * buf[i]!;
  return Math.sqrt(sum / buf.length);
}
