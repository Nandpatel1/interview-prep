import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Download, FolderOpen } from 'lucide-react';
import {
  LEVELS,
  type AppSettings,
  type DataInfo,
  type Effort,
  type InterviewerModel,
  type Level,
  type PttMode,
  type SettingsPatch,
  type SystemStatus,
} from '@ip/shared';
import { Link } from 'react-router';
import { api } from '@/lib/api';
import { PageHeader } from '@/components/shell/AppShell';
import { Button, Card, CardHeader, SegmentedControl, Spinner, Tooltip, useToast } from '@/components/ui';
import { formatBytes, formatUsd } from '@/lib/format';
import { DURATIONS, LEVEL_LABELS } from '@/features/setup/types';
import { MicCheck, ServicesCheck } from '@/features/setup/ReadyCheck';
import { VoicePicker } from '@/features/settings/VoicePicker';
import { ShortcutRecorder } from '@/features/settings/ShortcutRecorder';
import { DeleteAllDialog } from '@/features/settings/DeleteAllDialog';
import { SettingsSkeleton } from '@/components/shell/Skeleton';

const MODEL_NOTES: Record<InterviewerModel, string> = {
  'claude-opus-5-5':
    'Best follow-up questions and judgement. Uses your Claude plan’s limits fastest; replies start a little later.',
  'claude-sonnet-5-5':
    'Faster replies and about half the plan usage per interview; a little less probing on hard follow-ups.',
};
const EFFORT_NOTES: Record<Effort, string> = {
  low: 'Quickest turn-around; fine for practice and voice drills.',
  medium: 'The default: quick enough for conversation, thinks about what to probe next.',
  high: 'Thinks longest before each reply. Noticeably slower to answer in a voice interview.',
};

/** `/settings` (F7.2): voice, push-to-talk, mic, defaults, interviewer model, services, data. */
export default function Settings() {
  const toast = useToast();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api
      .settings()
      .then(setSettings)
      .catch((e: unknown) => setError((e as Error).message));
  }, []);

  const save = useCallback(
    async (patch: SettingsPatch) => {
      setSettings((s) => (s ? { ...s, ...patch } : s)); // optimistic
      try {
        setSettings(await api.updateSettings(patch));
      } catch (err) {
        toast.show({ tone: 'danger', title: `Couldn’t save: ${(err as Error).message}` });
        setSettings(await api.settings().catch(() => null));
      }
    },
    [toast],
  );

  if (error) return <p className="py-10 text-sm text-danger">{error}</p>;
  if (!settings) return <SettingsSkeleton />;

  return (
    <div className="flex flex-col gap-6 pb-10 [&>header]:mb-4">
      <PageHeader
        title="Settings"
        description="Saved as you change them. Changes apply to the next interview you open."
      />

      <Card>
        <CardHeader
          title="Interviewer voice"
          description="Deepgram Aura-2 voices. Press ▶ to hear one before choosing it."
        />
        <VoicePicker
          voice={settings.voice}
          speed={settings.voiceSpeed}
          onVoice={(voice) => void save({ voice })}
          onSpeed={(voiceSpeed) => void save({ voiceSpeed })}
        />
      </Card>

      <Card>
        <CardHeader
          title="Push-to-talk"
          description="Works anywhere in the interview room, even while typing in the editor."
        />
        <div className="grid gap-6 md:grid-cols-2">
          <Row label="Shortcut">
            <ShortcutRecorder value={settings.pttKey} onChange={(pttKey) => void save({ pttKey })} />
          </Row>
          <Row
            label="How it works"
            hint={
              settings.pttMode === 'hold'
                ? 'Hold the shortcut while you talk; let go to send.'
                : 'Press once to start talking, press again to send.'
            }
          >
            <SegmentedControl<PttMode>
              ariaLabel="Push-to-talk mode"
              value={settings.pttMode}
              onChange={(pttMode) => void save({ pttMode })}
              options={[
                { value: 'toggle', label: 'Press to start / stop' },
                { value: 'hold', label: 'Hold to talk' },
              ]}
            />
          </Row>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Microphone"
          description="Pick your mic and check that your words come through. A few seconds of audio go to Deepgram."
        />
        <MicCheck
          title="Mic test"
          deviceId={settings.micDeviceId}
          onOk={() => {}}
          onDeviceChange={(micDeviceId) => void save({ micDeviceId })}
        />
      </Card>

      <Card>
        <CardHeader title="Interview defaults" description="Pre-selected on the new-interview screen." />
        <div className="grid gap-6 md:grid-cols-2">
          <Row label="Length">
            <SegmentedControl
              ariaLabel="Default length"
              value={String(settings.defaultDurationMin)}
              onChange={(v) => void save({ defaultDurationMin: Number(v) })}
              options={[
                ...DURATIONS.map((d) => ({ value: String(d), label: `${d} min` })),
                ...((DURATIONS as readonly number[]).includes(settings.defaultDurationMin)
                  ? []
                  : [
                      {
                        value: String(settings.defaultDurationMin),
                        label: `${settings.defaultDurationMin} min`,
                      },
                    ]),
              ]}
            />
          </Row>
          <Row label="Level">
            <SegmentedControl<Level>
              ariaLabel="Default level"
              value={settings.defaultLevel}
              onChange={(defaultLevel) => void save({ defaultLevel })}
              options={LEVELS.map((l) => ({ value: l, label: LEVEL_LABELS[l] }))}
            />
          </Row>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Interviewer model"
          description="Runs on your Claude subscription through Claude Code. Scoring always uses Opus at high effort."
        />
        <div className="grid gap-6 md:grid-cols-2">
          <Row label="Model" hint={MODEL_NOTES[settings.interviewerModel]}>
            <SegmentedControl<InterviewerModel>
              ariaLabel="Interviewer model"
              value={settings.interviewerModel}
              onChange={(interviewerModel) => void save({ interviewerModel })}
              options={[
                { value: 'claude-opus-5-5', label: 'Opus 5.5' },
                { value: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
              ]}
            />
          </Row>
          <Row label="Effort" hint={EFFORT_NOTES[settings.interviewerEffort]}>
            <SegmentedControl<Effort>
              ariaLabel="Interviewer effort"
              value={settings.interviewerEffort}
              onChange={(interviewerEffort) => void save({ interviewerEffort })}
              options={[
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
              ]}
            />
          </Row>
        </div>
      </Card>

      <ServicesCard creditUsd={settings.deepgramCreditUsd} />

      <DataCard />
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-sm font-medium">{label}</p>
      {children}
      {hint && <p className="text-[13px] leading-relaxed text-muted">{hint}</p>}
    </div>
  );
}

