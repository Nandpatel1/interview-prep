import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import type {
  DashboardResponse,
  DimensionScore,
  EvaluationReport,
  HireSignal,
  HistoryItem,
  InterviewConfig,
  TypeProgressResponse,
  UsageResponse,
} from '@ip/shared';
import { buildApp } from '../app.js';
import { configure } from '../db/index.js';
import { migrate } from '../db/migrate.js';
import { repos as makeRepos } from '../db/repos/index.js';
import { trend } from './progress.js';
import { deepgramUsd } from './usage.js';
import { weakAreasFromEvaluations } from './weakAreas.js';

const tmp: string[] = [];
afterEach(() => tmp.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

function setup() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ip-stats-'));
  tmp.push(dataDir);
  const db = new Database(':memory:');
  configure(db);
  migrate(db);
  return { db, dataDir, r: makeRepos(db) };
}

const HLD = [
  'requirements & estimation',
  'high-level architecture',
  'data modelling & storage choices',
  'deep dive',
  'scalability & reliability trade-offs',
  'communication',
];

let day = 0;
/** A finished, scored interview on its own day (oldest first in the order they're made). */
function interview(
  r: ReturnType<typeof makeRepos>,
  config: Partial<InterviewConfig> & { type: InterviewConfig['type'] },
  scored?: { overall: number; dims?: (number | null)[]; signal?: HireSignal; insufficient?: boolean },
  status: 'report' | 'closed' | 'evaluating' | 'live' = 'closed',
) {
  const row = r.interviews.create({ level: 'mid', durationMin: 30, ...config });
  const start = new Date(Date.UTC(2026, 10, 1 + day++, 10));
  r.interviews.markStarted(row.id, start.toISOString());
  if (status !== 'live')
    r.interviews.markEnded(row.id, 'interviewer', new Date(+start + 25 * 60_000).toISOString());
  r.interviews.setStatus(row.id, status);
  if (scored) {
    const names = config.type === 'hld' ? HLD : ['communication'];
    const dimensions: DimensionScore[] = names.map((name, i) => ({
      name,
      score: scored.dims && i < scored.dims.length ? (scored.dims[i] as number | null) : 3,
      evidence: 'e',
      advice: `fix ${name}`,
    }));
    const report: EvaluationReport = {
      overall: scored.overall,
      hireSignal: scored.signal ?? 'lean_yes',
      summary: 's',
      dimensions,
      questions: [],
      strengths: [],
      improvements: [],
      studyTopics: [],
      ...(scored.insufficient ? { insufficient: true } : {}),
    };
    r.evaluations.save(row.id, report);
  }
  return row.id;
}

async function app(db: Database.Database, dataDir: string) {
  const config = { deepgramApiKey: 'k'.repeat(30), port: 0, dataDir, compactAtTokens: 30_000 };
  return buildApp({ config, db });
}

describe('progress maths (F5.1)', () => {
  it('trend compares the latest score with the mean of the 3 before it', () => {
    expect(trend([])).toBeNull();
    expect(trend([60])).toBeNull();
    expect(trend([50, 60])).toBe('up');
    expect(trend([70, 50, 60, 62])).toBe('flat'); // 62 vs 60
    expect(trend([90, 50, 50, 50, 70])).toBe('up'); // only the last 3 count
    expect(trend([70, 70, 70, 60])).toBe('down');
  });

  it('prices Deepgram at the published rates', () => {
    // 15 min STT ($0.135) + 15k chars TTS ($0.45)
    expect(deepgramUsd(15 * 60, 15_000)).toBeCloseTo(0.585, 5);
  });
});

