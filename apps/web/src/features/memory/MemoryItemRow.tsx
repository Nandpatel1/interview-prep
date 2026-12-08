import { useState, type FormEvent } from 'react';
import { CheckCircle2, Pencil, Pin, PinOff, RotateCcw, Trash2 } from 'lucide-react';
import type { MemoryItem, MemoryItemPatch } from '@ip/shared';
import { cn } from '@/lib/cn';
import { Button, Input, Tooltip } from '@/components/ui';
import { TYPE_INFO } from '@/features/setup/types';
import { relativeDay } from '@/lib/format';

const STATUS_NOTE = { resolved: 'Resolved', archived: 'Faded', active: '' } as const;

/** Five small bars: how much the interviewer weighs this item (1–5). */
function Importance({ value }: { value: number }) {
  return (
    <span className="flex items-end gap-[3px] pt-1.5" role="img" aria-label={`Importance ${value} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          className={cn('w-[3px] rounded-full', n <= value ? 'bg-accent' : 'bg-line-strong')}
          style={{ height: 4 + n * 2 }}
        />
      ))}
    </span>
  );
}

function IconAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip content={label}>
      <button
        onClick={onClick}
        aria-label={label}
        className="cursor-pointer rounded-md p-1.5 text-muted transition-colors hover:bg-hover hover:text-fg focus-visible:text-fg"
      >
        {children}
      </button>
    </Tooltip>
  );
}

/** One remembered item: pin, edit, resolve / restore, delete (F6.6). */
export function MemoryItemRow({
  item,
  onChange,
  onDelete,
}: {
  item: MemoryItem;
  onChange: (patch: MemoryItemPatch) => Promise<void>;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const [saving, setSaving] = useState(false);
  const types = item.typeTags.includes('*')
    ? 'All types'
    : item.typeTags.map((t) => (t === '*' ? 'All types' : TYPE_INFO[t].label)).join(', ');

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (text.length < 2 || text === item.text) return setEditing(false);
    setSaving(true);
    try {
      await onChange({ text });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className="group flex items-start gap-4 rounded-xl px-2 py-3 transition-colors hover:bg-raised/60">
      <Importance value={item.importance} />
      <div className="min-w-0 flex-1">
        {editing ? (
          <form onSubmit={(e) => void save(e)} className="flex items-center gap-2">
            <Input
              autoFocus
              value={draft}
              maxLength={300}
              aria-label="Edit memory"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setDraft(item.text);
                  setEditing(false);
                }
              }}
              className="h-9"
            />
            <Button size="sm" variant="primary" type="submit" loading={saving}>
              Save
            </Button>
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => {
                setDraft(item.text);
                setEditing(false);
              }}
            >
              Cancel
            </Button>
          </form>
        ) : (
          <p className={cn('text-[15px] leading-snug', item.status !== 'active' && 'text-muted')}>
            {item.text}
          </p>
        )}
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-faint">
          {item.pinned && (
            <span className="inline-flex items-center gap-1 text-accent">
              <Pin size={11} /> Pinned ·
            </span>
          )}
          {STATUS_NOTE[item.status] && <span>{STATUS_NOTE[item.status]} ·</span>}
          <span>{types}</span>
          <span>·</span>
          <span>{item.evidenceCount === 1 ? 'seen once' : `seen ${item.evidenceCount} times`}</span>
          <span>·</span>
          <span>last {relativeDay(item.lastSeen)}</span>
        </p>
      </div>
      {!editing && (
        <div
          className={cn(
            'flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100',
          )}
        >
          <IconAction
            label={item.pinned ? 'Unpin' : 'Pin: never forget this'}
            onClick={() => void onChange({ pinned: !item.pinned })}
          >
            {item.pinned ? <PinOff size={14} /> : <Pin size={14} />}
          </IconAction>
          <IconAction label="Edit" onClick={() => setEditing(true)}>
            <Pencil size={14} />
          </IconAction>
          {item.status === 'active' ? (
            <IconAction
              label={item.kind === 'weakness' ? 'Mark resolved' : 'Stop using this'}
              onClick={() => void onChange({ status: 'resolved' })}
            >
              <CheckCircle2 size={14} />
            </IconAction>
          ) : (
            <IconAction label="Use again" onClick={() => void onChange({ status: 'active' })}>
              <RotateCcw size={14} />
            </IconAction>
          )}
          <IconAction label="Delete" onClick={onDelete}>
            <Trash2 size={14} />
          </IconAction>
        </div>
      )}
    </li>
  );
}
