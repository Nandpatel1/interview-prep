import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { FolderTree, X } from 'lucide-react';
import { Select, Spinner, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';
import { FileTree } from './FileTree';
import type { WorkspaceFiles } from './files';
import { defaultFile, LANGUAGES, langForPath, withExtension } from './languages';
import type { WorkspaceMode } from './layout';

const CodeEditor = lazy(() => import('./editor/CodeEditor'));

/**
 * "Your workspace" for code (F3.3/F3.4): file tree + editor tabs + Monaco. Single-file modes (DSA,
 * SQL, tech) start with one file and keep the tree out of the way until there's more than one.
 */
export function FilesWorkspace({
  files,
  mode,
  tech,
}: {
  files: WorkspaceFiles;
  mode: Exclude<WorkspaceMode, 'whiteboard'>;
  tech?: string;
}) {
  const snap = useSyncExternalStore(files.subscribe, files.getSnapshot);
  const { tree, open, active, buffers } = snap;
  const readOnly = tree?.readOnly ?? false;
  const single = mode !== 'files';
  const [showTree, setShowTree] = useState<boolean | null>(null);
  const treeVisible = showTree ?? (!single || (tree?.files.length ?? 0) > 1 || (tree?.dirs.length ?? 0) > 0);

  // Single-file modes: create the starting file once, so the candidate can just type.
  const created = useRef(false);
  // The editor instance, to focus it after the candidate creates a file.
  const editor = useRef<{ focus(): void } | null>(null);
  const createAndFocus = async (p: string) => {
    const ok = await files.create(p);
    if (ok) setTimeout(() => editor.current?.focus(), 60);
    return ok;
  };
  useEffect(() => {
    if (!tree || readOnly || !single || created.current) return;
    created.current = true;
    if (tree.files.length === 0) void files.create(defaultFile(mode, tech));
    else if (!active) files.openFile(tree.files[0]!.path);
  }, [tree, readOnly, single, active, files, mode, tech]);

  if (!tree) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    );
  }

  const buffer = active ? buffers[active] : undefined;
  const lang = active ? langForPath(active) : null;

  return (
    <div className="flex h-full min-h-0">
      {treeVisible && (
        <div className="flex w-52 shrink-0 flex-col border-r border-line">
          <FileTree
            tree={tree}
            active={active}
            readOnly={readOnly}
            onOpen={(p) => files.openFile(p)}
            onCreate={createAndFocus}
            onMkdir={(p) => files.mkdir(p)}
            onMove={(a, b) => files.move(a, b)}
            onDelete={(p) => files.remove(p)}
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-10 shrink-0 items-stretch border-b border-line">
          {single && (
            <Tooltip content={treeVisible ? 'Hide files' : 'Show files'}>
              <button
                aria-label={treeVisible ? 'Hide files' : 'Show files'}
                onClick={() => setShowTree(!treeVisible)}
                className={cn(
                  'flex w-10 shrink-0 cursor-pointer items-center justify-center border-r border-line text-faint hover:text-fg',
                  treeVisible && 'text-muted',
                )}
              >
                <FolderTree size={15} />
              </button>
            </Tooltip>
          )}
          <div role="tablist" aria-label="Open files" className="flex min-w-0 flex-1 overflow-x-auto">
            {open.map((p) => (
              <EditorTab
                key={p}
                path={p}
                active={p === active}
                dirty={files.dirty(p)}
                onSelect={() => files.openFile(p)}
                onClose={() => void files.close(p)}
              />
            ))}
          </div>
          {lang && !readOnly && (
            <div className="flex shrink-0 items-center px-2">
              <Select
                ariaLabel="Language"
                value={lang.id}
                onChange={(id) => {
                  const next = LANGUAGES.find((l) => l.id === id);
                  if (next && active) void files.move(active, withExtension(active, next));
                }}
                options={LANGUAGES.map((l) => ({ value: l.id, label: l.label }))}
                size="sm"
              />
            </div>
          )}
        </div>

        <div className="relative min-h-0 flex-1">
          {active && buffer && !buffer.loading ? (
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center">
                  <Spinner />
                </div>
              }
            >
              <CodeEditor
                path={active}
                value={buffer.content}
                language={lang!.monaco}
                readOnly={readOnly}
                onChange={(v) => files.edit(active, v)}
                onMount={(e) => (editor.current = e)}
              />
            </Suspense>
          ) : active ? (
            <div className="flex h-full items-center justify-center">
              <Spinner />
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center">
              <p className="text-sm text-muted">
                {tree.files.length ? 'Open a file from the tree.' : 'Your workspace is empty.'}
              </p>
              {!readOnly && tree.files.length === 0 && (
                <p className="max-w-xs text-xs leading-relaxed text-faint">
                  Create files and folders on the left. The interviewer may also add starter files.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function EditorTab({
  path,
  active,
  dirty,
  onSelect,
  onClose,
}: {
  path: string;
  active: boolean;
  dirty: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return (
    <div
      role="tab"
      aria-selected={active}
      title={path}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => e.key === 'Enter' && onSelect()}
      onAuxClick={(e) => e.button === 1 && onClose()}
      className={cn(
        'group relative flex shrink-0 cursor-pointer items-center gap-2 border-r border-line pr-2 pl-3.5 text-[13px] select-none',
        active ? 'bg-[#0e1117] text-fg' : 'text-muted hover:text-fg',
      )}
    >
      {active && <span className="absolute inset-x-0 top-0 h-px bg-accent" />}
      <span className="max-w-40 truncate">{name}</span>
      <button
        aria-label={dirty ? `${name} has unsaved changes. Close` : `Close ${name}`}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="relative flex size-5 cursor-pointer items-center justify-center rounded hover:bg-hover"
      >
        {dirty && <span className="size-2 rounded-full bg-accent group-hover:hidden" />}
        <X
          size={13}
          className={cn(
            dirty ? 'hidden group-hover:block' : 'opacity-0 group-hover:opacity-100',
            active && !dirty && 'opacity-60',
          )}
        />
      </button>
    </div>
  );
}
