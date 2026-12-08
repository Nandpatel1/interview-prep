import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { decodeAudioFrame, type InterviewConfig, type ServerMessage } from '@ip/shared';
import { configure } from '../db/index.js';
import { migrate } from '../db/migrate.js';
import { repos as makeRepos, type Repos } from '../db/repos/index.js';
import type { ConversationEvents, TurnUsage } from '../claude/conversation.js';
import type { OneShot } from '../claude/oneshot.js';
import type { TtsEvents } from '../voice/tts.js';
import type { SttStartOptions } from '../voice/stt.js';
import type { InterviewToolHandlers } from './tools.js';
import { InterviewSession } from './session.js';
import { InterviewWorkspace } from '../workspace/service.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const USAGE: TurnUsage = { model: 'm', input: 4, cacheRead: 1000, cacheWrite: 50, output: 30 };
const MIN = 60_000;

interface FakeConversation {
  events: ConversationEvents;
  tools: InterviewToolHandlers;
  resume: string | null;
  sent: string[];
  closed: boolean;
}

function setup(
  opts: {
    sttText?: string;
    config?: Partial<InterviewConfig>;
    oneShot?: OneShot;
    compactAt?: number;
    /** Data dir for a real workspace (Phase 3 tests). */
    dataDir?: string;
  } = {},
) {
  const db = new Database(':memory:');
  configure(db);
  migrate(db);
  const repos: Repos = makeRepos(db);
  repos.interviews.create({ type: 'lld', level: 'senior', durationMin: 30, ...opts.config }, 'iv1');

  let now = Date.parse('2026-12-07T10:00:00Z');
  const sent: ServerMessage[] = [];
  const audio: ReturnType<typeof decodeAudioFrame>[] = [];
  const spoken: string[] = [];
  const convs: FakeConversation[] = [];
  let tts!: TtsEvents;
  let interrupts = 0;
  let clears = 0;
  const pending: number[] = [];
  let sttOpts: SttStartOptions | undefined;

  const session = new InterviewSession({
    interviewId: 'iv1',
    repos,
    now: () => now,
    oneShot: opts.oneShot,
    compactAtTokens: opts.compactAt,
    workspace: opts.dataDir ? new InterviewWorkspace(opts.dataDir, 'iv1', repos) : undefined,
    stt: {
      start(o) {
        sttOpts = o;
        return {
          pushAudio() {},
          finalize: async () => ({ text: opts.sttText ?? 'I would use Redis.', audioSeconds: 2 }),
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
    createConversation: (events, { resume, tools }) => {
      const c: FakeConversation = { events, tools, resume, sent: [], closed: false };
      convs.push(c);
      return {
        start() {},
        send: (t) => c.sent.push(t),
        interrupt: async () => {
          interrupts++;
        },
        close: () => void (c.closed = true),
      };
    },
  });
  const client = {
    send: (m: ServerMessage) => sent.push(m),
    sendBinary: (d: Uint8Array) => audio.push(decodeAudioFrame(d.slice().buffer)),
  };
  session.attach(client);

  const claude = () => convs.at(-1)!;
  /** Simulates Deepgram finishing every queued chunk. */
  const drainTts = () => {
    for (const id of pending.splice(0)) {
      tts.onAudio(id, Buffer.alloc(480));
      tts.onDrained(id);
    }
  };
  /** The interviewer writes `text`, it is spoken, and the turn ends. */
  const reply = (text: string, usage = USAGE) => {
    claude().events.onTextDelta(text);
    claude().events.onTurnEnd({ usage, failure: null });
    drainTts();
  };
  /** Begin → the opening line is spoken → live. */
  const begin = async () => {
    await session.start();
    reply('Hi, I am Alex. Today is a thirty minute design round. Ready?');
  };
  const statuses = () => sent.flatMap((m) => (m.type === 'state.changed' ? [m.interview.status] : []));
  const advance = (ms: number) => (now += ms);

  return {
    session,
    repos,
    client,
    sent,
    audio,
    spoken,
    convs,
    claude,
    drainTts,
    reply,
    begin,
    statuses,
    advance,
    sttOpts: () => sttOpts,
    counts: () => ({ interrupts, clears }),
  };
}

describe('InterviewSession', () => {
  let s: ReturnType<typeof setup>;
  beforeEach(() => {
    s = setup();
  });

  it('opens on Begin and goes live when the first audio plays', async () => {
    expect(s.session.status).toBe('setup');
    await s.session.start();
    expect(s.statuses()).toEqual(['connecting']);
    expect(s.claude().sent[0]).toBe(
      '[00:00 / 30:00] (the candidate has joined the call — open the interview)',
    );
    s.reply('Hi, I am Alex. Today is a thirty minute design round. Ready?');
    expect(s.statuses()).toEqual(['connecting', 'live']);
    expect(s.repos.interviews.get('iv1')?.startedAt).toBeTruthy();
    // A second Begin is refused.
    await s.session.start();
    expect(s.sent.at(-1)).toMatchObject({ type: 'error', code: 'bad_state' });
  });

  it('runs a full spoken turn with a clock tag: STT → Claude → chunked TTS → audio frames', async () => {
    await s.begin();
    s.advance(2 * MIN + 5000);
    s.session.pttStart();
    expect(s.sttOpts()?.keyterms).toContain('Redis');
    await s.session.pttStop();
    expect(s.claude().sent.at(-1)).toBe('[02:05 / 30:00] I would use Redis.');

    s.claude().events.onTextDelta('Nice, Redis makes sense here. ');
    s.claude().events.onTextDelta('```js\ncache.get(k)\n```\nHow would you handle a cold cache?');
    s.drainTts();
    s.claude().events.onTurnEnd({ usage: USAGE, failure: null });
    s.drainTts();

    expect(s.spoken.join(' ')).not.toContain('cache.get');
    expect(s.spoken.slice(-2)).toEqual([
      'Nice, Redis makes sense here.',
      'How would you handle a cold cache?',
    ]);
    const transcript = s.repos.turns.transcript('iv1');
    expect(transcript.map((t) => t.role)).toEqual(['interviewer', 'candidate', 'interviewer']);
    const totals = s.repos.usage.totals('iv1');
    expect(totals).toMatchObject({ sttSeconds: 2 });
    expect(totals.ttsChars).toBe(s.spoken.join('').length);
  });

  it('ignores empty recordings without calling Claude', async () => {
    s = setup({ sttText: '   ' });
    await s.begin();
    s.session.pttStart();
    await s.session.pttStop();
    expect(s.sent.some((m) => m.type === 'stt.empty')).toBe(true);
    expect(s.claude().sent).toHaveLength(1); // just the opening
  });

  it('refuses to listen before Begin and while paused', async () => {
    s.session.pttStart();
    expect(s.sent.at(-1)).toMatchObject({ type: 'error', code: 'bad_state' });
    await s.begin();
    s.session.pause();
    await s.session.textAnswer('hello?');
    expect(s.sent.at(-1)).toMatchObject({ type: 'error', code: 'bad_state' });
    expect(s.claude().sent).toHaveLength(1);
  });

  it('barge-in interrupts generation, drops audio, and saves only what was heard', async () => {
    await s.begin();
    await s.session.textAnswer('Hello');
    s.claude().events.onTextDelta('Thanks for that, it was a really detailed answer. And then ');
    s.drainTts(); // first chunk starts playing
    s.advance(1000); // ~15 characters heard
    s.session.pttStart(); // candidate starts talking over the interviewer
    expect(s.counts()).toMatchObject({ interrupts: 1 });
    s.claude().events.onTextDelta('more words that should not be spoken. ');
    s.claude().events.onTurnEnd({ usage: USAGE, failure: null });

    expect(s.spoken.join(' ')).not.toContain('more words');
    const last = s.repos.turns.transcript('iv1').at(-1);
    expect(last).toMatchObject({ role: 'interviewer', interrupted: true, text: 'Thanks for …' });

    await s.session.pttStop();
    expect(s.claude().sent.at(-1)).toMatch(/\] I would use Redis\.$/);
  });

  it('strips [hint] tags from speech and logs the hint', async () => {
    await s.begin();
    await s.session.textAnswer("I'm stuck");
    s.claude().events.onTextDelta('[hi');
    s.claude().events.onTextDelta('nt] What if the pricing rule were its own object?');
    s.claude().events.onTurnEnd({ usage: USAGE, failure: null });
    s.drainTts();
    expect(s.spoken.at(-1)).toBe('What if the pricing rule were its own object?');
    const deltas = s.sent.flatMap((m) => (m.type === 'interviewer.delta' ? [m.text] : [])).join('');
    expect(deltas).not.toContain('[');
    expect(s.repos.turns.log('iv1').some((t) => t.role === 'system' && t.text === '(hint given)')).toBe(true);
  });

  it('surfaces Claude failures as errors', async () => {
    await s.begin();
    await s.session.textAnswer('Hi');
    s.claude().events.onTurnEnd({ usage: null, failure: { code: 'claude_usage_limit', message: 'limit' } });
    await tick();
    expect(s.sent.find((m) => m.type === 'error')).toMatchObject({ code: 'claude_usage_limit' });
  });

  describe('clock (F2.6)', () => {
    it('adds the 80% and 100% notes once each, and pauses with the interview', async () => {
      await s.begin();
      s.advance(24 * MIN);
      await s.session.textAnswer('Then I would add a cache.');
      expect(s.claude().sent.at(-1)).toBe(
        '[24:00 / 30:00] Then I would add a cache.\n(time check: ~6 min left — start steering to a close)',
      );
      s.reply('Okay. How would you invalidate it?');
      s.advance(MIN);
      await s.session.textAnswer('With a TTL.');
      expect(s.claude().sent.at(-1)).toBe('[25:00 / 30:00] With a TTL.');
      s.reply('Got it.');

      s.session.pause();
      s.advance(10 * MIN); // paused time doesn't count
      s.session.resume();
      s.advance(5 * MIN);
      await s.session.textAnswer('And events for hot keys.');
      expect(s.claude().sent.at(-1)).toBe(
        '[30:00 / 30:00] And events for hot keys.\n(resumed after a break)\n(time is up — wrap up now)',
      );
      expect(s.statuses()).toEqual(['connecting', 'live', 'paused', 'live']);
    });

    describe('hard stop', () => {
      beforeEach(() => vi.useFakeTimers());
      afterEach(() => vi.useRealTimers());

      it('closes the interview itself at planned + 5 min, waiting for the candidate to finish', async () => {
        await s.begin();
        s.session.pttStart(); // candidate is mid-answer when time runs out
        s.advance(35 * MIN);
        await vi.advanceTimersByTimeAsync(35 * MIN);
        expect(s.session.status).toBe('live');
        await s.session.pttStop();
        s.reply('Good point about Redis.');
        await vi.advanceTimersByTimeAsync(3000);
        expect(s.session.status).toBe('wrapping');
        expect(s.claude().sent.at(-1)).toMatch(/\(hard time limit reached/);
        s.reply('We are out of time, thanks so much for today.');
        expect(s.repos.interviews.get('iv1')).toMatchObject({ status: 'evaluating', endReason: 'time_cap' });
      });
    });

    it('stops while nobody is in the room and persists elapsed time', async () => {
      await s.begin();
      s.advance(3 * MIN);
      s.session.detach(s.client);
      s.advance(20 * MIN);
      expect(s.repos.interviews.get('iv1')?.elapsedMs).toBe(3 * MIN);
      s.session.attach(s.client);
      s.advance(MIN);
      await s.session.textAnswer('Back.');
      expect(s.claude().sent.at(-1)).toMatch(/^\[04:00 \/ 30:00\]/);
    });
  });

  describe('ending (F2.7)', () => {
    it('interviewer: end_interview after the closing line → wrapping → evaluating once spoken', async () => {
      await s.begin();
      await s.session.textAnswer('No questions from me.');
      s.claude().events.onTextDelta('Thanks, that was great. You will get feedback next.');
      s.claude().tools.endInterview('interviewer');
      s.claude().events.onTextDelta(' Here is some feedback on how you did…'); // dropped
      expect(s.session.status).toBe('wrapping');
      s.session.pttStart(); // mic is off now
      expect(s.sent.at(-1)).toMatchObject({ code: 'bad_state' });
      s.claude().events.onTurnEnd({ usage: USAGE, failure: null });
      expect(s.session.status).toBe('wrapping'); // still speaking
      s.drainTts();
      expect(s.session.status).toBe('evaluating');
      expect(s.repos.interviews.get('iv1')).toMatchObject({ endReason: 'interviewer', status: 'evaluating' });
      expect(s.repos.turns.transcript('iv1').at(-1)?.text).toBe(
        'Thanks, that was great. You will get feedback next.',
      );
      expect(s.claude().closed).toBe(true);
    });

    it('candidate by voice maps to candidate_voice', async () => {
      await s.begin();
      await s.session.textAnswer("Let's end here please.");
      s.claude().events.onTextDelta('Sure, let us stop here. Thanks!');
      s.claude().tools.endInterview('candidate_voice');
      s.claude().events.onTurnEnd({ usage: USAGE, failure: null });
      s.drainTts();
      expect(s.repos.interviews.get('iv1')?.endReason).toBe('candidate_voice');
    });

    it('button: silences the interviewer, asks for a goodbye, then ends', async () => {
      await s.begin();
      await s.session.textAnswer('Hmm.');
      s.claude().events.onTextDelta('So, tell me about'); // mid-reply
      const ending = s.session.endByCandidate();
      expect(s.session.status).toBe('wrapping');
      s.claude().events.onTurnEnd({ usage: USAGE, failure: null }); // the interrupt lands
      await ending;
      expect(s.claude().sent.at(-1)).toMatch(/\(candidate ended the interview/);
      expect(s.session.status).toBe('wrapping');
      s.reply('Thanks for your time today, take care.');
      expect(s.session.status).toBe('evaluating');
      expect(s.repos.interviews.get('iv1')?.endReason).toBe('candidate_button');
    });
  });

  it('compacts between turns and continues in a fresh session with notes + recent turns (F2.10)', async () => {
    const calls: string[] = [];
    const oneShot: OneShot = async ({ prompt }) => {
      calls.push(prompt);
      return { text: '## Questions asked\n- Design a parking lot', usage: { ...USAGE, model: 'haiku' } };
    };
    s = setup({ oneShot, compactAt: 5000 });
    await s.begin();
    await s.session.textAnswer('Hi there.');
    s.reply('Design a parking lot. What are the requirements?', { ...USAGE, cacheRead: 6000 });
    await tick();
    await tick();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('Candidate: Hi there.');
    expect(s.convs).toHaveLength(2);
    expect(s.convs[0]!.closed).toBe(true);
    expect(s.claude().resume).toBeNull();
    expect(s.repos.interviews.get('iv1')?.compactionMd).toContain('parking lot');

    await s.session.textAnswer('Cars, bikes and trucks.');
    const first = s.claude().sent[0]!;
    expect(first).toContain('<notes>\n## Questions asked\n- Design a parking lot\n</notes>');
    expect(first).toContain('Interviewer: Design a parking lot. What are the requirements?');
    expect(first).toMatch(/\] Cars, bikes and trucks\.$/);
    expect(s.convs[0]!.sent).not.toContain(expect.stringContaining('Cars'));
  });
});

describe('board & workspace (Phase 3)', () => {
  let dir: string;
  beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ip-ws-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('show_on_board saves the item, pushes it, and restores it on reconnect', async () => {
    const s = setup();
    await s.begin();
    const out = s
      .claude()
      .tools.showOnBoard({ kind: 'code', title: 'LRU', content: 'class LRU {}', language: 'java' });
    expect(out).toBe('Shown on the board.');
    const pushed = s.sent.find((m) => m.type === 'board.item');
    expect(pushed).toMatchObject({ item: { kind: 'code', title: 'LRU', language: 'java' } });
    const ready: ServerMessage[] = [];
    s.session.attach({ send: (m) => ready.push(m), sendBinary() {} });
    expect(ready[0]).toMatchObject({ type: 'session.ready', board: [{ title: 'LRU' }] });
  });

  it('share: now when idle, with the next answer while recording; reads are logged', async () => {
    const s = setup({ dataDir: dir });
    await s.begin();
    s.session.share();
    expect(s.sent.at(-2)).toEqual({ type: 'workspace.shared', when: 'now' });
    await tick();
    expect(s.claude().sent.at(-1)).toMatch(/\(candidate shared their workspace\)$/);
    s.reply('Let me look.');

    s.session.pttStart();
    s.session.share();
    expect(s.sent.at(-1)).toEqual({ type: 'workspace.shared', when: 'next_turn' });
    await s.session.pttStop();
    expect(s.claude().sent.at(-1)).toMatch(/I would use Redis\.\n\(candidate shared their workspace\)/);

    fs.mkdirSync(path.join(dir, 'workspaces', 'iv1'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'workspaces', 'iv1', 'Main.java'), 'class Main {}');
    expect(s.claude().tools.readWorkspace()).toContain('=== Main.java (new) ===');
    const log = s.repos.turns.log('iv1').map((t) => t.text);
    expect(log.some((t) => /^\(read_workspace: 1 full, 0 diffs, 0 unchanged · ~\d+ tokens\)$/.test(t))).toBe(
      true,
    );
  });

  it('seed_workspace creates files once and announces them', async () => {
    const s = setup({ dataDir: dir });
    await s.begin();
    const files = [{ path: 'PROBLEM.md', content: '# Parking lot' }];
    expect(s.claude().tools.seedWorkspace(files)).toBe('Created: PROBLEM.md.');
    expect(s.sent.at(-1)).toEqual({ type: 'workspace.seeded', paths: ['PROBLEM.md'] });
    expect(s.claude().tools.seedWorkspace(files)).toMatch(/No files created\. Skipped .*PROBLEM\.md/);
    expect(s.claude().tools.seedWorkspace([{ path: '../x', content: '' }])).toMatch(/^Not seeded:/);
    // Seeded content counts as seen: nothing to send back.
    expect(s.claude().tools.readWorkspace()).toContain('Unchanged since you last looked: PROBLEM.md');
  });
});
