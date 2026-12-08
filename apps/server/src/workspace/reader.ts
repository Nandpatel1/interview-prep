import { structuredPatch } from 'diff';
import { contentHash, type Snapshot } from '../db/repos/snapshots.js';
import { WHITEBOARD_FILE } from './store.js';

/** Default cap for one read_workspace result (F3.5). */
export const READ_BUDGET_TOKENS = 6000;
const tokens = (s: string) => Math.ceil(s.length / 4);
const WHITEBOARD_LABEL = 'whiteboard';

export interface ReadInput {
  /** Every file in the workspace (path → content loader). */
  files: { path: string; read: () => string }[];
  /** The whiteboard as a text graph ('' when empty). */
  whiteboard: string;
  snapshots: Map<string, Snapshot>;
  /** Only these files or folders (the tree is always listed in full). */
  paths?: string[];
  budgetTokens?: number;
}

export interface ReadResult {
  text: string;
  tokens: number;
  /** Content the interviewer has now seen: save these as snapshots. */
  seen: { path: string; content: string }[];
  /** Snapshots of files that no longer exist (reported once as deleted). */
  deleted: string[];
  stats: { full: number; diffs: number; unchanged: number; omitted: number };
}

/** A compact unified diff (hunks only, 2 lines of context). */
export function compactDiff(before: string, after: string): string {
  const p = structuredPatch('a', 'b', before, after, '', '', { context: 2 });
  return p.hunks
    .map((h) => [`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`, ...h.lines].join('\n'))
    .join('\n');
}

const under = (p: string, prefixes: string[]) =>
  prefixes.some((q) => p === q || p.startsWith(`${q.replace(/\/+$/, '')}/`));

/**
 * What the interviewer gets from read_workspace (architecture §4.5): the file tree, full content
 * only for files it has never seen, a unified diff for changed files, and nothing for unchanged
 * ones. Output is capped; anything that doesn't fit is listed so it can be asked for by path.
 */
export function readWorkspace(input: ReadInput): ReadResult {
  const budget = input.budgetTokens ?? READ_BUDGET_TOKENS;
  const all = input.files.map((f) => f.path);
  const filter = input.paths?.map((p) => p.trim().replace(/^\.?\//, '')).filter(Boolean);
  const wantBoard = !filter?.length || filter.some((p) => p === WHITEBOARD_LABEL || p === WHITEBOARD_FILE);
  const targets = filter?.length ? input.files.filter((f) => under(f.path, filter)) : input.files;

  type Part = { path: string; label: string; body: string; content: string; changed: boolean };
  const parts: Part[] = [];
  const unchanged: string[] = [];
  const consider = (path: string, label: string, content: string) => {
    const snap = input.snapshots.get(path);
    if (snap && snap.hash === contentHash(content)) return void unchanged.push(label);
    if (!snap) {
      parts.push({ path, label: `${label} (new)`, body: content || '(empty)', content, changed: false });
      return;
    }
    const diff = compactDiff(snap.content, content);
    // A rewrite is cheaper to send whole than as a diff.
    const whole = diff.length >= content.length;
    parts.push({
      path,
      label: `${label} (${whole ? 'rewritten' : 'changed'})`,
      body: whole ? content || '(empty)' : diff,
      content,
      changed: true,
    });
  };
  for (const f of targets) {
    let content: string;
    try {
      content = f.read();
    } catch {
      continue;
    }
    consider(f.path, f.path, content);
  }
  if (wantBoard && (input.whiteboard || input.snapshots.has(WHITEBOARD_FILE)))
    consider(WHITEBOARD_FILE, WHITEBOARD_LABEL, input.whiteboard);

  const present = new Set([...all, ...(input.whiteboard ? [WHITEBOARD_FILE] : [])]);
  const deleted = [...input.snapshots.keys()].filter(
    (p) => !present.has(p) && (!filter?.length || under(p, filter) || (p === WHITEBOARD_FILE && wantBoard)),
  );

  // Changes first (that's what the candidate is talking about), then new files, small before big.
  parts.sort((a, b) => Number(b.changed) - Number(a.changed) || a.body.length - b.body.length);

  const head: string[] = [];
  head.push(all.length ? `Files (${all.length}): ${all.join(', ')}` : 'No files yet.');
  if (!input.whiteboard) head.push('Whiteboard: empty.');
  if (unchanged.length) head.push(`Unchanged since you last looked: ${unchanged.join(', ')}`);
  if (deleted.length)
    head.push(`Deleted: ${deleted.map((d) => (d === WHITEBOARD_FILE ? WHITEBOARD_LABEL : d)).join(', ')}`);

  let used = tokens(head.join('\n'));
  const sections: string[] = [];
  const seen: ReadResult['seen'] = [];
  const omitted: string[] = [];
  for (const p of parts) {
    const section = `=== ${p.label} ===\n${p.body}`;
    const cost = tokens(section) + 1;
    if (used + cost > budget) {
      omitted.push(p.path === WHITEBOARD_FILE ? WHITEBOARD_LABEL : p.path);
      continue;
    }
    used += cost;
    sections.push(section);
    seen.push({ path: p.path, content: p.content });
  }
  if (omitted.length)
    head.push(`Not included (too long for one read — ask for them with paths): ${omitted.join(', ')}`);
  if (!parts.length && !deleted.length && all.length + (input.whiteboard ? 1 : 0) > 0)
    head.push('Nothing changed since you last looked.');

  const text = [...head, ...(sections.length ? ['', sections.join('\n\n')] : [])].join('\n');
  return {
    text,
    tokens: tokens(text),
    seen,
    deleted,
    stats: {
      full: parts.filter((p) => !p.changed && seen.some((s) => s.path === p.path)).length,
      diffs: parts.filter((p) => p.changed && seen.some((s) => s.path === p.path)).length,
      unchanged: unchanged.length,
      omitted: omitted.length,
    },
  };
}
