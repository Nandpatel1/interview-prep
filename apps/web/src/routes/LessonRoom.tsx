import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ArrowLeft, GraduationCap, MessageCircleQuestion, Square, X } from 'lucide-react';
import type { BoardItem, InterviewInfo } from '@ip/shared';
import { Badge, Button, EmptyState, Spinner, SplitView, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';
import { matchesShortcut } from '@/lib/shortcut';
import { useInterview } from '@/features/interview/useInterview';
import { usePushToTalk } from '@/features/interview/usePushToTalk';
import type { InterviewClient, InterviewSnapshot } from '@/features/interview/client';
import { Orb } from '@/features/interview/components/Orb';
import { MicButton } from '@/features/interview/components/MicButton';
import { MicPermission, MicPicker } from '@/features/interview/components/MicSetup';
import {
  Caption,
  StatusLine,
  TranscriptDrawer,
  TypeInstead,
  VoiceDownBanner,
} from '@/features/interview/components/RoomParts';
import { ROOM_KEYS } from '@/features/interview/shortcuts';
import { interviewerLabel } from '@/features/setup/types';
import { DEFAULT_LESSON_BOARD_SIZE, useWorkspaceLayout } from '@/features/workspace/layout';
import { WorkspacePane } from '@/features/workspace/WorkspacePane';
import { PlanRail } from '@/features/learn/PlanRail';
import { LOST_KEY, ReactionBar } from '@/features/learn/ReactionBar';
import { LessonComplete } from '@/features/learn/LessonComplete';

const TRANSCRIPT_KEY = 'ip.lesson.transcriptOpen';
/** The teacher's name: the same Alex who interviews you, now teaching. */
const TEACHER = 'Alex';

/** The lesson room (F8.5): the board is the stage; the conversation sits beside it. */
export default function LessonRoom() {
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const autostart = (location.state as { autostart?: boolean } | null)?.autostart === true;
  const { client, snap, settings, setMicDevice } = useInterview(id);
  const ptt = settings?.pttKey ?? 'Alt+Space';
  const pttMode = settings?.pttMode ?? 'toggle';
  usePushToTalk(client, ptt, pttMode);
  const [showTranscript, setShowTranscript] = useState(() => localStorage.getItem(TRANSCRIPT_KEY) === '1');
  useEffect(() => localStorage.setItem(TRANSCRIPT_KEY, showTranscript ? '1' : '0'), [showTranscript]);

  // "Ask about this": what the next message is about, until it is sent.
  const [pointed, setPointed] = useState<{ id: string; title: string; step?: number } | null>(null);
  const candidateTurns = snap.transcript.filter((t) => t.role === 'candidate').length;
  const [sentCount, setSentCount] = useState(candidateTurns);
  if (candidateTurns !== sentCount) {
    setSentCount(candidateTurns);
    if (pointed) setPointed(null); // it went with that message
  }
  const point = (item: BoardItem, step?: number) => {
    if (pointed?.id === item.id && pointed.step === step) {
      setPointed(null);
      client?.point(null);
    } else {
      setPointed({ id: item.id, title: item.title, step });
      client?.point(item.id, step);
    }
  };

  useEffect(() => {
    if (!client) return;
    const onKey = (e: KeyboardEvent) => {
      if (matchesShortcut(e, ROOM_KEYS.transcript)) {
        e.preventDefault();
        setShowTranscript((v) => !v);
      } else if (matchesShortcut(e, LOST_KEY)) {
        e.preventDefault();
        void client.react('lost');
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [client]);

  const status = snap.interview?.status;
  const notStarted =
    status === 'setup' ||
    (status === 'lesson' && snap.transcript.length === 0 && snap.phase === 'idle' && !snap.streaming);

  // From the Learn page: start without another click (that click unlocked audio).
  const autoBegun = useRef(false);
  useEffect(() => {
    if (!client || !autostart || autoBegun.current || snap.connection !== 'open' || status !== 'setup') return;
    autoBegun.current = true;
    void client.begin();
    void navigate(location.pathname, { replace: true, state: null });
  }, [client, autostart, snap.connection, status, navigate, location.pathname]);

  // An interview opened at a lesson URL (or the other way round) goes to the right room.
  useEffect(() => {
    if (snap.interview && snap.interview.kind !== 'lesson')
      void navigate(`/interview/${snap.interview.id}`, { replace: true });
  }, [snap.interview, navigate]);

  if (snap.connection === 'missing') {
    return (
      <EmptyState
        className="h-full"
        title="Lesson not found"
        description="This lesson doesn't exist (anymore)."
        action={
          <Link to="/learn">
            <Button>Back to Learn</Button>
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

  const lesson = snap.interview;
  const topic = lesson.config.lesson?.topic ?? 'Lesson';
  const closed = status === 'closed';
  const talking = status === 'lesson';
  const micReady = snap.mic === 'ready';
  const busy = snap.phase === 'recording' || snap.phase === 'transcribing';

  return (
    <div className="flex h-full flex-col">
      <TopBar client={client} snap={snap} lesson={lesson} topic={topic} />
      {snap.plan && <PlanRail plan={snap.plan} />}

      <Layout lesson={lesson} snap={snap} client={client} readOnly={!talking} pointedId={pointed?.id ?? null} onPoint={point}>
        {closed && snap.phase !== 'speaking' ? (
          <LessonComplete
            lessonId={lesson.id}
            topic={topic}
            notesSignal={snap.lessonNotes}
            onContinue={() => void client.begin()}
          />
        ) : (
          <>
            <div className="flex w-full flex-1 flex-col items-center justify-center gap-7 pt-6">
              <Orb client={client} phase={snap.phase} />
              <div className="flex min-h-28 w-full max-w-xl flex-col items-center justify-start gap-3 text-center">
                {notStarted ? (
                  <StartPrompt
                    topic={topic}
                    starting={autostart && status === 'setup'}
                    micReady={micReady}
                    disabled={snap.connection !== 'open'}
                    onStart={() => void client.begin()}
                  />
                ) : (
                  <>
                    {talking && <VoiceDownBanner down={snap.voiceDown} />}
                    <StatusLine
                      snap={snap}
                      ptt={ptt}
                      hold={pttMode === 'hold'}
                      onStop={() => client.stopSpeaking()}
                      who={TEACHER}
                    />
                    <Caption snap={snap} />
                  </>
                )}
              </div>

              {!notStarted &&
                (micReady ? (
                  <div className="flex flex-col items-center gap-2">
                    <MicButton
                      client={client}
                      phase={snap.phase}
                      recordingSince={snap.recordingSince}
                      disabled={snap.connection !== 'open' || !talking}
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

            <div className="flex w-full max-w-xl flex-col items-center gap-3 pb-6">
              {!notStarted && talking && (
                <>
                  {pointed && (
                    <PointingChip
                      title={pointed.title}
                      step={pointed.step}
                      onClear={() => {
                        setPointed(null);
                        client.point(null);
                      }}
                    />
                  )}
                  <ReactionBar
                    disabled={snap.connection !== 'open' || busy}
                    onReact={(r) => void client.react(r)}
                  />
                  <TypeInstead
                    forceOpen={snap.voiceDown.stt}
                    disabled={snap.connection !== 'open' || snap.phase === 'recording'}
                    onSend={(t) => client.sendText(t)}
                    placeholder="Ask or answer, then press Enter"
                  />
                </>
              )}
              <TranscriptDrawer
                open={showTranscript}
                onToggle={() => setShowTranscript((v) => !v)}
                snap={snap}
                who={TEACHER}
              />
            </div>
          </>
        )}
      </Layout>
    </div>
  );
}

/** Conversation on the left, the board (and your workspace) on the right, wider than in interviews. */
function Layout({
  lesson,
  snap,
  client,
  readOnly,
  pointedId,
  onPoint,
  children,
}: {
  lesson: InterviewInfo;
  snap: InterviewSnapshot;
  client: InterviewClient;
  readOnly: boolean;
  pointedId: string | null;
  onPoint: (item: BoardItem, step?: number) => void;
  children: React.ReactNode;
}) {
  const ws = useWorkspaceLayout(lesson.id, lesson.config, { lesson: true });
  return (
    <div className="relative flex min-h-0 flex-1">
      <SplitView
        size={ws.size}
        onSize={ws.setSize}
        defaultSize={DEFAULT_LESSON_BOARD_SIZE}
        collapsed={ws.collapsed}
        label="Resize conversation and board"
        left={
          <main className="@container relative flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6">
            {children}
          </main>
        }
        right={
          <WorkspacePane
            interviewId={lesson.id}
            config={lesson.config}
            board={snap.board}
            seeded={snap.seeded}
            mode={ws.mode}
            tab={ws.tab}
            collapsed={ws.collapsed}
            onChange={ws.update}
            readOnly={readOnly}
            canShare={!readOnly && snap.connection === 'open'}
            onShare={() => client.share()}
            audience={TEACHER}
            boardLesson={{
              focus: snap.focus,
              pending: snap.pending,
              onQuizAnswer: readOnly ? undefined : (itemId, choice) => client.answerQuiz(itemId, choice),
              onPoint: readOnly ? undefined : onPoint,
              pointedId,
            }}
          />
        }
      />
    </div>
  );
}

function TopBar({
  client,
  snap,
  lesson,
  topic,
}: {
  client: InterviewClient;
  snap: InterviewSnapshot;
  lesson: InterviewInfo;
  topic: string;
}) {
  const status = lesson.status;
  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-line px-5">
      <div className="flex min-w-0 items-center gap-3">
        <Tooltip content="Back to Learn (you can continue any time)">
          <Link to="/learn" aria-label="Back to Learn">
            <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />} />
          </Link>
        </Tooltip>
        <Badge tone="accent">
          <GraduationCap size={12} /> Lesson
        </Badge>
        <span className="truncate text-sm font-medium">{topic}</span>
        {lesson.config.interviewer && <Badge>{interviewerLabel(lesson.config.interviewer)}</Badge>}
        {snap.connection !== 'open' && (
          <Badge tone="warning" dot>
            {snap.connection === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
          </Badge>
        )}
      </div>
      <div className="flex items-center gap-3">
        <SoftTimer client={client} snap={snap} />
        {status === 'lesson' && (
          <Button variant="secondary" size="sm" icon={<Square size={12} />} onClick={() => client.end()}>
            End lesson
          </Button>
        )}
      </div>
    </header>
  );
}

/** Minutes so far against the plan: a gentle guide, not a countdown. */
function SoftTimer({ client, snap }: { client: InterviewClient; snap: InterviewSnapshot }) {
  const [, force] = useState(0);
  const running = snap.clock?.running ?? false;
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => force((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, [running]);
  if (!snap.clock || (!running && snap.clock.elapsedMs === 0)) return null;
  const min = Math.floor(client.elapsedMs() / 60_000);
  const planned = Math.round(snap.clock.plannedMs / 60_000);
  return (
    <span aria-label="Time in this lesson" className={cn('text-[13px] tabular-nums text-muted', !running && 'opacity-60')}>
      {min} min <span className="text-faint">of ~{planned}</span>
    </span>
  );
}

function StartPrompt({
  topic,
  starting,
  micReady,
  disabled,
  onStart,
}: {
  topic: string;
  starting: boolean;
  micReady: boolean;
  disabled: boolean;
  onStart: () => void;
}) {
  if (starting) return <p className="text-sm text-muted">Starting…</p>;
  return (
    <div className="flex animate-fade-in flex-col items-center gap-4">
      <p className="text-[19px] text-fg">Ready to learn {topic}?</p>
      <p className="max-w-md text-sm text-muted">
        {TEACHER} starts by asking what you already know. Interrupt any time: talk, or tap a button like
        "I'm lost".
        {!micReady && ' Your browser will ask for the microphone.'}
      </p>
      <Button variant="primary" size="lg" onClick={onStart} disabled={disabled}>
        Start lesson
      </Button>
    </div>
  );
}

function PointingChip({ title, step, onClear }: { title: string; step?: number; onClear: () => void }) {
  return (
    <div
      role="status"
      className="inline-flex max-w-full animate-slide-up items-center gap-2 rounded-full border border-accent/40 bg-accent/10 py-1 pr-1 pl-3 text-[13px] text-fg"
    >
      <MessageCircleQuestion size={14} className="shrink-0 text-accent" />
      <span className="truncate">
        Asking about <strong className="font-medium">“{title}”</strong>
        {step !== undefined ? `, step ${step + 1}` : ''}
      </span>
      <button
        aria-label="Stop pointing at it"
        onClick={onClear}
        className="cursor-pointer rounded-full p-1 text-muted transition-colors hover:bg-raised hover:text-fg"
      >
        <X size={13} />
      </button>
    </div>
  );
}
