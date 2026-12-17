import type {
  AppSettings,
  BoardItem,
  EvaluationReport,
  EvaluationStatus,
  HireSignal,
  InterviewConfig,
  InterviewInfo,
  InterviewType,
  Level,
  MemoryItem,
  MemoryStatus,
  Flashcard,
  InterviewStatus,
  Interviewer,
  LessonGoal,
  LessonKnown,
  LessonPlan,
} from './domain.js';
import type { TranscriptTurn } from './protocol.js';

/** Response of `GET /api/health`. */
export interface HealthResponse {
  ok: true;
  version: string;
  /** Whether the server found a Deepgram key (the key itself never leaves the server). */
  deepgramConfigured: boolean;
}

export const SERVER_PORT_DEFAULT = 4317;

export type SettingsPatch = Partial<AppSettings>;

/** `GET /api/status` (F7.2/F7.3/F7.6): are the prerequisites in place? Cached ~1 min server-side. */
export interface SystemStatus {
  deepgram: {
    state: 'valid' | 'invalid' | 'missing' | 'unreachable';
    /** Real balance when the key may read it (billing scope); else null and the UI shows the estimate. */
    balanceUsd: number | null;
  };
  claude: {
    state: 'ok' | 'not_logged_in' | 'unavailable';
    /** e.g. "Claude Pro"; never the account email. */
    subscription: string | null;
    message?: string;
  };
  checkedAt: string;
}

export interface CreateInterviewRequest {
  config: Omit<InterviewConfig, 'resumeId' | 'playground'>;
}

export interface CreateResumeRequest {
  /** Pasted resume text. PDFs are uploaded as `application/pdf` bodies instead. */
  text: string;
  name?: string;
}

export interface ResumePatch {
  condensedMd?: string;
  name?: string;
  isActive?: boolean;
}

/** `GET /api/interviews/:id/report` (F4.3). */
export interface ReportResponse {
  interview: InterviewInfo;
  evaluation: EvaluationStatus;
  /** Null until the evaluation is done. */
  report: EvaluationReport | null;
  evaluatedAt: string | null;
  /** The interview itself, oldest first. */
  transcript: TranscriptTurn[];
  /** The post-interview discussion (debrief), oldest first. */
  discussion: TranscriptTurn[];
  /** "From your discussion" (F4.6), once a discussion has ended. */
  takeaways: string | null;
  board: BoardItem[];
  stats: { durationMs: number | null; questions: number; hints: number };
  /** Tokens and voice used by this interview (F5.6). */
  usage: UsageTotals;
  /** The memory brief the interviewer was given (F6.4 dev view); null before the room opened. */
  brief: string | null;
}

// ---- dashboard & history (Phase 5) ----------------------------------------------------------

/** One scored interview on a progress chart (F5.1/F5.2). */
export interface ScorePoint {
  id: string;
  /** When the interview took place (started, else created). */
  at: string;
  overall: number;
  level: Level;
  hireSignal: HireSignal | null;
}

export type Trend = 'up' | 'down' | 'flat';

/** A type card on the dashboard (F5.1). Scores exclude "insufficient" reports. */
export interface TypeSummary {
  type: InterviewType;
  /** Finished interviews of this type (scored or not). */
  count: number;
  latest: number | null;
  best: number | null;
  average: number | null;
  /** The last 10 scores, oldest first (sparkline). */
  recent: ScorePoint[];
  /** Latest score against the mean of the 3 before it; null with fewer than 2 scores. */
  trend: Trend | null;
  lastAt: string;
}

/** A recurring improvement theme (F5.4). Phase 6 fills these from memory items. */
export interface WeakArea {
  key: string;
  theme: string;
  /** The most recent concrete advice for it. */
  advice: string;
  /** How many recent evaluations flagged it. */
  count: number;
  lastSeen: string;
  types: InterviewType[];
  /** What "Practice this" pre-fills on the setup screen. */
  practice: { type: InterviewType; focus: string };
}

export interface DashboardResponse {
  stats: { interviews: number; last7Days: number; averageScore: number | null };
  types: TypeSummary[];
  weakAreas: WeakArea[];
  usage: { remainingUsd: number; startUsd: number; cacheEfficiency: number | null };
}

