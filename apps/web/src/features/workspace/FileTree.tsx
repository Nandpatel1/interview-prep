import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import {
  ChevronRight,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { WorkspaceTree } from '@ip/shared';
import { Button, Dialog, DialogClose, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';

interface Node {
  name: string;
  path: string;
  dir: boolean;
  seeded: boolean;
  children: Node[];
}

function buildTree(tree: WorkspaceTree): Node[] {
  const root: Node = { name: '', path: '', dir: true, seeded: false, children: [] };
  const dirs = new Map<string, Node>([['', root]]);
  const ensureDir = (p: string): Node => {
    const hit = dirs.get(p);
    if (hit) return hit;
    const i = p.lastIndexOf('/');
    const parent = ensureDir(i < 0 ? '' : p.slice(0, i));
    const node: Node = { name: p.slice(i + 1), path: p, dir: true, seeded: false, children: [] };
    parent.children.push(node);
    dirs.set(p, node);
    return node;
  };
  for (const d of tree.dirs) ensureDir(d);
  for (const f of tree.files) {
    const i = f.path.lastIndexOf('/');
    ensureDir(i < 0 ? '' : f.path.slice(0, i)).children.push({
      name: f.path.slice(i + 1),
      path: f.path,
      dir: false,
      seeded: f.seeded,
      children: [],
    });
  }
  const sort = (n: Node) => {
    n.children.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
    n.children.forEach(sort);
  };
  sort(root);
  return root.children;
}

const parentOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const DRAG_TYPE = 'application/x-workspace-path';

type Draft = { kind: 'file' | 'folder'; dir: string } | { kind: 'rename'; path: string };

/**
 * File/folder tree for LLD and machine coding (F3.4): new file/folder, rename (double-click or
 * F2), delete with confirmation, drag-to-move. Files the interviewer created carry a small marker.
 */
export function FileTree({
  tree,
  active,
  readOnly,
  onOpen,
  onCreate,
  onMkdir,
  onMove,
  onDelete,
}: {
  tree: WorkspaceTree;
  active: string | null;
  readOnly: boolean;
  onOpen: (path: string) => void;
  onCreate: (path: string) => Promise<boolean>;
  onMkdir: (path: string) => Promise<boolean>;
  onMove: (from: string, to: string) => Promise<boolean>;
  onDelete: (path: string) => Promise<void>;
}) {
  const nodes = useMemo(() => buildTree(tree), [tree]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  // Where "New file/folder" goes: the last folder clicked, the open file's folder, or the root.
  const [selectedDir, setSelectedDir] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirm, setConfirm] = useState<Node | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const startNew = (kind: 'file' | 'folder', dir = selectedDir ?? (active ? parentOf(active) : '')) => {
    setCollapsed((c) => {
      const n = new Set(c);
      n.delete(dir);
      return n;
    });
    setDraft({ kind, dir });
  };

  const commit = async (name: string) => {
    const d = draft;
    setDraft(null);
    const clean = name.trim().replace(/^\/+|\/+$/g, '');
    if (!d || !clean) return;
    if (d.kind === 'rename') {
      const to = join(parentOf(d.path), clean);
      if (to !== d.path) await onMove(d.path, to);
    } else if (d.kind === 'file') await onCreate(join(d.dir, clean));
    else await onMkdir(join(d.dir, clean));
  };

  const onDrop = (e: DragEvent, dir: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTarget(null);
    const from = e.dataTransfer.getData(DRAG_TYPE);
    if (!from || from === dir || dir.startsWith(`${from}/`) || parentOf(from) === dir) return;
    void onMove(from, join(dir, from.slice(from.lastIndexOf('/') + 1)));
  };
  const dropProps = (dir: string) =>
    readOnly
      ? {}
      : {
          onDragOver: (e: DragEvent) => {
            if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
            e.preventDefault();
            e.stopPropagation();
            setDropTarget(dir);
          },
          onDragLeave: () => setDropTarget((t) => (t === dir ? null : t)),
          onDrop: (e: DragEvent) => onDrop(e, dir),
        };

  const renderDraft = (dir: string, depth: number) =>
    draft && draft.kind !== 'rename' && draft.dir === dir ? (
      <NameInput
        key="draft"
        depth={depth}
        icon={draft.kind === 'file' ? <FileText size={14} /> : <Folder size={14} />}
        placeholder={draft.kind === 'file' ? 'File name, e.g. Lot.java' : 'Folder name'}
        onDone={commit}
      />
    ) : null;

  const render = (n: Node, depth: number): ReactNode => {
    if (draft?.kind === 'rename' && draft.path === n.path)
      return (
        <NameInput
          key={n.path}
          depth={depth}
          initial={n.name}
          icon={n.dir ? <Folder size={14} /> : <FileText size={14} />}
          onDone={commit}
        />
      );
    const open = n.dir && !collapsed.has(n.path);
    return (
      <li key={n.path}>
        <div
          role="treeitem"
          aria-selected={n.path === active}
          aria-expanded={n.dir ? open : undefined}
          tabIndex={0}
          draggable={!readOnly}
          onDragStart={(e) => {
            e.dataTransfer.setData(DRAG_TYPE, n.path);
            e.dataTransfer.effectAllowed = 'move';
          }}
          onClick={() => {
            if (n.dir) {
              setSelectedDir(n.path);
              setCollapsed((c) => {
                const s = new Set(c);
                if (s.has(n.path)) s.delete(n.path);
                else s.add(n.path);
                return s;
              });
            } else {
              setSelectedDir(parentOf(n.path));
              onOpen(n.path);
            }
          }}
          onDoubleClick={() => !readOnly && !n.dir && setDraft({ kind: 'rename', path: n.path })}
          onKeyDown={(e) => {
            if (readOnly) return;
            if (e.key === 'F2') setDraft({ kind: 'rename', path: n.path });
            if (e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey)) setConfirm(n);
            if (e.key === 'Enter') (e.currentTarget as HTMLElement).click();
          }}
          {...(n.dir ? dropProps(n.path) : {})}
          className={cn(
            'group flex h-7 cursor-pointer items-center gap-1.5 rounded-md pr-1 text-[13px] text-muted outline-none select-none',
            'hover:bg-hover hover:text-fg focus-visible:ring-1 focus-visible:ring-accent/60',
            n.path === active && 'bg-raised text-fg',
            dropTarget === n.path && 'bg-accent/10 ring-1 ring-accent/50',
          )}
          style={{ paddingLeft: 8 + depth * 14 }}
        >
          {n.dir ? (
            <>
              <ChevronRight size={13} className={cn('shrink-0 transition-transform', open && 'rotate-90')} />
              {open ? (
                <FolderOpen size={14} className="shrink-0" />
              ) : (
                <Folder size={14} className="shrink-0" />
              )}
            </>
          ) : (
            <FileText size={14} className="ml-[19px] shrink-0" />
          )}
          <span className="min-w-0 flex-1 truncate">{n.name}</span>
          {n.seeded && (
            <Tooltip content="From the interviewer">
              <Sparkles size={12} aria-label="from the interviewer" className="shrink-0 text-accent/70" />
            </Tooltip>
          )}
          {!readOnly && (
            <span className="hidden shrink-0 items-center group-focus-within:flex group-hover:flex">
              {n.dir && (
                <RowAction label="New file here" onClick={() => startNew('file', n.path)}>
                  <FilePlus2 size={13} />
                </RowAction>
              )}
              <RowAction label="Rename (F2)" onClick={() => setDraft({ kind: 'rename', path: n.path })}>
                <Pencil size={13} />
              </RowAction>
              <RowAction label="Delete" onClick={() => setConfirm(n)}>
                <Trash2 size={13} />
              </RowAction>
            </span>
          )}
        </div>
        {open && (
          <ul role="group">
            {renderDraft(n.path, depth + 1)}
            {n.children.map((c) => render(c, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between pr-1.5 pl-3">
        <span className="text-[11px] font-semibold tracking-wider text-faint uppercase">Files</span>
        {!readOnly && (
          <div className="flex items-center">
            <Tooltip content="New file">
              <Button
                variant="ghost"
                size="sm"
                aria-label="New file"
                icon={<FilePlus2 size={15} />}
                onClick={() => startNew('file')}
                className="px-2"
              />
            </Tooltip>
            <Tooltip content="New folder">
              <Button
                variant="ghost"
                size="sm"
                aria-label="New folder"
                icon={<FolderPlus size={15} />}
                onClick={() => startNew('folder')}
                className="px-2"
              />
            </Tooltip>
          </div>
        )}
      </div>
      <ul
        role="tree"
        aria-label="Workspace files"
        className={cn('min-h-0 flex-1 overflow-y-auto px-1.5 pb-3', dropTarget === '' && 'bg-accent/5')}
        onClick={(e) => e.target === e.currentTarget && setSelectedDir('')}
        {...dropProps('')}
      >
        {renderDraft('', 0)}
        {nodes.map((n) => render(n, 0))}
        {nodes.length === 0 && !draft && (
          <li className="px-3 py-6 text-center text-xs leading-relaxed text-faint">
            No files yet.
            {!readOnly && (
              <>
                <br />
                <button
                  className="mt-1 cursor-pointer text-accent hover:underline"
                  onClick={() => startNew('file')}
                >
                  Create one
                </button>
              </>
            )}
          </li>
        )}
      </ul>

      <Dialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Delete ${confirm?.dir ? 'folder' : 'file'}?`}
        description={
          confirm?.dir
            ? `"${confirm.path}" and everything in it will be deleted.`
            : `"${confirm?.path}" will be deleted.`
        }
        footer={
          <>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button
              variant="danger"
              onClick={() => {
                const n = confirm;
                setConfirm(null);
                if (n) void onDelete(n.path);
              }}
            >
              Delete
            </Button>
          </>
        }
      />
    </div>
  );
}

function RowAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip content={label}>
      <button
        aria-label={label}
        tabIndex={-1}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        className="flex size-6 cursor-pointer items-center justify-center rounded text-faint hover:bg-raised hover:text-fg"
      >
        {children}
      </button>
    </Tooltip>
  );
}

function NameInput({
  depth,
  initial = '',
  icon,
  placeholder,
  onDone,
}: {
  depth: number;
  initial?: string;
  icon: ReactNode;
  placeholder?: string;
  onDone: (name: string) => void;
}) {
  const [value, setValue] = useState(initial);
  // Enter unmounts the input, which also blurs it: commit only once.
  const done = useRef(false);
  const finish = (v: string) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <li className="flex h-7 items-center gap-1.5 pr-1 text-muted" style={{ paddingLeft: 27 + depth * 14 }}>
      {icon}
      <input
        autoFocus
        value={value}
        placeholder={placeholder}
        aria-label={placeholder ?? 'New name'}
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => {
          // Select the name without its extension, like editors do.
          const dot = initial.lastIndexOf('.');
          e.currentTarget.setSelectionRange(0, dot > 0 ? dot : initial.length);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') finish(value);
          if (e.key === 'Escape') finish('');
        }}
        onBlur={() => finish(value)}
        className="h-6 min-w-0 flex-1 rounded border border-accent/50 bg-bg px-1.5 text-[13px] text-fg outline-none placeholder:text-faint"
      />
    </li>
  );
}
