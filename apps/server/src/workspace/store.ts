import fs from 'node:fs';
import path from 'node:path';
import { WORKSPACE_MAX_FILE_BYTES, WORKSPACE_MAX_FILES } from '@ip/shared';

/** The HLD whiteboard (Excalidraw scene JSON) lives next to the files but isn't one of them. */
export const WHITEBOARD_FILE = 'whiteboard.excalidraw';
export const WHITEBOARD_MAX_BYTES = 5 * 1024 * 1024;
const MAX_DEPTH = 8;
const MAX_PATH = 200;
/** Letters, digits, space, dot, dash, underscore, plus, @ and # in each path segment. */
const SEGMENT = /^[\p{L}\p{N} ._\-+@#]+$/u;

export type WorkspaceErrorCode = 'bad_path' | 'not_found' | 'exists' | 'too_many_files' | 'too_large';

export class WorkspaceError extends Error {
  constructor(
    readonly code: WorkspaceErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Normalises a workspace-relative path ("a/b.java") and rejects anything that could escape the
 * workspace folder: absolute paths, "..", backslashes, hidden segments, odd characters.
 */
export function cleanPath(input: string): string {
  const p = input
    .trim()
    .replace(/^\.\/+/, '')
    .replace(/\/+$/, '');
  const fail = (why: string) => {
    throw new WorkspaceError('bad_path', `"${input}" ${why}.`);
  };
  if (!p) fail('is empty');
  if (p.length > MAX_PATH) fail(`is longer than ${MAX_PATH} characters`);
  if (p.startsWith('/') || p.includes('\\') || p.includes('\0')) fail('is not a relative path');
  const parts = p.split('/');
  if (parts.length > MAX_DEPTH) fail(`is nested deeper than ${MAX_DEPTH} folders`);
  for (const s of parts) {
    if (!s || s === '.' || s === '..') fail('is not a valid path');
    if (s.startsWith('.')) fail("can't start a name with a dot");
    if (!SEGMENT.test(s)) fail('has characters that aren’t allowed in file names');
  }
  if (parts.length === 1 && p === WHITEBOARD_FILE) fail('is reserved for the whiteboard');
  return parts.join('/');
}

/**
 * The candidate's files for one interview: real files under `data/workspaces/<interviewId>/`
 * (F3.4). Every path goes through `cleanPath` and a final containment check; symlinks are never
 * followed.
 */
export class WorkspaceStore {
  readonly root: string;
  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private abs(rel: string): string {
    const full = path.resolve(this.root, cleanPath(rel));
    if (!full.startsWith(this.root + path.sep))
      throw new WorkspaceError('bad_path', 'Outside the workspace.');
    // Refuse to go through anything that isn't a plain folder (e.g. a symlink planted on disk).
    let dir = path.dirname(full);
    while (dir.startsWith(this.root + path.sep)) {
      const st = fs.lstatSync(dir, { throwIfNoEntry: false });
      if (st && !st.isDirectory()) throw new WorkspaceError('bad_path', `"${rel}" is inside a file.`);
      dir = path.dirname(dir);
    }
    return full;
  }

  private stat(full: string) {
    const st = fs.lstatSync(full, { throwIfNoEntry: false });
    if (st?.isSymbolicLink()) throw new WorkspaceError('bad_path', 'Links are not supported.');
    return st;
  }

  /** All files and folders, sorted, as "/"-separated relative paths. */
  list(): { files: { path: string; size: number }[]; dirs: string[] } {
    const files: { path: string; size: number }[] = [];
    const dirs: string[] = [];
    const walk = (dir: string, rel: string, depth: number) => {
      if (depth > MAX_DEPTH) return;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith('.')) continue;
        if (!rel && e.name === WHITEBOARD_FILE) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          dirs.push(r);
          walk(path.join(dir, e.name), r, depth + 1);
        } else if (e.isFile()) {
          files.push({ path: r, size: fs.statSync(path.join(dir, e.name)).size });
        }
      }
    };
    if (fs.existsSync(this.root)) walk(this.root, '', 1);
    files.sort((a, b) => a.path.localeCompare(b.path));
    dirs.sort();
    return { files, dirs };
  }

  read(rel: string): string {
    const full = this.abs(rel);
    const st = this.stat(full);
    if (!st?.isFile()) throw new WorkspaceError('not_found', `No file "${rel}".`);
    return fs.readFileSync(full, 'utf8');
  }

  exists(rel: string): boolean {
    return !!this.stat(this.abs(rel));
  }

  /** Creates or overwrites a file (and its folders). */
  write(rel: string, content: string): { created: boolean } {
    const full = this.abs(rel);
    if (Buffer.byteLength(content) > WORKSPACE_MAX_FILE_BYTES)
      throw new WorkspaceError(
        'too_large',
        `Files can be up to ${WORKSPACE_MAX_FILE_BYTES / 1024} KB; "${rel}" is bigger.`,
      );
    const st = this.stat(full);
    if (st?.isDirectory()) throw new WorkspaceError('exists', `"${rel}" is a folder.`);
    if (!st) this.assertRoomForFiles(1);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
    return { created: !st };
  }

  mkdir(rel: string): void {
    const full = this.abs(rel);
    const st = this.stat(full);
    if (st && !st.isDirectory()) throw new WorkspaceError('exists', `A file "${rel}" already exists.`);
    fs.mkdirSync(full, { recursive: true });
  }

  /** Renames or moves a file or folder. Never overwrites. */
  move(from: string, to: string): void {
    const src = this.abs(from);
    const dst = this.abs(to);
    if (!this.stat(src)) throw new WorkspaceError('not_found', `No file or folder "${from}".`);
    if (this.stat(dst)) throw new WorkspaceError('exists', `"${to}" already exists.`);
    if (dst.startsWith(src + path.sep))
      throw new WorkspaceError('bad_path', `Can't move "${from}" into itself.`);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.renameSync(src, dst);
  }

  /** Deletes a file or a whole folder. */
  remove(rel: string): void {
    const full = this.abs(rel);
    if (!this.stat(full)) throw new WorkspaceError('not_found', `No file or folder "${rel}".`);
    fs.rmSync(full, { recursive: true });
  }

  assertRoomForFiles(n: number): void {
    if (this.list().files.length + n > WORKSPACE_MAX_FILES)
      throw new WorkspaceError(
        'too_many_files',
        `A workspace can hold up to ${WORKSPACE_MAX_FILES} files. Delete some to add more.`,
      );
  }

  readWhiteboard(): string | null {
    const full = path.join(this.root, WHITEBOARD_FILE);
    return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
  }

  writeWhiteboard(json: string): void {
    if (Buffer.byteLength(json) > WHITEBOARD_MAX_BYTES)
      throw new WorkspaceError(
        'too_large',
        'The whiteboard is too big to save (5 MB max). Remove large images.',
      );
    fs.mkdirSync(this.root, { recursive: true });
    fs.writeFileSync(path.join(this.root, WHITEBOARD_FILE), json);
  }
}
