import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Keyboard, PanelRightClose, PanelRightOpen, SendHorizontal, VolumeX } from 'lucide-react';
import { Badge, Button, EmptyState, Kbd, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';
import { matchesShortcut } from '@/lib/shortcut';
import { useInterview } from '@/features/interview/useInterview';
import { usePushToTalk } from '@/features/interview/usePushToTalk';
import type { InterviewSnapshot } from '@/features/interview/client';
import { Orb } from '@/features/interview/components/Orb';
import { MicButton } from '@/features/interview/components/MicButton';
import { TranscriptPanel } from '@/features/interview/components/TranscriptPanel';
import { LatencyOverlay } from '@/features/interview/components/LatencyOverlay';
import { MicPermission, MicPicker } from '@/features/interview/components/MicSetup';

const TRANSCRIPT_KEY = 'ip.transcriptOpen';

/** The interview room (focus mode, no sidebar). Phase 1: free-form voice conversation. */
export default function InterviewRoom() {
  const { id = 'test' } = useParams();
  const { client, snap, settings, setMicDevice } = useInterview(id);
  const ptt = settings?.pttKey ?? 'Alt+Space';
  usePushToTalk(client, ptt);

  const [showTranscript, setShowTranscript] = useState(() => localStorage.getItem(TRANSCRIPT_KEY) !== '0');
  useEffect(() => localStorage.setItem(TRANSCRIPT_KEY, showTranscript ? '1' : '0'), [showTranscript]);

  const [showLatency, setShowLatency] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (matchesShortcut(e, 'Meta+Shift+L')) {
        e.preventDefault();
        setShowLatency((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (snap.connection === 'missing') {
    return (
      <EmptyState
        className="h-full"
        title="Interview not found"
        description="This interview doesn't exist (anymore)."
        action={
          <Link to="/">
            <Button>Back to dashboard</Button>
          </Link>
        }
      />
    );
  }

  const { phase } = snap;
  const micReady = snap.mic === 'ready';

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-line px-5">
        <Link to="/">
          <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />}>
            Leave
          </Button>
        </Link>
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium">{id === 'test' ? 'Practice room' : 'Interview'}</span>
          <ConnectionBadge state={snap.connection} />
        </div>
        <Tooltip content={showTranscript ? 'Hide transcript' : 'Show transcript'}>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Toggle transcript"
            onClick={() => setShowTranscript((v) => !v)}
            icon={showTranscript ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          />
        </Tooltip>
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="relative flex min-w-0 flex-1 flex-col items-center justify-center gap-8 px-8 pb-10">
          <Orb client={client} phase={phase} />

          <div className="flex min-h-28 w-full max-w-2xl flex-col items-center justify-start gap-3 text-center">
            <StatusLine snap={snap} ptt={ptt} onStop={() => client?.stopSpeaking()} />
            <Caption snap={snap} />
          </div>

          {micReady ? (
            <div className="flex flex-col items-center gap-2">
              <MicButton
                client={client}
                phase={phase}
                recordingSince={snap.recordingSince}
                disabled={snap.connection !== 'open'}
              />
              <MicPicker
                ready={micReady}
                value={settings?.micDeviceId ?? null}
                onChange={(v) => void setMicDevice(v)}
              />
            </div>
          ) : (
            <MicPermission state={snap.mic} onEnable={() => void client?.enableMic()} />
          )}

          <TypeInstead
            disabled={snap.connection !== 'open' || phase === 'recording'}
            onSend={(t) => client?.sendText(t) ?? Promise.resolve(false)}
          />
        </main>

        <aside
          className={cn(
            'flex shrink-0 flex-col border-l border-line bg-panel/50 transition-[width,opacity] duration-200 ease-out-soft',
            showTranscript ? 'w-[380px] opacity-100' : 'w-0 overflow-hidden opacity-0',
          )}
        >
          <div className="flex h-12 shrink-0 items-center border-b border-line px-6 text-xs font-medium uppercase tracking-wider text-faint">
            Transcript
          </div>
          <TranscriptPanel turns={snap.transcript} streaming={snap.streaming} />
        </aside>
      </div>

      {showLatency && <LatencyOverlay metrics={snap.metrics} onClose={() => setShowLatency(false)} />}
    </div>
  );
}

function ConnectionBadge({ state }: { state: InterviewSnapshot['connection'] }) {
  if (state === 'open')
    return (
      <Badge tone="success" dot>
        Live
      </Badge>
    );
  if (state === 'reconnecting')
    return (
      <Badge tone="warning" dot>
        Reconnecting…
      </Badge>
    );
  return <Badge dot>Connecting…</Badge>;
}

function StatusLine({ snap, ptt, onStop }: { snap: InterviewSnapshot; ptt: string; onStop: () => void }) {
  const firstTurn = snap.transcript.length === 0;
  const text: Record<InterviewSnapshot['phase'], React.ReactNode> = {
    idle: (
      <>
        {firstTurn ? 'Say hello to start' : 'Your turn'} · press{' '}
        <Kbd combo={ptt} className="mx-1 align-middle" /> to talk
      </>
    ),
    recording: (
      <>
        Listening · <Kbd combo={ptt} className="mx-1 align-middle" /> to send ·{' '}
        <Kbd combo="Escape" className="mx-1 align-middle" /> to cancel
      </>
    ),
    transcribing: 'Transcribing…',
    thinking: 'Interviewer is thinking…',
    speaking: (
      <span className="inline-flex items-center gap-3">
        Interviewer is speaking
        <Button variant="ghost" size="sm" icon={<VolumeX size={14} />} onClick={onStop}>
          Stop
        </Button>
      </span>
    ),
  };
  return (
    <p
      className={cn(
        'flex h-8 items-center text-sm',
        snap.phase === 'recording' ? 'text-danger' : 'text-muted',
      )}
    >
      {text[snap.phase]}
    </p>
  );
}

/** Live captions: what you're saying while recording, the interviewer's words while it speaks. */
function Caption({ snap }: { snap: InterviewSnapshot }) {
  const live = snap.phase === 'recording' || snap.phase === 'transcribing';
  const text = live ? snap.partial : snap.streaming ? snap.streaming.text.slice(0, snap.streaming.shown) : '';
  return (
    <p
      aria-live="polite"
      className={cn(
        'line-clamp-4 max-w-2xl text-balance text-[19px] leading-relaxed transition-colors',
        live ? 'text-muted italic' : 'text-fg',
      )}
    >
      {text}
    </p>
  );
}

function TypeInstead({
  disabled,
  onSend,
}: {
  disabled: boolean;
  onSend: (text: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="absolute bottom-6 inline-flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-xs text-faint transition-colors hover:text-muted"
      >
        <Keyboard size={14} /> Type instead
      </button>
    );
  }
  const submit = async () => {
    if (await onSend(text)) setText('');
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="absolute bottom-6 flex w-full max-w-xl animate-slide-up items-center gap-2 rounded-control border border-line bg-raised p-1.5 pl-4 shadow-raised focus-within:border-accent/50"
    >
      <input
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && (setOpen(false), e.stopPropagation())}
        placeholder="Type your answer and press Enter"
        className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-faint"
      />
      <Button
        type="submit"
        variant="primary"
        size="sm"
        disabled={disabled || !text.trim()}
        aria-label="Send"
        icon={<SendHorizontal size={14} />}
      />
    </form>
  );
}
