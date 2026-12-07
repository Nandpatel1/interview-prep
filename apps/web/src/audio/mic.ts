import { analyserLevel, audioContext } from './context';

export type MicError = 'denied' | 'no-device' | 'unsupported' | 'unknown';

/**
 * Microphone capture (F1.1). The mic stays open while you're in the interview room so recording
 * starts instantly; frames are only forwarded while `recording` is true. A short pre-roll means
 * the first syllable isn't lost if you start talking the moment you press the shortcut.
 */
export class MicCapture {
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private node: AudioWorkletNode | null = null;
  private analyser: AnalyserNode | null = null;
  private levelBuf = new Float32Array(1024);
  private preroll: ArrayBuffer[] = [];
  private recording = false;
  deviceId: string | null = null;

  constructor(private readonly onFrame: (pcm: ArrayBuffer) => void) {}

  get isOpen(): boolean {
    return this.stream !== null;
  }

  async open(deviceId: string | null): Promise<void> {
    if (this.stream && deviceId === this.deviceId) return;
    this.close();
    if (!navigator.mediaDevices?.getUserMedia)
      throw Object.assign(new Error('unsupported'), { kind: 'unsupported' });
    const ctx = audioContext();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          channelCount: 1,
          echoCancellation: true, // the interviewer's voice must not leak back into STT
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      const name = (err as DOMException).name;
      const kind: MicError =
        name === 'NotAllowedError' || name === 'SecurityError'
          ? 'denied'
          : name === 'NotFoundError' || name === 'OverconstrainedError'
            ? 'no-device'
            : 'unknown';
      throw Object.assign(new Error(kind), { kind });
    }
    this.deviceId = deviceId;
    await ctx.audioWorklet.addModule('/worklets/pcm-capture.js');
    this.source = ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(ctx, 'pcm-capture');
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.source.connect(this.analyser);
    this.source.connect(this.node);
    this.node.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer }>) => {
      if (this.recording) this.onFrame(e.data.pcm);
      else {
        this.preroll.push(e.data.pcm);
        if (this.preroll.length > 3) this.preroll.shift(); // ~300 ms
      }
    };
  }

  startRecording(): void {
    this.recording = true;
    for (const f of this.preroll.splice(0)) this.onFrame(f);
  }

  stopRecording(): void {
    this.recording = false;
    this.preroll = [];
  }

  /** Current input level, 0–1 (for the level meter). */
  level(): number {
    return this.analyser ? analyserLevel(this.analyser, this.levelBuf) : 0;
  }

  close(): void {
    this.recording = false;
    this.node?.port.close();
    this.node?.disconnect();
    this.source?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = this.source = this.node = this.analyser = null;
  }
}

export async function listMics(): Promise<{ deviceId: string; label: string }[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'audioinput' && d.deviceId)
    .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Microphone ${i + 1}` }));
}
