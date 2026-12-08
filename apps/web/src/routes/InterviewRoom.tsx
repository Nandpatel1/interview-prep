import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Keyboard,
  MessagesSquare,
  Pause,
  Play,
  SendHorizontal,
  Square,
  VolumeX,
} from 'lucide-react';
import type { InterviewInfo } from '@ip/shared';
import {
  Badge,
  Button,
  Dialog,
  DialogClose,
  EmptyState,
  Kbd,
  Spinner,
  SplitView,
  Tooltip,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { matchesShortcut } from '@/lib/shortcut';
import { useInterview } from '@/features/interview/useInterview';
import { usePushToTalk } from '@/features/interview/usePushToTalk';
import type { InterviewClient, InterviewSnapshot } from '@/features/interview/client';
import { Orb } from '@/features/interview/components/Orb';
import { MicButton } from '@/features/interview/components/MicButton';
import { TranscriptPanel } from '@/features/interview/components/TranscriptPanel';
import { LatencyOverlay } from '@/features/interview/components/LatencyOverlay';
import { MicPermission, MicPicker } from '@/features/interview/components/MicSetup';
import { LEVEL_LABELS, TYPE_INFO } from '@/features/setup/types';
import { DEFAULT_WORKSPACE_SIZE, useWorkspaceLayout } from '@/features/workspace/layout';
import { WorkspacePane } from '@/features/workspace/WorkspacePane';
import { AfterInterview } from '@/features/report/AfterInterview';

const TRANSCRIPT_KEY = 'ip.transcriptOpen';

type RoomMode = 'interview' | 'debrief' | 'over';

/** The interview room (F2.11): focus mode, no sidebar. */
export default function InterviewRoom() {
  const { id = 'test' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const navState = location.state as { autostart?: boolean; debrief?: boolean } | null;
  const autostart = navState?.autostart === true;
  const wantDebrief = navState?.debrief === true;
  const { client, snap, settings, setMicDevice } = useInterview(id);
  const ptt = settings?.pttKey ?? 'Alt+Space';
  usePushToTalk(client, ptt);

  const [showTranscript, setShowTranscript] = useState(() => localStorage.getItem(TRANSCRIPT_KEY) === '1');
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

  const status = snap.interview?.status;
  const notStarted =
    status === 'setup' ||
    (status === 'connecting' && snap.transcript.length === 0 && snap.phase === 'idle' && !snap.streaming);

  // Coming straight from the setup screen: begin without another click (audio is unlocked).
  const autoBegun = useRef(false);
  useEffect(() => {
    if (!client || !autostart || autoBegun.current || snap.connection !== 'open' || status !== 'setup')
      return;
    autoBegun.current = true;
    void client.begin();
    // Don't auto-begin again on reload (no user gesture then, so audio would be blocked).
    void navigate(location.pathname, { replace: true, state: null });
  }, [client, autostart, snap.connection, status, navigate, location.pathname]);

  // "Discuss with interviewer" on the report page lands here and starts the discussion (F4.4).
  const debriefBegun = useRef(false);
  useEffect(() => {
    if (!client || !wantDebrief || debriefBegun.current || snap.connection !== 'open') return;
    if (status !== 'report' && status !== 'closed') return;
    debriefBegun.current = true;
    void client.startDebrief();
    void navigate(location.pathname, { replace: true, state: null });
  }, [client, wantDebrief, snap.connection, status, navigate, location.pathname]);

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

  if (!snap.interview || !client) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    );
  }

  const iv = snap.interview;
  const { phase } = snap;
  const debrief = status === 'debrief';
  const over = status === 'evaluating' || status === 'report' || status === 'closed';
  const mode: RoomMode = debrief ? 'debrief' : over ? 'over' : 'interview';
  // F4.1: the room changes only once the closing line has finished playing.
  const showAfter = over && phase !== 'speaking';
  const micReady = snap.mic === 'ready';
  const interviewing = status === 'live' || status === 'connecting';
  const canTalk = interviewing || debrief;

  return (
    <div className="flex h-full flex-col">
      <TopBar client={client} snap={snap} interview={iv} mode={mode} notStarted={notStarted} />

      {showAfter ? (
        // The workspace and board stay viewable (read-only) next to the summary.
        <RoomLayout interview={iv} snap={snap} client={client} readOnly>
          <AfterInterview
            interview={iv}
            evaluation={snap.evaluation}
            onStartDebrief={() => void client.startDebrief()}
          />
        </RoomLayout>
      ) : (
        <RoomLayout
          interview={iv}
          snap={snap}
          client={client}
          readOnly={debrief || over}
          canShare={!notStarted && interviewing}
        >
          <>
            <div className="flex w-full flex-1 flex-col items-center justify-center gap-8 pt-6">
              <Orb client={client} phase={phase} />

              <div className="flex min-h-28 w-full max-w-2xl flex-col items-center justify-start gap-3 text-center">
                {notStarted ? (
                  <BeginPrompt
                    starting={autostart && status === 'setup'}
                    micReady={micReady}
                    onBegin={() => void client.begin()}
                    disabled={snap.connection !== 'open'}
                  />
                ) : (
                  <>
                    <StatusLine snap={snap} ptt={ptt} onStop={() => client.stopSpeaking()} />
                    <Caption snap={snap} />
                  </>
                )}
              </div>

              {!notStarted &&
                (micReady ? (
                  <div className="flex flex-col items-center gap-2">
                    <MicButton
                      client={client}
                      phase={phase}
                      recordingSince={snap.recordingSince}
                      disabled={snap.connection !== 'open' || !canTalk}
                    />
                    <MicPicker
                      ready={micReady}
                      value={settings?.micDeviceId ?? null}
                      onChange={(v) => void setMicDevice(v)}
                    />
                  </div>
                ) : (
                  <MicPermission state={snap.mic} onEnable={() => void client.enableMic()} />
                ))}
            </div>

            <div className="flex w-full max-w-2xl flex-col items-center gap-3 pb-6">
              {!notStarted && canTalk && (
                <TypeInstead
                  disabled={snap.connection !== 'open' || phase === 'recording'}
                  onSend={(t) => client.sendText(t)}
                />
              )}
              <TranscriptDrawer
                open={showTranscript}
                onToggle={() => setShowTranscript((v) => !v)}
                snap={snap}
              />
            </div>
          </>
        </RoomLayout>
      )}

      {showLatency && <LatencyOverlay metrics={snap.metrics} onClose={() => setShowLatency(false)} />}
    </div>
  );
}

