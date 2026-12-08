import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import type {
  DashboardResponse,
  DimensionScore,
  EvaluationReport,
  InterviewConfig,
  MemoryResponse,
} from '@ip/shared';
import { buildApp } from '../app.js';
import { configure } from '../db/index.js';
import { migrate } from '../db/migrate.js';
import { repos as makeRepos } from '../db/repos/index.js';
import type { OneShot, OneShotRequest } from '../claude/oneshot.js';
import { estimateTokens, rubricFor, buildSystemPrompt } from '../interview/prompt.js';
import { toolGuide, toolsFor } from '../interview/tools.js';
import { parseWriterReply, WRITER_SYSTEM } from './writer.js';
import { JUDGE_SYSTEM, applyConsolidation, forgetStale, planConsolidation } from './consolidate.js';
import { PROFILE_SYSTEM } from './profile.js';
import { BRIEF_MAX_TOKENS, buildBrief } from './brief.js';
import { MemoryService, RECALL_MAX_TOKENS } from './service.js';

type Repos = ReturnType<typeof makeRepos>;
const HLD = rubricFor('hld');
const usage = { model: 'haiku', input: 100, cacheRead: 0, cacheWrite: 0, output: 50 };

function setup() {
  const db = new Database(':memory:');
  configure(db);
  migrate(db);
  return { db, r: makeRepos(db) };
}

let day = 0;
/** A finished, scored interview on its own day; `dims` maps rubric dimensions to scores (default 3). */
function interview(
  r: Repos,
  config: Partial<InterviewConfig> & { type: InterviewConfig['type'] },
  dims: Record<string, number> = {},
  opts: { insufficient?: boolean; improvement?: string; at?: Date } = {},
) {
  const row = r.interviews.create({ level: 'senior', durationMin: 30, ...config });
  const start = opts.at ?? new Date(Date.UTC(2026, 10, 1 + day++, 10));
  r.interviews.markStarted(row.id, start.toISOString());
  r.interviews.markEnded(row.id, 'interviewer', new Date(+start + 25 * 60_000).toISOString());
  r.interviews.setStatus(row.id, 'closed');
  const dimensions: DimensionScore[] = rubricFor(config.type).map((name) => ({
    name,
    score: dims[name] ?? 3,
    evidence: 'e',
    advice: `Practise ${name}.`,
  }));
  const report: EvaluationReport = {
    overall: 60,
    hireSignal: 'lean_yes',
    summary: 's',
    dimensions,
    questions: [],
    strengths: [],
    improvements: [opts.improvement ?? 'Go deeper on caching.'],
    studyTopics: [],
    ...(opts.insufficient ? { insufficient: true } : {}),
  };
  r.evaluations.save(row.id, report);
  r.turns.add({
    interviewId: row.id,
    role: 'candidate',
    text: 'I would put Redis in front of Postgres and invalidate on write.',
    startedAt: start.toISOString(),
  });
  return row.id;
}

interface Written {
  digest: string;
  questions: string[];
  items: { kind: string; types: string[]; text: string; importance: number; dimension?: string | null }[];
}

/**
 * Fake Haiku: the writer returns the next scripted output; the judge matches items that share a
 * marker word (cache / shortener / estimation); the profile is a fixed line.
 */
function fakeHaiku(script: Written[]) {
  const calls: OneShotRequest[] = [];
  const oneShot: OneShot = async (req) => {
    calls.push(req);
    if (req.system === WRITER_SYSTEM) return { text: JSON.stringify(script.shift()), usage };
    if (req.system === PROFILE_SYSTEM)
      return { text: '- Targets senior backend roles.\n- Weak on caching.', usage };
    if (req.system === JUDGE_SYSTEM) {
      const blocks = req.prompt.split(/\n(?=\d+\. )/).filter((b) => /^\d+\. /.test(b));
      const matches = blocks.map((b, i) => {
        const [head, ...opts] = b.split('\n');
        const marker = ['cache', 'shorten', 'estimat'].find((m) => head!.toLowerCase().includes(m));
        const hit = marker && opts.find((o) => o.toLowerCase().includes(marker));
        return { new: i + 1, existing: hit ? /e\d+/.exec(hit)![0] : null };
      });
      return { text: JSON.stringify({ matches }), usage };
    }
    throw new Error(`unexpected system prompt: ${req.system.slice(0, 40)}`);
  };
  return { oneShot, calls };
}

