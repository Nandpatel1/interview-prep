import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { WORKSPACE_MAX_FILE_BYTES, WORKSPACE_MAX_FILES } from '@ip/shared';
import { migrate } from '../db/migrate.js';
import { repos as makeRepos } from '../db/repos/index.js';
import { cleanPath, WorkspaceStore, type WorkspaceError } from './store.js';
import { compactDiff, readWorkspace } from './reader.js';
import { whiteboardToText } from './whiteboard.js';
import { InterviewWorkspace } from './service.js';

let dir: string;
beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ip-ws-'))));
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as WorkspaceError).code;
  }
  return 'ok';
};

describe('workspace paths and limits (F3.4)', () => {
  it('rejects anything that could leave the workspace', () => {
    for (const bad of [
      '../x',
      'a/../../x',
      '/etc/passwd',
      'a\\b',
      '.env',
      'a/.git/config',
      '',
      'a//b',
      'x\0y',
    ])
      expect(
        code(() => cleanPath(bad)),
        bad,
      ).toBe('bad_path');
    expect(cleanPath('./parking/ParkingLot.java')).toBe('parking/ParkingLot.java');
    expect(cleanPath('notes/ideas v2.md')).toBe('notes/ideas v2.md');
  });

  it('never follows a symlink planted on disk', () => {
    const s = new WorkspaceStore(path.join(dir, 'ws'));
    fs.mkdirSync(s.root, { recursive: true });
    fs.symlinkSync(os.tmpdir(), path.join(s.root, 'out'));
    expect(code(() => s.write('out/x.txt', 'x'))).toBe('bad_path');
    expect(code(() => s.read('out'))).toBe('bad_path');
  });

  it('creates, lists, moves and deletes real files', () => {
    const s = new WorkspaceStore(path.join(dir, 'ws'));
    expect(s.write('parking/Spot.java', 'class Spot {}')).toEqual({ created: true });
    s.mkdir('empty');
    expect(s.list()).toEqual({
      files: [{ path: 'parking/Spot.java', size: 13 }],
      dirs: ['empty', 'parking'],
    });
    s.move('parking', 'lot');
    expect(s.read('lot/Spot.java')).toBe('class Spot {}');
    expect(code(() => s.move('lot', 'lot/inner'))).toBe('bad_path');
    s.write('a.txt', '');
    expect(code(() => s.move('a.txt', 'lot/Spot.java'))).toBe('exists');
    s.remove('lot');
    expect(s.list().files.map((f) => f.path)).toEqual(['a.txt']);
    s.writeWhiteboard('{"elements":[]}');
    expect(s.list().files.map((f) => f.path)).toEqual(['a.txt']); // whiteboard isn't a file
  });

  it('enforces 200 files and 200 KB per file', () => {
    const s = new WorkspaceStore(path.join(dir, 'ws'));
    expect(code(() => s.write('big.txt', 'x'.repeat(WORKSPACE_MAX_FILE_BYTES + 1)))).toBe('too_large');
    for (let i = 0; i < WORKSPACE_MAX_FILES; i++) s.write(`f${i}.txt`, '');
    expect(code(() => s.write('one-more.txt', ''))).toBe('too_many_files');
    expect(code(() => s.write('f0.txt', 'edit is fine'))).toBe('ok');
  });
});

