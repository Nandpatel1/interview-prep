import { useEffect, useRef, useState } from 'react';
import { Check, Mic, PlugZap, TriangleAlert, Volume2 } from 'lucide-react';
import type { MicTestServerMessage, SystemStatus } from '@ip/shared';
import { MicCapture } from '@/audio/mic';
import { MicPicker } from '@/features/interview/components/MicSetup';
import { unlockAudio } from '@/audio/context';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Button, Spinner } from '@/components/ui';

type MicTestState =
  | { kind: 'idle' }
  | { kind: 'starting' }
  | { kind: 'listening' }
  | { kind: 'finishing' }
  | { kind: 'done'; text: string }
  | { kind: 'problem'; text: string };

const TEST_MS = 8000;
/** Level (0–1, after the ×6 boost) that counts as "the mic hears something". */
const SOUND = 0.08;

/** What went wrong, in plain words (F7.3). */
function micProblem(kind: string | undefined): string {
  switch (kind) {
    case 'denied':
      return 'The browser blocked the microphone. Click the icon at the left of the address bar, allow the microphone, and try again. On macOS also check System Settings → Privacy & Security → Microphone.';
    case 'no-device':
      return 'No microphone found. Plug one in or pick another below, then try again.';
    case 'unsupported':
      return 'This browser can’t record audio. Use a recent Chrome or Safari.';
    default:
      return 'Couldn’t start the microphone. Check that no other app is using it, then try again.';
  }
}

function sttProblem(message: string): string {
  if (/401|403|rejected|invalid/i.test(message))
    return 'Deepgram rejected the API key, so speech can’t be transcribed. Check DEEPGRAM_API_KEY in .env and restart the app.';
  if (/No Deepgram key/i.test(message)) return message + ' Add DEEPGRAM_API_KEY to .env and restart the app.';
  return `Speech-to-text didn’t work: ${message} Check your internet connection and try again.`;
}

/**
 * Mic test with live captions (F7.3): speak and see the level and what Nova-3 heard, through the
 * same path as an interview. A few seconds of audio go to Deepgram; nothing is stored.
 */
