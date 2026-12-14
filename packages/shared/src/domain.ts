/** Interview types offered on the setup screen (see plan/phase-2). */
export const INTERVIEW_TYPES = [
  'resume',
  'tech',
  'dsa',
  'lld',
  'hld',
  'database',
  'behavioral',
  'mixed',
] as const;
export type InterviewType = (typeof INTERVIEW_TYPES)[number];

/** Interview lifecycle (plan/architecture.md §7). */
export const INTERVIEW_STATUSES = [
  'setup',
  'connecting',
  'live',
  'paused',
  'wrapping',
  'evaluating',
  'report',
  'debrief',
  'closed',
] as const;
export type InterviewStatus = (typeof INTERVIEW_STATUSES)[number];

export const INTERVIEWER_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5'] as const;
export type InterviewerModel = (typeof INTERVIEWER_MODELS)[number];
export const EFFORTS = ['low', 'medium', 'high'] as const;
export type Effort = (typeof EFFORTS)[number];
/** Who runs the interview: chosen on the setup screen, fixed for that interview. */
export interface Interviewer {
  model: InterviewerModel;
  effort: Effort;
}
/** Pre-selected on the setup screen until Settings says otherwise (plan README §2). */
export const DEFAULT_INTERVIEWER: Interviewer = { model: 'claude-opus-5-5', effort: 'medium' };
export const PTT_MODES = ['toggle', 'hold'] as const;
/** toggle: press to start, press again to send · hold: talk while the key is held. */
export type PttMode = (typeof PTT_MODES)[number];

export interface AppSettings {
  voice: string;
  /** Aura-2 speaking speed, 0.7–1.5 (1 = normal). */
  voiceSpeed: number;
  pttKey: string;
  pttMode: PttMode;
  micDeviceId: string | null;
  defaultDurationMin: number;
  defaultLevel: Level;
  interviewerModel: InterviewerModel;
  interviewerEffort: Effort;
  /** Starting Deepgram credit in USD; usage is subtracted to estimate what's left (F5.6). */
  deepgramCreditUsd: number;
  /** The first-run welcome was completed or skipped (F7.6). */
  onboarded: boolean;
}

export const VOICE_SPEED = { min: 0.7, max: 1.5, step: 0.05 } as const;

/** Aura-2 voices offered in Settings: the ones compared in the F0.5 bake-off. */
export const VOICES: { id: string; label: string; note: string }[] = [
  { id: 'aura-2-arcas-en', label: 'Arcas', note: 'Male · American · natural, smooth, clear' },
  { id: 'aura-2-orion-en', label: 'Orion', note: 'Male · American · approachable, calm, polite' },
  { id: 'aura-2-pluto-en', label: 'Pluto', note: 'Male · American · smooth, calm, empathetic' },
  { id: 'aura-2-draco-en', label: 'Draco', note: 'Male · British · warm, approachable, baritone' },
  { id: 'aura-2-athena-en', label: 'Athena', note: 'Female · American · calm, smooth, professional' },
  { id: 'aura-2-hera-en', label: 'Hera', note: 'Female · American · smooth, warm, professional' },
  { id: 'aura-2-vesta-en', label: 'Vesta', note: 'Female · American · natural, patient, empathetic' },
  { id: 'aura-2-juno-en', label: 'Juno', note: 'Female · American · natural, engaging, breathy' },
];

/** Default interviewer voice — chosen by the user in F0.5. */
export const DEFAULT_VOICE = 'aura-2-arcas-en';

export const LEVELS = ['junior', 'mid', 'senior', 'staff'] as const;
export type Level = (typeof LEVELS)[number];

/** How an interview ended (F2.7). */
export const END_REASONS = ['interviewer', 'candidate_voice', 'candidate_button', 'time_cap'] as const;
export type EndReason = (typeof END_REASONS)[number];

/** What the candidate chose on the setup screen (F2.1). Stored in `interviews.config_json`. */
export interface InterviewConfig {
  type: InterviewType;
  level: Level;
  durationMin: number;
  /** Technology-specific interviews: the chosen tech, e.g. "Spring Boot". */
  tech?: string;
  /** Optional "Target role or company". */
  role?: string;
  /** Optional "Anything to focus on?". */
  focus?: string;
  /**
   * Model and effort of the live interviewer. Always set on interviews created since it was added;
   * older ones fall back to the Settings default.
   */
  interviewer?: Interviewer;
  /** Set when the interview uses a resume (resume type, or mixed when one exists). */
  resumeId?: string;
  /** Phase 1 playground interview (`/interview/test`). */
  playground?: boolean;
}

