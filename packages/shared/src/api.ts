import type {
  BoardItem,
  EvaluationReport,
  EvaluationStatus,
  InterviewConfig,
  InterviewInfo,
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

export interface SettingsPatch {
  voice?: string;
  pttKey?: string;
  micDeviceId?: string | null;
  defaultDurationMin?: number;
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
}
