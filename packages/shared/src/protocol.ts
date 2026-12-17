/**
 * WebSocket protocol between the interview room and the server (plan/architecture.md §8).
 *
 * Socket URL: `/ws?interviewId=<id>`. JSON text frames carry the messages below; binary frames
 * carry audio:
 *   client → server: raw mic audio, 16-bit little-endian mono PCM @ 16 kHz (MIC_SAMPLE_RATE).
 *   server → client: TTS audio with a 9-byte header (see encodeAudioFrame), PCM @ 24 kHz.
 */

import type {
  BoardItem,
  ClockState,
  EvaluationStatus,
  InterviewInfo,
  LessonPlan,
  LessonReaction,
} from './domain.js';

export const MIC_SAMPLE_RATE = 16_000;
export const TTS_SAMPLE_RATE = 24_000;

export type InterviewerState = 'idle' | 'thinking' | 'speaking';

export type ClientMessage =
  /** The candidate is in the room and ready: the interviewer opens (F2.8). */
  | { type: 'interview.start' }
  /** "End interview" button, after the confirm dialog (F2.7). */
  | { type: 'interview.end' }
  | { type: 'interview.pause' }
  | { type: 'interview.resume' }
  | { type: 'ptt.start' }
  | { type: 'ptt.stop' }
  | { type: 'ptt.cancel' }
  | { type: 'text.answer'; text: string }
  /** Share button / ⌘↵: let the interviewer look at the workspace (F3.5). */
  | { type: 'workspace.share' }
  /** Start (or restart) the post-interview discussion with the mentor (F4.5). */
  | { type: 'debrief.start' }
  /** "End discussion" button. */
  | { type: 'debrief.end' }
  /** Lessons (F8.4): a reaction chip ("I'm lost", "Quiz me"…). Cuts the teacher in like a raised hand. */
  | { type: 'lesson.react'; reaction: LessonReaction }
  /** The learner clicked an option of a quiz on the board. */
  | { type: 'quiz.answer'; itemId: string; choice: number }
  /** "Ask about this": the next message is about this board item (null clears it). */
  | { type: 'board.point'; itemId: string | null; step?: number }
  | { type: 'tts.stop' };

/** Per-turn latency breakdown in ms (F1.8). `null` = stage didn't happen (e.g. typed answer). */
export interface TurnMetrics {
  replyId: number;
  stopToFinal: number | null;
  finalToFirstDelta: number | null;
  firstDeltaToSentence: number | null;
  sentenceToFirstAudio: number | null;
  firstAudioToPlayback: number | null;
  /** Candidate stopped (or sent text) → interviewer audio starts playing. */
  total: number | null;
}

export interface TranscriptTurn {
  id: string;
  role: 'candidate' | 'interviewer';
  text: string;
  /** True if the interviewer was cut off by the candidate (barge-in). */
  interrupted?: boolean;
}

export type ServerMessage =
  | {
      type: 'session.ready';
      interviewId: string;
      interview: InterviewInfo;
      clock: ClockState;
      transcript: TranscriptTurn[];
      /** Everything on the interviewer's board so far, oldest first. */
      board: BoardItem[];
      /** Only meaningful once the interview is over (Phase 4). */
      evaluation: EvaluationStatus;
      /** Lessons only: the roadmap, and demos still being built. */
      lesson?: { plan: LessonPlan | null; pending: PendingBoardItem[] };
    }
  /** The evaluation of this interview started, failed or finished (F4.1). */
  | { type: 'evaluation'; evaluation: EvaluationStatus }
  /** Interview status changed (architecture §7). */
  | { type: 'state.changed'; interview: InterviewInfo; clock: ClockState }
  /** Clock correction (sent on start/pause/resume and with every turn). */
  | { type: 'clock'; clock: ClockState }
  /** The interviewer put something on the board (F3.2). */
  | { type: 'board.item'; item: BoardItem }
  /** A board item changed (a quiz was answered). */
  | { type: 'board.updated'; item: BoardItem }
  /**
   * Show step `step` (0-based) of walkthrough `itemId` once the voice reaches character `at` of
   * reply `replyId` (F8.3). Sent when the teacher writes a `[step N]` cue.
   */
  | { type: 'board.cue'; replyId: number; at: number; itemId: string; step: number }
  /** Something is being built for the board (an interactive demo), or failed to build. */
  | { type: 'board.pending'; pending: PendingBoardItem[] }
  /** The lesson's roadmap changed. */
  | { type: 'lesson.plan'; plan: LessonPlan }
  /** Lesson notes and flashcards after the lesson: being written, or ready. */
  | { type: 'lesson.notes'; state: 'writing' | 'done' | 'failed' }
  /** The interviewer created starter files (F3.6). */
  | { type: 'workspace.seeded'; paths: string[] }
  /** Share acknowledged: sent to the interviewer now, or with the candidate's next answer. */
  | { type: 'workspace.shared'; when: 'now' | 'next_turn' }
  | { type: 'stt.partial'; text: string }
  | { type: 'stt.final'; turn: TranscriptTurn }
  | { type: 'stt.empty' }
  | { type: 'interviewer.state'; state: InterviewerState; replyId?: number }
  | { type: 'interviewer.delta'; replyId: number; text: string }
  | { type: 'interviewer.done'; replyId: number; turn: TranscriptTurn }
  | { type: 'tts.done'; replyId: number }
  | { type: 'turn.metrics'; metrics: TurnMetrics }
  | { type: 'error'; code: ErrorCode; message: string; fatal?: boolean };

/** A board item that is still being made (a demo), shown as a placeholder. */
export interface PendingBoardItem {
  key: string;
  title: string;
  state: 'building' | 'failed';
}

export type ErrorCode =
  | 'claude_not_logged_in'
  | 'claude_usage_limit'
  | 'claude_error'
  | 'stt_failed'
  | 'tts_failed'
  | 'bad_request'
  /** The action isn't allowed in the interview's current state (e.g. talking while paused). */
  | 'bad_state';

// ---- binary TTS frames ---------------------------------------------------------------------

export const AUDIO_FRAME_HEADER = 9;
export const AUDIO_KIND_TTS = 1;

/** [u8 kind][u32 replyId][u32 seq][PCM …], little-endian. */
export function encodeAudioFrame(replyId: number, seq: number, pcm: Uint8Array): Uint8Array {
  const out = new Uint8Array(AUDIO_FRAME_HEADER + pcm.byteLength);
  const view = new DataView(out.buffer);
  view.setUint8(0, AUDIO_KIND_TTS);
  view.setUint32(1, replyId, true);
  view.setUint32(5, seq, true);
  out.set(pcm, AUDIO_FRAME_HEADER);
  return out;
}

export function decodeAudioFrame(buf: ArrayBuffer): {
  kind: number;
  replyId: number;
  seq: number;
  pcm: ArrayBuffer;
} {
  const view = new DataView(buf);
  return {
    kind: view.getUint8(0),
    replyId: view.getUint32(1, true),
    seq: view.getUint32(5, true),
    pcm: buf.slice(AUDIO_FRAME_HEADER),
  };
}

/** `/ws/mic-test` (F7.3): live captions while testing the mic before an interview. */
export type MicTestServerMessage =
  | { type: 'ready' }
  | { type: 'partial'; text: string }
  | { type: 'final'; text: string }
  | { type: 'error'; message: string };
