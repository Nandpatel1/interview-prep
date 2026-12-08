import { useState } from 'react';
import type { DataInfo } from '@ip/shared';
import { Button, Dialog, DialogClose, Input, useToast } from '@/components/ui';
import { api } from '@/lib/api';

export const DELETE_ALL_PHRASE = 'delete everything';

/** "Delete all data" (F7.2): typed confirmation; settings and usage history stay. */
export function DeleteAllDialog({ onDeleted }: { onDeleted: (info: DataInfo) => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = typed.trim().toLowerCase() === DELETE_ALL_PHRASE;

  const run = async () => {
    setBusy(true);
    try {
      onDeleted(await api.deleteAllData());
      toast.show({ tone: 'success', title: 'All interviews and memory deleted' });
      setOpen(false);
      setTyped('');
    } catch (err) {
      toast.show({ tone: 'danger', title: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setTyped('');
        setOpen(o);
      }}
      trigger={<Button variant="danger">Delete all data…</Button>}
      title="Delete all data?"
      description="Every interview, transcript, report, workspace file, resume and everything the interviewer remembers is deleted. Your settings stay, and so does the usage history (so the Deepgram credit estimate stays right). Export first if you want a copy. This can’t be undone."
      footer={
        <>
          <DialogClose asChild>
            <Button variant="ghost">Cancel</Button>
          </DialogClose>
          <Button variant="danger" disabled={!ok} loading={busy} onClick={() => void run()}>
            Delete everything
          </Button>
        </>
      }
    >
      <label className="flex flex-col gap-2 text-sm text-muted">
        <span>
          Type <span className="font-medium text-fg">{DELETE_ALL_PHRASE}</span> to confirm
        </span>
        <Input
          value={typed}
          autoComplete="off"
          spellCheck={false}
          aria-label={`Type ${DELETE_ALL_PHRASE} to confirm`}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && ok) void run();
          }}
        />
      </label>
    </Dialog>
  );
}
