import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';
import type { InterviewClient, Phase } from '../client';

/**
 * The interviewer orb (F1.6): breathes when idle, shimmers while thinking, and pulses with the
 * real output level while speaking. Levels are written straight to a CSS variable from a rAF
 * loop, so React doesn't re-render 60 times a second.
 */
export function Orb({ client, phase }: { client: InterviewClient | null; phase: Phase }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    let smooth = 0;
    const loop = () => {
      const raw =
        phase === 'speaking'
          ? (client?.player.level() ?? 0) * 4
          : phase === 'recording'
            ? (client?.mic.level() ?? 0) * 3
            : 0;
      const target = Math.min(1, raw);
      smooth += (target - smooth) * (target > smooth ? 0.45 : 0.12); // fast attack, slow release
      ref.current?.style.setProperty('--lvl', smooth.toFixed(3));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [client, phase]);

  return (
    <div
      ref={ref}
      className="relative flex size-56 items-center justify-center"
      style={{ ['--lvl' as string]: 0 }}
    >
      {/* glow */}
      <div
        className={cn(
          'absolute inset-0 rounded-full blur-3xl transition-opacity duration-500',
          phase === 'recording' ? 'bg-danger/15' : 'bg-accent/20',
          phase === 'idle' ? 'opacity-60' : 'opacity-100',
        )}
        style={{ transform: 'scale(calc(0.85 + var(--lvl) * 0.5))' }}
      />
      {/* thinking shimmer ring */}
      <div
        className={cn(
          'absolute size-44 rounded-full transition-opacity duration-300',
          phase === 'thinking' || phase === 'transcribing' ? 'animate-spin opacity-100' : 'opacity-0',
        )}
        style={{
          animationDuration: '2.4s',
          background:
            'conic-gradient(from 0deg, transparent 0%, rgb(124 156 255 / 0.55) 25%, transparent 50%)',
          mask: 'radial-gradient(circle, transparent 62%, black 64%, black 70%, transparent 72%)',
        }}
      />
      {/* core */}
      <div
        className={cn(
          'relative size-32 rounded-full transition-[filter] duration-300',
          phase === 'idle' && 'animate-[breathe_4.5s_ease-in-out_infinite]',
          phase === 'recording' && 'brightness-75 saturate-50',
        )}
        style={{
          transform: phase === 'idle' ? undefined : 'scale(calc(1 + var(--lvl) * 0.22))',
          transition: 'transform 60ms linear',
          background:
            'radial-gradient(circle at 34% 28%, #b7c8ff 0%, #7c9cff 38%, #4d63c4 70%, #27305f 100%)',
          boxShadow:
            '0 0 0 1px rgb(155 179 255 / 0.25), 0 20px 60px -10px rgb(124 156 255 / 0.55), inset 0 -10px 30px rgb(10 14 40 / 0.5)',
        }}
      />
    </div>
  );
}
