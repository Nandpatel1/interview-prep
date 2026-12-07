import { useEffect, useState } from 'react';
import { MicOff, ShieldCheck } from 'lucide-react';
import { listMics } from '@/audio/mic';
import { Button, Select } from '@/components/ui';
import type { MicState } from '../client';

/** Shown before the mic is enabled, or when access failed (F1.1). */
export function MicPermission({ state, onEnable }: { state: MicState; onEnable: () => void }) {
  const problem =
    state === 'denied'
      ? {
          title: 'Microphone access is blocked',
          body: 'Click the icon at the left of the address bar, set Microphone to Allow, then reload this page. On macOS also check System Settings → Privacy & Security → Microphone.',
        }
      : state === 'no-device'
        ? { title: 'No microphone found', body: 'Plug in or select a microphone, then try again.' }
        : state === 'unsupported'
          ? { title: 'This browser can’t record audio', body: 'Use a recent Chrome or Safari.' }
          : state === 'unknown'
            ? null
            : {
                title: 'Couldn’t start the microphone',
                body: 'Check that no other app is using it, then try again.',
              };

  return (
    <div className="flex max-w-md animate-slide-up flex-col items-center gap-4 rounded-card border border-line bg-panel/80 px-7 py-6 text-center">
      <div className={problem ? 'text-danger' : 'text-accent'}>
        {problem ? <MicOff size={22} /> : <ShieldCheck size={22} />}
      </div>
      <div>
        <p className="text-[15px] font-medium">{problem?.title ?? 'Turn on your microphone'}</p>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          {problem?.body ??
            'The mic stays ready while you’re in this room so you can answer instantly. Audio is only sent while you’re recording, to Deepgram for transcription.'}
        </p>
      </div>
      <Button variant="primary" onClick={onEnable}>
        {problem ? 'Try again' : 'Enable microphone'}
      </Button>
    </div>
  );
}

export function MicPicker({
  value,
  onChange,
  ready,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  ready: boolean;
}) {
  const [mics, setMics] = useState<{ deviceId: string; label: string }[]>([]);
  useEffect(() => {
    if (!ready) return;
    const load = () => void listMics().then(setMics);
    load();
    navigator.mediaDevices.addEventListener('devicechange', load);
    return () => navigator.mediaDevices.removeEventListener('devicechange', load);
  }, [ready]);
  if (!ready || mics.length === 0) return null;
  return (
    <Select
      ariaLabel="Microphone"
      value={value ?? 'default'}
      onChange={(v) => onChange(v === 'default' ? null : v)}
      className="h-8 min-w-0 max-w-56 border-transparent bg-transparent text-xs text-muted hover:border-line"
      options={[
        { value: 'default', label: 'System default mic' },
        ...mics.filter((m) => m.deviceId !== 'default').map((m) => ({ value: m.deviceId, label: m.label })),
      ]}
    />
  );
}
