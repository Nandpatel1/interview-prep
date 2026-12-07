import { beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { decodeAudioFrame, type ServerMessage } from '@ip/shared';
import { configure } from '../db/index.js';
import { migrate } from '../db/migrate.js';
import { repos as makeRepos, type Repos } from '../db/repos/index.js';
import type { ConversationEvents, TurnUsage } from '../claude/conversation.js';
import type { TtsEvents } from '../voice/tts.js';
import type { SttStartOptions } from '../voice/stt.js';
import { InterviewSession } from './session.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const USAGE: TurnUsage = { model: 'm', input: 4, cacheRead: 1000, cacheWrite: 50, output: 30 };

function setup(sttText = 'I would use Redis.') {
  const db = new Database(':memory:');
  configure(db);
  migrate(db);
  const repos: Repos = makeRepos(db);
  repos.interviews.create('mixed', {}, 'iv1');

  const sent: ServerMessage[] = [];
  const audio: ReturnType<typeof decodeAudioFrame>[] = [];
  const spoken: string[] = [];
  const claudeIn: string[] = [];
  let claude!: ConversationEvents;
  let tts!: TtsEvents;
  let interrupts = 0;
  let clears = 0;
  const pending: number[] = [];
  let sttOpts: SttStartOptions | undefined;

  const session = new InterviewSession({
    interviewId: 'iv1',
    repos,
    stt: {
      start(opts) {
        sttOpts = opts;
        return {
          pushAudio() {},
          finalize: async () => ({ text: sttText, audioSeconds: 2 }),
          cancel() {},
        };
      },
    },
    createTts: (events) => {
      tts = events;
      return {
        warm() {},
        speak(id, text) {
          spoken.push(text);
          pending.push(id);
        },
        clear() {
          clears++;
          pending.length = 0;
        },
        close() {},
        hasPending: (id) => pending.includes(id),
      };
    },
    createConversation: (events) => {
      claude = events;
      return {
        start() {},
        send: (t) => claudeIn.push(t),
        interrupt: async () => {
          interrupts++;
        },
        close() {},
      };
    },
  });
  session.attach({
    send: (m) => sent.push(m),
    sendBinary: (d) => audio.push(decodeAudioFrame(d.slice().buffer)),
  });
  /** Simulates Deepgram finishing every queued chunk. */
  const drainTts = () => {
    for (const id of pending.splice(0)) {
      tts.onAudio(id, Buffer.alloc(480));
      tts.onDrained(id);
    }
  };
  return {
    session,
    repos,
    sent,
    audio,
    spoken,
    claudeIn,
    claude: () => claude,
    drainTts,
    sttOpts: () => sttOpts,
    counts: () => ({ interrupts, clears }),
  };
}

describe('InterviewSession', () => {
  let s: ReturnType<typeof setup>;
  beforeEach(() => {
    s = setup();
  });

  it('runs a full spoken turn: STT → Claude → chunked TTS → audio frames', async () => {
    s.session.pttStart();
    expect(s.sttOpts()?.keyterms).toContain('Redis');
    await s.session.pttStop();
    expect(s.claudeIn).toEqual(['I would use Redis.']);

    s.claude().onTextDelta('Nice, Redis makes sense here. ');
    s.claude().onTextDelta('```js\ncache.get(k)\n```\nHow would you handle a cold cache?');
    s.drainTts();
    s.claude().onTurnEnd({ usage: USAGE, failure: null });
    s.drainTts();

    expect(s.spoken.join(' ')).not.toContain('cache.get');
    expect(s.spoken).toEqual(['Nice, Redis makes sense here.', 'How would you handle a cold cache?']);
    expect(s.audio.map((a) => [a.replyId, a.seq])).toEqual([
      [1, 0],
      [1, 1],
    ]);
    const types = s.sent.map((m) => m.type);
    expect(types).toContain('turn.metrics');
    expect(types.at(-1)).toBe('interviewer.state');
    expect(s.sent.filter((m) => m.type === 'tts.done')).toHaveLength(1);

    const transcript = s.repos.turns.transcript('iv1');
    expect(transcript.map((t) => t.role)).toEqual(['candidate', 'interviewer']);
    const totals = s.repos.usage.totals('iv1');
    expect(totals).toMatchObject({ cacheRead: 1000, sttSeconds: 2 });
    expect(totals.ttsChars).toBe(s.spoken.join('').length);
  });

  it('ignores empty recordings without calling Claude', async () => {
    s = setup('   ');
    s.session.pttStart();
    await s.session.pttStop();
    expect(s.sent.some((m) => m.type === 'stt.empty')).toBe(true);
    expect(s.claudeIn).toEqual([]);
  });

  it('barge-in interrupts generation, drops audio, and records the cut-off turn', async () => {
    await s.session.textAnswer('Hello');
    s.claude().onTextDelta('Thanks for that, it was a really detailed answer. And then ');
    s.session.pttStart(); // candidate starts talking over the interviewer
    expect(s.counts()).toEqual({ interrupts: 1, clears: 1 });
    s.claude().onTextDelta('more words that should not be spoken. ');
    s.claude().onTurnEnd({ usage: USAGE, failure: null });

    expect(s.spoken.join(' ')).not.toContain('more words');
    expect(s.audio).toHaveLength(0);
    const last = s.repos.turns.transcript('iv1').at(-1);
    expect(last).toMatchObject({ role: 'interviewer', interrupted: true });

    await s.session.pttStop();
    expect(s.claudeIn).toEqual(['Hello', 'I would use Redis.']);
  });

  it('surfaces Claude failures as errors', async () => {
    await s.session.textAnswer('Hi');
    s.claude().onTurnEnd({ usage: null, failure: { code: 'claude_usage_limit', message: 'limit' } });
    await tick();
    expect(s.sent.find((m) => m.type === 'error')).toMatchObject({ code: 'claude_usage_limit' });
    expect(s.sent.filter((m) => m.type === 'tts.done')).toHaveLength(1);
  });
});