// ---- layout ---------------------------------------------------------------------------------

/** Conversation on the left, Board / Your workspace on the right (F3.1). */
function RoomLayout({
  interview,
  snap,
  client,
  canShare = false,
  readOnly = false,
  children,
}: {
  interview: InterviewInfo;
  snap: InterviewSnapshot;
  client: InterviewClient;
  canShare?: boolean;
  readOnly?: boolean;
  children: React.ReactNode;
}) {
  const ws = useWorkspaceLayout(interview.id, interview.config);
  return (
    <div className="relative flex min-h-0 flex-1">
      <SplitView
        size={ws.size}
        onSize={ws.setSize}
        defaultSize={DEFAULT_WORKSPACE_SIZE}
        collapsed={ws.collapsed}
        label="Resize conversation and workspace"
        left={
          <main className="@container relative flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-8">
            {children}
          </main>
        }
        right={
          <WorkspacePane
            interviewId={interview.id}
            config={interview.config}
            board={snap.board}
            seeded={snap.seeded}
            mode={ws.mode}
            tab={ws.tab}
            collapsed={ws.collapsed}
            onChange={ws.update}
            readOnly={readOnly}
            canShare={canShare && snap.connection === 'open'}
            onShare={() => client.share()}
          />
        }
      />
      {interview.status === 'paused' && <PausedOverlay onResume={() => client.resume()} />}
    </div>
  );
}

// ---- top bar --------------------------------------------------------------------------------

function TopBar({
  client,
  snap,
  interview,
  mode,
  notStarted,
}: {
  client: InterviewClient;
  snap: InterviewSnapshot;
  interview: InterviewInfo;
  mode: RoomMode;
  notStarted: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  const { config, status } = interview;
  const title = config.playground
    ? 'Practice room'
    : `${TYPE_INFO[config.type].label}${config.tech ? ` · ${config.tech}` : ''}`;

  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-line px-5">
      <div className="flex min-w-0 items-center gap-3">
        <Tooltip content="Back to dashboard (the interview stays open)">
          <Link to="/" aria-label="Back to dashboard">
            <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />} />
          </Link>
        </Tooltip>
        <span className="truncate text-sm font-medium">{title}</span>
        {!config.playground && <Badge>{LEVEL_LABELS[config.level]}</Badge>}
        {mode === 'debrief' && (
          <Badge tone="accent">
            <MessagesSquare size={12} /> Discussion
          </Badge>
        )}
        {snap.connection !== 'open' && (
          <Badge tone="warning" dot>
            {snap.connection === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
          </Badge>
        )}
      </div>

      {mode === 'debrief' && (
        <Button variant="secondary" size="sm" icon={<Square size={12} />} onClick={() => client.endDebrief()}>
          End discussion
        </Button>
      )}

      {mode === 'interview' && (
        <div className="flex items-center gap-2">
          <Timer client={client} snap={snap} />
          {status === 'paused' ? (
            <Button variant="ghost" size="sm" icon={<Play size={14} />} onClick={() => client.resume()}>
              Resume
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              icon={<Pause size={14} />}
              disabled={status !== 'live'}
              onClick={() => client.pause()}
            >
              Pause
            </Button>
          )}
          <Dialog
            open={confirm}
            onOpenChange={setConfirm}
            title="End now?"
            description="You'll get your score next."
            trigger={
              <Button
                variant="danger"
                size="sm"
                icon={<Square size={12} />}
                disabled={notStarted || status === 'wrapping'}
              >
                {status === 'wrapping' ? 'Wrapping up…' : 'End interview'}
              </Button>
            }
            footer={
              <>
                <DialogClose asChild>
                  <Button variant="ghost">Keep going</Button>
                </DialogClose>
                <Button
                  variant="danger"
                  onClick={() => {
                    setConfirm(false);
                    client.end();
                  }}
                >
                  End interview
                </Button>
              </>
            }
          />
        </div>
      )}
    </header>
  );
}

