import { TTS_SAMPLE_RATE } from '@ip/shared';
import type { ConversationEvents } from '../claude/conversation.js';
import type { InterviewToolHandlers } from '../interview/tools.js';
import { NOTES_SYSTEM } from '../lesson/notes.js';
import { DEMO_SYSTEM } from '../lesson/demo.js';
import type { OneShot } from '../claude/oneshot.js';
import type { SttProvider } from '../voice/stt.js';
import type { TtsEvents } from '../voice/tts.js';
import { EVALUATION_MODEL } from '../evaluation/evaluator.js';
import { WRITER_SYSTEM } from '../memory/writer.js';
import { JUDGE_SYSTEM } from '../memory/consolidate.js';
import { PROFILE_SYSTEM } from '../memory/profile.js';

/**
 * Stand-ins for Claude and Deepgram, used only by the end-to-end test (F7.7) when the server
 * runs with FAKE_CLAUDE=1 / FAKE_VOICE=1. They answer instantly and deterministically, so the
 * whole flow (setup → room → report → dashboard) can be tested without model or voice costs.
 */

const USAGE = { model: 'fake', input: 10, cacheRead: 0, cacheWrite: 0, output: 10 };
const later = (fn: () => void, ms = 30) => void setTimeout(fn, ms);

export const FAKE_TRANSCRIPT = 'I would start by clarifying the requirements and the expected traffic.';

const REPLIES = [
  "Hi, I'm Alex. This is a short system design round. Let's design a URL shortener. Where would you start?",
  'Okay, makes sense. How would you generate the short codes?',
  'Got it. And how would you keep redirects fast under heavy read traffic?',
  'Right. What happens when a link is updated or deleted?',
];
const GOODBYE = 'Thanks for your time today. Your feedback comes next.';

/** A scripted interviewer: one reply per message, streamed in two deltas. */
export function fakeConversation(events: ConversationEvents) {
  let n = 0;
  let sessionSent = false;
  let closed = false;
  return {
    start() {},
    send(text: string) {
      if (!sessionSent) {
        sessionSent = true;
        events.onSessionId(`fake-${Date.now()}`);
      }
      const reply = /goodbye|ended the interview|time limit/i.test(text)
        ? GOODBYE
        : (REPLIES[Math.min(n++, REPLIES.length - 1)] ?? GOODBYE);
      const cut = reply.indexOf(' ', Math.floor(reply.length / 2));
      later(() => {
        if (closed) return;
        events.onTextDelta(reply.slice(0, cut));
        later(() => {
          if (closed) return;
          events.onTextDelta(reply.slice(cut));
          // The context grows each turn like a real one, so long runs exercise compaction (F2.10).
          events.onTurnEnd({ usage: { ...USAGE, cacheRead: 1000 + 120 * n }, failure: null });
        });
      });
    },
    async interrupt() {},
    close() {
      closed = true;
    },
  };
}

/**
 * A scripted teacher (Phase 8): puts up a roadmap and a walkthrough with a [step 2] cue, then a
 * quiz, then answers plainly. Tools are called directly, like the real SDK would.
 */
export function fakeLessonConversation(events: ConversationEvents, tools: InterviewToolHandlers) {
  let n = 0;
  let sessionSent = false;
  let closed = false;
  const say = (reply: string) => {
    const cut = reply.indexOf(' ', Math.floor(reply.length / 2));
    later(() => {
      if (closed) return;
      events.onTextDelta(reply.slice(0, cut));
      later(() => {
        if (closed) return;
        events.onTextDelta(reply.slice(cut));
        events.onTurnEnd({ usage: { ...USAGE, cacheRead: 1000 + 120 * n }, failure: null });
      });
    });
  };
  return {
    start() {},
    send(text: string) {
      if (!sessionSent) {
        sessionSent = true;
        events.onSessionId(`fake-lesson-${Date.now()}`);
      }
      const step = n++;
      if (/tapped/.test(text)) return say('No problem, let me put it another way: think of a clock face.');
      if (step === 0) {
        tools.lessonPlan({ steps: ['The big idea', 'How keys find nodes', 'Try it'], current: 0 });
        tools.walkthrough({
          title: 'Keys on a ring',
          frames: [
            {
              caption: 'Nodes sit on a ring',
              kind: 'mermaid',
              content: 'flowchart LR\n  K[key 42] --> N1[node A]\n  N1 --> N2[node B]',
            },
            { caption: 'The key goes to the next node clockwise', highlight: ['N1'] },
          ],
        });
        return say("Hi, I'm Alex. Picture a ring of servers. [step 2] A key walks clockwise to the first node.");
      }
      if (step === 1) {
        tools.quiz({
          question: 'Where does a key go?',
          options: ['The next node clockwise', 'A random node'],
          answer: 0,
          explain: 'It walks clockwise to the first node it meets.',
        });
        return say('Quick check: have a go at the question on the board.');
      }
      return say("Nice, that's the core of it. Want to try one yourself?");
    },
    async interrupt() {},
    close() {
      closed = true;
    },
  };
}

