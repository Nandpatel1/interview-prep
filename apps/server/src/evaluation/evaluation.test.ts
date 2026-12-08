import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import type { EvaluationStatus, InterviewConfig } from '@ip/shared';
import { migrate } from '../db/migrate.js';
import { repos as makeRepos } from '../db/repos/index.js';
import type { OneShot, OneShotRequest } from '../claude/oneshot.js';
import { buildApp } from '../app.js';
import { evaluate, extractJson, parseReport } from './evaluator.js';
import { buildEvaluationPrompt, transcriptPart } from './input.js';
import { buildDebriefPrompt, scorecardText } from './debrief.js';
import { EvaluationService } from './service.js';
import { rubricFor } from '../interview/prompt.js';

const CONFIG: InterviewConfig = { type: 'hld', level: 'senior', durationMin: 30 };
const USAGE = { model: 'claude-opus-5-5', input: 10, cacheRead: 0, cacheWrite: 3000, output: 900 };

const scorecard = (over: Record<string, unknown> = {}) => ({
  overall: 64,
  hireSignal: 'lean_yes',
  summary: 'You designed a sound core but skipped failure modes.',
  dimensions: rubricFor('hld').map((name, i) => ({
    name,
    score: i === 3 ? null : 3,
    evidence: 'You said "cache-aside with a 5 minute TTL".',
    advice: 'State the read/write ratio first.',
  })),
  questions: [
    {
      question: 'Design a URL shortener',
      answerQuality: 3,
      notes: 'Good API, no estimates until prompted.',
      idealAnswerSketch: 'Estimate QPS, choose base62 IDs, cache hot links, shard by ID.',
    },
  ],
  strengths: ['Clear API'],
  improvements: ['Lead with estimates'],
  studyTopics: ['Consistent hashing'],
  ...over,
});

const TURNS = [
  { role: 'system' as const, text: '(the candidate has joined the call — open the interview)' },
  { role: 'interviewer' as const, text: "Let's design a URL shortener. What would you ask first?" },
  { role: 'candidate' as const, text: 'How many links a day, and what is the read to write ratio?' },
  { role: 'interviewer' as const, text: 'Think about where the bottleneck is. [hint]' },
  { role: 'system' as const, text: '(hint given)' },
];

describe('evaluator (F4.2)', () => {
  it('builds a prompt with the level bar, rubric, transcript, workspace and board', () => {
    const p = buildEvaluationPrompt({
      config: CONFIG,
      turns: TURNS,
      notes: null,
      workspace: 'Whiteboard:\nNodes: [API] [Redis]',
      board: [{ id: 'b', kind: 'table', title: 'Scale', content: '| QPS | 1k |', createdAt: 'x' }],
      durationMin: 28,
    });
    expect(p).toContain('Level: senior — the bar: expect them to drive the whole interview');
    expect(p).toContain('1. requirements & estimation');
    expect(p).toContain('System: (hint given)');
    expect(p).toContain('<final_workspace>\nWhiteboard:\nNodes: [API] [Redis]');
    expect(p).toContain('[table] Scale');
    expect(p).toContain('actual: ~28 min');
  });

  it('keeps the whole transcript when it fits, else notes + the latest turns', () => {
    expect(transcriptPart(TURNS, 'notes').truncated).toBe(false);
    const long = Array.from({ length: 200 }, (_, i) => ({
      role: 'candidate' as const,
      text: `answer ${i} `.repeat(20),
    }));
    const t = transcriptPart(long, 'Earlier: asked about caching.', 2000);
    expect(t.truncated).toBe(true);
    expect(t.text).toContain(
      'Earlier notes (summary of the start of the interview):\nEarlier: asked about caching.',
    );
    expect(t.text).toContain('answer 199');
    expect(t.text).not.toContain('answer 0 ');
  });

  it('parses fenced JSON, keeps rubric names/order and nullable scores', () => {
    const shuffled = scorecard();
    shuffled.dimensions = [...shuffled.dimensions]
      .reverse()
      .map((d) => ({ ...d, name: d.name.toUpperCase() }));
    const r = parseReport('Here you go:\n```json\n' + JSON.stringify(shuffled) + '\n```', CONFIG);
    expect(r.dimensions.map((d) => d.name)).toEqual(rubricFor('hld'));
    expect(r.dimensions[3]?.score).toBeNull();
    expect(r.overall).toBe(64);
    expect(() => extractJson('no json here')).toThrow(/no JSON/);
    expect(() => parseReport(JSON.stringify(scorecard({ hireSignal: 'maybe' })), CONFIG)).toThrow(
      /invalid scorecard: hireSignal/,
    );
  });

  it('runs Opus at high effort and retries once with the validation error', async () => {
    const calls: OneShotRequest[] = [];
    const replies = ['{"overall": "high"}', JSON.stringify(scorecard())];
    const oneShot: OneShot = async (req) => {
      calls.push(req);
      return { text: replies.shift()!, usage: USAGE };
    };
    const r = await evaluate(oneShot, {
      config: CONFIG,
      turns: TURNS,
      notes: null,
      workspace: '',
      board: [],
      durationMin: 20,
    });
    expect(r.report.hireSignal).toBe('lean_yes');
    expect(r.usage).toHaveLength(2);
    expect(calls[0]).toMatchObject({ model: 'claude-opus-5-5', effort: 'high' });
    expect(calls[1]?.prompt).toContain('Your previous reply could not be used (invalid scorecard: overall');
    // A second bad reply fails the evaluation.
    const bad: OneShot = async () => ({ text: 'sorry', usage: USAGE });
    await expect(
      evaluate(bad, { config: CONFIG, turns: TURNS, notes: null, workspace: '', board: [], durationMin: 1 }),
    ).rejects.toThrow();
  });
});