/** Interview as the browser sees it. */
export interface InterviewInfo {
  id: string;
  config: InterviewConfig;
  status: InterviewStatus;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  endReason: EndReason | null;
}

/** Server-side interview clock (F2.6). The browser interpolates while `running`. */
export interface ClockState {
  elapsedMs: number;
  plannedMs: number;
  running: boolean;
}

export interface Resume {
  id: string;
  name: string;
  condensedMd: string;
  isActive: boolean;
  createdAt: string;
  /** Length of the original text, for display only (the raw text never goes to the browser list). */
  rawChars: number;
}

/** What the interviewer can put on the board (F3.2). */
export const BOARD_KINDS = ['code', 'text', 'mermaid', 'table'] as const;
export type BoardKind = (typeof BOARD_KINDS)[number];

export interface BoardItem {
  id: string;
  kind: BoardKind;
  title: string;
  content: string;
  language?: string;
  createdAt: string;
}

/** Candidate workspace limits (F3.4). */
export const WORKSPACE_MAX_FILES = 200;
export const WORKSPACE_MAX_FILE_BYTES = 200 * 1024;

export interface WorkspaceFile {
  path: string;
  size: number;
  /** Created by the interviewer with seed_workspace (F3.6). */
  seeded: boolean;
}

/** The candidate's files (paths use "/"). The whiteboard is separate and not listed here. */
export interface WorkspaceTree {
  files: WorkspaceFile[];
  dirs: string[];
  readOnly: boolean;
}

// ---- evaluation (Phase 4) -------------------------------------------------------------------

export const HIRE_SIGNALS = ['strong_no', 'no', 'lean_no', 'lean_yes', 'yes', 'strong_yes'] as const;
export type HireSignal = (typeof HIRE_SIGNALS)[number];

/** One rubric dimension (F4.2). `score` is 1–5, or null when the interview never touched it. */
export interface DimensionScore {
  name: string;
  score: number | null;
  evidence: string;
  advice: string;
}

export interface QuestionReview {
  question: string;
  /** 1–5, or null when the candidate didn't get to answer it. */
  answerQuality: number | null;
  notes: string;
  idealAnswerSketch: string;
}

/** The evaluator's verdict, stored in `evaluations.report_json`. */
export interface EvaluationReport {
  overall: number;
  hireSignal: HireSignal | null;
  summary: string;
  dimensions: DimensionScore[];
  questions: QuestionReview[];
  strengths: string[];
  improvements: string[];
  studyTopics: string[];
  /** Too little happened to score (or a practice room): there are no real numbers. */
  insufficient?: boolean;
}

/** Where the evaluation of a finished interview stands (F4.1). */
export type EvaluationStatus =
  | { state: 'pending' }
  | { state: 'running'; startedAt: string }
  | { state: 'failed'; message: string }
  | {
      state: 'done';
      overall: number;
      hireSignal: HireSignal | null;
      summary: string;
      insufficient?: boolean;
    };

// ---- memory (Phase 6) -----------------------------------------------------------------------

export const MEMORY_KINDS = [
  'weakness',
  'strength',
  'question_asked',
  'topic_covered',
  'goal',
  'preference',
  'context',
] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export const MEMORY_STATUSES = ['active', 'resolved', 'archived'] as const;
export type MemoryStatus = (typeof MEMORY_STATUSES)[number];

/** Interview types an item applies to; `'*'` = every type. */
export type MemoryTypeTag = InterviewType | '*';

/** One remembered fact (F6.1), e.g. "weak at cache invalidation". */
export interface MemoryItem {
  id: string;
  kind: MemoryKind;
  typeTags: MemoryTypeTag[];
  text: string;
  /** 1–5. */
  importance: number;
  /** How many interviews confirmed it. */
  evidenceCount: number;
  firstSeen: string;
  lastSeen: string;
  status: MemoryStatus;
  /** Pinned items are never forgotten. */
  pinned: boolean;
  /** The rubric dimension a weakness or strength belongs to, if any. */
  dimension: string | null;
}
