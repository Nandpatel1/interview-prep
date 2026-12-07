import type { InterviewConfig } from './domain.js';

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
