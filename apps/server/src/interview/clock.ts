import type { ClockState } from '@ip/shared';

/** Past the planned length plus this, the server closes the interview itself (F2.6). */
export const HARD_STOP_GRACE_MS = 5 * 60_000;
const WARN_AT = 0.8;

export const formatClock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Server-side interview time (F2.6). Runs only while the interview is live and someone is in the
 * room; pauses, disconnects and server restarts stop it (elapsed time is persisted by the caller).
 */
export class InterviewClock {
  private since: number | null = null;
  private warned: boolean;
  private timeUp: boolean;

  constructor(
    private base: number,
    readonly plannedMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.warned = base >= plannedMs * WARN_AT;
    this.timeUp = base >= plannedMs;
  }

  get running(): boolean {
    return this.since !== null;
  }

  elapsed(): number {
    return this.base + (this.since === null ? 0 : this.now() - this.since);
  }

  start(): void {
    this.since ??= this.now();
  }

  stop(): void {
    if (this.since === null) return;
    this.base += this.now() - this.since;
    this.since = null;
  }

  state(): ClockState {
    return { elapsedMs: Math.round(this.elapsed()), plannedMs: this.plannedMs, running: this.running };
  }

  /** `[12:30 / 30:00]`, prefixed to every message the interviewer receives. */
  tag(): string {
    return `[${formatClock(this.elapsed())} / ${formatClock(this.plannedMs)}]`;
  }

  /** A one-line pacing note for the next candidate turn, at most once per threshold. */
  nudge(): string | null {
    const e = this.elapsed();
    if (!this.timeUp && e >= this.plannedMs) {
      this.timeUp = this.warned = true;
      return '(time is up — wrap up now)';
    }
    if (!this.warned && e >= this.plannedMs * WARN_AT) {
      this.warned = true;
      const left = Math.max(1, Math.round((this.plannedMs - e) / 60_000));
      return `(time check: ~${left} min left — start steering to a close)`;
    }
    return null;
  }

  /**
   * Lessons (F8.2): the planned length is a target, not a deadline. One note when it's reached;
   * the learner decides whether to keep going.
   */
  lessonNudge(): string | null {
    if (this.timeUp || this.elapsed() < this.plannedMs) return null;
    this.timeUp = this.warned = true;
    return `(time check: the planned ${Math.round(this.plannedMs / 60_000)} min are up — offer to wrap up with a recap or keep going; their choice)`;
  }

  /** Milliseconds of running time until the hard stop (planned + grace). */
  untilHardStop(): number {
    return this.plannedMs + HARD_STOP_GRACE_MS - this.elapsed();
  }
}
