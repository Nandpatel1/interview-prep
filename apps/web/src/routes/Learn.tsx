import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowRight, GraduationCap, Layers3, Play, Plus, RotateCcw, Sparkles } from 'lucide-react';
import {
  EFFORTS,
  INTERVIEWER_MODELS,
  type DueCard,
  type Effort,
  type InterviewerModel,
  type LessonGoal,
  type LessonKnown,
  type LessonSuggestion,
  type LessonSummary,
} from '@ip/shared';
import { api, ApiError } from '@/lib/api';
import { unlockAudio } from '@/audio/context';
import { Badge, Button, Card, Field, Input, SegmentedControl, useToast } from '@/components/ui';
import { cn } from '@/lib/cn';
import { EFFORT_LABELS, MODEL_LABELS, TYPE_INFO } from '@/features/setup/types';
import { formatDuration } from '@/features/report/score';
import { ReviewDialog } from '@/features/learn/ReviewDialog';

const KNOWN: { value: LessonKnown; label: string }[] = [
  { value: 'new', label: 'New to me' },
  { value: 'basics', label: 'I know the basics' },
  { value: 'solid', label: 'Know it well, go deep' },
];
const GOALS: { value: LessonGoal; label: string }[] = [
  { value: 'interview', label: 'For interviews' },
  { value: 'understand', label: 'Understand deeply' },
  { value: 'refresh', label: 'Quick refresher' },
];
const LENGTHS = ['10', '20', '30', '45'] as const;

const EXAMPLES = ['Consistent hashing', 'How B-tree indexes work', 'Java virtual threads', 'Raft consensus'];