describe('dashboard, progress and history routes (F5.1–F5.3)', () => {
  it('summarises per type, skipping playground, unfinished and unscored interviews in the scores', async () => {
    const { db, dataDir, r } = setup();
    interview(r, { type: 'hld' }, { overall: 50 });
    interview(r, { type: 'hld' }, { overall: 58 });
    interview(r, { type: 'hld' }, { overall: 0, insufficient: true });
    interview(r, { type: 'hld' }, { overall: 66 });
    interview(r, { type: 'behavioral' }, { overall: 72 });
    interview(r, { type: 'dsa' }, undefined, 'live'); // in progress: not "done"
    interview(r, { type: 'mixed', playground: true }, { overall: 90 }); // practice room
    const a = await app(db, dataDir);

    const d = (await a.inject({ url: '/api/dashboard' })).json<DashboardResponse>();
    expect(d.stats).toMatchObject({ interviews: 5, averageScore: 62 }); // (50+58+66+72)/4 = 61.5
    expect(d.types.map((t) => t.type)).toEqual(['behavioral', 'hld']); // most recent first
    const hld = d.types.find((t) => t.type === 'hld')!;
    expect(hld).toMatchObject({ count: 4, latest: 66, best: 66, average: 58, trend: 'up' });
    expect(hld.recent.map((p) => p.overall)).toEqual([50, 58, 66]);
    expect(d.usage).toMatchObject({ startUsd: 200, remainingUsd: 200, cacheEfficiency: null });

    const p = (await a.inject({ url: '/api/progress/hld' })).json<TypeProgressResponse>();
    expect(p.points.map((x) => x.overall)).toEqual([50, 58, 66]);
    expect(p.dimensions.map((x) => x.name)).toEqual(HLD);
    expect((await a.inject({ url: '/api/progress/nope' })).statusCode).toBe(404);
    const none = (await a.inject({ url: '/api/progress/lld' })).json<TypeProgressResponse>();
    expect(none).toEqual({ summary: null, points: [], dimensions: [] });

    const h = (await a.inject({ url: '/api/history' })).json<HistoryItem[]>();
    expect(h).toHaveLength(6); // playground excluded, live one included
    expect(h[0]!.interview.config.type).toBe('dsa'); // newest first
    expect(h[0]).toMatchObject({ overall: null, durationMs: null });
    expect(h.find((x) => x.insufficient)).toMatchObject({ overall: null, hireSignal: null });
    expect(h.at(-1)).toMatchObject({ overall: 50, durationMs: 25 * 60_000 });
    await a.close();
  });

  it('averages dimensions for the last 5 and all time, ignoring unassessed ones', async () => {
    const { db, dataDir, r } = setup();
    // requirements: 1,1,3,3,3,3,3 → all-time 2.4, last 5 → 3; deep dive never assessed in the first.
    for (const [i, req] of [1, 1, 3, 3, 3, 3, 3].entries())
      interview(r, { type: 'hld' }, { overall: 50 + i, dims: [req, 3, 3, i === 0 ? null : 2, 3, 4] });
    const a = await app(db, dataDir);
    const p = (await a.inject({ url: '/api/progress/hld' })).json<TypeProgressResponse>();
    expect(p.dimensions[0]).toMatchObject({ recent: 3, recentCount: 5, allTime: 2.4, allTimeCount: 7 });
    expect(p.dimensions[3]).toMatchObject({ recent: 2, allTimeCount: 6 });
    await a.close();
  });
});

describe('weak areas (F5.4)', () => {
  it('ranks recurring below-the-bar dimensions and drops resolved ones', () => {
    const { r } = setup();
    // deep dive weak 3×, communication weak 2× then strong (resolved), scalability weak 1×.
    interview(r, { type: 'hld' }, { overall: 40, dims: [3, 3, 3, 2, 3, 2] });
    interview(r, { type: 'hld' }, { overall: 45, dims: [3, 3, 3, 1, 2, 2] });
    interview(r, { type: 'hld' }, { overall: 50, dims: [3, 3, 3, 2, 3, 4] });
    interview(r, { type: 'hld' }, { overall: 0, dims: [1, 1, 1, 1, 1, 1], insufficient: true });
    const areas = weakAreasFromEvaluations(r.history.all(), 5);
    expect(areas.map((a) => [a.theme, a.count])).toEqual([
      ['Deep dive', 3],
      ['Scalability & reliability trade-offs', 1],
    ]);
    expect(areas[0]!.practice).toEqual({ type: 'hld', focus: 'Deep dive. fix deep dive' });
    expect(areas[0]!.types).toEqual(['hld']);
  });
});

describe('usage (F5.6)', () => {
  it('splits tokens by purpose, prices Deepgram, keeps deleted interviews in the totals', async () => {
    const { db, dataDir, r } = setup();
    const a1 = interview(r, { type: 'hld' }, { overall: 60 });
    const a2 = interview(r, { type: 'tech', tech: 'Go' }, { overall: 70 });
    const tok = { model: 'claude-opus-5-5', input: 10, cacheRead: 900, cacheWrite: 90, output: 50 };
    r.usage.record({ interviewId: a1, ...tok, purpose: 'interview' });
    r.usage.record({ interviewId: a1, ...tok, purpose: 'evaluation' });
    r.usage.record({ interviewId: a1, model: 'deepgram-nova-3', sttSeconds: 600, purpose: 'interview' });
    r.usage.record({ interviewId: a1, model: 'deepgram-aura-2', ttsChars: 10_000, purpose: 'interview' });
    r.usage.record({ interviewId: a2, ...tok, purpose: 'debrief' });
    r.usage.record({ model: 'claude-haiku-5-5', input: 500, output: 100, purpose: 'background' }); // resume
    r.settings.update({ deepgramCreditUsd: 150 });
    const a = await app(db, dataDir);

    const u = (await a.inject({ url: '/api/usage' })).json<UsageResponse>();
    expect(u.allTime.claude.interview).toEqual({ input: 10, cacheRead: 900, cacheWrite: 90, output: 50 });
    expect(u.allTime.claude.evaluation.output).toBe(50);
    expect(u.allTime.claude.background.input).toBe(500);
    expect(u.allTime.sttSeconds).toBe(600);
    expect(u.allTime.deepgramUsd).toBeCloseTo(0.09 + 0.3, 4);
    expect(u.allTime.cacheEfficiency).toBeCloseTo(2700 / (3000 + 500), 4);
    expect(u.credit).toEqual({ startUsd: 150, usedUsd: 0.39, remainingUsd: 149.61 });
    expect(u.interviews.map((i) => i.interviewId)).toEqual([a2, a1]);
    expect(u.interviews[0]).toMatchObject({ type: 'tech', tech: 'Go' });
    expect(u.interviews[1]!.totals.cacheEfficiency).toBeCloseTo(0.9, 4);

    expect((await a.inject({ method: 'DELETE', url: `/api/interviews/${a1}` })).statusCode).toBe(200);
    const after = (await a.inject({ url: '/api/usage' })).json<UsageResponse>();
    expect(after.allTime.deepgramUsd).toBeCloseTo(0.39, 4); // credit used doesn't come back
    expect(after.interviews.map((i) => i.interviewId)).toEqual([a2]);

    const patched = await a.inject({
      method: 'PATCH',
      url: '/api/settings',
      payload: { deepgramCreditUsd: -1 },
    });
    expect(patched.statusCode).toBe(400);
    await a.close();
  });
});

