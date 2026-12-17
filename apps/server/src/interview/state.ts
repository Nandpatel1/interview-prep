import type { InterviewStatus } from '@ip/shared';

/**
 * Allowed status transitions (architecture §7):
 * setup → connecting → live ⇄ paused → wrapping → evaluating → report → debrief? → closed
 * A closed interview can reopen the discussion any time (closed ⇄ debrief, F4.4).
 * Lessons (Phase 8): setup → lesson → closed ⇄ lesson (continued any time).
 */
const NEXT: Record<InterviewStatus, readonly InterviewStatus[]> = {
  setup: ['connecting', 'lesson'],
  connecting: ['live', 'wrapping'],
  live: ['paused', 'wrapping'],
  paused: ['live', 'wrapping'],
  wrapping: ['evaluating'],
  evaluating: ['report'],
  report: ['debrief', 'closed'],
  debrief: ['closed'],
  closed: ['debrief', 'lesson'],
  lesson: ['closed'],
};

export class InvalidTransition extends Error {
  constructor(
    readonly from: InterviewStatus,
    readonly to: InterviewStatus,
  ) {
    super(`Can't go from "${from}" to "${to}"`);
  }
}

export function canTransition(from: InterviewStatus, to: InterviewStatus): boolean {
  return NEXT[from].includes(to);
}

export function assertTransition(from: InterviewStatus, to: InterviewStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransition(from, to);
}

/** The interview is over for the candidate: no more talking to the interviewer. */
export const isFinished = (s: InterviewStatus) =>
  s === 'wrapping' || s === 'evaluating' || s === 'report' || s === 'debrief' || s === 'closed';
