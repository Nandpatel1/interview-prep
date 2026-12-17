import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Tabs } from 'radix-ui';
import { motion } from 'motion/react';
import {
  CodeXml,
  Database,
  FolderTree,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
  Presentation,
  Send,
  type LucideIcon,
} from 'lucide-react';
import type { BoardItem, InterviewConfig } from '@ip/shared';
import { Badge, Button, Kbd, SegmentedControl, Tooltip, useToast } from '@/components/ui';
import { cn } from '@/lib/cn';
import { matchesShortcut } from '@/lib/shortcut';
import { Board, type BoardLesson } from './board/Board';
import { FilesWorkspace } from './FilesWorkspace';
import { WorkspaceFiles } from './files';
import { findLang } from './languages';
import type { WorkspaceMode, WorkspaceTab } from './layout';
import { Whiteboard } from './Whiteboard';
import { WhiteboardStore } from './whiteboardStore';

export const TOGGLE_WORKSPACE_KEY = 'Meta+\\';
export const SHARE_KEY = 'Meta+Enter';

const MODE_INFO: Record<WorkspaceMode, { icon: LucideIcon; title: string }> = {
  files: { icon: FolderTree, title: 'Your files' },
  editor: { icon: CodeXml, title: 'Your editor' },
  sql: { icon: Database, title: 'SQL editor' },
  whiteboard: { icon: PenTool, title: 'Whiteboard' },
};