/** Quiet elapsed / planned timer; amber in the last 20% (F2.6). */
function Timer({ client, snap }: { client: InterviewClient; snap: InterviewSnapshot }) {
  const [, force] = useState(0);
  const running = snap.clock?.running ?? false;
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => force((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [running]);
  if (!snap.clock) return null;
  const elapsed = client.elapsedMs();
  const planned = snap.clock.plannedMs;
  const late = elapsed >= planned * 0.8;
  const fmt = (ms: number) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  return (
    <span
      aria-label="Interview time"
      className={cn(
        'mr-2 font-mono text-[13px] tabular-nums transition-colors',
        late ? 'text-warning' : 'text-muted',
        !running && 'opacity-60',
      )}
    >
      {fmt(elapsed)} <span className="text-faint">/ {fmt(planned)}</span>
    </span>
  );
}

// ---- states ---------------------------------------------------------------------------------

function BeginPrompt({
  starting,
  micReady,
  onBegin,
  disabled,
}: {
  starting: boolean;
  micReady: boolean;
  onBegin: () => void;
  disabled: boolean;
}) {
  if (starting) return <p className="text-sm text-muted">Starting…</p>;
  return (
    <div className="flex animate-fade-in flex-col items-center gap-4">
      <p className="text-[19px] text-fg">Ready when you are.</p>
      <p className="max-w-md text-sm text-muted">
        The interviewer opens as soon as you begin.
        {!micReady && ' Your browser will ask for the microphone.'}
      </p>
      <Button variant="primary" size="lg" onClick={onBegin} disabled={disabled}>
        Begin interview
      </Button>
    </div>
  );
}

function PausedOverlay({ onResume }: { onResume: () => void }) {
  return (
    <div className="absolute inset-0 z-10 flex animate-fade-in flex-col items-center justify-center gap-5 bg-bg/80 backdrop-blur-sm">
      <Pause size={28} className="text-muted" />
      <div className="text-center">
        <p className="text-lg font-semibold tracking-tight">Paused</p>
        <p className="mt-1 text-sm text-muted">The clock is stopped and the mic is off.</p>
      </div>
      <Button variant="primary" icon={<Play size={16} />} onClick={onResume}>
        Resume
      </Button>
    </div>
  );
}

// ---- conversation ---------------------------------------------------------------------------

function StatusLine({ snap, ptt, onStop }: { snap: InterviewSnapshot; ptt: string; onStop: () => void }) {
  const wrapping = snap.interview?.status === 'wrapping';
  const text: Record<InterviewSnapshot['phase'], React.ReactNode> = {
    idle: wrapping ? (
      'Wrapping up…'
    ) : (
      <>
        Your turn · press <Kbd combo={ptt} className="mx-1 align-middle" /> to talk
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
    speaking: wrapping ? (
      'Interviewer is wrapping up'
    ) : (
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

function TranscriptDrawer({
  open,
  onToggle,
  snap,
}: {
  open: boolean;
  onToggle: () => void;
  snap: InterviewSnapshot;
}) {
  return (
    <div className="flex w-full flex-col items-center">
      <button
        onClick={onToggle}
        aria-expanded={open}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs text-faint transition-colors hover:text-muted"
      >
        {open ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        {open ? 'Hide transcript' : 'Show transcript'}
        {!open && snap.transcript.length > 0 && (
          <span className="text-faint">· {snap.transcript.length}</span>
        )}
      </button>
      {open && (
        <div className="mt-2 flex max-h-[30vh] w-full animate-slide-up flex-col rounded-card border border-line bg-panel/60">
          <TranscriptPanel turns={snap.transcript} streaming={snap.streaming} />
        </div>
      )}
    </div>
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
        className="inline-flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-xs text-faint transition-colors hover:text-muted"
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
      className="flex w-full max-w-xl animate-slide-up items-center gap-2 rounded-control border border-line bg-raised p-1.5 pl-4 shadow-raised focus-within:border-accent/50"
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
