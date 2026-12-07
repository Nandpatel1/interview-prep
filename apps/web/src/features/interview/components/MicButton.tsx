import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Spinner } from '@/components/ui';
import type { InterviewClient, Phase } from '../client';

function useElapsed(since: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [since]);
  if (!since) return '0:00';
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The big push-to-talk button (F1.2), with a live input-level ring while recording (F1.1). */
export function MicButton({
  client,
  phase,
  recordingSince,
  disabled,
}: {
  client: InterviewClient | null;
  phase: Phase;
  recordingSince: number | null;
  disabled?: boolean;
}) {
  const ring = useRef<HTMLSpanElement>(null);
  const recording = phase === 'recording';
  const elapsed = useElapsed(recordingSince);

  useEffect(() => {
    if (!recording) return;
    let raf = 0;
    let smooth = 0;
    const loop = () => {
      const lvl = Math.min(1, (client?.mic.level() ?? 0) * 5);
      smooth += (lvl - smooth) * 0.3;
      if (ring.current) ring.current.style.transform = `scale(${1 + smooth * 0.45})`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [client, recording]);

  return (
    <div className="flex flex-col items-center gap-3">
      <button
        type="button"
        disabled={disabled || phase === 'transcribing'}
        onClick={() => void client?.togglePtt()}
        aria-label={recording ? 'Stop and send' : 'Start talking'}
        aria-pressed={recording}
        className={cn(
          'relative flex size-[76px] cursor-pointer items-center justify-center rounded-full transition-colors duration-200',
          'disabled:cursor-not-allowed disabled:opacity-50',
          recording
            ? 'bg-danger text-white shadow-[0_10px_40px_-8px_rgb(255_107_107/0.7)]'
            : 'border border-line-strong bg-raised text-fg shadow-raised hover:border-accent/60 hover:bg-hover',
        )}
      >
        {recording && (
          <>
            <span
              ref={ring}
              className="absolute inset-0 rounded-full bg-danger/35 transition-transform duration-75"
            />
            <span className="absolute inset-0 animate-ping rounded-full bg-danger/20 [animation-duration:1.6s]" />
          </>
        )}
        <span className="relative">
          {phase === 'transcribing' ? (
            <Spinner size={22} />
          ) : recording ? (
            <Square size={20} fill="currentColor" />
          ) : (
            <Mic size={26} strokeWidth={1.75} />
          )}
        </span>
      </button>
      <span
        className={cn('h-4 font-mono text-xs tabular-nums', recording ? 'text-danger' : 'text-transparent')}
      >
        {elapsed}
      </span>
    </div>
  );
}
