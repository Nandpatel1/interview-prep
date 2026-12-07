import { useEffect, useRef, useState } from 'react';
import { Check, FileUp, Pencil, Trash2 } from 'lucide-react';
import type { Resume } from '@ip/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Badge, Button, Spinner, Textarea, useToast } from '@/components/ui';

/**
 * Resume intake (F2.2): upload a PDF or paste text once; Haiku condenses it. The condensed
 * version is what interviews use, so it's shown and editable. One resume is active.
 */
export function ResumePanel({ onChange }: { onChange?: (active: Resume | null) => void }) {
  const toast = useToast();
  const [resumes, setResumes] = useState<Resume[] | null>(null);
  const [mode, setMode] = useState<'view' | 'paste'>('view');
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const apply = (list: Resume[]) => {
    setResumes(list);
    onChange?.(list.find((r) => r.isActive) ?? null);
  };
  const reload = () => api.resumes().then(apply);

  useEffect(() => {
    void reload().catch(() => setResumes([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await reload();
    } catch (err) {
      toast.show({ tone: 'danger', title: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  if (resumes === null) return <Spinner />;
  const active = resumes.find((r) => r.isActive);

  if (busy && editing === null)
    return (
      <div className="flex items-center gap-3 rounded-control border border-line bg-panel px-4 py-5 text-sm text-muted">
        <Spinner size={16} /> Reading your resume and writing a short summary for the interviewer…
      </div>
    );

  const intake =
    mode === 'paste' ? (
      <div className="flex flex-col gap-3">
        <Textarea
          autoFocus
          rows={8}
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          placeholder="Paste your resume text here"
        />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setMode('view')}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={paste.trim().length < 80}
            onClick={() =>
              void run(async () => {
                await api.pasteResume(paste);
                setPaste('');
                setMode('view');
              })
            }
          >
            Save resume
          </Button>
        </div>
      </div>
    ) : (
      <div className="flex gap-2">
        <input
          ref={file}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void run(() => api.uploadResume(f));
          }}
        />
        <Button size="sm" icon={<FileUp size={14} />} onClick={() => file.current?.click()}>
          Upload PDF
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setMode('paste')}>
          Paste text
        </Button>
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      {resumes.length === 0 && (
        <p className="text-sm text-muted">
          Add your resume once. A short summary of it (about 400 tokens) is all the interviewer sees.
        </p>
      )}
      {resumes.map((r) => (
        <div
          key={r.id}
          className={cn(
            'rounded-control border bg-panel px-4 py-3.5 transition-colors',
            r.isActive ? 'border-accent/40' : 'border-line',
          )}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="truncate text-sm font-medium">{r.name}</span>
              {r.isActive ? (
                <Badge tone="accent">Active</Badge>
              ) : (
                <button
                  className="cursor-pointer text-xs text-muted hover:text-fg"
                  onClick={() => void run(() => api.updateResume(r.id, { isActive: true }))}
                >
                  Use this one
                </button>
              )}
            </div>
            <div className="flex shrink-0 gap-1">
              <Button
                variant="ghost"
                size="sm"
                aria-label="Edit summary"
                icon={<Pencil size={14} />}
                onClick={() => {
                  setEditing(editing === r.id ? null : r.id);
                  setDraft(r.condensedMd);
                }}
              />
              <Button
                variant="ghost"
                size="sm"
                aria-label="Delete resume"
                icon={<Trash2 size={14} />}
                onClick={() => void run(() => api.deleteResume(r.id))}
              />
            </div>
          </div>
          {editing === r.id ? (
            <div className="mt-3 flex flex-col gap-2">
              <Textarea
                rows={12}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                className="font-mono text-xs"
              />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Check size={14} />}
                  disabled={!draft.trim()}
                  onClick={() =>
                    void run(async () => {
                      await api.updateResume(r.id, { condensedMd: draft });
                      setEditing(null);
                    })
                  }
                >
                  Save
                </Button>
              </div>
            </div>
          ) : (
            r.isActive && (
              <div className="mt-3 max-h-48 overflow-y-auto whitespace-pre-wrap text-[13px] leading-relaxed text-muted">
                <LightMarkdown text={r.condensedMd} />
              </div>
            )
          )}
        </div>
      ))}
      {intake}
      {active === undefined && resumes.length > 0 && (
        <p className="text-xs text-warning">Pick a resume to use.</p>
      )}
    </div>
  );
}

/** Renders only **bold** (all the condensed resume uses); everything else stays plain text. */
function LightMarkdown({ text }: { text: string }) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={i} className="font-medium text-fg">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    ),
  );
}
