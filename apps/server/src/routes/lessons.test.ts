import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import type { DueCard, EvaluationReport, InterviewInfo, LessonDetail, LessonSuggestion, LessonSummary } from '@ip/shared';
import { buildApp } from '../app.js';
import { configure } from '../db/index.js';
import { migrate } from '../db/migrate.js';
import { repos as makeRepos } from '../db/repos/index.js';
import type { Config } from '../config.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

async function setup() {
  const db = new Database(':memory:');
  configure(db);
  migrate(db);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ip-p8-'));
  dirs.push(dataDir);
  const config: Config = { deepgramApiKey: 'k'.repeat(30), port: 0, dataDir, compactAtTokens: 30_000 };
  const app = await buildApp({ config, db });
  return { app, db, r: makeRepos(db) };
}

const LESSON = { topic: 'Consistent hashing', known: 'basics', goal: 'interview', minutes: 20 };

/** A finished, scored HLD interview whose report suggests study topics. */
function scoredInterview(r: ReturnType<typeof makeRepos>, studyTopics: string[]): string {
  const row = r.interviews.create({ type: 'hld', level: 'staff', durationMin: 45 });
  r.interviews.markStarted(row.id, '2026-12-01T10:00:00Z');
  r.interviews.markEnded(row.id, 'interviewer', '2026-12-01T10:45:00Z');
  r.interviews.setStatus(row.id, 'report');
  const report: EvaluationReport = {
    overall: 55,
    hireSignal: 'lean_no',
    summary: 's',
    dimensions: [],
    questions: [],
    strengths: [],
    improvements: [],
    studyTopics,
  };
  r.evaluations.save(row.id, report);
  return row.id;
}

describe('lessons API (F8.1)', () => {
  it('creates a lesson with sensible defaults, kept out of interview views', async () => {
    const { app, r } = await setup();
    const res = await app.inject({ method: 'POST', url: '/api/lessons', payload: { ...LESSON, focus: '  ' } });
    expect(res.statusCode).toBe(200);
    const lesson = res.json<InterviewInfo>();
    expect(lesson).toMatchObject({ kind: 'lesson', status: 'setup' });
    expect(lesson.config).toMatchObject({
      type: 'mixed',
      level: 'mid',
      durationMin: 20,
      lesson: { topic: 'Consistent hashing', known: 'basics', goal: 'interview' },
    });
    expect(lesson.config.lesson).not.toHaveProperty('focus');
    expect(lesson.config.interviewer).toBeDefined();

    // Not an interview: not in history, not the "last setup", not in the data counts.
    expect((await app.inject({ method: 'GET', url: '/api/history' })).json()).toEqual([]);
    expect((await app.inject({ method: 'GET', url: '/api/interviews/last-config' })).json()).toBeNull();
    expect(r.interviews.lessons().map((l) => l.id)).toEqual([lesson.id]);

    const list = (await app.inject({ method: 'GET', url: '/api/lessons' })).json<LessonSummary[]>();
    expect(list).toEqual([
      expect.objectContaining({ id: lesson.id, topic: 'Consistent hashing', status: 'setup', cards: 0, source: null }),
    ]);
    const detail = (await app.inject({ method: 'GET', url: `/api/lessons/${lesson.id}` })).json<LessonDetail>();
    expect(detail).toMatchObject({ plan: null, notes: null, notesState: 'none', cards: [] });
    await app.close();
  });

  it('follows up on an interview: its type and level, and only real interviews', async () => {
    const { app, r } = await setup();
    const iv = scoredInterview(r, ['Consistent hashing']);
    const res = await app.inject({
      method: 'POST',
      url: '/api/lessons',
      payload: { ...LESSON, sourceInterviewId: iv, teacher: { model: 'claude-sonnet-5-5', effort: 'low' } },
    });
    const lesson = res.json<InterviewInfo>();
    expect(lesson.config).toMatchObject({
      type: 'hld',
      level: 'staff',
      interviewer: { model: 'claude-sonnet-5-5', effort: 'low' },
      lesson: { sourceInterviewId: iv },
    });
    const list = (await app.inject({ method: 'GET', url: '/api/lessons' })).json<LessonSummary[]>();
    expect(list[0]?.source).toEqual({ interviewId: iv, type: 'hld' });

    for (const sourceInterviewId of ['nope', lesson.id]) {
      const bad = await app.inject({ method: 'POST', url: '/api/lessons', payload: { ...LESSON, sourceInterviewId } });
      expect(bad.statusCode).toBe(400);
    }
    for (const payload of [
      { ...LESSON, topic: 'x' },
      { ...LESSON, known: 'expert' },
      { ...LESSON, minutes: 500 },
      { ...LESSON, extra: 1 },
    ]) {
      const bad = await app.inject({ method: 'POST', url: '/api/lessons', payload });
      expect(bad.statusCode, JSON.stringify(payload)).toBe(400);
    }
    // An interview's id is not a lesson.
    expect((await app.inject({ method: 'GET', url: `/api/lessons/${iv}` })).statusCode).toBe(404);
    await app.close();
  });

  it('suggests study topics and weak spots, skipping what was already taught', async () => {
    const { app, r } = await setup();
    const iv = scoredInterview(r, ['Consistent hashing', 'Rate limiting', 'rate-limiting']);
    r.memory.insert({
      kind: 'weakness',
      typeTags: ['hld'],
      text: 'Back-of-envelope estimates',
      importance: 4,
      interviewId: iv,
      at: '2026-12-01T11:00:00Z',
    });
    await app.inject({ method: 'POST', url: '/api/lessons', payload: { ...LESSON, topic: 'consistent  hashing' } });
    const s = (await app.inject({ method: 'GET', url: '/api/lessons/suggestions' })).json<LessonSuggestion[]>();
    expect(s.map((x) => x.topic)).toEqual(['Rate limiting', 'Back-of-envelope estimates']);
    expect(s[0]).toMatchObject({ sourceInterviewId: iv, why: expect.stringMatching(/interview, Dec 1$/) });
    await app.close();
  });
});

