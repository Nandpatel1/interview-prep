import { useState, type ReactNode } from 'react';
import { Inbox, Mic, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Dialog,
  DialogClose,
  EmptyState,
  Kbd,
  SegmentedControl,
  Select,
  Spinner,
  Tooltip,
  useToast,
} from '@/components/ui';
import { PageHeader } from '@/components/shell/AppShell';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-8 border-t border-line py-5 first:border-t-0 first:pt-0">
      <span className="w-36 shrink-0 text-xs font-medium uppercase tracking-wider text-faint">{label}</span>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

const SWATCHES = ['bg', 'panel', 'raised', 'line', 'fg', 'muted', 'accent', 'success', 'warning', 'danger'];

/** Hidden route: every base component on one page, for visual checks. */
export default function DevUi() {
  const toast = useToast();
  const [level, setLevel] = useState<'junior' | 'mid' | 'senior'>('mid');
  const [voice, setVoice] = useState<string>();

  return (
    <>
      <PageHeader title="UI kit" description="Design tokens and base components (dev only)." />
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader title="Colour tokens" />
          <div className="grid grid-cols-5 gap-3">
            {SWATCHES.map((s) => (
              <div key={s} className="overflow-hidden rounded-xl border border-line">
                <div className="h-14" style={{ background: `var(--color-${s})` }} />
                <div className="bg-panel px-3 py-2 font-mono text-xs text-muted">{s}</div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title="Typography" />
          <p className="text-[28px] font-semibold tracking-tight">Tell me about a system you designed.</p>
          <p className="mt-2 text-[15px] text-fg">
            Body text sits at 15px for comfortable reading during long sessions.
          </p>
          <p className="mt-1 text-sm text-muted">Muted text is used for secondary information.</p>
          <pre className="mt-4 rounded-xl border border-line bg-bg p-4 font-mono text-[13px] text-accent-strong">
            {'const cache = new LRUCache<string, User>({ max: 500 });'}
          </pre>
        </Card>

        <Card>
          <Row label="Button">
            <Button variant="primary" icon={<Mic size={16} />}>
              Start interview
            </Button>
            <Button>Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger" icon={<Trash2 size={16} />}>
              Delete
            </Button>
            <Button loading>Saving</Button>
            <Button size="sm">Small</Button>
            <Button size="lg" variant="primary">
              Large
            </Button>
          </Row>
          <Row label="Badge">
            <Badge>Neutral</Badge>
            <Badge tone="accent">HLD</Badge>
            <Badge tone="success" dot>
              Strong hire
            </Badge>
            <Badge tone="warning" dot>
              Lean hire
            </Badge>
            <Badge tone="danger">No hire</Badge>
          </Row>
          <Row label="Kbd">
            <Kbd combo="Alt+Space" />
            <Kbd combo="Escape" />
            <Kbd combo="Meta+Shift+L" />
          </Row>
          <Row label="Segmented">
            <SegmentedControl
              ariaLabel="Level"
              value={level}
              onChange={setLevel}
              options={[
                { value: 'junior', label: 'Junior' },
                { value: 'mid', label: 'Mid' },
                { value: 'senior', label: 'Senior' },
              ]}
            />
          </Row>
          <Row label="Select">
            <Select
              ariaLabel="Voice"
              value={voice}
              onChange={setVoice}
              placeholder="Choose a voice"
              options={[
                { value: 'thalia', label: 'Thalia', hint: 'female' },
                { value: 'apollo', label: 'Apollo', hint: 'male' },
                { value: 'andromeda', label: 'Andromeda', hint: 'female' },
              ]}
            />
          </Row>
          <Row label="Tooltip">
            <Tooltip content="Push to talk">
              <Button variant="secondary">Hover me</Button>
            </Tooltip>
          </Row>
          <Row label="Dialog">
            <Dialog
              trigger={<Button>Open dialog</Button>}
              title="End the interview?"
              description="The interviewer will wrap up and your evaluation will start."
              footer={
                <>
                  <DialogClose asChild>
                    <Button variant="ghost">Keep going</Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button variant="danger">End interview</Button>
                  </DialogClose>
                </>
              }
            />
          </Row>
          <Row label="Toast">
            <Button
              onClick={() =>
                toast.show({ title: "Didn't catch that", description: 'Try speaking a little louder.' })
              }
            >
              Info
            </Button>
            <Button onClick={() => toast.show({ tone: 'success', title: 'Workspace shared' })}>
              Success
            </Button>
            <Button onClick={() => toast.show({ tone: 'warning', title: '5 minutes left' })}>Warning</Button>
            <Button
              onClick={() =>
                toast.show({
                  tone: 'danger',
                  title: 'Deepgram connection lost',
                  description: 'Reconnecting…',
                })
              }
            >
              Danger
            </Button>
          </Row>
          <Row label="Spinner">
            <Spinner />
            <Spinner size={24} className="text-accent" />
          </Row>
        </Card>

        <Card>
          <EmptyState
            icon={<Inbox size={24} />}
            title="Empty state"
            description="Used on every page until it has content."
            action={<Button variant="primary">Primary action</Button>}
          />
        </Card>
      </div>
    </>
  );
}