const CACHE_DIM = 'data modelling & storage choices';
const EST_DIM = 'requirements & estimation';

describe('memory writer (F6.2)', () => {
  it('keeps valid items, drops unknown kinds and tags, and normalises dimensions and questions', () => {
    const out = parseWriterReply(
      'Here you go:\n```json\n' +
        JSON.stringify({
          digest: 'Asked to design a URL shortener; solid API, weak on caching.',
          questions: ['Design a URL shortener', 'design a URL-shortener!', 'Explain consistent hashing'],
          items: [
            {
              kind: 'weakness',
              types: ['hld', 'nope'],
              text: 'Unsure  how to invalidate a cache',
              importance: 7,
              dimension: 'DEEP DIVE',
            },
            { kind: 'goal', types: [], text: 'Targets senior roles', importance: 4, dimension: 'deep dive' },
            { kind: 'question_asked', types: ['hld'], text: 'Design X', importance: 2 },
            { kind: 'mood', types: ['hld'], text: 'Was happy', importance: 1 },
            { kind: 'strength', types: ['hld'], text: 'Clear', importance: 3, dimension: 'made up' },
          ],
        }) +
        '\n```',
      HLD,
    );
    expect(out.questions).toEqual(['Design a URL shortener', 'Explain consistent hashing']);
    expect(out.items).toEqual([
      {
        kind: 'weakness',
        typeTags: ['hld'],
        text: 'Unsure how to invalidate a cache',
        importance: 5,
        dimension: 'deep dive',
      },
      { kind: 'goal', typeTags: ['*'], text: 'Targets senior roles', importance: 4, dimension: null },
      { kind: 'strength', typeTags: ['hld'], text: 'Clear', importance: 3, dimension: null },
    ]);
    expect(() => parseWriterReply('{"questions": []}', HLD)).toThrow(/digest/);
  });
});