describe('flashcards API (F8.6)', () => {
  it('lists due cards with their topic and reschedules them on review', async () => {
    const { app, r } = await setup();
    const lesson = (await app.inject({ method: 'POST', url: '/api/lessons', payload: LESSON })).json<InterviewInfo>();
    const past = Date.now() - 3 * 86_400_000;
    const [a, b] = r.cards.add(lesson.id, [
      { front: 'Why virtual nodes?', back: 'Even load.' },
      { front: 'What moves when a node leaves?', back: 'Only its keys.' },
    ], past);
    r.cards.add(lesson.id, [{ front: 'Not due yet', back: '-' }]);

    const due = (await app.inject({ method: 'GET', url: '/api/cards/due' })).json<DueCard[]>();
    expect(due.map((c) => c.front)).toEqual(['Why virtual nodes?', 'What moves when a node leaves?']);
    expect(due[0]).toMatchObject({ topic: 'Consistent hashing', box: 1 });

    const good = await app.inject({ method: 'POST', url: `/api/cards/${a!.id}/review`, payload: { result: 'good' } });
    expect(good.json()).toMatchObject({ box: 2 });
    const again = await app.inject({ method: 'POST', url: `/api/cards/${b!.id}/review`, payload: { result: 'again' } });
    expect(again.json()).toMatchObject({ box: 1 });
    expect((await app.inject({ method: 'GET', url: '/api/cards/due' })).json()).toEqual([]);

    expect((await app.inject({ method: 'POST', url: `/api/cards/${a!.id}/review`, payload: { result: 'meh' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/cards/nope/review', payload: { result: 'good' } })).statusCode).toBe(404);

    const list = (await app.inject({ method: 'GET', url: '/api/lessons' })).json<LessonSummary[]>();
    expect(list[0]).toMatchObject({ cards: 3, due: 0 });

    // The export carries the lesson's cards (its notes are on the row).
    const exported = (await app.inject({ method: 'GET', url: '/api/export' })).json<{
      interviews: { id: string; kind: string; cards?: unknown[] }[];
    }>();
    expect(exported.interviews.find((i) => i.id === lesson.id)).toMatchObject({ kind: 'lesson' });
    expect(exported.interviews.find((i) => i.id === lesson.id)?.cards).toHaveLength(3);

    // Deleting the lesson takes its cards with it.
    await app.inject({ method: 'DELETE', url: `/api/interviews/${lesson.id}` });
    expect(r.cards.forLesson(lesson.id)).toEqual([]);
    await app.close();
  });
});
