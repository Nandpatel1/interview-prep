import { useEffect, useRef, useState } from 'react';
import { Check, Pause, Play } from 'lucide-react';
import { VOICE_SPEED, VOICES } from '@ip/shared';
import { unlockAudio } from '@/audio/context';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Spinner, useToast } from '@/components/ui';
import { playSample } from '@/features/setup/ReadyCheck';

/** Voice list with ▶ previews, and the speaking speed (F7.2). */
export function VoicePicker({
  voice,
  speed,
  onVoice,
  onSpeed,
}: {
  voice: string;
  speed: number;
  onVoice: (id: string) => void;
  onSpeed: (speed: number) => void;
}) {
  const toast = useToast();
  const [playing, setPlaying] = useState<{ id: string; loading: boolean } | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  // The slider's value while dragging; null = showing the saved speed.
  const [draft, setDraft] = useState<number | null>(null);
  const draftSpeed = draft ?? speed;
  const commit = () => {
    if (draft !== null && draft !== speed) onSpeed(draft);
    setDraft(null);
  };
  useEffect(() => () => audio.current?.pause(), []);

  const preview = async (id: string, s = draftSpeed) => {
    audio.current?.pause();
    if (playing?.id === id && !playing.loading) {
      setPlaying(null);
      return;
    }
    await unlockAudio();
    setPlaying({ id, loading: true });
    audio.current = await playSample(api.voiceSampleUrl({ voice: id, speed: s }), {
      onPlaying: () => setPlaying({ id, loading: false }),
      onEnded: () => setPlaying(null),
      onError: (message) => {
        setPlaying(null);
        toast.show({ tone: 'danger', title: message });
      },
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div role="radiogroup" aria-label="Interviewer voice" className="grid gap-2 sm:grid-cols-2">
        {VOICES.map((v) => {
          const selected = v.id === voice;
          const state = playing?.id === v.id ? (playing.loading ? 'loading' : 'playing') : 'idle';
          return (
            <div
              key={v.id}
              className={cn(
                'flex items-center gap-3 rounded-control border px-3 py-2.5 transition-colors',
                selected ? 'border-accent/60 bg-accent/10' : 'border-line bg-raised hover:border-line-strong',
              )}
            >
              <button
                type="button"
                onClick={() => void preview(v.id)}
                aria-label={state === 'playing' ? `Stop ${v.label}` : `Play a sample of ${v.label}`}
                className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line-strong bg-panel text-fg transition-colors hover:border-accent/60"
              >
                {state === 'loading' ? (
                  <Spinner size={14} />
                ) : state === 'playing' ? (
                  <Pause size={13} fill="currentColor" />
                ) : (
                  <Play size={13} fill="currentColor" className="translate-x-px" />
                )}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onVoice(v.id)}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{v.label}</span>
                  <span className="block truncate text-xs text-muted">{v.note}</span>
                </span>
                {selected && <Check size={16} className="shrink-0 text-accent" aria-hidden />}
              </button>
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <label htmlFor="voice-speed" className="text-sm font-medium">
            Speaking speed
          </label>
          <span className="font-mono text-sm tabular-nums text-muted">{draftSpeed.toFixed(2)}×</span>
        </div>
        <input
          id="voice-speed"
          type="range"
          min={VOICE_SPEED.min}
          max={VOICE_SPEED.max}
          step={VOICE_SPEED.step}
          value={draftSpeed}
          onChange={(e) => setDraft(Number(e.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          className="w-full accent-[var(--color-accent)]"
        />
        <div className="relative flex h-4 justify-between text-xs text-faint">
          <span>Slower</span>
          {/* Sits under 1.0×, which is not the middle of Aura-2's 0.7–1.5 range. */}
          <button
            type="button"
            className="absolute -translate-x-1/2 cursor-pointer hover:text-muted"
            style={{ left: `${((1 - VOICE_SPEED.min) / (VOICE_SPEED.max - VOICE_SPEED.min)) * 100}%` }}
            onClick={() => (setDraft(null), onSpeed(1))}
          >
            Normal
          </button>
          <span>Faster</span>
        </div>
        <button
          type="button"
          onClick={() => void preview(voice)}
          className="mt-1 w-fit cursor-pointer text-[13px] text-accent hover:underline"
        >
          Hear it at this speed
        </button>
      </div>
    </div>
  );
}