describe('data management (F5.5)', () => {
  it('deletes an interview with everything that belongs to it', async () => {
    const { db, dataDir, r } = setup();
    const keep = interview(r, { type: 'hld' }, { overall: 60 });
    const id = interview(r, { type: 'lld' }, { overall: 55 });
    r.turns.add({
      interviewId: id,
      role: 'candidate',
      text: 'hello there',
      startedAt: new Date().toISOString(),
    });
    r.board.add(id, { kind: 'text', title: 't', content: 'c' });
    r.snapshots.save(id, 'Main.java', 'class Main {}');
    db.prepare(
      `INSERT INTO digests (interview_id, type, digest_md, created_at) VALUES (?, 'lld', 'd', 'now')`,
    ).run(id);
    db.prepare(`INSERT INTO fts_memory (interview_id, source, text) VALUES (?, 'debrief', 'x')`).run(id);
    const ws = path.join(dataDir, 'workspaces', id);
    fs.mkdirSync(ws, { recursive: true });
    fs.writeFileSync(path.join(ws, 'Main.java'), 'class Main {}');
    const a = await app(db, dataDir);

    expect((await a.inject({ method: 'DELETE', url: `/api/interviews/${id}` })).json()).toEqual({ ok: true });
    for (const t of ['turns', 'board_items', 'workspace_snapshots', 'evaluations', 'digests', 'fts_memory'])
      expect(db.prepare(`SELECT COUNT(*) FROM ${t} WHERE interview_id = ?`).pluck().get(id)).toBe(0);
    expect(r.interviews.get(id)).toBeUndefined();
    expect(fs.existsSync(ws)).toBe(false);
    expect(r.interviews.get(keep)).toBeDefined();
    expect((await a.inject({ method: 'DELETE', url: `/api/interviews/${id}` })).statusCode).toBe(404);
    await a.close();
  });

  it('exports everything as one JSON file and reports the data folder size', async () => {
    const { db, dataDir, r } = setup();
    const id = interview(r, { type: 'lld' }, { overall: 55 });
    r.turns.add({
      interviewId: id,
      role: 'candidate',
      text: 'my answer',
      startedAt: new Date().toISOString(),
    });
    const ws = path.join(dataDir, 'workspaces', id);
    fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'src', 'Main.java'), 'class Main {}');
    fs.writeFileSync(path.join(ws, 'whiteboard.excalidraw'), '{"elements":[]}');
    const a = await app(db, dataDir);

    const res = await a.inject({ url: '/api/export' });
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="interview-prep-\d{4}-\d{2}-\d{2}\.json"/,
    );
    const dump = res.json();
    expect(dump).toMatchObject({
      app: 'interview-prep',
      formatVersion: 1,
      settings: { deepgramCreditUsd: 200 },
    });
    const iv = dump.interviews[0];
    expect(iv).toMatchObject({ id, config: { type: 'lld' }, evaluation: { overall: 55 } });
    expect(iv).not.toHaveProperty('sdkSessionId');
    expect(iv.turns[0]).toMatchObject({ role: 'candidate', text: 'my answer', interrupted: false });
    expect(iv.workspace).toEqual({
      files: { 'src/Main.java': 'class Main {}' },
      whiteboard: { elements: [] },
    });

    const info = (await a.inject({ url: '/api/data' })).json();
    expect(info).toMatchObject({ dataDir, interviews: 1, workspaceBytes: 13 + 15 });
    expect(info.totalBytes).toBeGreaterThanOrEqual(info.workspaceBytes);
    await a.close();
  });
});