/** Claude login + Deepgram key and credit (F7.2). */
function ServicesCard({ creditUsd }: { creditUsd: number }) {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [estimate, setEstimate] = useState<number | null>(null);
  useEffect(() => {
    void api
      .status()
      .then(setStatus)
      .catch(() => {});
    void api
      .usage()
      .then((u) => setEstimate(u.credit.remainingUsd))
      .catch(() => {});
  }, [creditUsd]);

  const balance = status?.deepgram.balanceUsd ?? null;
  return (
    <Card>
      <CardHeader
        title="Claude and Deepgram"
        description="The Deepgram key lives in .env on this computer and never reaches the browser."
      />
      <div className="flex flex-col gap-4">
        <ServicesCheck title="Status" />
        <p className="text-sm text-muted">
          Deepgram credit:{' '}
          {balance !== null ? (
            <span className="font-medium text-fg">{formatUsd(balance)} left</span>
          ) : estimate !== null ? (
            <>
              <span className="font-medium text-fg">about {formatUsd(estimate)} left</span> (estimated from
              your usage; the key can’t read the real balance). Set the starting amount on the{' '}
              <Link to="/usage" className="text-accent hover:underline">
                Usage
              </Link>{' '}
              page.
            </>
          ) : (
            '…'
          )}
        </p>
      </div>
    </Card>
  );
}

/** Data location, size, export (F5.5) and delete-all (F7.2). */
function DataCard() {
  const [info, setInfo] = useState<DataInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    void api
      .dataInfo()
      .then(setInfo)
      .catch((e: unknown) => setError((e as Error).message));
  }, []);

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <Card>
      <CardHeader
        title="Your data"
        description="Everything stays on this computer: one SQLite file plus a folder of workspace files."
      />
      {!info ? (
        <div className="py-6">{error ? <p className="text-sm text-danger">{error}</p> : <Spinner />}</div>
      ) : (
        <div className="flex flex-col gap-6">
          <div>
            <p className="mb-2 text-xs text-faint">Location</p>
            <div className="flex items-center gap-2 rounded-control border border-line bg-raised px-3.5 py-2.5">
              <FolderOpen size={15} className="shrink-0 text-faint" aria-hidden />
              <code className="min-w-0 flex-1 truncate font-mono text-[13px] text-fg">{info.dataDir}</code>
              <Tooltip content={copied ? 'Copied' : 'Copy path'}>
                <button
                  onClick={() => void copy(info.dataDir)}
                  aria-label="Copy the data folder path"
                  className="cursor-pointer rounded-md p-1.5 text-muted transition-colors hover:bg-hover hover:text-fg"
                >
                  {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
                </button>
              </Tooltip>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Fact label="Total size" value={formatBytes(info.totalBytes)} />
            <Fact label="Database" value={formatBytes(info.dbBytes)} />
            <Fact label="Workspace files" value={formatBytes(info.workspaceBytes)} />
            <Fact label="Interviews" value={String(info.interviews)} />
          </dl>
          <div className="flex flex-wrap items-center gap-4 border-t border-line pt-5">
            <a href={api.exportUrl} download>
              <Button icon={<Download size={16} />}>Export all data</Button>
            </a>
            <p className="text-sm text-muted">
              One JSON file with every interview, report, transcript, workspace file and setting.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 border-t border-line pt-5">
            <DeleteAllDialog onDeleted={setInfo} />
            <p className="text-sm text-muted">
              Removes every interview and everything remembered. Settings and usage history stay.
            </p>
          </div>
        </div>
      )}
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tracking-tight">{value}</dd>
    </div>
  );
}
