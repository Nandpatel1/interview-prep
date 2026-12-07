import { useEffect, useRef, useState } from 'react';
import { Check, Mic, Volume2 } from 'lucide-react';
import { MicCapture } from '@/audio/mic';
import { unlockAudio } from '@/audio/context';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui';

/** Speak and see the level meter (F2.1 step 3). Nothing is recorded or sent. */
export function MicCheck({ deviceId, onOk }: { deviceId: string | null; onOk: () => void }) {
  const [state, setState] = useState<'idle' | 'on' | 'error'>('idle');
  const [heard, setHeard] = useState(false);
  const mic = useRef<MicCapture | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const okRef = useRef(onOk);
  useEffect(() => {
    okRef.current = onOk;
  }, [onOk]);

  useEffect(() => () => mic.current?.close(), []);

  useEffect(() => {
    if (state !== 'on') return;
    let raf = 0;
    let loud = 0;
    const loop = () => {
      const level = Math.min(1, (mic.current?.level() ?? 0) * 6);
      if (bar.current) bar.current.style.transform = `scaleX(${Math.max(0.02, level)})`;
      if (level > 0.25 && ++loud === 8) {
        setHeard(true);
        okRef.current();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [state]);

  const start = async () => {
    await unlockAudio();
    mic.current ??= new MicCapture(() => {});
    try {
      await mic.current.open(deviceId);
      setState('on');
    } catch {
      setState('error');
    }
  };

  return (
    <CheckRow
      icon={<Mic size={18} />}
      title="Microphone"
      done={heard}
      text={
        state === 'error'
          ? "Couldn't open the microphone. Check the browser's permission for this site."
          : state === 'on'
            ? heard
              ? 'Sounds good.'
              : 'Say a few words…'
            : 'Speak and watch the level move.'
      }
    >
      {state === 'on' ? (
        <div className="h-2 w-40 overflow-hidden rounded-full bg-raised">
          <div
            ref={bar}
            className={cn(
              'h-full origin-left rounded-full transition-transform duration-75',
              heard ? 'bg-success' : 'bg-accent',
            )}
          />
        </div>
      ) : (
        <Button size="sm" onClick={() => void start()}>
          {state === 'error' ? 'Try again' : 'Test mic'}
        </Button>
      )}
    </CheckRow>
  );
}

/** Plays a short sample in the interviewer's voice (F2.1 step 3). */
export function SoundCheck({ onOk }: { onOk: () => void }) {
  const [state, setState] = useState<'idle' | 'loading' | 'playing' | 'done' | 'error'>('idle');
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);

  const play = async () => {
    await unlockAudio();
    setState('loading');
    audio.current?.pause();
    const a = new Audio(api.voiceSampleUrl());
    audio.current = a;
    a.onplaying = () => setState('playing');
    a.onended = () => {
      setState('done');
      onOk();
    };
    a.onerror = () => setState('error');
    await a.play().catch(() => setState('error'));
  };

  return (
    <CheckRow
      icon={<Volume2 size={18} />}
      title="Sound"
      done={state === 'done'}
      text={
        state === 'error'
          ? "Couldn't play the sample. Check your connection and output device."
          : state === 'done'
            ? 'You heard the interviewer.'
            : 'Play a short sample of the interviewer’s voice.'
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

function CheckRow({
  icon,
  title,
  text,
  done,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  done: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 rounded-control border border-line bg-panel px-5 py-4">
      <div
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-full transition-colors',
          done ? 'bg-success/15 text-success' : 'bg-raised text-muted',
        )}
      >
        {done ? <Check size={18} /> : icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-0.5 text-[13px] text-muted">{text}</p>
      </div>
      {children}
    </div>
  );
}
