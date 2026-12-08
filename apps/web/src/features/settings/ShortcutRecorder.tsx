import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, Kbd } from '@/components/ui';
import { comboFromEvent, shortcutConflict } from '@/features/interview/shortcuts';

/** Push-to-talk rebinding (F7.2): press the new combo; conflicts are explained, not saved. */
export function ShortcutRecorder({ value, onChange }: { value: string; onChange: (combo: string) => void }) {
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState<{ combo: string; why: string } | null>(null);

  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape' && !e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
        setRecording(false);
        return;
      }
      const combo = comboFromEvent(e);
      if (!combo) return; // a lone modifier: wait for the key
      const why = shortcutConflict(combo);
      setRecording(false);
      if (why) setProblem({ combo, why });
      else {
        setProblem(null);
        onChange(combo);
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [recording, onChange]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <div
          className="flex h-10 min-w-36 items-center rounded-control border border-line bg-raised px-3"
          aria-live="polite"
        >
          {recording ? (
            <span className="text-sm text-accent">Press the new shortcut…</span>
          ) : (
            <Kbd combo={value} />
          )}
        </div>
        <Button size="sm" variant={recording ? 'ghost' : 'secondary'} onClick={() => setRecording((r) => !r)}>
          {recording ? 'Cancel' : 'Change'}
        </Button>
        {value !== 'Alt+Space' && !recording && (
          <Button size="sm" variant="ghost" onClick={() => (setProblem(null), onChange('Alt+Space'))}>
            Reset
          </Button>
        )}
      </div>
      {recording && <p className="text-xs text-faint">Esc cancels.</p>}
      {problem && (
        <p role="alert" className="flex items-start gap-2 text-[13px] text-warning">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            <Kbd combo={problem.combo} className="mr-1 align-middle" /> can’t be used: {problem.why}
          </span>
        </p>
      )}
    </div>
  );
}