describe('evaluation service (F4.1)', () => {
  let dir: string;
  beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ip-eval-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  function world(oneShot: OneShot, config: Partial<InterviewConfig> = {}) {
    const db = new Database(':memory:');
    migrate(db);
    const repos = makeRepos(db);
    repos.interviews.create({ ...CONFIG, ...config }, 'iv');
    repos.interviews.setStatus('iv', 'evaluating');
    const say = (role: 'candidate' | 'interviewer', text: string) =>
      repos.turns.add({ interviewId: 'iv', role, text, startedAt: new Date().toISOString() });
    const events: EvaluationStatus[] = [];
    const svc = new EvaluationService({ repos, dataDir: dir, oneShot });
    svc.onChange((_, s) => events.push(s));
    const settled = () =>
      new Promise<void>((r) => {
        const t = setInterval(() => {
          const s = svc.status('iv').state;
          if (s === 'done' || s === 'failed') r(void clearInterval(t));
        }, 5);
      });
    return { db, repos, svc, say, events, settled };
  }

  it('scores, saves, moves to report and logs usage; one job at a time', async () => {
    let calls = 0;
    const w = world(async () => {
      calls++;
      return { text: JSON.stringify(scorecard()), usage: USAGE };
    });
    w.say('interviewer', 'Design a URL shortener.');
    w.say('candidate', 'I would start with the requirements: '.concat('reads dominate writes, '.repeat(12)));
    expect(w.svc.ensure('iv').state).toBe('running');
    expect(w.svc.ensure('iv').state).toBe('running'); // already running: no second job
    await w.settled();
    expect(calls).toBe(1);
    expect(w.repos.interviews.get('iv')?.status).toBe('report');
    expect(w.svc.status('iv')).toMatchObject({ state: 'done', overall: 64, hireSignal: 'lean_yes' });
    expect(w.events.map((e) => e.state)).toEqual(['running', 'done']);
    const usage = w.db.prepare("SELECT purpose, output FROM usage WHERE interview_id = 'iv'").all();
    expect(usage).toEqual([{ purpose: 'evaluation', output: 900 }]);
  });

  it('a failure keeps the interview evaluating until Retry', async () => {
    let fail = true;
    const w = world(async () => {
      if (fail) throw new Error("You've hit your usage limit");
      return { text: JSON.stringify(scorecard()), usage: USAGE };
    });
    w.say('candidate', 'word '.repeat(60));
    w.svc.ensure('iv');
    await w.settled();
    expect(w.svc.status('iv')).toMatchObject({
      state: 'failed',
      message: expect.stringMatching(/usage limit/),
    });
    expect(w.repos.interviews.get('iv')?.status).toBe('evaluating');
    expect(w.svc.ensure('iv').state).toBe('failed'); // never retried by itself
    fail = false;
    expect(w.svc.retry('iv').state).toBe('running');
    await w.settled();
    expect(w.svc.status('iv').state).toBe('done');
  });

  it("doesn't call Claude when there's nothing to score", async () => {
    const w = world(async () => {
      throw new Error('should not be called');
    });
    w.say('candidate', 'Hi.');
    w.svc.ensure('iv');
    await w.settled();
    expect(w.svc.status('iv')).toMatchObject({ state: 'done', insufficient: true, hireSignal: null });
    expect(w.repos.evaluations.get('iv')?.report.dimensions.map((d) => d.score)).toEqual(
      rubricFor('hld').map(() => null),
    );
  });

  it('gives the evaluator the final workspace, labelling starter files', async () => {
    let prompt = '';
    const w = world(
      async (req) => {
        prompt = req.prompt;
        return { text: JSON.stringify(scorecard()), usage: USAGE };
      },
      { type: 'lld' },
    );
    w.say('candidate', 'word '.repeat(60));
    const ws = path.join(dir, 'workspaces/iv');
    fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'PROBLEM.md'), '# Parking lot');
    fs.writeFileSync(path.join(ws, 'src/Lot.java'), 'class Lot {}');
    w.repos.snapshots.save('iv', 'PROBLEM.md', '# Parking lot', { seeded: true });
    w.svc.ensure('iv');
    await w.settled();
    expect(prompt).toContain(
      "Starter files written by the interviewer (not the candidate's work unless edited): PROBLEM.md",
    );
    expect(prompt).toContain('class Lot {}');
  });
});

