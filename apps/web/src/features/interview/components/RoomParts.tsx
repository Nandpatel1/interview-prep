import { useState } from 'react';
import { AudioLines, ChevronDown, ChevronUp, Keyboard, SendHorizontal, VolumeX } from 'lucide-react';
import { Button, Kbd } from '@/components/ui';
import { cn } from '@/lib/cn';
import type { InterviewSnapshot } from '../client';
import { TranscriptPanel } from './TranscriptPanel';

/** Conversation pieces shared by the interview room and the lesson room. */

/** Deepgram failed (F7.4): say what still works. Disappears as soon as voice is back. */
export function VoiceDownBanner({ down }: { down: InterviewSnapshot['voiceDown'] }) {
  if (!down.tts && !down.stt) return null;
  const text =
    down.tts && down.stt
      ? 'Voice is unavailable right now. Keep going by typing; the interviewer’s replies appear as text.'
      : down.stt
        ? 'Speech-to-text isn’t working right now. Type your answers below; you can try the mic again any time.'
        : 'The interviewer’s voice isn’t working right now. Their replies appear as text; you can still talk.';
  return (
    <div
      role="status"
      className="flex max-w-xl animate-slide-up items-start gap-2.5 rounded-control border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-left text-sm text-fg"
    >
      <AudioLines size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden />
      {text}
    </div>
  );
}

export function StatusLine({
  snap,
  ptt,
  hold,
  onStop,
  who = 'Interviewer',
}: {
  snap: InterviewSnapshot;
  ptt: string;
  hold: boolean;
  onStop: () => void;
  /** Who is talking to you: "Interviewer", or the teacher's name in a lesson. */
  who?: string;
}) {
  const wrapping = snap.interview?.status === 'wrapping';
  const text: Record<InterviewSnapshot['phase'], React.ReactNode> = {
    idle: wrapping ? (
      'Wrapping up…'
    ) : (
      <>
        Your turn · {hold ? 'hold' : 'press'} <Kbd combo={ptt} className="mx-1 align-middle" /> to talk
      </>
    ),
    recording: hold ? (
      <>
        Listening · release to send · <Kbd combo="Escape" className="mx-1 align-middle" /> to cancel
      </>
    ) : (
      <>
        Listening · <Kbd combo={ptt} className="mx-1 align-middle" /> to send ·{' '}
        <Kbd combo="Escape" className="mx-1 align-middle" /> to cancel
      </>
    ),
    transcribing: 'Transcribing…',
    thinking: `${who} is thinking…`,
    speaking: wrapping ? (
      `${who} is wrapping up`
    ) : (
      <span className="inline-flex items-center gap-3">
        {who} is speaking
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
export function Caption({ snap }: { snap: InterviewSnapshot }) {
  const live = snap.phase === 'recording' || snap.phase === 'transcribing';
  // Captions normally follow the audio. With the voice down (F7.4) there is no audio to follow,
  // so show the interviewer's whole reply, and keep the last one up until the next.
  const silent = snap.voiceDown.tts;
  const lastReply = silent ? (snap.transcript.findLast((t) => t.role === 'interviewer')?.text ?? '') : '';
  const text = live
    ? snap.partial
    : silent
      ? (snap.streaming?.text ?? lastReply)
      : snap.streaming
        ? snap.streaming.text.slice(0, snap.streaming.shown)
        : '';
  return (
    <p
      aria-live="polite"
      className={cn(
        'max-w-2xl text-balance text-[19px] leading-relaxed transition-colors',
        silent ? 'line-clamp-[8]' : 'line-clamp-4',
        live ? 'text-muted italic' : 'text-fg',
      )}
    >
      {text}
    </p>
  );
}

export function TranscriptDrawer({
  open,
  onToggle,
  snap,
  who,
}: {
  open: boolean;
  onToggle: () => void;
  snap: InterviewSnapshot;
  who?: string;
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
          <TranscriptPanel turns={snap.transcript} streaming={snap.streaming} who={who} />
        </div>
      )}
    </div>
  );
}

export function TypeInstead({
  disabled,
  forceOpen,
  onSend,
  placeholder = 'Type your answer and press Enter',
}: {
  disabled: boolean;
  forceOpen: boolean;
  onSend: (text: string) => Promise<boolean>;
  placeholder?: string;
}) {
  const [opened, setOpen] = useState(false);
  const [text, setText] = useState('');
  const open = opened || forceOpen;
  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="inline-flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-xs text-faint transition-colors hover:text-muted"
      >
        <Keyboard size={14} aria-hidden /> Type instead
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
        aria-label="Your answer"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && (setOpen(false), e.stopPropagation())}
        placeholder={placeholder}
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
