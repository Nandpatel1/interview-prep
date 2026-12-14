import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import {
  DEFAULT_INTERVIEWER,
  EFFORTS,
  INTERVIEWER_MODELS,
  type EvaluationReport,
  type Interviewer,
} from '@ip/shared';
import type { ConversationConfig } from '../claude/conversation.js';
import { buildApp } from '../app.js';
import { migrate } from '../db/migrate.js';
import { repos as makeRepos } from '../db/repos/index.js';
import type { Config } from '../config.js';
import { interviewerFor } from './interviewer.js';
import { SessionRegistry } from './registry.js';

// Capture what the registry hands the real Claude session, without starting the CLI.
const built = vi.hoisted(() => [] as ConversationConfig[]);
vi.mock('../claude/conversation.js', () => ({
  ClaudeConversation: class {
    constructor(cfg: ConversationConfig) {
      built.push(cfg);
    }
    send() {}
    interrupt() {
      return Promise.resolve();
    }
    close() {}
  },
}));

/** All six choices the setup screen offers. */
const COMBOS: Interviewer[] = INTERVIEWER_MODELS.flatMap((model) =>
  EFFORTS.map((effort) => ({ model, effort })),
);

const dirs: string[] = [];
afterEach(() => {
  built.length = 0;
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

async function setup() {
  const db = new Database(':memory:');
  migrate(db);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ip-interviewer-'));
  dirs.push(dataDir);
  const config: Config = { deepgramApiKey: 'k'.repeat(30), port: 0, dataDir, compactAtTokens: 30_000 };
  const app = await buildApp({ config, db });
  const create = (body: Record<string, unknown>) =>
    app.inject({
      method: 'POST',
      url: '/api/interviews',
      payload: { config: { type: 'hld', level: 'mid', durationMin: 30, ...body } },
    });
  return { app, db, config, repos: makeRepos(db), create };
}

describe('interviewerFor', () => {
  const settings = { interviewerModel: 'claude-sonnet-5-5', interviewerEffort: 'high' } as const;

  it('uses exactly the interview’s choice, whatever Settings say', () => {
    for (const i of COMBOS) expect(interviewerFor({ interviewer: i }, settings)).toEqual(i);
  });

  it('falls back to Settings for interviews made before the choice existed', () => {
    expect(interviewerFor({}, settings)).toEqual({ model: 'claude-sonnet-5-5', effort: 'high' });
  });

  it('keeps the model but runs the discussion at medium effort', () => {
    for (const i of COMBOS)
      expect(interviewerFor({ interviewer: i }, settings, 'debrief')).toEqual({
        model: i.model,
        effort: 'medium',
      });
  });

  it('defaults to Opus at medium effort', () => {
    expect(DEFAULT_INTERVIEWER).toEqual({ model: 'claude-opus-5-5', effort: 'medium' });
  });
});

describe('choosing the interviewer (setup → stored config)', () => {
  it('stores each of the six choices exactly', async () => {
    const { app, create } = await setup();
    for (const i of COMBOS) {
      const res = await create({ interviewer: i });
      expect(res.statusCode).toBe(200);
      expect(res.json().config.interviewer).toEqual(i);
      const read = await app.inject({ method: 'GET', url: `/api/interviews/${res.json().id}` });
      expect(read.json().config.interviewer).toEqual(i);
    }
    await app.close();
  });

  it('stores the Settings default (Opus · medium out of the box) when none is sent', async () => {
    const { app, create } = await setup();
    expect((await create({})).json().config.interviewer).toEqual({
      model: 'claude-opus-5-5',
      effort: 'medium',
    });
    await app.inject({
      method: 'PATCH',
      url: '/api/settings',
      payload: { interviewerModel: 'claude-sonnet-5-5', interviewerEffort: 'low' },
    });
    expect((await create({})).json().config.interviewer).toEqual({
      model: 'claude-sonnet-5-5',
      effort: 'low',
    });
    await app.close();
  });

  it('rejects models and efforts that are not offered', async () => {
    const { app, create } = await setup();
    for (const bad of [
      { model: 'claude-haiku-5-5', effort: 'medium' },
      { model: 'claude-opus-5-5', effort: 'max' },
      { model: 'claude-opus-5-5', effort: 'xhigh' },
      { model: 'claude-opus-5-5' },
      { effort: 'low' },
      { model: 'claude-opus-5-5', effort: 'low', extra: 1 },
      'claude-opus-5-5',
    ]) {
      expect((await create({ interviewer: bad })).statusCode, JSON.stringify(bad)).toBe(400);
    }
    await app.close();
  });
});

describe('the live session runs the chosen interviewer (stored config → Claude)', () => {
  it('starts Claude with exactly the chosen model and effort, for all six choices', async () => {
    const { app, db, config, create } = await setup();
    const registry = new SessionRegistry(config, db);
    for (const i of COMBOS) {
      const id = (await create({ interviewer: i })).json().id as string;
      built.length = 0;
      registry.get(id);
      expect(built).toHaveLength(1);
      expect({ model: built[0]!.model, effort: built[0]!.effort }).toEqual(i);
    }
    registry.disposeAll();
    await app.close();
  });

  it('ignores a later Settings change for an interview that already exists', async () => {
    const { app, db, config, create, repos } = await setup();
    const id = (await create({ interviewer: { model: 'claude-sonnet-5-5', effort: 'low' } })).json().id;
    repos.settings.update({ interviewerModel: 'claude-opus-5-5', interviewerEffort: 'high' });
    const registry = new SessionRegistry(config, db);
    registry.get(id);
    expect(built[0]).toMatchObject({ model: 'claude-sonnet-5-5', effort: 'low' });
    registry.disposeAll();
    await app.close();
  });

  it('runs the post-interview discussion on the same model at medium effort', async () => {
    const { app, db, config, create, repos } = await setup();
    const id = (await create({ interviewer: { model: 'claude-sonnet-5-5', effort: 'high' } })).json().id;
    const report: EvaluationReport = {
      overall: 70,
      hireSignal: 'lean_yes',
      summary: 'ok',
      dimensions: [],
      questions: [],
      strengths: [],
      improvements: [],
      studyTopics: [],
    };
    repos.evaluations.save(id, report);
    repos.interviews.setStatus(id, 'debrief');
    const registry = new SessionRegistry(config, db);
    registry.get(id);
    expect(built[0]).toMatchObject({ model: 'claude-sonnet-5-5', effort: 'medium' });
    registry.disposeAll();
    await app.close();
  });
});
