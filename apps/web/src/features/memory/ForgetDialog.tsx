import { useState } from 'react';
import type { MemoryResponse } from '@ip/shared';
import { Button, Dialog, DialogClose, Input, useToast } from '@/components/ui';
import { api } from '@/lib/api';

export const FORGET_PHRASE = 'forget everything';

/** "Forget everything" (F6.6): typed confirmation; interviews and reports stay. */
export function ForgetDialog({
  open,
  onOpenChange,
  onForgotten,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onForgotten: (m: MemoryResponse) => void;
}) {
  const toast = useToast();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = typed.trim().toLowerCase() === FORGET_PHRASE;

  const forget = async () => {
    setBusy(true);
    try {
      onForgotten(await api.forgetEverything(FORGET_PHRASE));
      toast.show({
        tone: 'success',
        title: 'Memory wiped',
        description: 'Your interviews and reports are still here.',
      });
      onOpenChange(false);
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
        onOpenChange(o);
      }}
      title="Forget everything?"
      description={
        <>
          The interviewer will forget your profile, every remembered item and what happened in past
          interviews, as if you had just started. Your interviews, reports and transcripts stay, but they
          won’t come back into memory. This can’t be undone.
        </>
      }
      footer={
        <>
          <DialogClose asChild>
            <Button variant="ghost">Cancel</Button>
          </DialogClose>
          <Button variant="danger" disabled={!ok} loading={busy} onClick={() => void forget()}>
            Forget everything
          </Button>
        </>
      }
    >
      <label className="flex flex-col gap-2 text-sm text-muted">
        <span>
          Type <span className="font-medium text-fg">{FORGET_PHRASE}</span> to confirm
        </span>
        <Input
          value={typed}
          autoComplete="off"
          spellCheck={false}
          aria-label={`Type ${FORGET_PHRASE} to confirm`}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && ok) void forget();
          }}
        />
      </label>
    </Dialog>
  );
}
