import { useEffect, useRef } from 'react';
import type { TranscriptTurn } from '@ip/shared';
import { cn } from '@/lib/cn';
import type { StreamingReply } from '../client';

/** Live transcript (F1.7): auto-scrolls unless you've scrolled up to read. */
export function TranscriptPanel({
  turns,
  streaming,
  who = 'Interviewer',
}: {
  turns: TranscriptTurn[];
  streaming: StreamingReply | null;
  /** The other speaker's label ("Interviewer", or the teacher's name in a lesson). */
  who?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  // While a reply is still being revealed it is shown from `streaming`, not from `turns`.
  const visible = streaming?.done ? turns.slice(0, -1) : turns;
  const tail = streaming ? streaming.text.slice(0, streaming.shown) : '';

  useEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [visible.length, tail]);

  return (
    <div
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
      }}
      className="flex-1 overflow-y-auto px-6 py-6"
    >
      {visible.length === 0 && !tail ? (
        <p className="mt-10 text-center text-sm text-faint">The conversation will appear here.</p>
      ) : (
        <ol className="flex flex-col gap-5">
          {visible.map((t) => (
            <Line key={t.id} role={t.role} who={who} text={t.text} interrupted={t.interrupted} />
          ))}
          {tail && <Line role="interviewer" who={who} text={tail} live />}
        </ol>
      )}
    </div>
  );
}

function Line({
  role,
  who,
  text,
  interrupted,
  live,
}: {
  role: TranscriptTurn['role'];
  who: string;
  text: string;
  interrupted?: boolean;
  live?: boolean;
}) {
  const you = role === 'candidate';
  return (
    <li
      className="animate-slide-up"
      data-testid={you ? 'candidate-turn' : live ? 'interviewer-live' : 'interviewer-turn'}
    >
      <div className="mb-1.5 flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider">
        <span className={you ? 'text-muted' : 'text-accent'}>{you ? 'You' : who}</span>
        {interrupted && <span className="text-faint normal-case tracking-normal">· cut off</span>}
      </div>
      <p className={cn('whitespace-pre-wrap text-[14px] leading-relaxed', you ? 'text-muted' : 'text-fg')}>
        {text}
        {live && (
          <span className="ml-0.5 inline-block h-3.5 w-[2px] translate-y-0.5 animate-pulse bg-accent" />
        )}
      </p>
    </li>
  );
}
