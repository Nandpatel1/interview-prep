import { useState } from 'react';
import { Pencil, UserRound } from 'lucide-react';
import { Button, Card, CardHeader, Textarea, useToast } from '@/components/ui';
import { Markdown } from '@/features/workspace/board/Markdown';
import { api } from '@/lib/api';
import { relativeDay } from '@/lib/format';

/** The profile the interviewer reads before every interview; editable (F6.6). */
export function ProfileCard({
  profile,
  onSaved,
}: {
  profile: { md: string; updatedAt: string };
  onSaved: (p: { md: string; updatedAt: string }) => void;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(profile.md);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      onSaved(await api.saveProfile(draft.trim()));
      setEditing(false);
      toast.show({ tone: 'success', title: 'Profile saved' });
    } catch (err) {
      toast.show({ tone: 'danger', title: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Profile"
        description={
          profile.md
            ? `Read before every interview. Rewritten after each one; your edits are kept. Updated ${relativeDay(profile.updatedAt)}.`
            : 'Read before every interview. Written after your first scored interview, or write it yourself.'
        }
        action={
          !editing && (
            <Button
              size="sm"
              variant="ghost"
              icon={<Pencil size={14} />}
              onClick={() => {
                setDraft(profile.md);
                setEditing(true);
              }}
            >
              Edit
            </Button>
          )
        }
      />
      {editing ? (
        <div className="flex flex-col gap-3">
          <Textarea
            autoFocus
            rows={7}
            value={draft}
            maxLength={4000}
            aria-label="Profile"
            placeholder={
              '- Preparing for senior backend interviews at fintechs\n- Works mostly in Java and Postgres'
            }
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-faint">Short bullet points work best. Keep it under ~120 words.</p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button variant="primary" loading={saving} onClick={() => void save()}>
                Save
              </Button>
            </div>
          </div>
        </div>
      ) : profile.md ? (
        <div className="text-[15px] leading-relaxed text-muted">
          <Markdown source={profile.md} />
        </div>
      ) : (
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-line px-4 py-4 text-sm text-muted">
          <UserRound size={16} className="shrink-0 text-faint" />
          Nothing yet.
        </div>
      )}
    </Card>
  );
}