/** Average 1–5 score of one rubric dimension (F5.2). */
export interface DimensionAverage {
  name: string;
  /** The last 5 scored interviews of the type. */
  recent: number | null;
  recentCount: number;
  allTime: number | null;
  allTimeCount: number;
}

/** `GET /api/progress/:type` (F5.2). */
export interface TypeProgressResponse {
  summary: TypeSummary | null;
  /** Every scored interview of the type, oldest first. */
  points: ScorePoint[];
  dimensions: DimensionAverage[];
}

/** A row in `/history` (F5.3). */
export interface HistoryItem {
  interview: InterviewInfo;
  durationMs: number | null;
  /** Null while unscored, and for "insufficient" reports. */
  overall: number | null;
  hireSignal: HireSignal | null;
  insufficient: boolean;
}

/** Claude tokens of one kind of work. */
export interface TokenCounts {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

export const USAGE_PURPOSES = ['interview', 'debrief', 'lesson', 'evaluation', 'background'] as const;
export type UsagePurpose = (typeof USAGE_PURPOSES)[number];

export interface UsageTotals {
  claude: Record<UsagePurpose, TokenCounts>;
  sttSeconds: number;
  ttsChars: number;
  /** Estimated from the published Deepgram rates. */
  deepgramUsd: number;
  /** cache_read ÷ all Claude input (input + cache read + cache write); null with no Claude usage. */
  cacheEfficiency: number | null;
}

export interface InterviewUsage {
  interviewId: string;
  type: InterviewType;
  tech?: string;
  /** Set for lessons (Phase 8): the topic. */
  lesson?: string;
  at: string;
  totals: UsageTotals;
}

/** `GET /api/usage` (F5.6). */
export interface UsageResponse {
  last7Days: UsageTotals;
  /** Includes usage of deleted interviews and of work outside interviews (resume condensing). */
  allTime: UsageTotals;
  credit: { startUsd: number; usedUsd: number; remainingUsd: number };
  /** Newest first. */
  interviews: InterviewUsage[];
}

/** `GET /api/data` (F5.5). */
export interface DataInfo {
  dataDir: string;
  totalBytes: number;
  dbBytes: number;
  workspaceBytes: number;
  interviews: number;
}

// ---- memory (Phase 6) -----------------------------------------------------------------------

/** `GET /api/memory` (F6.6). */
export interface MemoryResponse {
  profile: { md: string; updatedAt: string };
  items: MemoryItem[];
  /** Scored interviews that are not in memory yet (e.g. from before Phase 6, or a failed write). */
  missing: number;
  /** Interviews whose memory is being written right now. */
  writing: number;
}

export interface MemoryItemPatch {
  text?: string;
  pinned?: boolean;
  status?: MemoryStatus;
  importance?: number;
}

// ---- lessons (Phase 8) ----------------------------------------------------------------------

/** `POST /api/lessons`. */
export interface CreateLessonRequest {
  topic: string;
  known: LessonKnown;
  goal: LessonGoal;
  minutes: number;
  focus?: string;
  /** Model and effort of the teacher; the Settings default when left out. */
  teacher?: Interviewer;
  sourceInterviewId?: string;
}

/** A lesson in the Learn list. */
export interface LessonSummary {
  id: string;
  topic: string;
  status: InterviewStatus;
  createdAt: string;
  /** Time spent in the lesson so far. */
  elapsedMs: number;
  minutes: number;
  cards: number;
  due: number;
  hasNotes: boolean;
  source: { interviewId: string; type: InterviewType } | null;
}

/** `GET /api/lessons/:id`: what's left after (and during) a lesson. */
export interface LessonDetail {
  lesson: InterviewInfo;
  elapsedMs: number;
  plan: LessonPlan | null;
  notes: string | null;
  /** Notes and cards are written by Haiku when the lesson ends. */
  notesState: 'none' | 'writing' | 'done' | 'failed';
  cards: Flashcard[];
}

/** `GET /api/lessons/suggestions`: study topics from recent reports and memory weak spots. */
export interface LessonSuggestion {
  topic: string;
  /** e.g. "From your HLD interview, Dec 12". */
  why: string;
  sourceInterviewId?: string;
}

/** `GET /api/cards/due`. */
export interface DueCard extends Flashcard {
  topic: string;
}

export const CARD_RESULTS = ['again', 'good'] as const;
export type CardResult = (typeof CARD_RESULTS)[number];
