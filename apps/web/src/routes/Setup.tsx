import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ArrowLeft, ArrowRight, Mic } from 'lucide-react';
import {
  DEFAULT_INTERVIEWER,
  EFFORTS,
  INTERVIEW_TYPES,
  INTERVIEWER_MODELS,
  LEVELS,
  type AppSettings,
  type Effort,
  type InterviewerModel,
  type InterviewType,
  type Level,
  type Resume,
} from '@ip/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { unlockAudio } from '@/audio/context';
import { PageHeader } from '@/components/shell/AppShell';
import { Button, Card, Field, Input, Kbd, SegmentedControl, Spinner, useToast } from '@/components/ui';
import {
  DURATIONS,
  EFFORT_LABELS,
  EFFORT_NOTES,
  interviewerLabel,
  LEVEL_LABELS,
  MODEL_LABELS,
  MODEL_NOTES,
  TECH_SUGGESTIONS,
  TYPE_INFO,
} from '@/features/setup/types';
import { ResumePanel } from '@/features/setup/ResumePanel';
import { MicCheck, ServicesCheck, SoundCheck } from '@/features/setup/ReadyCheck';

type Step = 1 | 2 | 3;
const STEPS: { n: Step; label: string }[] = [
  { n: 1, label: 'Type' },
  { n: 2, label: 'Details' },
  { n: 3, label: 'Ready check' },
];

interface Draft {
  type: InterviewType;
  level: Level;
  durationMin: number;
  custom: boolean;
  tech: string;
  role: string;
  focus: string;
  model: InterviewerModel;
  effort: Effort;
}

/** "Try it" and "Practice this" (F5.1, F5.4) open the setup screen with a type and a focus. */
interface Preset {
  type?: InterviewType;
  focus?: string;
}

