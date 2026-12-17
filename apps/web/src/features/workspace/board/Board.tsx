import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  CircleHelp,
  Code2,
  Copy,
  FilePlus2,
  Footprints,
  MessageCircleQuestion,
  MousePointerClick,
  Network,
  Presentation,
  Sparkles,
  Table2,
  Text,
  type LucideIcon,
} from 'lucide-react';
import type { BoardItem, BoardKind, PendingBoardItem } from '@ip/shared';
import { Badge, Button, EmptyState, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';
import { CodeBlock } from './CodeBlock';
import { Markdown } from './Markdown';
import { Mermaid } from './Mermaid';
import { parseFrames, Walkthrough } from './Walkthrough';
import { parseQuiz, Quiz } from './Quiz';
import { Demo } from './Demo';

const KIND_ICON: Record<BoardKind, LucideIcon> = {
  code: Code2,
  mermaid: Network,
  table: Table2,
  text: Text,
  walkthrough: Footprints,
  quiz: CircleHelp,
  demo: MousePointerClick,
};

/** What a lesson adds to the board (Phase 8). */
export interface BoardLesson {
  /** The frame the teacher is talking about (from `[step N]` cues). */
  focus: { itemId: string; step: number; seq: number } | null;
  /** Demos being built. */
  pending: PendingBoardItem[];
  onQuizAnswer?: (itemId: string, choice: number) => void;
  /** "Ask about this". */
  onPoint?: (item: BoardItem, step?: number) => void;
  pointedId?: string | null;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/**
 * The interviewer's board (F3.2): newest on top and expanded, earlier items folded. Each item
 * can be copied; code can be opened in the candidate's editor.
 */
export function Board({
  items,
  onOpenInEditor,
  lesson,
}: {
  items: BoardItem[];
  /** Absent when the workspace has no code editor (e.g. whiteboard rounds). */
  onOpenInEditor?: (item: BoardItem) => void;
  lesson?: BoardLesson;
}) {
  // Items the candidate folded/unfolded by hand; otherwise only the newest is open.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  // Walkthrough frame per item (the teacher's cues and the learner's own clicks).
  const [steps, setSteps] = useState<Record<string, number>>({});
  // A new cue: open that walkthrough at that frame (adjusting state on a prop change, in render).
  const focus = lesson?.focus ?? null;
  const [seenSeq, setSeenSeq] = useState(focus?.seq ?? 0);
  if (focus && focus.seq !== seenSeq) {
    setSeenSeq(focus.seq);
    setSteps((s) => ({ ...s, [focus.itemId]: focus.step }));
    setToggled((t) => ({ ...t, [focus.itemId]: true }));
  }
  const refs = useRef(new Map<string, HTMLLIElement>());
  useEffect(() => {
    if (!focus) return;
    refs.current.get(focus.itemId)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [focus]);

  const pending = lesson?.pending ?? [];
  if (items.length === 0 && pending.length === 0) {
    return (
      <EmptyState
        className="h-full"
        icon={<Presentation size={24} />}
        title="Nothing on the board yet"
        description={
          lesson
            ? 'Diagrams, step-by-step walkthroughs, quick checks and interactive demos appear here as you learn.'
            : 'When the interviewer wants to show you code, a diagram or a table, it appears here.'
        }
      />
    );
  }
  const newest = items.at(-1)?.id;
  return (
    <ol className="flex flex-col gap-3 p-4">
      {pending.map((p) => (
        <PendingCard key={p.key} pending={p} />
      ))}
      {[...items].reverse().map((item) => {
        const open = toggled[item.id] ?? item.id === newest;
        return (
          <BoardCard
            key={item.id}
            ref={(el) => {
              if (el) refs.current.set(item.id, el);
              else refs.current.delete(item.id);
            }}
            item={item}
            open={open}
            onToggle={() => setToggled((t) => ({ ...t, [item.id]: !open }))}
            onOpenInEditor={item.kind === 'code' ? onOpenInEditor : undefined}
            step={steps[item.id] ?? 0}
            onStep={(n) => setSteps((s) => ({ ...s, [item.id]: n }))}
            focused={focus?.itemId === item.id}
            lesson={lesson}
          />
        );
      })}
    </ol>
  );
}

/** A demo being built (~30 s), or one that couldn't be. */
function PendingCard({ pending }: { pending: PendingBoardItem }) {
  const failed = pending.state === 'failed';
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className={cn(
        'flex items-center gap-3 rounded-card border border-dashed px-4 py-3.5',
        failed ? 'border-warning/40 bg-warning/5' : 'border-accent/40 bg-accent/5',
      )}
      role="status"
    >
      {failed ? (
        <AlertTriangle size={16} className="shrink-0 text-warning" />
      ) : (
        <Sparkles size={16} className="shrink-0 animate-pulse text-accent" />
      )}
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{pending.title}</p>
        <p className="text-xs text-muted">
          {failed
            ? "This demo couldn't be built. The lesson carries on without it."
            : 'Building an interactive demo for you… about 30 seconds.'}
        </p>
      </div>
    </motion.li>
  );
}

function BoardCard({
  ref,
  item,
  open,
  onToggle,
  onOpenInEditor,
  step,
  onStep,
  focused,
  lesson,
}: {
  ref?: React.Ref<HTMLLIElement>;
  item: BoardItem;
  open: boolean;
  onToggle: () => void;
  onOpenInEditor?: (item: BoardItem) => void;
  step: number;
  onStep: (n: number) => void;
  focused: boolean;
  lesson?: BoardLesson;
}) {
  const [copied, setCopied] = useState(false);
  const Icon = KIND_ICON[item.kind];
  const pointed = lesson?.pointedId === item.id;
  // Only plain content is worth copying; JSON and HTML are internal.
  const copyable = item.kind === 'code' || item.kind === 'text' || item.kind === 'table' || item.kind === 'mermaid';
  const copy = async () => {
    await navigator.clipboard.writeText(item.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    // Board item arrival (F7.1).
    <motion.li
      ref={ref}
      data-testid="board-item"
      data-kind={item.kind}
      layout="position"
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className={cn(
        'overflow-hidden rounded-card border bg-raised/50 transition-colors duration-300',
        pointed ? 'border-accent/70' : focused ? 'border-accent/35' : 'border-line',
      )}
    >
      <div className="flex items-center gap-2 py-1.5 pr-2 pl-2">
        <button
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-hover"
        >
          <ChevronDown
            size={14}
            className={cn('shrink-0 text-faint transition-transform', !open && '-rotate-90')}
          />
          <Icon size={15} className="shrink-0 text-accent" />
          <span className="truncate text-sm font-medium">{item.title || 'Untitled'}</span>
          {item.language && <Badge className="h-5 px-2 text-[11px]">{item.language}</Badge>}
          <span className="ml-auto shrink-0 pl-2 text-[11px] text-faint tabular-nums">
            {time(item.createdAt)}
          </span>
        </button>
        {open && (
          <div className="flex shrink-0 items-center">
            {lesson?.onPoint && (
              <Tooltip content="Ask about this: your next question is about it">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Ask about this"
                  aria-pressed={pointed}
                  icon={<MessageCircleQuestion size={14} className={pointed ? 'text-accent' : undefined} />}
                  onClick={() => lesson.onPoint?.(item, item.kind === 'walkthrough' ? step : undefined)}
                  className="px-2"
                />
              </Tooltip>
            )}
            {onOpenInEditor && (
              <Tooltip content="Open in my editor">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Open in my editor"
                  icon={<FilePlus2 size={14} />}
                  onClick={() => onOpenInEditor(item)}
                  className="px-2"
                />
              </Tooltip>
            )}
            {copyable && (
              <Tooltip content={copied ? 'Copied' : 'Copy'}>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Copy"
                  icon={copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
                  onClick={() => void copy()}
                  className="px-2"
                />
              </Tooltip>
            )}
          </div>
        )}
      </div>
      {open && (
        <div className="border-t border-line p-3">
          {item.kind === 'code' && <CodeBlock code={item.content} language={item.language} />}
          {item.kind === 'mermaid' && <Mermaid source={item.content} />}
          {(item.kind === 'text' || item.kind === 'table') && (
            <div className="px-1">
              <Markdown source={item.content} />
            </div>
          )}
          {item.kind === 'walkthrough' && (
            <Walkthrough frames={parseFrames(item.content)} step={step} onStep={onStep} />
          )}
          {item.kind === 'quiz' && <QuizItem item={item} lesson={lesson} />}
          {item.kind === 'demo' && <Demo html={item.content} title={item.title} />}
        </div>
      )}
    </motion.li>
  );
}

function QuizItem({ item, lesson }: { item: BoardItem; lesson?: BoardLesson }) {
  const quiz = parseQuiz(item.content);
  if (!quiz) return null;
  const answer = lesson?.onQuizAnswer;
  return <Quiz quiz={quiz} onAnswer={answer ? (c) => answer(item.id, c) : undefined} />;
}
