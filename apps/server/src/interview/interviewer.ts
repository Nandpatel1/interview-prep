import type { AppSettings, Effort, InterviewConfig, Interviewer, SessionPhase } from '@ip/shared';

/** The Settings default: pre-selected on the setup screen, and used when a request names none. */
export const defaultInterviewer = (
  s: Pick<AppSettings, 'interviewerModel' | 'interviewerEffort'>,
): Interviewer => ({
  model: s.interviewerModel,
  effort: s.interviewerEffort,
});

/**
 * Model and effort the live Claude session runs with. The interview's own choice wins; interviews
 * made before the choice existed use the Settings default. The post-interview discussion keeps the
 * interview's model but always runs at medium effort (F4.5). A lesson runs its teacher as chosen.
 */
export function interviewerFor(
  config: Pick<InterviewConfig, 'interviewer'>,
  settings: Pick<AppSettings, 'interviewerModel' | 'interviewerEffort'>,
  phase: SessionPhase = 'interview',
): { model: Interviewer['model']; effort: Effort } {
  const chosen = config.interviewer ?? defaultInterviewer(settings);
  return { model: chosen.model, effort: phase === 'debrief' ? 'medium' : chosen.effort };
}