describe('debrief prompt (F4.5)', () => {
  it('is persona + facts + scorecard + transcript, and identical every time', () => {
    const report = parseReport(JSON.stringify(scorecard()), CONFIG);
    const build = () =>
      buildDebriefPrompt({
        config: CONFIG,
        report,
        turns: TURNS,
        notes: null,
        toolGuide: ['end_discussion: …'],
      });
    const p = build();
    expect(p).toBe(build());
    expect(p).toContain('You are Alex');
    expect(p).toContain('## Tools\n- end_discussion: …');
    expect(p).toContain('- Rubric: requirements & estimation · high-level architecture');
    expect(p).toContain(scorecardText(report));
    expect(p).toContain('deep dive: not assessed');
    expect(p).toContain('Candidate: How many links a day');
    expect(p).not.toContain('{{tools}}');
  });
});

describe('report routes (F4.3, F4.4)', () => {
  it('serves the report, retries only while evaluating, and closes on "Not now"', async () => {
    const db = new Database(':memory:');
    migrate(db);
    const r = makeRepos(db);
    r.interviews.create(CONFIG, 'iv');
    r.interviews.markStarted('iv', '2026-12-08T10:00:00.000Z');
    r.interviews.markEnded('iv', 'interviewer', '2026-12-08T10:25:00.000Z');
    r.interviews.setStatus('iv', 'evaluating');
    r.turns.add({
      interviewId: 'iv',
      role: 'interviewer',
      text: 'What would you ask first?',
      startedAt: 'a',
    });
    r.turns.add({ interviewId: 'iv', role: 'candidate', text: 'Scale.', startedAt: 'b' });
    r.turns.add({ interviewId: 'iv', role: 'system', text: '(hint given)', startedAt: 'c' });
    r.turns.add({ interviewId: 'iv', role: 'candidate', text: 'Thanks!', phase: 'debrief', startedAt: 'd' });
    const config = { deepgramApiKey: 'k'.repeat(30), port: 0, dataDir: os.tmpdir(), compactAtTokens: 30_000 };
    const evaluations = new EvaluationService({
      repos: r,
      dataDir: os.tmpdir(),
      oneShot: async () => ({ text: JSON.stringify(scorecard()), usage: USAGE }),
    });
    const a = await buildApp({ config, db, evaluations });

    // Too little said: scored as "insufficient" at once, without a model call.
    const first = (await a.inject({ url: '/api/interviews/iv/report' })).json();
    expect(first).toMatchObject({
      interview: { status: 'report' },
      evaluation: { state: 'done', insufficient: true },
      report: { insufficient: true, hireSignal: null },
      transcript: [{ role: 'interviewer' }, { role: 'candidate' }],
      discussion: [{ role: 'candidate', text: 'Thanks!' }],
      stats: { durationMs: 25 * 60_000, questions: 1, hints: 1 },
    });
    expect((await a.inject({ method: 'POST', url: '/api/interviews/iv/evaluate' })).statusCode).toBe(409);

    const closed = await a.inject({ method: 'POST', url: '/api/interviews/iv/close' });
    expect(closed.json()).toMatchObject({ status: 'closed' });
    expect((await a.inject({ method: 'POST', url: '/api/interviews/iv/close' })).statusCode).toBe(200);
    expect((await a.inject({ url: '/api/interviews/nope/report' })).statusCode).toBe(404);
  });
});
