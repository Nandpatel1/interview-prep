import path from 'node:path';
import type { WorkspaceTree } from '@ip/shared';
import type { Repos } from '../db/repos/index.js';
import { readWorkspace, type ReadResult } from './reader.js';
import { cleanPath, WHITEBOARD_FILE, WorkspaceStore } from './store.js';
import { whiteboardToText } from './whiteboard.js';

export const workspaceRoot = (dataDir: string, interviewId: string) =>
  path.join(dataDir, 'workspaces', interviewId);

/**
 * One interview's workspace as both sides use it: the candidate's file operations (REST, F3.4),
 * and the interviewer's reads and seeds (tools, F3.5/F3.6), with snapshots kept in step.
 */
export class InterviewWorkspace {
  readonly store: WorkspaceStore;

  constructor(
    dataDir: string,
    readonly interviewId: string,
    private readonly repos: Pick<Repos, 'snapshots'>,
  ) {
    this.store = new WorkspaceStore(workspaceRoot(dataDir, interviewId));
  }

  tree(readOnly: boolean): WorkspaceTree {
    const { files, dirs } = this.store.list();
    const snaps = this.repos.snapshots.all(this.interviewId);
    return {
      files: files.map((f) => ({ ...f, seeded: snaps.get(f.path)?.seeded ?? false })),
      dirs,
      readOnly,
    };
  }

  move(from: string, to: string): void {
    const a = cleanPath(from);
    const b = cleanPath(to);
    this.store.move(a, b);
    this.repos.snapshots.move(this.interviewId, a, b);
  }

  /** read_workspace: updates snapshots for everything the interviewer was shown. */
  read(paths?: string[]): ReadResult {
    const { files } = this.store.list();
    const result = readWorkspace({
      files: files.map((f) => ({ path: f.path, read: () => this.store.read(f.path) })),
      whiteboard: whiteboardToText(this.store.readWhiteboard()),
      snapshots: this.repos.snapshots.all(this.interviewId),
      paths,
    });
    for (const s of result.seen) this.repos.snapshots.save(this.interviewId, s.path, s.content);
    for (const d of result.deleted) this.repos.snapshots.remove(this.interviewId, d);
    return result;
  }

  /**
   * The whole final workspace as the evaluator sees it (F4.2): like a first read_workspace, but
   * without touching the interviewer's snapshots. Starter files are labelled as the interviewer's.
   */
  finalSummary(budgetTokens = 6000): string {
    const { files } = this.store.list();
    const whiteboard = whiteboardToText(this.store.readWhiteboard());
    if (!files.length && !whiteboard) return '';
    const r = readWorkspace({
      files: files.map((f) => ({ path: f.path, read: () => this.store.read(f.path) })),
      whiteboard,
      snapshots: new Map(),
      budgetTokens,
    });
    const seeded = [...this.repos.snapshots.all(this.interviewId).values()]
      .filter((s) => s.seeded)
      .map((s) => s.path)
      .filter((p) => files.some((f) => f.path === p));
    return [
      seeded.length
        ? `Starter files written by the interviewer (not the candidate's work unless edited): ${seeded.join(', ')}`
        : '',
      r.text,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  /**
   * seed_workspace: creates starter files. Never overwrites the candidate's work; seeded content
   * counts as already seen, so it isn't sent back to the interviewer.
   */
  seed(files: { path: string; content: string }[]): { created: string[]; skipped: string[] } {
    const created: string[] = [];
    const skipped: string[] = [];
    const fresh = files
      .map((f) => ({ ...f, path: cleanPath(f.path) }))
      .filter((f) => {
        if (f.path === WHITEBOARD_FILE || this.store.exists(f.path)) {
          skipped.push(f.path);
          return false;
        }
        return true;
      });
    this.store.assertRoomForFiles(fresh.length);
    for (const f of fresh) {
      this.store.write(f.path, f.content);
      this.repos.snapshots.save(this.interviewId, f.path, f.content, { seeded: true });
      created.push(f.path);
    }
    return { created, skipped };
  }
}
