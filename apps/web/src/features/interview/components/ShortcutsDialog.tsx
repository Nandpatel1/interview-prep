import type { PttMode } from '@ip/shared';
import { Dialog, Kbd } from '@/components/ui';
import { ROOM_SHORTCUT_LIST } from '../shortcuts';

/** The `?` overlay (F7.5): every shortcut in the room. */
export function ShortcutsDialog({
  open,
  onOpenChange,
  ptt,
  pttMode,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ptt: string;
  pttMode: PttMode;
}) {
  const rows = [
    {
      combo: ptt,
      label: pttMode === 'hold' ? 'Hold to talk, release to send' : 'Talk, then press again to send',
    },
    { combo: 'Escape', label: 'Cancel a recording' },
    ...ROOM_SHORTCUT_LIST,
  ];
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Keyboard shortcuts"
      description="They work anywhere in the room, even while you’re typing in the editor (except ?)."
    >
      <dl className="flex flex-col divide-y divide-line">
        {rows.map((r) => (
          <div key={r.combo} className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-sm text-muted">{r.label}</dt>
            <dd>
              <Kbd combo={r.combo} />
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-xs text-faint">Change push-to-talk in Settings.</p>
    </Dialog>
  );
}