describe('consolidation (F6.3)', () => {
  it('merges repeats, resolves weaknesses that later score well, and never double-counts one interview', async () => {
    const { r } = setup();
    const { oneShot, calls } = fakeHaiku([]);
    const a = interview(r, { type: 'hld' });
    const first = await planConsolidation(r.memory, oneShot, {
      interviewId: a,
      type: 'hld',
      at: '2026-11-01T10:00:00.000Z',
      questions: ['Design a URL shortener'],
      items: [
        {
          kind: 'weakness',
          typeTags: ['hld'],
          text: 'Unsure how to invalidate a cache after writes',
          importance: 3,
          dimension: CACHE_DIM,
        },
        {
          kind: 'weakness',
          typeTags: ['hld'],
          text: 'Skips capacity estimation',
          importance: 3,
          dimension: EST_DIM,
        },
      ],
    });
    expect(first.usage).toEqual([]); // nothing to compare with: no model call
    expect(applyConsolidation(r.memory, first)).toMatchObject({ added: 3, merged: 0 });

    const b = interview(r, { type: 'hld' }, { [EST_DIM]: 4 });
    const second = await planConsolidation(r.memory, oneShot, {
      interviewId: b,
      type: 'hld',
      at: '2026-11-05T10:00:00.000Z',
      questions: ['Design a URL shortening service', 'Design a rate limiter'],
      items: [
        {
          kind: 'weakness',
          typeTags: ['hld'],
          text: 'Cache invalidation on writes is still vague',
          importance: 3,
          dimension: CACHE_DIM,
        },
        // Re-listed by the writer although this evaluation scored it 4: stays resolved.
        {
          kind: 'weakness',
          typeTags: ['hld'],
          text: 'Skips capacity estimation',
          importance: 3,
          dimension: EST_DIM,
        },
      ],
      report: r.evaluations.get(b)!.report,
    });
    expect(calls.filter((c) => c.system === JUDGE_SYSTEM)).toHaveLength(1); // one call for all pairs
    expect(applyConsolidation(r.memory, second)).toMatchObject({ added: 1, merged: 2, resolved: 1 });

    const items = r.memory.items();
    const cache = items.find((i) => i.text.includes('invalidate'))!;
    expect(cache).toMatchObject({
      evidenceCount: 2,
      importance: 4,
      lastSeen: '2026-11-05T10:00:00.000Z',
      status: 'active',
    });
    expect(items.find((i) => i.text === 'Skips capacity estimation')!.status).toBe('resolved');
    expect(items.find((i) => i.text === 'Design a URL shortener')!.evidenceCount).toBe(2);

    // The same interview again (e.g. its discussion): touched, not counted twice.
    const again = await planConsolidation(r.memory, oneShot, {
      interviewId: b,
      type: 'hld',
      at: '2026-11-05T10:00:00.000Z',
      questions: [],
      items: [
        {
          kind: 'weakness',
          typeTags: ['hld'],
          text: 'Unsure how to invalidate a cache after writes',
          importance: 3,
          dimension: CACHE_DIM,
        },
      ],
    });
    applyConsolidation(r.memory, again);
    expect(r.memory.item(cache.id)).toMatchObject({ evidenceCount: 2, importance: 4 });

    // A resolved weakness that shows up again is live again.
    const c = interview(r, { type: 'hld' });
    applyConsolidation(
      r.memory,
      await planConsolidation(r.memory, oneShot, {
        interviewId: c,
        type: 'hld',
        at: '2026-11-09T10:00:00.000Z',
        questions: [],
        items: [
          {
            kind: 'weakness',
            typeTags: ['hld'],
            text: 'Skips capacity estimation',
            importance: 3,
            dimension: EST_DIM,
          },
        ],
      }),
    );
    expect(r.memory.items().find((i) => i.text === 'Skips capacity estimation')).toMatchObject({
      status: 'active',
      evidenceCount: 2,
    });
  });

  it('forgets stale low-importance items after 60 days or 8 interviews, but never pinned ones', () => {
    const { r } = setup();
    const now = new Date('2026-12-08T00:00:00.000Z');
    const add = (text: string, importance: number, at: string) =>
      r.memory.insert({ kind: 'topic_covered', typeTags: ['hld'], text, importance, interviewId: null, at });
    const old = add('Bloom filters', 2, '2026-09-01T00:00:00.000Z');
    const pinned = add('Geohashing', 1, '2026-09-01T00:00:00.000Z');
    r.memory.update(pinned.id, { pinned: true });
    const important = add('Sharding', 4, '2026-09-01T00:00:00.000Z');
    const recent = add('Quorums', 2, '2026-12-01T00:00:00.000Z');
    const busy = add('Leader election', 2, '2026-11-20T00:00:00.000Z');
    // 8 interviews in memory after "Leader election" was last seen.
    for (let i = 0; i < 8; i++) {
      const id = interview(r, { type: 'dsa' }, {}, { at: new Date(Date.UTC(2026, 10, 21 + i)) });
      r.memory.saveDigest({
        interviewId: id,
        type: 'dsa',
        digestMd: 'd',
        questions: [],
        debriefMd: null,
        createdAt: now.toISOString(),
      });
    }
    expect(forgetStale(r.memory, now)).toBe(2);
    const status = (id: string) => r.memory.item(id)!.status;
    expect([status(old.id), status(busy.id)]).toEqual(['archived', 'archived']);
    expect([status(pinned.id), status(important.id), status(recent.id)]).toEqual([
      'active',
      'active',
      'active',
    ]);
  });
});