/** `/new` — the setup screen (F2.1): type → details → ready check → Start. */
export default function Setup() {
  const navigate = useNavigate();
  const toast = useToast();
  const location = useLocation();
  const [preset] = useState(() => {
    const st = location.state as Preset | null;
    return st?.type && (INTERVIEW_TYPES as readonly string[]).includes(st.type) ? st : null;
  });
  // A preset type skips straight to the details.
  const [step, setStep] = useState<Step>(preset ? 2 : 1);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [resume, setResume] = useState<Resume | null | undefined>(undefined);
  const [starting, setStarting] = useState(false);

  // Pre-fill: length, level and interviewer from Settings (F7.2), the rest from the last interview,
  // then the preset.
  useEffect(() => {
    void Promise.all([api.lastConfig().catch(() => null), api.settings().catch(() => null)]).then(
      ([last, s]) => {
        setSettings(s);
        const durationMin = s?.defaultDurationMin ?? last?.durationMin ?? 30;
        setDraft({
          type: preset?.type ?? last?.type ?? 'hld',
          level: s?.defaultLevel ?? last?.level ?? 'mid',
          durationMin,
          custom: !(DURATIONS as readonly number[]).includes(durationMin),
          tech: last?.tech ?? '',
          role: last?.role ?? '',
          focus: preset ? (preset.focus ?? '') : (last?.focus ?? ''),
          model: s?.interviewerModel ?? DEFAULT_INTERVIEWER.model,
          effort: s?.interviewerEffort ?? DEFAULT_INTERVIEWER.effort,
        });
      },
    );
    void api
      .resumes()
      .then((list) => setResume(list.find((r) => r.isActive) ?? null))
      .catch(() => setResume(null));
  }, [preset]);

  if (!draft) return <Spinner />;
  const set = (p: Partial<Draft>) => setDraft({ ...draft, ...p });

  const needsResume = draft.type === 'resume' && !resume;
  const needsTech = draft.type === 'tech' && !draft.tech.trim();
  const durationOk = draft.durationMin >= 5 && draft.durationMin <= 120;
  const detailsOk = !needsResume && !needsTech && durationOk;

  const start = async () => {
    setStarting(true);
    await unlockAudio(); // this click lets the interviewer speak in the room
    try {
      const iv = await api.createInterview({
        type: draft.type,
        level: draft.level,
        durationMin: draft.durationMin,
        ...(draft.type === 'tech' ? { tech: draft.tech.trim() } : {}),
        role: draft.role.trim() || undefined,
        focus: draft.focus.trim() || undefined,
        interviewer: { model: draft.model, effort: draft.effort },
      });
      navigate(`/interview/${iv.id}`, { state: { autostart: true } });
    } catch (err) {
      toast.show({ tone: 'danger', title: (err as Error).message });
      setStarting(false);
    }
  };

  return (
    <>
      <PageHeader
        title="New interview"
        description="Pick a type, set the details, check your audio, then start."
      />
      <Stepper step={step} onPick={(n) => (n < step || (n === 3 && detailsOk) || n === 2) && setStep(n)} />

      <div key={step} className="mt-10 animate-fade-in">
        {step === 1 && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {INTERVIEW_TYPES.map((t) => {
              const info = TYPE_INFO[t];
              const Icon = info.icon;
              const selected = draft.type === t;
              return (
                <button
                  key={t}
                  onClick={() => set({ type: t })}
                  onDoubleClick={() => (set({ type: t }), setStep(2))}
                  aria-pressed={selected}
                  className={cn(
                    'flex cursor-pointer flex-col items-start gap-4 rounded-card border bg-panel p-5 text-left transition-[border-color,background-color,box-shadow] duration-150',
                    selected
                      ? 'border-accent/60 bg-raised shadow-glow'
                      : 'border-line hover:border-line-strong hover:bg-raised',
                  )}
                >
                  <div
                    className={cn(
                      'flex size-10 items-center justify-center rounded-control',
                      selected ? 'bg-accent/15 text-accent' : 'bg-raised text-muted',
                    )}
                  >
                    <Icon size={20} strokeWidth={1.75} />
                  </div>
                  <div>
                    <p className="text-[15px] font-medium">{info.label}</p>
                    <p className="mt-1 text-[13px] leading-snug text-muted">{info.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {step === 2 && (
          <div className="grid max-w-2xl gap-8">
            <ChosenType type={draft.type} onChange={() => setStep(1)} />
            {draft.type === 'tech' && (
              <Field label="Which technology?">
                <Input
                  autoFocus
                  value={draft.tech}
                  maxLength={80}
                  onChange={(e) => set({ tech: e.target.value })}
                  placeholder="e.g. Spring Boot, React, Kubernetes"
                />
                <div className="flex flex-wrap gap-2">
                  {TECH_SUGGESTIONS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => set({ tech: t })}
                      className={cn(
                        'h-7 cursor-pointer rounded-full border px-3 text-xs transition-colors',
                        draft.tech === t
                          ? 'border-accent/50 bg-accent/10 text-fg'
                          : 'border-line text-muted hover:border-line-strong hover:text-fg',
                      )}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </Field>
            )}

            {(draft.type === 'resume' || draft.type === 'mixed') && (
              <div className="flex flex-col gap-3">
                <p className="text-[13px] font-medium">
                  Your resume
                  {draft.type === 'mixed' && <span className="ml-2 font-normal text-faint">optional</span>}
                </p>
                <ResumePanel onChange={setResume} />
              </div>
            )}

            <div className="flex flex-col gap-2">
              <span className="text-[13px] font-medium">Level</span>
              <SegmentedControl
                ariaLabel="Level"
                value={draft.level}
                onChange={(level) => set({ level })}
                options={LEVELS.map((l) => ({ value: l, label: LEVEL_LABELS[l] }))}
              />
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-[13px] font-medium">Duration</span>
              <div className="flex items-center gap-3">
                <SegmentedControl
                  ariaLabel="Duration"
                  value={draft.custom ? 'custom' : String(draft.durationMin)}
                  onChange={(v) =>
                    v === 'custom' ? set({ custom: true }) : set({ custom: false, durationMin: Number(v) })
                  }
                  options={[
                    ...DURATIONS.map((d) => ({ value: String(d), label: `${d} min` })),
                    { value: 'custom', label: 'Custom' },
                  ]}
                />
                {draft.custom && (
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={5}
                      max={120}
                      value={draft.durationMin}
                      onChange={(e) => set({ durationMin: Number(e.target.value) })}
                      className={cn('w-20', !durationOk && 'border-danger/60')}
                      aria-label="Minutes"
                    />
                    <span className="text-sm text-muted">min</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-[13px] font-medium">Interviewer</span>
              <div className="flex flex-wrap items-center gap-3">
                <SegmentedControl<InterviewerModel>
                  ariaLabel="Interviewer model"
                  value={draft.model}
                  onChange={(model) => set({ model })}
                  options={INTERVIEWER_MODELS.map((m) => ({ value: m, label: MODEL_LABELS[m] }))}
                />
                <SegmentedControl<Effort>
                  ariaLabel="Interviewer effort"
                  value={draft.effort}
                  onChange={(effort) => set({ effort })}
                  options={EFFORTS.map((e) => ({ value: e, label: EFFORT_LABELS[e] }))}
                />
              </div>
              <p className="text-[13px] leading-relaxed text-muted">
                {MODEL_NOTES[draft.model]} {EFFORT_NOTES[draft.effort]}
              </p>
            </div>

            <Field label="Target role or company" hint="optional">
              <Input
                value={draft.role}
                maxLength={120}
                onChange={(e) => set({ role: e.target.value })}
                placeholder="e.g. Senior backend engineer at a fintech"
              />
            </Field>
            <Field label="Anything to focus on?" hint="optional">
              <Input
                value={draft.focus}
                maxLength={300}
                onChange={(e) => set({ focus: e.target.value })}
                placeholder="e.g. caching and consistency, concurrency, leadership stories"
              />
            </Field>
          </div>
        )}

        {step === 3 && (
          <div className="grid max-w-2xl gap-6">
            <Card padding="p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-faint">Summary</p>
              <p className="mt-2 text-lg font-semibold tracking-tight">
                {TYPE_INFO[draft.type].label}
                {draft.type === 'tech' && draft.tech ? ` · ${draft.tech}` : ''}
              </p>
              <p className="mt-1 text-sm text-muted">
                {LEVEL_LABELS[draft.level]} · {draft.durationMin} min
                {draft.role.trim() && ` · ${draft.role.trim()}`}
                {resume && (draft.type === 'resume' || draft.type === 'mixed') && ` · uses “${resume.name}”`}
              </p>
              {draft.focus.trim() && <p className="mt-2 text-sm text-muted">Focus: {draft.focus.trim()}</p>}
              <p className="mt-2 text-sm text-muted" data-testid="summary-interviewer">
                Interviewer: {interviewerLabel({ model: draft.model, effort: draft.effort })}
              </p>
            </Card>
            <ServicesCheck />
            <MicCheck
              deviceId={settings?.micDeviceId ?? null}
              onOk={() => {}}
              onDeviceChange={(micDeviceId) =>
                void api
                  .updateSettings({ micDeviceId })
                  .then(setSettings)
                  .catch(() => {})
              }
            />
            <SoundCheck onOk={() => {}} />
            <p className="text-[13px] text-muted">
              The interviewer opens as soon as you start.{' '}
              {settings?.pttMode === 'hold'
                ? 'Hold the talk shortcut while you answer, and let go to send.'
                : 'Press the talk shortcut to answer, and again to send.'}{' '}
              Press <Kbd combo="?" className="mx-0.5 align-middle" /> in the room for all shortcuts.
            </p>
          </div>
        )}
      </div>

      <div className="mt-12 flex items-center justify-between border-t border-line pt-6">
        {step > 1 ? (
          <Button variant="ghost" icon={<ArrowLeft size={16} />} onClick={() => setStep((step - 1) as Step)}>
            Back
          </Button>
        ) : (
          <span />
        )}
        {step < 3 ? (
          <Button
            variant="primary"
            disabled={step === 2 && !detailsOk}
            onClick={() => setStep((step + 1) as Step)}
          >
            Next <ArrowRight size={16} />
          </Button>
        ) : (
          <Button
            variant="primary"
            size="lg"
            loading={starting}
            icon={<Mic size={18} />}
            onClick={() => void start()}
          >
            Start interview
          </Button>
        )}
      </div>
    </>
  );
}

function Stepper({ step, onPick }: { step: Step; onPick: (n: Step) => void }) {
  return (
    <ol className="flex items-center gap-3">
      {STEPS.map((s, i) => (
        <li key={s.n} className="flex items-center gap-3">
          <button
            onClick={() => onPick(s.n)}
            className={cn(
              'flex cursor-pointer items-center gap-2.5 text-sm transition-colors',
              s.n === step ? 'text-fg' : s.n < step ? 'text-muted hover:text-fg' : 'text-faint',
            )}
          >
            <span
              className={cn(
                'flex size-6 items-center justify-center rounded-full border text-xs font-medium',
                s.n === step
                  ? 'border-accent bg-accent text-accent-ink'
                  : s.n < step
                    ? 'border-accent/40 text-accent'
                    : 'border-line',
              )}
            >
              {s.n}
            </span>
            {s.label}
          </button>
          {i < STEPS.length - 1 && <span className="h-px w-10 bg-line" />}
        </li>
      ))}
    </ol>
  );
}

/** The type picked on step 1 (or preset from the dashboard), with a way back. */
function ChosenType({ type, onChange }: { type: InterviewType; onChange: () => void }) {
  const info = TYPE_INFO[type];
  const Icon = info.icon;
  return (
    <div className="-mb-2 flex items-center gap-2.5 text-sm">
      <Icon size={16} className="text-accent" />
      <span className="font-medium text-fg">{info.label}</span>
      <button
        type="button"
        onClick={onChange}
        className="cursor-pointer text-[13px] text-faint transition-colors hover:text-accent"
      >
        Change
      </button>
    </div>
  );
}