export function MicCheck({
  deviceId,
  onOk,
  onDeviceChange,
  title = 'Microphone',
}: {
  deviceId: string | null;
  onOk: () => void;
  title?: string;
  /** Shows a microphone picker under the test when given. */
  onDeviceChange?: (id: string | null) => void;
}) {
  const [state, setState] = useState<MicTestState>({ kind: 'idle' });
  const [caption, setCaption] = useState('');
  const mic = useRef<MicCapture | null>(null);
  const sock = useRef<WebSocket | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const peak = useRef(0);
  const okRef = useRef(onOk);
  useEffect(() => {
    okRef.current = onOk;
  }, [onOk]);

  const cleanup = () => {
    sock.current?.close();
    sock.current = null;
    mic.current?.close();
    mic.current = null;
  };
  useEffect(() => cleanup, []);

  const active = state.kind === 'listening' || state.kind === 'finishing';
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const loop = () => {
      const level = Math.min(1, (mic.current?.level() ?? 0) * 6);
      peak.current = Math.max(peak.current, level);
      if (bar.current) bar.current.style.transform = `scaleX(${Math.max(0.02, level)})`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active]);

  const stop = () => {
    if (state.kind !== 'listening') return;
    mic.current?.stopRecording();
    if (sock.current?.readyState === WebSocket.OPEN) sock.current.send(JSON.stringify({ type: 'stop' }));
    setState({ kind: 'finishing' });
  };
  const stopRef = useRef(stop);
  useEffect(() => {
    stopRef.current = stop;
  });
  useEffect(() => {
    if (state.kind !== 'listening') return;
    const t = window.setTimeout(() => stopRef.current(), TEST_MS);
    return () => window.clearTimeout(t);
  }, [state.kind]);

  const start = async () => {
    cleanup();
    peak.current = 0;
    setCaption('');
    setState({ kind: 'starting' });
    await unlockAudio();
    // Mic first, then the socket. The server says `ready` as soon as the socket connects, and the
    // mic can take seconds to open (the first-run permission prompt): opening the socket first lost
    // that message and left the check on "Starting the mic…" for good.
    let ws: WebSocket | null = null;
    const capture = new MicCapture((pcm) => ws?.readyState === WebSocket.OPEN && ws.send(pcm));
    mic.current = capture;
    try {
      await capture.open(deviceId);
    } catch (err) {
      setState({ kind: 'problem', text: micProblem((err as { kind?: string }).kind) });
      return;
    }
    // Pressed again (or unmounted) while the mic was opening: this attempt is stale.
    if (mic.current !== capture) return capture.close();
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/mic-test`);
    ws.binaryType = 'arraybuffer';
    sock.current = ws;
    let finished = false;
    ws.onmessage = (e: MessageEvent<string>) => {
      const m = JSON.parse(e.data) as MicTestServerMessage;
      if (m.type === 'ready') {
        mic.current?.startRecording();
        setState({ kind: 'listening' });
      } else if (m.type === 'partial') setCaption(m.text);
      else if (m.type === 'error') {
        finished = true;
        setState({ kind: 'problem', text: sttProblem(m.message) });
      } else if (m.type === 'final') {
        finished = true;
        mic.current?.close();
        if (m.text.trim()) {
          setCaption(m.text);
          setState({ kind: 'done', text: m.text });
          okRef.current();
        } else
          setState({
            kind: 'problem',
            text:
              peak.current < SOUND
                ? 'We couldn’t hear anything from this microphone. Check it isn’t muted, or pick another one.'
                : 'We heard sound but no words. Move closer to the mic and speak a full sentence.',
          });
      }
    };
    ws.onclose = () => {
      if (!finished) {
        mic.current?.close();
        setState((s) =>
          s.kind === 'problem' || s.kind === 'done'
            ? s
            : { kind: 'problem', text: 'Lost the connection to the app server. Is it still running?' },
        );
      }
    };
  };

  const text =
    state.kind === 'problem'
      ? state.text
      : state.kind === 'done'
        ? 'Sounds good: your words came through.'
        : state.kind === 'listening'
          ? 'Say a sentence, like “I’d start with the requirements.”'
          : state.kind === 'finishing'
            ? 'Checking what we heard…'
            : state.kind === 'starting'
              ? 'Starting the mic… if the browser asks, allow the microphone.'
              : 'Speak a sentence and see it written out, exactly as in an interview.';

  return (
    <CheckRow
      icon={<Mic size={18} />}
      title={title}
      done={state.kind === 'done'}
      problem={state.kind === 'problem'}
      text={text}
      below={
        <>
          {(active || caption) && (
            <p
              aria-live="polite"
              className={cn(
                'mt-3 min-h-10 rounded-control border border-line bg-raised px-3.5 py-2.5 text-sm',
                caption ? 'text-fg' : 'text-faint',
              )}
            >
              {caption ? `“${caption}”` : 'Listening…'}
            </p>
          )}
          {onDeviceChange && (
            <div className="mt-3 empty:hidden">
              <MicPicker ready value={deviceId} onChange={onDeviceChange} />
            </div>
          )}
        </>
      }
    >
      {active ? (
        <div className="flex items-center gap-3">
          <div className="h-2 w-28 overflow-hidden rounded-full bg-raised" aria-hidden>
            <div
              ref={bar}
              className="h-full origin-left rounded-full bg-accent transition-transform duration-75"
            />
          </div>
          <Button size="sm" disabled={state.kind !== 'listening'} onClick={stop}>
            Done
          </Button>
        </div>
      ) : (
        <Button size="sm" loading={state.kind === 'starting'} onClick={() => void start()}>
          {state.kind === 'idle' || state.kind === 'starting' ? 'Test mic' : 'Test again'}
        </Button>
      )}
    </CheckRow>
  );
}

/** Claude login and the Deepgram key, checked by the server (F7.3/F7.6). */
export function ServicesCheck({
  onOk,
  title = 'Claude and Deepgram',
}: {
  onOk?: () => void;
  title?: string;
}) {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(false);
  const okRef = useRef(onOk);
  useEffect(() => {
    okRef.current = onOk;
  }, [onOk]);

  const load = (refresh: boolean) =>
    api
      .status(refresh)
      .then((s) => {
        setStatus(s);
        setError(false);
        if (s.claude.state === 'ok' && s.deepgram.state === 'valid') okRef.current?.();
      })
      .catch(() => setError(true))
      .finally(() => setChecking(false));
  const check = (refresh: boolean) => {
    setChecking(true);
    void load(refresh);
  };
  useEffect(() => {
    void load(false);
    // Once, on mount; "Check again" bypasses the server's cache.
  }, []);

  const problems = status ? serviceProblems(status) : [];
  const ok = status !== null && problems.length === 0;
  return (
    <CheckRow
      icon={<PlugZap size={18} />}
      title={title}
      done={ok}
      problem={error || problems.length > 0}
      text={
        error
          ? 'Couldn’t reach the app server. Is it still running?'
          : !status
            ? 'Checking that Claude Code is logged in and the Deepgram key works…'
            : ok
              ? `Claude Code is logged in${status.claude.subscription ? ` (${status.claude.subscription})` : ''} and the Deepgram key works.`
              : problems.join(' ')
      }
    >
      {(error || problems.length > 0) && (
        <Button size="sm" loading={checking} onClick={() => check(true)}>
          Check again
        </Button>
      )}
      {!status && !error && <Spinner size={16} />}
    </CheckRow>
  );
}

/** Plain-word problems from a status check, empty when all is well. */
export function serviceProblems(s: SystemStatus): string[] {
  const out: string[] = [];
  if (s.claude.state === 'not_logged_in')
    out.push('Claude Code isn’t logged in: run `claude` in a terminal and log in.');
  else if (s.claude.state === 'unavailable')
    out.push(s.claude.message ?? 'Couldn’t start Claude Code. Is it installed?');
  if (s.deepgram.state === 'missing') out.push('No Deepgram key: add DEEPGRAM_API_KEY to .env and restart.');
  else if (s.deepgram.state === 'invalid')
    out.push('Deepgram rejected the API key: check DEEPGRAM_API_KEY in .env and restart.');
  else if (s.deepgram.state === 'unreachable')
    out.push('Couldn’t reach Deepgram: check your internet connection.');
  return out;
}

/** Plays a short sample in the interviewer's voice (F2.1 step 3). */
export function SoundCheck({ onOk }: { onOk: () => void }) {
  const [state, setState] = useState<'idle' | 'loading' | 'playing' | 'done' | 'error'>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);

  const play = async () => {
    await unlockAudio();
    setState('loading');
    audio.current?.pause();
    const a = await playSample(api.voiceSampleUrl(), {
      onPlaying: () => setState('playing'),
      onEnded: () => {
        setState('done');
        onOk();
      },
      onError: (message) => {
        setProblem(message);
        setState('error');
      },
    });
    audio.current = a;
  };

  return (
    <CheckRow
      icon={<Volume2 size={18} />}
      title="Sound"
      done={state === 'done'}
      problem={state === 'error'}
      text={
        state === 'error'
          ? (problem ?? "Couldn't play the sample. Check your output device.")
          : state === 'done'
            ? 'You heard the interviewer.'
            : 'Play a short sample of the interviewer’s voice. Turn your volume up first.'
      }
    >
      <Button
        size="sm"
        loading={state === 'loading'}
        disabled={state === 'playing'}
        onClick={() => void play()}
      >
        {state === 'playing' ? 'Playing…' : state === 'done' ? 'Play again' : 'Play sample'}
      </Button>
    </CheckRow>
  );
}

/**
 * Plays a voice sample. If it can't, asks the server why (bad key, no network…), since an audio
 * element only says "error".
 */
export async function playSample(
  url: string,
  on: { onPlaying?: () => void; onEnded?: () => void; onError: (message: string) => void },
): Promise<HTMLAudioElement> {
  const a = new Audio(url);
  let failed = false;
  const fail = async () => {
    if (failed) return;
    failed = true;
    const why = await fetch(url)
      .then(async (r) => (r.ok ? null : ((await r.json()) as { error?: string }).error))
      .catch(() => 'Couldn’t reach the app server. Is it still running?');
    on.onError(why ?? "Couldn't play the sample. Check your output device and volume.");
  };
  a.onplaying = () => on.onPlaying?.();
  a.onended = () => on.onEnded?.();
  a.onerror = () => void fail();
  await a.play().catch(() => void fail());
  return a;
}

function CheckRow({
  icon,
  title,
  text,
  done,
  problem = false,
  below,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  done: boolean;
  problem?: boolean;
  below?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-control border border-line bg-panel px-5 py-4">
      <div className="flex items-center gap-4">
        <div
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-full transition-colors',
            done
              ? 'bg-success/15 text-success'
              : problem
                ? 'bg-danger/15 text-danger'
                : 'bg-raised text-muted',
          )}
          aria-hidden
        >
          {done ? <Check size={18} /> : problem ? <TriangleAlert size={18} /> : icon}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{title}</p>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted" role={problem ? 'alert' : undefined}>
            {text}
          </p>
        </div>
        {children}
      </div>
      {below}
    </div>
  );
}
