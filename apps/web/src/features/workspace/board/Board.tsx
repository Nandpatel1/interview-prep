import { useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  ChevronDown,
  Code2,
  Copy,
  FilePlus2,
  Network,
  Presentation,
  Table2,
  Text,
  type LucideIcon,
} from 'lucide-react';
import type { BoardItem, BoardKind } from '@ip/shared';
import { Badge, Button, EmptyState, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';
import { CodeBlock } from './CodeBlock';
import { Markdown } from './Markdown';
import { Mermaid } from './Mermaid';

const KIND_ICON: Record<BoardKind, LucideIcon> = {
  code: Code2,
  mermaid: Network,
  table: Table2,
  text: Text,
};

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/**
 * The interviewer's board (F3.2): newest on top and expanded, earlier items folded. Each item
 * can be copied; code can be opened in the candidate's editor.
 */
export function Board({
  items,
  onOpenInEditor,
}: {
  items: BoardItem[];
  /** Absent when the workspace has no code editor (e.g. whiteboard rounds). */
  onOpenInEditor?: (item: BoardItem) => void;
}) {
  // Items the candidate folded/unfolded by hand; otherwise only the newest is open.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  if (items.length === 0) {
    return (
      <EmptyState
        className="h-full"
        icon={<Presentation size={24} />}
        title="Nothing on the board yet"
        description="When the interviewer wants to show you code, a diagram or a table, it appears here."
      />
    );
  }
  const newest = items.at(-1)!.id;
  return (
    <ol className="flex flex-col gap-3 p-4">
      {[...items].reverse().map((item) => {
        const open = toggled[item.id] ?? item.id === newest;
        return (
          <BoardCard
            key={item.id}
            item={item}
            open={open}
            onToggle={() => setToggled((t) => ({ ...t, [item.id]: !open }))}
            onOpenInEditor={item.kind === 'code' ? onOpenInEditor : undefined}
          />
        );
      })}
    </ol>
  );
}

function BoardCard({
  item,
  open,
  onToggle,
  onOpenInEditor,
}: {
  item: BoardItem;
  open: boolean;
  onToggle: () => void;
  onOpenInEditor?: (item: BoardItem) => void;
}) {
  const [copied, setCopied] = useState(false);
  const Icon = KIND_ICON[item.kind];
  const copy = async () => {
    await navigator.clipboard.writeText(item.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    // Board item arrival (F7.1).
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className="overflow-hidden rounded-card border border-line bg-raised/50"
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
        </div>
      )}
    </motion.li>
  );
}