describe('read_workspace (F3.5)', () => {
  it('sends new files whole, then only diffs, then "unchanged"', () => {
    const db = new Database(':memory:');
    migrate(db);
    const r = makeRepos(db);
    r.interviews.create({ type: 'lld', level: 'mid', durationMin: 30 }, 'iv');
    const ws = new InterviewWorkspace(dir, 'iv', r);
    const body = Array.from({ length: 40 }, (_, i) => `  int f${i};`).join('\n');
    ws.store.write('Lot.java', `class Lot {\n${body}\n}`);
    ws.store.write('Spot.java', 'class Spot {}');

    const first = ws.read();
    expect(first.text).toContain('Files (2): Lot.java, Spot.java');
    expect(first.text).toContain('=== Lot.java (new) ===');
    expect(first.stats).toMatchObject({ full: 2, diffs: 0 });

    ws.store.write('Lot.java', `class Lot {\n${body.replace('int f20;', 'long f20;')}\n}`);
    const second = ws.read();
    expect(second.text).toContain('=== Lot.java (changed) ===');
    expect(second.text).toContain('-  int f20;\n+  long f20;');
    expect(second.text).toContain('Unchanged since you last looked: Spot.java');
    expect(second.tokens).toBeLessThan(first.tokens / 2);

    ws.move('Spot.java', 'model/Spot.java'); // a rename keeps history
    ws.store.remove('Lot.java');
    const third = ws.read();
    expect(third.text).toContain('Deleted: Lot.java');
    expect(third.text).toContain('Unchanged since you last looked: model/Spot.java');
    expect(ws.read().text).toContain('Nothing changed since you last looked.');
  });

  it('caps the output and lists what did not fit', () => {
    const files = Array.from({ length: 5 }, (_, i) => ({ path: `F${i}.java`, read: () => 'x'.repeat(8000) }));
    const r = readWorkspace({ files, whiteboard: '', snapshots: new Map(), budgetTokens: 6000 });
    expect(r.stats.full).toBe(2);
    expect(r.text).toMatch(
      /Not included \(too long for one read — ask for them with paths\): F\d\.java, F\d\.java, F\d\.java/,
    );
    expect(r.tokens).toBeLessThanOrEqual(6000);
    expect(r.seen).toHaveLength(2); // the rest stays "unseen" for the next read
  });

  it('filters by path, including the whiteboard', () => {
    const files = [
      { path: 'a/x.ts', read: () => 'x' },
      { path: 'b/y.ts', read: () => 'y' },
    ];
    const r = readWorkspace({ files, whiteboard: 'Nodes: [A]', snapshots: new Map(), paths: ['a'] });
    expect(r.text).toContain('=== a/x.ts (new) ===');
    expect(r.text).not.toContain('b/y.ts (new)');
    expect(r.text).not.toContain('Nodes: [A]');
    const w = readWorkspace({ files, whiteboard: 'Nodes: [A]', snapshots: new Map(), paths: ['whiteboard'] });
    expect(w.text).toContain('=== whiteboard (new) ===\nNodes: [A]');
  });

  it('diffs are compact hunks', () => {
    expect(compactDiff('a\nb\nc\n', 'a\nB\nc\n')).toBe('@@ -1,3 +1,3 @@\n a\n-b\n+B\n c');
  });
});

describe('whiteboard → text graph (F3.7)', () => {
  const box = (id: string, x: number, y: number, extra = {}) => ({
    id,
    type: 'rectangle',
    x,
    y,
    width: 120,
    height: 60,
    ...extra,
  });
  const label = (id: string, text: string, containerId: string | null, x = 0, y = 0) => ({
    id,
    type: 'text',
    x,
    y,
    width: 40,
    height: 20,
    text,
    originalText: text,
    containerId,
  });
  const arrow = (id: string, from: string | null, to: string | null, x: number, y: number, dx: number) => ({
    id,
    type: 'arrow',
    x,
    y,
    width: dx,
    height: 0,
    points: [
      [0, 0],
      [dx, 0],
    ],
    startBinding: from ? { elementId: from } : null,
    endBinding: to ? { elementId: to } : null,
    startArrowhead: null,
    endArrowhead: 'arrow',
  });

  it('turns shapes, labels, arrows and notes into a compact graph', () => {
    const scene = {
      elements: [
        box('c', 0, 0),
        label('ct', 'Client', 'c'),
        box('g', 300, 0),
        label('gt', 'API Gateway', 'g'),
        box('s', 600, 0),
        label('st', 'Shortener Svc', 's'),
        { ...box('r', 600, 200, { type: 'ellipse' }) },
        label('rt', 'Redis', null, 640, 220), // free text inside the ellipse
        arrow('a1', 'c', 'g', 120, 30, 180),
        arrow('a2', 'g', 's', 420, 30, 180),
        label('a2t', 'POST /shorten', 'a2'),
        {
          ...arrow('a3', null, null, 660, 62, 0),
          points: [
            [0, 0],
            [0, 136],
          ],
        },
        label('n', 'Base62 IDs, 7 chars', null, 0, 400),
        { ...box('gone', 0, 600), isDeleted: true },
      ],
    };
    expect(whiteboardToText(JSON.stringify(scene))).toBe(
      [
        'Nodes: [Client] [API Gateway] [Shortener Svc] [Redis]',
        'Edges: API Gateway → Shortener Svc "POST /shorten"; Client → API Gateway; Shortener Svc → Redis',
        'Notes: "Base62 IDs, 7 chars"',
      ].join('\n'),
    );
  });

  it('handles empty, broken and unlabeled scenes', () => {
    expect(whiteboardToText(null)).toBe('');
    expect(whiteboardToText('not json')).toBe('');
    expect(whiteboardToText('{"elements":[]}')).toBe('');
    expect(
      whiteboardToText(
        JSON.stringify({ elements: [box('a', 0, 0), box('b', 300, 0), arrow('x', 'a', 'b', 120, 30, 180)] }),
      ),
    ).toBe('Nodes: [box 1] [box 2]\nEdges: box 1 → box 2');
  });

  it('keeps the label of an arrow that touches nothing as a note', () => {
    const scene = {
      elements: [
        arrow('x', null, null, 0, 0, 100),
        label('xt', 'Postgres', 'x'),
        arrow('y', null, null, 0, 300, 100),
      ],
    };
    expect(whiteboardToText(JSON.stringify(scene))).toBe('Notes: "Postgres"');
  });
});
