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

export type InterviewerModel = 'claude-opus-5-5' | 'claude-sonnet-5-5';
export type Effort = 'low' | 'medium' | 'high';

export interface AppSettings {
  voice: string;
  pttKey: string;
  micDeviceId: string | null;
  defaultDurationMin: number;
  interviewerModel: InterviewerModel;
  interviewerEffort: Effort;
}

/** Default interviewer voice — chosen by the user in F0.5. */
export const DEFAULT_VOICE = 'aura-2-arcas-en';