describe('memory quality check (F6.7)', () => {
  it('after 3 HLD interviews the brief is ≤ 600 tokens, keeps the recurring weakness, lists past questions and drops the resolved one', async () => {
    const { db, r } = setup();
    const weakCache = { kind: 'weakness', types: ['hld'], importance: 3, dimension: CACHE_DIM };
    const { oneShot, calls } = fakeHaiku([
      {
        digest: 'Designed a URL shortener. Good API, vague on caching and skipped estimates.',
        questions: ['Design a URL shortener'],
        items: [
          { ...weakCache, text: 'Unsure how to invalidate a cache after writes' },
          {
            kind: 'weakness',
            types: ['hld'],
            text: 'Skips capacity estimation',
            importance: 3,
            dimension: EST_DIM,
          },
          {
            kind: 'goal',
            types: ['*'],
            text: 'Preparing for senior backend interviews at fintechs',
            importance: 5,
          },
          {
            kind: 'strength',
            types: ['hld'],
            text: 'Explains trade-offs clearly',
            importance: 3,
            dimension: 'communication',
          },
        ],
      },
      {
        digest: 'Designed a news feed. Estimates were solid this time; caching still vague.',
        questions: ['Design a news feed', 'Explain fan-out on write vs read'],
        items: [{ ...weakCache, text: 'Cache invalidation after writes is still unclear' }],
      },
      {
        digest: 'Designed a rate limiter; again unsure about cache invalidation.',
        questions: ['Design a rate limiter'],
        items: [
          { ...weakCache, text: 'Unsure how to invalidate a cache after writes' },
          ...Array.from({ length: 6 }, (_, i) => ({
            kind: 'topic_covered',
            types: ['hld'],
            text: `Covered a long topic number ${i} about distributed systems, consensus, replication lag and failover drills`,
            importance: 2,
          })),
        ],
      },
    ]);
    const memory = new MemoryService({ db, repos: r, oneShot });
    const ids = [
      interview(r, { type: 'hld' }, { [CACHE_DIM]: 2, [EST_DIM]: 2 }),
      interview(r, { type: 'hld' }, { [CACHE_DIM]: 2, [EST_DIM]: 4 }),
      interview(r, { type: 'hld' }, { [CACHE_DIM]: 2 }, { improvement: 'Name an invalidation strategy.' }),
    ];
    for (const id of ids) memory.afterEvaluation(id);
    await memory.idle();

    expect(r.memory.digest(ids[2]!)!.questions).toEqual(['Design a rate limiter']);
    expect(r.memory.profile().md).toContain('senior backend');
    const background = db
      .prepare(`SELECT COUNT(*) FROM usage WHERE purpose = 'background'`)
      .pluck()
      .get() as number;
    expect(background).toBe(calls.length);

    const next = interview(r, { type: 'hld' });
    const brief = memory.briefFor(next, { type: 'hld', level: 'senior', durationMin: 30 });
    expect(estimateTokens(brief)).toBeLessThanOrEqual(BRIEF_MAX_TOKENS);
    expect(brief).toMatch(/Weak spot: .*invalidate.*\(seen 3×\)/);
    expect(brief).not.toContain('capacity estimation');
    for (const q of ['Design a URL shortener', 'Design a news feed', 'Design a rate limiter'])
      expect(brief).toContain(q);
    expect(brief).toContain('Main thing to improve: Name an invalidation strategy.');
    expect(brief).toContain('never mention notes, memory or a profile');

    // The brief lands in the cached system prompt, and recall_memory is offered with it.
    const prompt = buildSystemPrompt({
      config: { type: 'hld', level: 'senior', durationMin: 30 },
      toolGuide: toolGuide('hld', 'interview', { memory: true }),
      brief,
    });
    expect(prompt).toContain(`# What you know about the candidate\n${brief}`);
    expect(prompt).toContain('recall_memory: only when the past clearly matters');
  });

  it('trims the lowest-ranked items first to stay within budget', () => {
    const items = Array.from({ length: 10 }, (_, i) => ({
      id: `i${i}`,
      kind: 'weakness' as const,
      typeTags: ['hld' as const],
      text: `Weakness number ${i} `.padEnd(190, 'x'),
      importance: 5 - Math.floor(i / 2),
      evidenceCount: 1,
      firstSeen: '2026-12-01T00:00:00.000Z',
      lastSeen: '2026-12-01T00:00:00.000Z',
      status: 'active' as const,
      pinned: false,
      dimension: null,
      lastInterviewId: null,
    }));
    const brief = buildBrief({
      type: 'hld',
      profile: '- Line one about the candidate.\n- Line two.',
      items,
      pastQuestions: [{ at: '2026-12-01', questions: ['Design a cache'] }],
      now: Date.parse('2026-12-08T00:00:00.000Z'),
    });
    expect(estimateTokens(brief)).toBeLessThanOrEqual(BRIEF_MAX_TOKENS);
    expect(brief).toContain('Weakness number 0');
    expect(brief).not.toContain('Weakness number 9');
    expect(brief).toContain('Design a cache');
    expect(brief).toContain('Line two.');
    expect(buildBrief({ type: 'hld', profile: '', items: [], pastQuestions: [] })).toBe('');
  });
});

