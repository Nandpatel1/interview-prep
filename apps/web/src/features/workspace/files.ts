import { WORKSPACE_MAX_FILE_BYTES, type WorkspaceTree } from '@ip/shared';
import { api, ApiError } from '@/lib/api';

/** Autosave delay after the last keystroke (F3.3). */
export const AUTOSAVE_MS = 500;

export interface FileBuffer {
  /** What the editor shows. */
  content: string;
  /** What's on disk. `content !== saved` → unsaved dot. */
  saved: string;
  loading: boolean;
}

export interface FilesSnapshot {
  tree: WorkspaceTree | null;
  /** Open editor tabs, in order. */
  open: string[];
  active: string | null;
  buffers: Record<string, FileBuffer>;
}

const under = (p: string, prefix: string) => p === prefix || p.startsWith(`${prefix}/`);
const rebase = (p: string, from: string, to: string) => (p === from ? to : `${to}${p.slice(from.length)}`);

/**
 * The candidate's files in the browser (F3.4): tree, open tabs and per-file buffers with a
 * debounced autosave. Lives outside React (like InterviewClient) so Share can flush it.
 */
export class WorkspaceFiles {
  private listeners = new Set<() => void>();
  private timers = new Map<string, number>();
  private saving = new Map<string, Promise<void>>();
  private disposed = false;
  private readonly tabsKey: string;

  snap: FilesSnapshot = { tree: null, open: [], active: null, buffers: {} };