/** Learn (Phase 8): pick a topic and get taught; flashcards to review; your past lessons. */
export default function Learn() {
  const navigate = useNavigate();
  const toast = useToast();
  const [topic, setTopic] = useState('');
  const [source, setSource] = useState<string | undefined>(undefined);
  const [known, setKnown] = useState<LessonKnown>('basics');
  const [goal, setGoal] = useState<LessonGoal>('interview');
  const [minutes, setMinutes] = useState<(typeof LENGTHS)[number]>('20');
  const [focus, setFocus] = useState('');
  const [showFocus, setShowFocus] = useState(false);
  const [model, setModel] = useState<InterviewerModel>('claude-opus-5-5');
  const [effort, setEffort] = useState<Effort>('medium');
  const [starting, setStarting] = useState(false);

  const [suggestions, setSuggestions] = useState<LessonSuggestion[]>([]);
  const [lessons, setLessons] = useState<LessonSummary[] | null>(null);
  const [due, setDue] = useState<DueCard[]>([]);
  const [reviewing, setReviewing] = useState(false);

  const load = () => {
    void api.lessons().then(setLessons).catch(() => setLessons([]));
    void api.dueCards().then(setDue).catch(() => {});
  };
  useEffect(() => {
    load();
    void api.lessonSuggestions().then(setSuggestions).catch(() => {});
    void api
      .settings()
      .then((s) => {
        setModel(s.interviewerModel);
        setEffort(s.interviewerEffort);
      })
      .catch(() => {});
  }, []);

  const start = async () => {
    const t = topic.trim();
    if (t.length < 2 || starting) return;
    setStarting(true);
    await unlockAudio(); // this click lets the teacher speak in the room
    try {
      const lesson = await api.createLesson({
        topic: t,
        known,
        goal,
        minutes: Number(minutes),
        ...(focus.trim() ? { focus: focus.trim() } : {}),
        teacher: { model, effort },
        ...(source ? { sourceInterviewId: source } : {}),
      });
      void navigate(`/lesson/${lesson.id}`, { state: { autostart: true } });
    } catch (err) {
      setStarting(false);
      toast.show({ tone: 'danger', title: err instanceof ApiError ? err.message : 'Could not start the lesson.' });
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-8 py-10">
      <header className="flex flex-col gap-2">
        <h1 className="flex items-center gap-3 text-[28px] font-semibold tracking-tight">
          <GraduationCap size={28} className="text-accent" /> Learn
        </h1>
        <p className="max-w-2xl text-[15px] leading-relaxed text-muted">
          Pick anything and Alex teaches it to you by voice: step-by-step visuals that move as it talks, quick
          checks, interactive demos and practice. Interrupt any time. You keep the notes and flashcards.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <Card className="flex flex-col gap-6" padding="p-7">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void start();
            }}
            className="flex flex-col gap-6"
          >
            <label className="flex flex-col gap-2.5">
              <span className="text-[15px] font-semibold">What do you want to learn?</span>
              <Input
                autoFocus
                value={topic}
                maxLength={200}
                onChange={(e) => {
                  setTopic(e.target.value);
                  setSource(undefined);
                }}
                placeholder={`e.g. ${EXAMPLES.join(', ')}`}
                className="h-12 text-[15px]"
              />
            </label>

            {suggestions.length > 0 && (
              <div className="-mt-2 flex flex-col gap-2">
                <span className="flex items-center gap-1.5 text-xs text-faint">
                  <Sparkles size={12} /> Suggested from your interviews
                </span>
                <div className="flex flex-wrap gap-2">
                  {suggestions.map((s) => (
                    <button
                      type="button"
                      key={s.topic}
                      title={s.why}
                      onClick={() => {
                        setTopic(s.topic);
                        setSource(s.sourceInterviewId);
                        setGoal('interview');
                      }}
                      className={cn(
                        'max-w-full cursor-pointer truncate rounded-full border px-3 py-1.5 text-[13px] transition-colors duration-150',
                        topic === s.topic
                          ? 'border-accent/60 bg-accent/10 text-fg'
                          : 'border-line bg-panel text-muted hover:border-line-strong hover:text-fg',
                      )}
                    >
                      {s.topic}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid gap-5 sm:grid-cols-2">
              <Choice label="You know it" wide>
                <SegmentedControl ariaLabel="How well you know it" value={known} onChange={setKnown} options={KNOWN} />
              </Choice>
              <Choice label="Goal" wide>
                <SegmentedControl ariaLabel="Goal" value={goal} onChange={setGoal} options={GOALS} />
              </Choice>
              <Choice label="Minutes" hint="a target, not a timer">
                <SegmentedControl
                  ariaLabel="Length in minutes"
                  value={minutes}
                  onChange={setMinutes}
                  options={LENGTHS.map((m) => ({ value: m, label: m }))}
                />
              </Choice>
              <Choice label="Teacher">
                <div className="flex flex-wrap gap-2">
                  <SegmentedControl<InterviewerModel>
                    ariaLabel="Teacher model"
                    value={model}
                    onChange={setModel}
                    options={INTERVIEWER_MODELS.map((m) => ({ value: m, label: MODEL_LABELS[m] }))}
                  />
                  <SegmentedControl<Effort>
                    ariaLabel="Teacher effort"
                    value={effort}
                    onChange={setEffort}
                    options={EFFORTS.map((e) => ({ value: e, label: EFFORT_LABELS[e] }))}
                  />
                </div>
              </Choice>
            </div>

            {showFocus ? (
              <Field label="Anything specific?" hint="optional">
                <Input
                  autoFocus
                  value={focus}
                  maxLength={300}
                  onChange={(e) => setFocus(e.target.value)}
                  placeholder="e.g. how it handles a node failing; I keep mixing it up with sharding"
                />
              </Field>
            ) : (
              <button
                type="button"
                onClick={() => setShowFocus(true)}
                className="-mt-1 inline-flex w-fit cursor-pointer items-center gap-1.5 text-[13px] text-muted transition-colors hover:text-fg"
              >
                <Plus size={14} /> Anything specific you want covered?
              </button>
            )}

            <div className="flex items-center justify-between gap-4 border-t border-line pt-5">
              <p className="text-[13px] text-muted">
                {source ? 'Aimed at what went wrong in that interview.' : 'Starts with one question about what you know.'}
              </p>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                icon={<Play size={16} />}
                loading={starting}
                disabled={topic.trim().length < 2}
              >
                Start lesson
              </Button>
            </div>
          </form>
        </Card>

        <div className="flex flex-col gap-6">
          <Card className="flex flex-col gap-4" padding="p-6">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-full bg-accent/12 text-accent">
                <Layers3 size={18} />
              </div>
              <div>
                <p className="text-sm font-semibold">Flashcards</p>
                <p className="text-[13px] text-muted">
                  {due.length ? `${due.length} due for review` : 'Nothing due right now'}
                </p>
              </div>
            </div>
            <Button
              variant={due.length ? 'primary' : 'secondary'}
              icon={<RotateCcw size={15} />}
              disabled={!due.length}
              onClick={() => setReviewing(true)}
            >
              Review
            </Button>
            <p className="text-xs leading-relaxed text-faint">
              Cards come back after 1, 3, 7, 16 and 35 days as you get them right: a few minutes a day keeps it
              all fresh.
            </p>
          </Card>
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Your lessons</h2>
        {lessons === null ? (
          <div className="h-20 animate-pulse rounded-card bg-panel" />
        ) : lessons.length === 0 ? (
          <p className="text-sm text-muted">Your lessons will be listed here, with their notes and cards.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {lessons.map((l) => (
              <LessonRow key={l.id} lesson={l} />
            ))}
          </ul>
        )}
      </section>

      <ReviewDialog
        open={reviewing}
        onOpenChange={(o) => {
          setReviewing(o);
          if (!o) load();
        }}
        cards={due}
        mode="review"
      />
    </div>
  );
}

function Choice({
  label,
  hint,
  wide = false,
  children,
}: {
  label: string;
  hint?: string;
  /** Takes the whole row (long option labels). */
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('flex flex-col gap-2', wide && 'sm:col-span-2')}>
      <span className="text-[13px] font-medium">
        {label}
        {hint && <span className="ml-2 font-normal text-faint">{hint}</span>}
      </span>
      {children}
    </div>
  );
}

function LessonRow({ lesson: l }: { lesson: LessonSummary }) {
  const spent = formatDuration(l.elapsedMs || null);
  const running = l.status === 'lesson';
  const when = new Date(l.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' });
  return (
    <li>
      <Link
        to={`/lesson/${l.id}`}
        className="group flex items-center gap-4 rounded-card border border-line bg-panel/60 px-5 py-4 transition-colors duration-150 hover:border-line-strong hover:bg-raised"
      >
        <GraduationCap size={18} className="shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{l.topic}</p>
          <p className="mt-0.5 truncate text-[13px] text-muted">
            {[
              when,
              spent,
              l.cards ? `${l.cards} card${l.cards === 1 ? '' : 's'}${l.due ? ` · ${l.due} due` : ''}` : '',
              l.source ? `after your ${TYPE_INFO[l.source.type].label} interview` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {running ? (
          <Badge tone="accent" dot>
            In progress
          </Badge>
        ) : l.status === 'setup' ? (
          <Badge>Not started</Badge>
        ) : l.hasNotes ? (
          <Badge tone="success">Notes ready</Badge>
        ) : null}
        <ArrowRight size={16} className="shrink-0 text-faint transition-transform group-hover:translate-x-0.5" />
      </Link>
    </li>
  );
}