describe('recall_memory (F6.5)', () => {
  it('searches past interviews only, at most 3 snippets within 300 tokens', async () => {
    const { db, r } = setup();
    const memory = new MemoryService({ db, repos: r, oneShot: fakeHaiku([]).oneShot });
    const past = interview(r, { type: 'hld' });
    r.memory.saveDigest({
      interviewId: past,
      type: 'hld',
      digestMd: 'Talked about Redis consistency and cache stampedes. '.repeat(20),
      questions: [],
      debriefMd: null,
      createdAt: new Date().toISOString(),
    });
    const current = interview(r, { type: 'hld' });
    const play = r.interviews.create({ type: 'mixed', level: 'mid', durationMin: 30, playground: true });
    r.turns.add({
      interviewId: play.id,
      role: 'candidate',
      text: 'Redis playground words',
      startedAt: new Date().toISOString(),
    });

    const res = memory.recall(current, 'redis consistency?');
    expect(res.hits).toBeGreaterThan(0);
    expect(res.hits).toBeLessThanOrEqual(3);
    expect(res.tokens).toBeLessThanOrEqual(RECALL_MAX_TOKENS);
    expect(res.text).toMatch(/^\[2026-\d\d-\d\d · HLD \/ system design · (summary|transcript)\]/);
    expect(res.text).not.toContain('playground');
    // Only the current interview mentions this: nothing comes back.
    r.turns.add({
      interviewId: current,
      role: 'candidate',
      text: 'Zookeeper quorum',
      startedAt: new Date().toISOString(),
    });
    expect(memory.recall(current, 'zookeeper')).toMatchObject({ hits: 0 });
    // FTS syntax in the query can't break the search.
    expect(() => memory.recall(current, 'AND OR "(* NEAR')).not.toThrow();
  });

  it('is offered only when there is a past to recall', () => {
    expect(toolsFor('hld')).not.toContain('recall_memory');
    expect(toolsFor('hld', 'interview', { memory: true })).toEqual([
      'show_on_board',
      'read_workspace',
      'seed_workspace',
      'recall_memory',
      'end_interview',
    ]);
    expect(toolsFor('behavioral', 'interview', { memory: true })).toEqual([
      'show_on_board',
      'recall_memory',
      'end_interview',
    ]);
    expect(toolsFor('hld', 'debrief', { memory: true })).not.toContain('recall_memory');
  });
});