  constructor(
    readonly interviewId: string,
    private readonly onError: (message: string) => void,
  ) {
    this.tabsKey = `ip.workspace.tabs.${interviewId}`;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getSnapshot = () => this.snap;

  private set(patch: Partial<FilesSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    if (patch.open || patch.active !== undefined) {
      localStorage.setItem(this.tabsKey, JSON.stringify({ open: this.snap.open, active: this.snap.active }));
    }
    for (const l of this.listeners) l();
  }

  private setBuffer(path: string, b: Partial<FileBuffer> | null) {
    const buffers = { ...this.snap.buffers };
    if (b === null) delete buffers[path];
    else buffers[path] = { content: '', saved: '', loading: false, ...buffers[path], ...b };
    this.set({ buffers });
  }

  private fail(err: unknown) {
    this.onError(err instanceof Error ? err.message : String(err));
  }

  get readOnly(): boolean {
    return this.snap.tree?.readOnly ?? false;
  }

  /** First load: the tree plus the tabs that were open last time. */
  async init(): Promise<void> {
    // Read the saved tabs before refresh() overwrites them.
    const saved = JSON.parse(localStorage.getItem(this.tabsKey) ?? 'null') as {
      open: string[];
      active: string | null;
    } | null;
    await this.refresh();
    const files = new Set(this.snap.tree?.files.map((f) => f.path));
    const open = (saved?.open ?? []).filter((p) => files.has(p));
    if (open.length) {
      this.set({ open, active: saved?.active && open.includes(saved.active) ? saved.active : open[0]! });
      await Promise.all(open.map((p) => this.load(p)));
    }
  }

  async refresh(): Promise<void> {
    try {
      const tree = await api.workspace.tree(this.interviewId);
      if (this.disposed) return;
      const files = new Set(tree.files.map((f) => f.path));
      const open = this.snap.open.filter((p) => files.has(p) || this.dirty(p));
      this.set({
        tree,
        open,
        active: this.snap.active && open.includes(this.snap.active) ? this.snap.active : (open[0] ?? null),
      });
    } catch (err) {
      this.fail(err);
    }
  }

  private async load(path: string): Promise<void> {
    if (this.snap.buffers[path] && !this.snap.buffers[path].loading) return;
    this.setBuffer(path, { loading: true });
    try {
      const { content } = await api.workspace.read(this.interviewId, path);
      if (!this.dirty(path)) this.setBuffer(path, { content, saved: content, loading: false });
    } catch (err) {
      this.setBuffer(path, null);
      this.set({ open: this.snap.open.filter((p) => p !== path) });
      this.fail(err);
    }
  }

  /** Re-reads files the interviewer may have changed (only those without local edits). */
  async reload(paths: string[]): Promise<void> {
    for (const p of paths) if (this.snap.buffers[p] && !this.dirty(p)) this.setBuffer(p, null);
    await this.refresh();
    await Promise.all(paths.filter((p) => this.snap.open.includes(p)).map((p) => this.load(p)));
  }

  openFile(path: string): void {
    const open = this.snap.open.includes(path) ? this.snap.open : [...this.snap.open, path];
    this.set({ open, active: path });
    void this.load(path);
  }

  async close(path: string): Promise<void> {
    await this.save(path);
    const i = this.snap.open.indexOf(path);
    const open = this.snap.open.filter((p) => p !== path);
    const active =
      this.snap.active === path ? (open[Math.min(i, open.length - 1)] ?? null) : this.snap.active;
    this.set({ open, active });
  }

  dirty(path: string): boolean {
    const b = this.snap.buffers[path];
    return !!b && b.content !== b.saved;
  }

  edit(path: string, content: string): void {
    if (this.readOnly) return;
    if (new Blob([content]).size > WORKSPACE_MAX_FILE_BYTES) {
      this.onError(
        `Files can be up to ${WORKSPACE_MAX_FILE_BYTES / 1024} KB. This one won't be saved until it's smaller.`,
      );
    }
    this.setBuffer(path, { content });
    clearTimeout(this.timers.get(path));
    this.timers.set(
      path,
      window.setTimeout(() => void this.save(path), AUTOSAVE_MS),
    );
  }

  /** Writes one file now if it has unsaved changes. */
  async save(path: string): Promise<void> {
    clearTimeout(this.timers.get(path));
    this.timers.delete(path);
    await this.saving.get(path);
    const b = this.snap.buffers[path];
    if (!b || b.content === b.saved || this.readOnly) return;
    const content = b.content;
    const p = api.workspace
      .write(this.interviewId, path, content)
      .then(({ created }) => {
        if (this.snap.buffers[path]) this.setBuffer(path, { saved: content });
        if (created) void this.refresh();
        else this.bumpSize(path, content);
      })
      .catch((err: unknown) => this.fail(err))
      .finally(() => this.saving.delete(path));
    this.saving.set(path, p);
    await p;
  }

  private bumpSize(path: string, content: string) {
    const tree = this.snap.tree;
    if (!tree) return;
    const size = new Blob([content]).size;
    this.set({ tree: { ...tree, files: tree.files.map((f) => (f.path === path ? { ...f, size } : f)) } });
  }

  /** Saves everything (before Share, so the interviewer reads the latest code). */
  async flush(): Promise<void> {
    await Promise.all(Object.keys(this.snap.buffers).map((p) => this.save(p)));
  }

  async create(path: string, content = ''): Promise<boolean> {
    try {
      if (this.snap.tree?.files.some((f) => f.path === path)) throw new Error(`"${path}" already exists.`);
      await api.workspace.write(this.interviewId, path, content);
      this.setBuffer(path, { content, saved: content, loading: false });
      await this.refresh();
      this.openFile(path);
      return true;
    } catch (err) {
      this.fail(err);
      return false;
    }
  }

  async mkdir(path: string): Promise<boolean> {
    try {
      await api.workspace.mkdir(this.interviewId, path);
      await this.refresh();
      return true;
    } catch (err) {
      this.fail(err);
      return false;
    }
  }

  /** Rename or move a file or folder; open tabs follow it. */
  async move(from: string, to: string): Promise<boolean> {
    if (from === to) return true;
    try {
      await Promise.all(this.snap.open.filter((p) => under(p, from)).map((p) => this.save(p)));
      await api.workspace.move(this.interviewId, from, to);
      const buffers: Record<string, FileBuffer> = {};
      for (const [p, b] of Object.entries(this.snap.buffers))
        buffers[under(p, from) ? rebase(p, from, to) : p] = b;
      const open = this.snap.open.map((p) => (under(p, from) ? rebase(p, from, to) : p));
      const active =
        this.snap.active && under(this.snap.active, from)
          ? rebase(this.snap.active, from, to)
          : this.snap.active;
      this.set({ buffers, open, active });
      await this.refresh();
      return true;
    } catch (err) {
      this.fail(err);
      return false;
    }
  }

  async remove(path: string): Promise<void> {
    try {
      for (const p of Object.keys(this.snap.buffers)) {
        if (!under(p, path)) continue;
        clearTimeout(this.timers.get(p));
        this.setBuffer(p, null);
      }
      await api.workspace.remove(this.interviewId, path);
      this.set({ open: this.snap.open.filter((p) => !under(p, path)) });
      await this.refresh();
    } catch (err) {
      this.fail(err instanceof ApiError && err.status === 404 ? new Error('Already deleted.') : err);
      await this.refresh();
    }
  }

  dispose(): void {
    this.disposed = true;
    void this.flush();
    for (const t of this.timers.values()) clearTimeout(t);
  }
}
