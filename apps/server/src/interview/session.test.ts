import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  decodeAudioFrame,
  type EvaluationReport,
  type EvaluationStatus,
  type InterviewConfig,
  type InterviewKind,
  type ServerMessage,
} from '@ip/shared';
import { configure } from '../db/index.js';
import { migrate } from '../db/migrate.js';
import { repos as makeRepos, type Repos } from '../db/repos/index.js';
import type { ConversationEvents, TurnUsage } from '../claude/conversation.js';
import type { OneShot } from '../claude/oneshot.js';
import type { TtsEvents } from '../voice/tts.js';
import type { SttStartOptions } from '../voice/stt.js';
import type { InterviewToolHandlers } from './tools.js';
import { InterviewSession, type SessionDeps } from './session.js';
import { InterviewWorkspace } from '../workspace/service.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const USAGE: TurnUsage = { model: 'm', input: 4, cacheRead: 1000, cacheWrite: 50, output: 30 };
const MIN = 60_000;

interface FakeConversation {
  events: ConversationEvents;
  tools: InterviewToolHandlers;
  resume: string | null;
  phase: 'interview' | 'debrief' | 'lesson';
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
    /** Fake evaluation service (Phase 4 tests). */
    evaluation?: { status(id: string): EvaluationStatus; ensure(id: string): EvaluationStatus };
    /** Lessons (Phase 8). */
    kind?: InterviewKind;
    lesson?: SessionDeps['lesson'];
  } = {},
) {
  const db = new Database(':memory:');
  configure(db);
  migrate(db);
  const repos: Repos = makeRepos(db);
  repos.interviews.create({ type: 'lld', level: 'senior', durationMin: 30, ...opts.config }, 'iv1', opts.kind);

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
    evaluation: opts.evaluation,
    lesson: opts.lesson,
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
    createConversation: (events, { resume, tools, phase }) => {
      const c: FakeConversation = { events, tools, resume, phase, sent: [], closed: false };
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
    db,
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

  it('pauses on the usage limit and re-sends the cut-off answer on resume (F7.4)', async () => {
    await s.begin();
    s.advance(2 * MIN);
    await s.session.textAnswer('I would shard by user id.');
    const first = s.claude().sent.at(-1);
    s.claude().events.onTurnEnd({ usage: null, failure: { code: 'claude_usage_limit', message: 'limit' } });
    await tick();
    expect(s.session.status).toBe('paused');
    expect(s.sent.find((m) => m.type === 'error')).toMatchObject({
      message: expect.stringMatching(/paused/),
    });
    s.advance(60 * MIN); // the limit resets; paused time doesn't count
    await s.session.resume();
    expect(s.session.status).toBe('live');
    expect(s.claude().sent.at(-1)).toBe(`${first}\n(resumed after a break)`);
    // The candidate's answer is logged once, not twice.
    expect(s.repos.turns.log('iv1').filter((t) => t.text === 'I would shard by user id.')).toHaveLength(1);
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

describe('after the interview (Phase 4)', () => {
  const REPORT: EvaluationReport = {
    overall: 68,
    hireSignal: 'lean_yes',
    summary: 'Solid design, thin on failure handling.',
    dimensions: [
      { name: 'object modelling', score: 3, evidence: 'Spot/Lot split', advice: 'Name the invariants.' },
    ],
    questions: [],
    strengths: ['Clear structure'],
    improvements: ['Discuss concurrency'],
    studyTopics: ['Locking'],
  };

  /** An interview that ended and got scored, with a fake evaluation service. */
  async function scored(oneShot?: OneShot) {
    const ensured: string[] = [];
    let status: EvaluationStatus = { state: 'pending' };
    const s = setup({
      oneShot,
      evaluation: {
        status: () => status,
        ensure: (id) => {
          ensured.push(id);
          return (status = { state: 'running', startedAt: 'now' });
        },
      },
    });
    await s.begin();
    await s.session.textAnswer('A ParkingLot owns Floors, each Floor owns Spots.');
    s.claude().events.onTextDelta('Okay, thanks. Feedback comes next.');
    s.claude().tools.endInterview('interviewer');
    s.claude().events.onTurnEnd({ usage: USAGE, failure: null });
    s.drainTts();
    expect(s.session.status).toBe('evaluating');
    expect(ensured).toEqual(['iv1']); // F4.1: evaluation starts by itself
    // The evaluator saves the report and moves the interview on; the room is told.
    s.repos.evaluations.save('iv1', REPORT);
    s.repos.interviews.setStatus('iv1', 'report');
    status = { state: 'done', overall: 68, hireSignal: 'lean_yes', summary: REPORT.summary };
    s.session.refresh(status);
    return { s, ensured };
  }

  it('starts the evaluation when the interview ends and reports progress to the room', async () => {
    const { s } = await scored();
    expect(s.sent.filter((m) => m.type === 'evaluation').at(-1)).toMatchObject({
      evaluation: { state: 'done', overall: 68 },
    });
    expect(s.statuses().slice(-2)).toEqual(['evaluating', 'report']);
    expect(s.session.status).toBe('report');
    // Reconnecting gets the evaluation in session.ready.
    const ready: ServerMessage[] = [];
    s.session.attach({ send: (m) => ready.push(m), sendBinary() {} });
    expect(ready[0]).toMatchObject({ type: 'session.ready', evaluation: { state: 'done' } });
  });

  it('runs the discussion in its own session: no clock, debrief turns, mentor opens first', async () => {
    const { s } = await scored();
    const before = s.convs.length;
    await s.session.startDebrief();
    expect(s.session.status).toBe('debrief');
    expect(s.convs.length).toBe(before + 1);
    expect(s.claude()).toMatchObject({ phase: 'debrief', resume: null });
    expect(s.claude().sent[0]).toBe('(the candidate opened the post-interview discussion)'); // no clock tag
    // The room is reset to the (empty) discussion transcript.
    expect(s.sent.filter((m) => m.type === 'session.ready').at(-1)).toMatchObject({ transcript: [] });
    s.reply('You scored 68. The design was solid; failure handling was thin. Where shall we start?');
    await s.session.textAnswer('How should I have handled concurrency?');
    expect(s.claude().sent.at(-1)).toBe('How should I have handled concurrency?');
    s.claude().tools.showOnBoard({
      kind: 'code',
      title: 'Lock per floor',
      content: 'synchronized (floor) {}',
    });
    s.reply('Lock per floor, not per lot. I put a sketch on the board.');

    expect(s.repos.turns.transcript('iv1', 'debrief').map((t) => t.role)).toEqual([
      'interviewer',
      'candidate',
      'interviewer',
    ]);
    expect(s.repos.turns.transcript('iv1', 'interview').length).toBe(3); // untouched
    expect(s.repos.board.list('iv1', 'debrief').map((b) => b.title)).toEqual(['Lock per floor']);
    // Usage is booked to the discussion.
    const purposes = s.repos.usage.totals('iv1');
    expect(purposes.output).toBeGreaterThan(0);
  });

  it('ends by voice (end_discussion after the closing line) and writes takeaways', async () => {
    const calls: string[] = [];
    const oneShot: OneShot = async ({ prompt }) => {
      calls.push(prompt);
      return { text: '- You asked about concurrency: lock per floor.', usage: USAGE };
    };
    const { s } = await scored(oneShot);
    await s.session.startDebrief();
    s.reply('You scored 68. Where shall we start?');
    await s.session.textAnswer("That's all, thanks!");
    s.claude().events.onTextDelta('Good luck. Practise locking first.');
    s.claude().tools.endDiscussion();
    s.claude().events.onTurnEnd({ usage: USAGE, failure: null });
    expect(s.session.status).toBe('debrief'); // still speaking the goodbye
    s.drainTts();
    expect(s.session.status).toBe('closed');
    expect(s.claude().closed).toBe(true);
    await tick();
    await tick();
    expect(calls[0]).toContain("Candidate: That's all, thanks!");
    expect(calls[0]).toContain('Mentor: Good luck. Practise locking first.');
    expect(s.repos.interviews.get('iv1')?.debriefMd).toBe('- You asked about concurrency: lock per floor.');
  });

  it('finishes the goodbye even if the CLI never confirms the turn after end_discussion', async () => {
    const { s } = await scored(async () => ({ text: '- notes', usage: USAGE }));
    await s.session.startDebrief();
    s.reply('You scored 68. Where shall we start?');
    await s.session.textAnswer("That's all, thanks!");
    s.claude().events.onTextDelta('Good luck. Practise locking first.');
    s.claude().tools.endDiscussion();
    // No onTurnEnd: the interrupt after the tool result can swallow the turn result.
    await new Promise((r) => setTimeout(r, 150));
    s.drainTts();
    expect(s.session.status).toBe('closed');
    expect(s.repos.turns.transcript('iv1', 'debrief').at(-1)?.text).toBe(
      'Good luck. Practise locking first.',
    );
  });

  it('End discussion button stops at once; the discussion can be reopened and resumes its session', async () => {
    const { s } = await scored();
    await s.session.startDebrief();
    s.claude().events.onSessionId('debrief-sdk-1');
    s.reply('You scored 68. Where shall we start?');
    s.session.endDebrief();
    expect(s.session.status).toBe('closed');
    expect(s.repos.interviews.get('iv1')).toMatchObject({ debriefSessionId: 'debrief-sdk-1' });
    // Talking is refused once closed.
    await s.session.textAnswer('one more thing');
    expect(s.sent.at(-1)).toMatchObject({ code: 'bad_state' });

    await s.session.startDebrief();
    expect(s.session.status).toBe('debrief');
    expect(s.claude()).toMatchObject({ phase: 'debrief', resume: 'debrief-sdk-1' });
    expect(s.claude().sent[0]).toBe('(the candidate came back to the discussion)');
  });

  it('refuses the discussion before the report exists', async () => {
    const s = setup();
    await s.session.startDebrief();
    expect(s.sent.at(-1)).toMatchObject({ code: 'bad_state' });
    expect(s.session.status).toBe('setup');
  });
});

describe('InterviewSession — lessons (Phase 8)', () => {
  const LESSON = { topic: 'Consistent hashing', known: 'basics', goal: 'interview' } as const;
  const notesFor: string[] = [];
  let demo: { resolve: (html: string) => void; reject: (e: Error) => void } | null = null;
  const lessonDeps: SessionDeps['lesson'] = {
    buildDemo: () =>
      new Promise((resolve, reject) => {
        demo = { resolve: (html) => resolve({ html, usage: USAGE }), reject };
      }),
    afterLesson: async (id) => {
      notesFor.push(id);
      return true;
    },
  };
  let s: ReturnType<typeof setup>;
  const open = async () => {
    await s.session.start();
    s.reply('Hi! Before we start: have you met hash rings before?');
  };
  const of = <T extends ServerMessage['type']>(type: T) =>
    s.sent.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);

  beforeEach(() => {
    notesFor.length = 0;
    demo = null;
    s = setup({ kind: 'lesson', config: { durationMin: 20, lesson: LESSON }, lesson: lessonDeps });
  });

  it('opens straight into the lesson phase with a soft clock tag', async () => {
    await s.session.start();
    expect(s.statuses()).toEqual(['lesson']);
    expect(s.claude().phase).toBe('lesson');
    expect(s.claude().sent[0]).toBe('[00:00 / 20:00] (the learner joined — open the lesson)');
    expect(s.repos.interviews.get('iv1')?.startedAt).toBeTruthy();
  });

  it('walkthrough: frames reuse content, and [step N] in speech becomes a board cue at that point', async () => {
    await open();
    await s.session.textAnswer('Only the name.');
    const result = s.claude().tools.walkthrough({
      title: 'The ring',
      frames: [
        { caption: 'Nodes on a ring', kind: 'mermaid', content: 'flowchart LR\n  A --> B\n  B --> C' },
        { caption: 'A key lands on B', highlight: ['B'] },
      ],
    });
    expect(result).toMatch(/\[step 2\]/);
    const item = of('board.item').at(-1)!.item;
    expect(item.kind).toBe('walkthrough');
    const frames = JSON.parse(item.content) as { content: string; highlight?: string[] }[];
    expect(frames[1]).toMatchObject({ content: frames[0]!.content, highlight: ['B'] });

    s.claude().events.onTextDelta('Picture the ring. [st');
    s.claude().events.onTextDelta('ep 2] The key walks clockwise to B.');
    s.claude().events.onTurnEnd({ usage: USAGE, failure: null });
    s.drainTts();
    const cue = of('board.cue').at(-1)!;
    expect(cue).toMatchObject({ itemId: item.id, step: 1, at: 'Picture the ring. '.length });
    expect(s.spoken.join(' ')).not.toContain('[');
    // Out-of-range steps are dropped.
    await s.session.textAnswer('ok');
    s.reply('[step 9] Moving on.');
    expect(of('board.cue')).toHaveLength(1);
  });

  it('quiz: the answer is saved, shown, and reaches the teacher after it stops talking', async () => {
    await open();
    await s.session.textAnswer('Quiz me.');
    s.claude().tools.quiz({
      question: 'A node leaves. Which keys move?',
      options: ['All of them', 'Only its keys'],
      answer: 1,
      explain: 'Only the keys it owned move to the next node.',
    });
    expect(s.claude().tools.quiz({ question: 'Bad', options: ['one'], answer: 0, explain: '' })).toMatch(
      /^Not shown/,
    );
    const quiz = of('board.item').at(-1)!.item;
    s.claude().events.onTextDelta('Take a pick on the board.');
    // Answered while the teacher is still talking: held back, not an interruption.
    s.session.answerQuiz(quiz.id, 0);
    const before = s.claude().sent.length;
    expect(of('board.updated').at(-1)!.item.content).toContain('"picked":0');
    s.claude().events.onTurnEnd({ usage: USAGE, failure: null });
    s.drainTts();
    expect(s.claude().sent.length).toBe(before + 1);
    expect(s.claude().sent.at(-1)).toContain(
      '(quiz "A node leaves. Which keys move?": picked "All of them" — wrong; the answer is "Only its keys")',
    );
    expect(s.counts().interrupts).toBe(0);
    // One answer per quiz.
    s.session.answerQuiz(quiz.id, 1);
    expect(JSON.parse(s.repos.board.get(quiz.id)!.content)).toMatchObject({ picked: 0 });
  });

  it('a reaction cuts the teacher off; "ask about this" rides along with the next message', async () => {
    await open();
    await s.session.textAnswer('Go on.');
    s.claude().events.onTextDelta('So the virtual nodes are spread around the ring so that ');
    s.drainTts();
    const reacted = s.session.react('lost');
    expect(s.counts().interrupts).toBe(1);
    s.claude().events.onTurnEnd({ usage: USAGE, failure: null }); // the cut-off turn ends
    await reacted;
    expect(s.claude().sent.at(-1)).toMatch(/\(learner tapped "I'm lost"/);
    s.reply('Let me put it another way.');

    s.claude().tools.walkthrough({
      title: 'Virtual nodes',
      frames: [
        { caption: 'One node', kind: 'text', content: 'A' },
        { caption: 'Three copies', content: 'A A A' },
      ],
    });
    const item = of('board.item').at(-1)!.item;
    s.session.point(item.id, 1);
    await s.session.textAnswer('Why three?');
    expect(s.claude().sent.at(-1)).toBe('[00:00 / 20:00] Why three?\n(pointing at "Virtual nodes", frame 2)');
    // Pointing is used once.
    s.reply('Because…');
    await s.session.textAnswer('And four?');
    expect(s.claude().sent.at(-1)).not.toContain('pointing');
  });

  it('roadmap and demos: built in the background, the teacher hears when it is ready', async () => {
    await open();
    expect(s.claude().tools.lessonPlan({ current: 1 })).toMatch(/steps first/);
    s.claude().tools.lessonPlan({ steps: ['The problem', 'The ring', 'Virtual nodes'], current: 1 });
    expect(of('lesson.plan').at(-1)!.plan).toEqual({ steps: ['The problem', 'The ring', 'Virtual nodes'], current: 1 });
    expect(s.repos.interviews.get('iv1')?.lessonPlan?.current).toBe(1);

    expect(s.claude().tools.buildDemo({ title: 'Ring playground', spec: 'Add and remove nodes, see keys move.' })).toMatch(
      /^Building/,
    );
    expect(of('board.pending').at(-1)!.pending).toEqual([
      { key: 'demo-1', title: 'Ring playground', state: 'building' },
    ]);
    demo!.resolve('<!doctype html><p>ring</p>');
    await tick();
    expect(of('board.pending').at(-1)!.pending).toEqual([]);
    const item = of('board.item').at(-1)!.item;
    expect(item).toMatchObject({ kind: 'demo', title: 'Ring playground' });
    // Idle: sent at once. Demo HTML never enters the teacher's context.
    expect(s.claude().sent.at(-1)).toContain('(demo "Ring playground" is ready on the board)');
    expect(s.claude().sent.join('\n')).not.toContain('<p>ring</p>');
    const purposes = s.db
      .prepare<[], { purpose: string }>(`SELECT purpose FROM usage WHERE interview_id = 'iv1'`)
      .all()
      .map((r) => r.purpose);
    expect(purposes).toContain('lesson');
  });

  it('a failed demo is marked and the lesson carries on', async () => {
    await open();
    s.claude().tools.buildDemo({ title: 'Broken', spec: 'Something that will not build.' });
    demo!.reject(new Error('timeout'));
    await tick();
    expect(of('board.pending').at(-1)!.pending[0]).toMatchObject({ state: 'failed' });
    expect(s.claude().sent.at(-1)).toContain(`(demo "Broken" couldn't be built)`);
    expect(s.session.status).toBe('lesson');
  });

  it('End lesson closes it, writes notes in the background, and it can be continued', async () => {
    await open();
    await s.session.textAnswer('Thanks, that was clear.');
    s.reply('Great.');
    await s.session.endByCandidate();
    await tick();
    expect(s.session.status).toBe('closed');
    expect(notesFor).toEqual(['iv1']);
    expect(of('lesson.notes').map((m) => m.state)).toEqual(['writing', 'done']);
    expect(s.claude().closed).toBe(true);

    await s.session.start();
    expect(s.session.status).toBe('lesson');
    expect(s.convs).toHaveLength(2);
    expect(s.claude().sent.at(-1)).toMatch(/\(the learner came back to continue the lesson\)$/);
  });

  it('the teacher ends with end_lesson after its recap', async () => {
    await open();
    await s.session.textAnswer("I think I've got it.");
    s.claude().events.onTextDelta('To sum up: a ring, virtual nodes, and only neighbours move. ');
    s.claude().tools.endLesson();
    s.claude().events.onTurnEnd({ usage: USAGE, failure: null });
    s.drainTts();
    await tick();
    expect(s.session.status).toBe('closed');
    expect(s.spoken.join(' ')).toContain('To sum up');
  });
});