/** Creates a workspace model for this interview, StrictMode-safe (created and disposed by an effect). */
function useModel<T extends { dispose(): void }>(make: (() => T) | null, deps: unknown[]): T | null {
  const [model, setModel] = useState<T | null>(null);
  useEffect(() => {
    if (!make) return;
    const m = make();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setModel(m);
    return () => m.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return model;
}

/**
 * Right side of the interview room (Phase 3): the interviewer's Board and the candidate's
 * workspace (files + editor, or the whiteboard). New board items only raise a badge; the pane
 * never switches tabs or takes focus on its own.
 */
export function WorkspacePane({
  interviewId,
  config,
  board,
  seeded,
  mode,
  tab,
  collapsed,
  onChange,
  readOnly = false,
  canShare = false,
  onShare,
  boardLesson,
  audience = 'the interviewer',
}: {
  interviewId: string;
  config: Pick<InterviewConfig, 'type' | 'tech'>;
  board: BoardItem[];
  seeded?: { paths: string[]; seq: number } | null;
  mode: WorkspaceMode;
  tab: WorkspaceTab;
  collapsed: boolean;
  onChange: (patch: { tab?: WorkspaceTab; collapsed?: boolean }) => void;
  readOnly?: boolean;
  canShare?: boolean;
  onShare?: () => void;
  /** Lessons (Phase 8): cues, pending demos, quizzes, "ask about this". */
  boardLesson?: BoardLesson;
  /** Who Share sends your work to. */
  audience?: string;
}) {
  const toast = useToast();
  const onError = useCallback((m: string) => toast.show({ tone: 'warning', title: m }), [toast]);
  const files = useModel(() => new WorkspaceFiles(interviewId, onError), [interviewId]);
  const whiteboard = useModel(
    mode === 'whiteboard' ? () => new WhiteboardStore(interviewId, onError) : null,
    [interviewId, mode],
  );
  // Whiteboard rounds can still open files (e.g. a PROBLEM.md from the interviewer).
  const [view, setView] = useState<'whiteboard' | 'files'>('whiteboard');

  useEffect(() => void files?.init(), [files]);

  // Starter files from the interviewer: refresh the tree; open the first one if nothing is open.
  const seenSeq = useRef(seeded?.seq ?? 0);
  useEffect(() => {
    if (!files || !seeded || seeded.seq === seenSeq.current) return;
    seenSeq.current = seeded.seq;
    void files.reload(seeded.paths).then(() => {
      if (!files.snap.active && seeded.paths[0]) files.openFile(seeded.paths[0]);
    });
  }, [files, seeded]);

  // Board items the candidate has had on screen. Items already there when the room opens count
  // as seen; anything that arrives while the board is hidden is "new".
  const [seen, setSeen] = useState(board.length);
  const boardVisible = !collapsed && tab === 'board';
  if (boardVisible && seen !== board.length) setSeen(board.length);
  const unseen = Math.max(0, board.length - seen);

  const share = useCallback(async () => {
    if (!canShare || !onShare) return;
    await Promise.all([files?.flush(), whiteboard?.flush()]);
    onShare();
  }, [canShare, onShare, files, whiteboard]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (matchesShortcut(e, TOGGLE_WORKSPACE_KEY)) {
        e.preventDefault();
        onChange({ collapsed: !collapsed });
      } else if (matchesShortcut(e, SHARE_KEY) && canShare) {
        // Capture phase: Monaco would otherwise turn ⌘↵ into "insert line below".
        e.preventDefault();
        e.stopPropagation();
        void share();
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [collapsed, onChange, canShare, share]);

  const openInEditor = useCallback(
    async (item: BoardItem) => {
      if (!files) return;
      const lang = findLang(item.language);
      const slug = (item.title || 'snippet')
        .toLowerCase()
        .replace(/[^\w]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);
      const taken = new Set(files.snap.tree?.files.map((f) => f.path));
      let path = `from-board/${slug || 'snippet'}.${lang?.ext ?? 'txt'}`;
      for (let i = 2; taken.has(path); i++) path = `from-board/${slug}-${i}.${lang?.ext ?? 'txt'}`;
      if (await files.create(path, item.content)) {
        setView('files');
        onChange({ tab: 'workspace' });
      }
    },
    [files, onChange],
  );

  const Mode = MODE_INFO[mode];

  if (collapsed) {
    return (
      <aside
        aria-label="Workspace (collapsed)"
        className="flex h-full flex-col items-center gap-1 border-l border-line bg-panel/40 py-3"
      >
        <RailButton
          label={
            <>
              Show workspace <Kbd combo={TOGGLE_WORKSPACE_KEY} className="ml-1" />
            </>
          }
          icon={PanelRightOpen}
          onClick={() => onChange({ collapsed: false })}
        />
        <div className="my-2 h-px w-6 bg-line" />
        <RailButton
          label={unseen ? `Board · ${unseen} new` : 'Board'}
          icon={Presentation}
          attention={unseen}
          onClick={() => onChange({ collapsed: false, tab: 'board' })}
        />
        <RailButton
          label={Mode.title}
          icon={Mode.icon}
          onClick={() => onChange({ collapsed: false, tab: 'workspace' })}
        />
      </aside>
    );
  }

  return (
    // Workspace slide-in (F7.1) when it opens.
    <motion.div
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className="h-full min-h-0"
    >
      <Tabs.Root
        value={tab}
        onValueChange={(v) => onChange({ tab: v as WorkspaceTab })}
        className="flex h-full min-h-0 flex-col bg-panel/40"
      >
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line pr-2 pl-3">
          <Tabs.List aria-label="Workspace" className="flex h-full items-center gap-1">
            <TabTrigger value="board" icon={Presentation} attention={unseen}>
              Board
            </TabTrigger>
            <TabTrigger value="workspace" icon={Mode.icon}>
              Your workspace
            </TabTrigger>
          </Tabs.List>
          <div className="flex items-center gap-1.5">
            {readOnly && <Badge>Read-only</Badge>}
            {!readOnly && onShare && (
              <Tooltip
                content={
                  <>
                    Let {audience} look at your work <Kbd combo={SHARE_KEY} className="ml-1" />
                  </>
                }
              >
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Send size={13} />}
                  disabled={!canShare}
                  onClick={() => void share()}
                >
                  Share
                </Button>
              </Tooltip>
            )}
            <Tooltip
              content={
                <>
                  Hide workspace <Kbd combo={TOGGLE_WORKSPACE_KEY} className="ml-1" />
                </>
              }
            >
              <Button
                variant="ghost"
                size="sm"
                aria-label="Hide workspace"
                icon={<PanelRightClose size={16} />}
                onClick={() => onChange({ collapsed: true })}
              />
            </Tooltip>
          </div>
        </div>

        {/* Both tabs stay mounted (forceMount) so the editor and whiteboard keep their state. */}
        <Tabs.Content
          value="board"
          forceMount
          className="min-h-0 flex-1 overflow-y-auto outline-none data-[state=inactive]:hidden"
        >
          <Board
            items={board}
            onOpenInEditor={readOnly ? undefined : (i) => void openInEditor(i)}
            lesson={boardLesson}
          />
        </Tabs.Content>
        <Tabs.Content
          value="workspace"
          forceMount
          className="flex min-h-0 flex-1 flex-col outline-none data-[state=inactive]:hidden"
        >
          {mode === 'whiteboard' && (
            <div className="flex h-11 shrink-0 items-center border-b border-line px-3">
              <SegmentedControl
                ariaLabel="Workspace view"
                value={view}
                onChange={setView}
                options={[
                  { value: 'whiteboard', label: 'Whiteboard' },
                  { value: 'files', label: 'Files' },
                ]}
                className="scale-90 origin-left"
              />
            </div>
          )}
          <div className="min-h-0 flex-1">
            {mode === 'whiteboard' && view === 'whiteboard'
              ? whiteboard && <Whiteboard store={whiteboard} readOnly={readOnly} />
              : files && (
                  <FilesWorkspace
                    files={files}
                    mode={mode === 'whiteboard' ? 'files' : mode}
                    tech={config.tech}
                  />
                )}
          </div>
        </Tabs.Content>
      </Tabs.Root>
    </motion.div>
  );
}

function TabTrigger({
  value,
  icon: Icon,
  attention = 0,
  children,
}: {
  value: WorkspaceTab;
  icon: LucideIcon;
  attention?: number;
  children: ReactNode;
}) {
  return (
    <Tabs.Trigger
      value={value}
      className={cn(
        'relative inline-flex h-8 cursor-pointer items-center gap-2 rounded-md px-3 text-[13px] font-medium text-muted transition-colors duration-150',
        'hover:text-fg data-[state=active]:bg-raised data-[state=active]:text-fg',
      )}
    >
      <Icon size={15} />
      {children}
      {attention > 0 && (
        // Keyed by count so the soft glow replays for each new item.
        <span
          key={attention}
          aria-label={`${attention} new`}
          className="inline-flex h-[18px] min-w-[18px] animate-attention items-center justify-center rounded-full bg-accent/15 px-1.5 text-[11px] font-semibold text-accent"
        >
          {attention}
        </span>
      )}
    </Tabs.Trigger>
  );
}

function RailButton({
  label,
  icon: Icon,
  attention = 0,
  onClick,
}: {
  label: ReactNode;
  icon: LucideIcon;
  attention?: number;
  onClick: () => void;
}) {
  return (
    <Tooltip content={label} side="left">
      <button
        onClick={onClick}
        aria-label={typeof label === 'string' ? label : undefined}
        className="relative flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-fg"
      >
        <Icon size={17} />
        {attention > 0 && (
          <span
            key={attention}
            className="absolute top-1.5 right-1.5 size-2 animate-attention rounded-full bg-accent"
          />
        )}
      </button>
    </Tooltip>
  );
}