const SCORECARD = {
  overall: 64,
  hireSignal: 'lean_yes',
  summary: 'A clear, structured start with sensible requirements; the caching discussion stayed shallow.',
  dimensions: Array.from({ length: 6 }, (_, i) => ({
    name: `dimension ${i + 1}`,
    score: [4, 3, 3, 2, 3, 4][i],
    evidence: 'Shown in the scripted answers.',
    advice: 'Name a concrete strategy and its trade-off.',
  })),
  questions: [
    {
      question: 'Design a URL shortener',
      answerQuality: 3,
      notes: 'Started with requirements.',
      idealAnswerSketch: 'Requirements, estimates, API, ID generation, storage, caching, invalidation.',
    },
  ],
  strengths: ['Clarifies requirements first'],
  improvements: ['Go deeper on cache invalidation'],
  studyTopics: ['Cache invalidation strategies'],
};

/** Haiku and the evaluator, answered from fixed fixtures by which job is asking. */
export const fakeOneShot: OneShot = async (req) => {
  let text: string;
  if (req.model === EVALUATION_MODEL) text = JSON.stringify(SCORECARD);
  else if (req.system === WRITER_SYSTEM)
    text = JSON.stringify({
      digest: 'Scripted end-to-end interview about a URL shortener.',
      questions: ['Design a URL shortener'],
      items: [
        {
          kind: 'weakness',
          types: ['hld'],
          text: 'Weak at cache invalidation strategies',
          importance: 3,
          dimension: null,
        },
      ],
    });
  else if (req.system === JUDGE_SYSTEM) text = JSON.stringify({ matches: [] });
  else if (req.system === PROFILE_SYSTEM) text = '- Practising system design.';
  else if (req.system === NOTES_SYSTEM)
    text = JSON.stringify({
      notes: '**Key ideas**\n- Keys walk clockwise to the next node on the ring.',
      cards: [{ front: 'Where does a key go on the ring?', back: 'To the first node clockwise.' }],
    });
  else if (req.system === DEMO_SYSTEM)
    text = '<!doctype html><html><body><button>Add node</button></body></html>';
  else text = '- Notes from a scripted conversation.';
  return { text, usage: USAGE };
};

/** Silent speech: 100 ms of zeros per chunk, so playback and "spoken" timing still happen. */
export function fakeTts(events: TtsEvents) {
  const pending: number[] = [];
  const silence = Buffer.alloc(Math.round(TTS_SAMPLE_RATE * 0.1) * 2);
  return {
    warm() {},
    speak(replyId: number) {
      pending.push(replyId);
      later(() => {
        const i = pending.indexOf(replyId);
        if (i === -1) return;
        pending.splice(i, 1);
        events.onAudio(replyId, silence);
        if (!pending.includes(replyId)) events.onDrained(replyId);
      });
    },
    clear() {
      pending.length = 0;
    },
    close() {
      pending.length = 0;
    },
    hasPending: (replyId: number) => pending.includes(replyId),
  };
}

/** Every recording "says" the same sentence. */
export const fakeStt: SttProvider = {
  start({ onPartial }) {
    return {
      pushAudio() {},
      finalize: async () => {
        onPartial(FAKE_TRANSCRIPT);
        return { text: FAKE_TRANSCRIPT, audioSeconds: 1 };
      },
      cancel() {},
    };
  },
};
