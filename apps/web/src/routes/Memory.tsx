import { useCallback, useEffect, useMemo, useState } from 'react';
import { Brain, Eraser, Feather, History as HistoryIcon, ListChecks, RefreshCw } from 'lucide-react';
import {
  INTERVIEW_TYPES,
  type MemoryItem,
  type MemoryItemPatch,
  type MemoryResponse,
  type MemoryStatus,
} from '@ip/shared';
import { api } from '@/lib/api';
import { PageHeader } from '@/components/shell/AppShell';
import { PageSkeleton } from '@/components/shell/Skeleton';
import { Button, Card, CardHeader, SegmentedControl, Select, Spinner, useToast } from '@/components/ui';
import { TYPE_INFO } from '@/features/setup/types';
import { KIND_INFO, KIND_ORDER } from '@/features/memory/kinds';
import { MemoryItemRow } from '@/features/memory/MemoryItemRow';
import { ProfileCard } from '@/features/memory/ProfileCard';
import { ForgetDialog } from '@/features/memory/ForgetDialog';

const ALL = 'all';
const STATUS_OPTIONS: { value: MemoryStatus; label: string }[] = [
  { value: 'active', label: 'In use' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'archived', label: 'Faded' },
];
const POLL_MS = 3000;

/** `/memory` — what the interviewer remembers, and the controls to change it (F6.6). */
export default function Memory() {
  const toast = useToast();
  const [data, setData] = useState<MemoryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<string>(ALL);
  const [status, setStatus] = useState<MemoryStatus>('active');
  const [forgetting, setForgetting] = useState(false);
  const [catchingUp, setCatchingUp] = useState(false);

  const load = useCallback(
    () =>
      api
        .memory()
        .then((m) => {
          setData(m);
          setError(null);
        })
        .catch((e: unknown) => setError((e as Error).message)),
    [],
  );
  useEffect(() => void load(), [load]);
  // While interviews are being written into memory, refresh until it's done.
  const writing = data?.writing ?? 0;
  useEffect(() => {
    if (!writing) return;
    const t = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(t);
  }, [writing, load]);

  const shown = useMemo(
    () =>
      (data?.items ?? []).filter(
        (i) =>
          i.status === status &&
          (type === ALL || i.typeTags.includes('*') || i.typeTags.includes(type as never)),
      ),
    [data, type, status],
  );
  const counts = useMemo(() => {
    const c: Record<MemoryStatus, number> = { active: 0, resolved: 0, archived: 0 };
    for (const i of data?.items ?? []) c[i.status] += 1;
    return c;
  }, [data]);

  const replace = (item: MemoryItem) =>
    setData((d) => d && { ...d, items: d.items.map((x) => (x.id === item.id ? item : x)) });

  const change = async (item: MemoryItem, patch: MemoryItemPatch) => {
    try {
      replace(await api.updateMemoryItem(item.id, patch));
      if (patch.status === 'resolved') toast.show({ title: 'Moved to Resolved' });
      if (patch.status === 'active') toast.show({ title: 'In use again' });
    } catch (err) {
      toast.show({ tone: 'danger', title: (err as Error).message });
    }
  };
  const remove = async (item: MemoryItem) => {
    try {
      await api.deleteMemoryItem(item.id);
      setData((d) => d && { ...d, items: d.items.filter((x) => x.id !== item.id) });
      toast.show({ title: 'Forgotten', description: item.text });
    } catch (err) {
      toast.show({ tone: 'danger', title: (err as Error).message });
    }
  };
  const catchUp = async () => {
    setCatchingUp(true);
    try {
      setData(await api.memoryCatchUp());
    } catch (err) {
      toast.show({ tone: 'danger', title: (err as Error).message });
    } finally {
      setCatchingUp(false);
    }
  };

  if (!data)
    return (
      <>
        <PageHeader title="Memory" description="What the interviewer remembers about you, and why." />
        <PageSkeleton shape="cards" error={error} />
      </>
    );

  const empty = data.items.length === 0 && !data.profile.md;
  const groups = KIND_ORDER.map((kind) => ({ kind, items: shown.filter((i) => i.kind === kind) })).filter(
    (g) => g.items.length,
  );

  return (
    <div className="flex flex-col gap-6 pb-10 [&>header]:mb-4">
      <PageHeader title="Memory" description="What the interviewer remembers about you, and why." />

      <HowItWorks />

      {(data.missing > 0 || writing > 0) && (
        <Card padding="px-6 py-4" className="flex flex-wrap items-center gap-4">
          {writing > 0 ? (
            <>
              <Spinner size={16} />
              <p className="flex-1 text-sm text-muted">
                Adding {writing === 1 ? 'an interview' : `${writing} interviews`} to memory… This takes a few
                seconds each.
              </p>
            </>
          ) : (
            <>
              <HistoryIcon size={16} className="text-faint" />
              <p className="flex-1 text-sm text-muted">
                {data.missing === 1 ? '1 scored interview isn’t' : `${data.missing} scored interviews aren’t`}{' '}
                in memory yet, for example from before memory existed.
              </p>
              <Button
                size="sm"
                icon={<RefreshCw size={14} />}
                loading={catchingUp}
                onClick={() => void catchUp()}
              >
                Add {data.missing === 1 ? 'it' : 'them'}
              </Button>
            </>
          )}
        </Card>
      )}

      <ProfileCard profile={data.profile} onSaved={(profile) => setData((d) => d && { ...d, profile })} />

      {empty ? (
        <Card className="flex flex-col items-center gap-3 py-12 text-center">
          <Brain size={24} className="text-faint" />
          <p className="text-[15px] font-medium">Nothing remembered yet</p>
          <p className="max-w-md text-sm text-muted">
            After your first scored interview, weak spots, strengths and the questions you were asked show up
            here.
          </p>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <SegmentedControl
              ariaLabel="Status"
              value={status}
              onChange={setStatus}
              options={STATUS_OPTIONS.map((o) => ({ ...o, label: `${o.label} ${counts[o.value]}` }))}
            />
            <Select
              ariaLabel="Interview type"
              value={type}
              onChange={setType}
              options={[
                { value: ALL, label: 'All types' },
                ...INTERVIEW_TYPES.map((t) => ({ value: t, label: TYPE_INFO[t].label })),
              ]}
            />
          </div>

          {groups.length === 0 ? (
            <Card className="py-10 text-center text-sm text-muted">
              {status === 'active'
                ? 'Nothing in use for this filter.'
                : status === 'resolved'
                  ? 'Nothing resolved yet. Weak spots move here once you score well on them.'
                  : 'Nothing has faded yet. Minor items that stop coming up fade after 60 days or 8 interviews.'}
            </Card>
          ) : (
            groups.map((g) => (
              <Card key={g.kind}>
                <CardHeader
                  title={
                    <span className="flex items-baseline gap-2">
                      {KIND_INFO[g.kind].title}
                      <span className="text-[13px] font-normal text-faint">{g.items.length}</span>
                    </span>
                  }
                  description={KIND_INFO[g.kind].description}
                />
                <ul className="-mx-2 flex flex-col">
                  {g.items.map((item) => (
                    <MemoryItemRow
                      key={item.id}
                      item={item}
                      onChange={(p) => change(item, p)}
                      onDelete={() => void remove(item)}
                    />
                  ))}
                </ul>
              </Card>
            ))
          )}
        </>
      )}

      {!empty && (
        <Card padding="px-6 py-5" className="flex flex-wrap items-center gap-4">
          <div className="flex-1">
            <p className="text-[15px] font-medium">Forget everything</p>
            <p className="mt-1 text-sm text-muted">
              Start the interviewer’s memory from scratch. Interviews and reports are kept.
            </p>
          </div>
          <Button variant="danger" icon={<Eraser size={16} />} onClick={() => setForgetting(true)}>
            Forget everything
          </Button>
        </Card>
      )}
      <ForgetDialog open={forgetting} onOpenChange={setForgetting} onForgotten={setData} />
    </div>
  );
}

function HowItWorks() {
  const steps = [
    {
      icon: <Feather size={16} className="text-accent" />,
      title: 'Remembers what matters',
      text: 'After each scored interview, a small model notes weak spots, strengths, your goals and the questions you had.',
    },
    {
      icon: <ListChecks size={16} className="text-accent" />,
      title: 'Brings it back when useful',
      text: 'Each interview starts with a short brief, so it skips questions you’ve had and returns to weak spots.',
    },
    {
      icon: <Eraser size={16} className="text-accent" />,
      title: 'Forgets the rest',
      text: 'Weak spots you’ve fixed are resolved; minor things that stop coming up fade. Pin anything to keep it.',
    },
  ];
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {steps.map((s) => (
        <div key={s.title} className="rounded-card border border-line bg-panel/50 px-5 py-4">
          <p className="flex items-center gap-2 text-sm font-medium">
            {s.icon}
            {s.title}
          </p>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{s.text}</p>
        </div>
      ))}
    </div>
  );
}
