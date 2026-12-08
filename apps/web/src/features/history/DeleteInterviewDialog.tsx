import { useState } from 'react';
import { Button, Dialog, DialogClose, useToast } from '@/components/ui';
import { api } from '@/lib/api';

/**
 * "Delete this interview?" (F5.5). Deleting removes its transcript, report, discussion and
 * workspace files; usage stays counted.
 */
export function DeleteInterviewDialog({
  interviewId,
  label,
  open,
  onOpenChange,
  onDeleted,
}: {
  interviewId: string;
  /** What's being deleted, e.g. "HLD / System design on 3 Dec". */
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    try {
      await api.deleteInterview(interviewId);
      toast.show({ tone: 'success', title: 'Interview deleted' });
      onOpenChange(false);
      onDeleted();
    } catch (err) {
      toast.show({ tone: 'danger', title: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Delete this interview?"
      description={
        <>
          <span className="text-fg">{label}</span>. Its transcript, report, discussion and workspace files are
          removed for good. This can’t be undone.
        </>
      }
      footer={
        <>
          <DialogClose asChild>
            <Button variant="ghost">Cancel</Button>
          </DialogClose>
          <Button variant="danger" loading={busy} onClick={() => void remove()}>
            Delete
          </Button>
        </>
      }
    />
  );
}