describe('memory routes (F6.6) and weak areas from memory (F5.4)', () => {
  async function app(db: Database.Database) {
    return buildApp({
      config: { deepgramApiKey: 'k'.repeat(30), port: 0, dataDir: '', compactAtTokens: 30_000 },
      db,
    });
  }

  it('lists, edits, pins, resolves and deletes items; edits the profile', async () => {
    const { db, r } = setup();
    const id = interview(r, { type: 'hld' });
    const item = r.memory.insert({
      kind: 'weakness',
      typeTags: ['hld'],
      text: 'Vague on caching',
      importance: 3,
      dimension: CACHE_DIM,
      interviewId: id,
      at: '2026-12-01T00:00:00.000Z',
    });
    const a = await app(db);

    let res = await a.inject({ method: 'GET', url: '/api/memory' });
    const body = res.json<MemoryResponse>();
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).not.toHaveProperty('lastInterviewId');
    expect(body.missing).toBe(1); // scored but no digest yet

    res = await a.inject({
      method: 'PATCH',
      url: `/api/memory/items/${item.id}`,
      payload: { text: 'Vague on cache invalidation', pinned: true },
    });
    expect(res.json()).toMatchObject({ text: 'Vague on cache invalidation', pinned: true, status: 'active' });
    expect(
      (await a.inject({ method: 'PATCH', url: `/api/memory/items/${item.id}`, payload: { importance: 9 } }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await a.inject({
          method: 'PATCH',
          url: `/api/memory/items/${item.id}`,
          payload: { status: 'resolved' },
        })
      ).json(),
    ).toMatchObject({ status: 'resolved' });
    expect(
      (await a.inject({ method: 'PATCH', url: '/api/memory/items/nope', payload: { pinned: true } }))
        .statusCode,
    ).toBe(404);

    res = await a.inject({
      method: 'PUT',
      url: '/api/memory/profile',
      payload: { md: '- Wants a staff role.' },
    });
    expect(res.json()).toMatchObject({ md: '- Wants a staff role.' });

    expect((await a.inject({ method: 'DELETE', url: `/api/memory/items/${item.id}` })).json()).toEqual({
      ok: true,
    });
    expect(r.memory.items()).toHaveLength(0);
    // Without a memory service (tests), catch-up says so.
    expect((await a.inject({ method: 'POST', url: '/api/memory/catch-up' })).statusCode).toBe(503);
    await a.close();
  });

  it('"forget everything" needs the phrase, wipes memory and keeps interviews and reports', async () => {
    const { db, r } = setup();
    const id = interview(r, { type: 'hld' });
    r.memory.saveDigest({
      interviewId: id,
      type: 'hld',
      digestMd: 'Redis talk',
      questions: ['Design X'],
      debriefMd: null,
      createdAt: new Date().toISOString(),
    });
    r.memory.insert({
      kind: 'goal',
      typeTags: ['*'],
      text: 'Staff role',
      importance: 5,
      interviewId: id,
      at: '2026-12-01T00:00:00.000Z',
    });
    r.memory.setProfile('- Something');
    const a = await app(db);

    expect(
      (await a.inject({ method: 'POST', url: '/api/memory/forget', payload: { confirm: 'yes' } })).statusCode,
    ).toBe(400);
    const res = await a.inject({
      method: 'POST',
      url: '/api/memory/forget',
      payload: { confirm: 'forget everything' },
    });
    expect(res.json<MemoryResponse>()).toMatchObject({ items: [], missing: 0, profile: { md: '' } });
    expect(r.memory.digest(id)).toBeUndefined();
    expect(r.interviews.get(id)).toBeDefined();
    expect(r.evaluations.get(id)).toBeDefined();
    expect(r.memory.search('redis', 'other')).toEqual([]);
    const memory = new MemoryService({ db, repos: r, oneShot: fakeHaiku([]).oneShot });
    expect(memory.briefFor('new', { type: 'hld', level: 'mid', durationMin: 30 })).toBe('');
    await a.close();
  });

  it('the dashboard shows remembered weak spots, falling back to evaluations without any', async () => {
    const { db, r } = setup();
    const id = interview(r, { type: 'hld' }, { [CACHE_DIM]: 2 });
    const a = await app(db);
    const weak = async () =>
      (await a.inject({ method: 'GET', url: '/api/dashboard' })).json<DashboardResponse>().weakAreas;
    expect((await weak())[0]!.theme).toBe('Data modelling & storage choices');

    const item = r.memory.insert({
      kind: 'weakness',
      typeTags: ['hld'],
      text: 'Unsure how to invalidate a cache',
      importance: 4,
      dimension: CACHE_DIM,
      interviewId: id,
      at: '2026-12-01T00:00:00.000Z',
    });
    r.memory.insert({
      kind: 'strength',
      typeTags: ['hld'],
      text: 'Clear API design',
      importance: 4,
      interviewId: id,
      at: '2026-12-01T00:00:00.000Z',
    });
    const areas = await weak();
    expect(areas).toHaveLength(1);
    expect(areas[0]).toMatchObject({
      key: item.id,
      theme: 'Unsure how to invalidate a cache',
      advice: `Practise ${CACHE_DIM}.`,
      types: ['hld'],
      practice: { type: 'hld', focus: `Unsure how to invalidate a cache Practise ${CACHE_DIM}.` },
    });
    await a.close();
  });
});
