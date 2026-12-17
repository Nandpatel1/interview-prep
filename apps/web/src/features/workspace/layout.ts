import { useCallback, useState } from 'react';
import type { InterviewConfig, InterviewType } from '@ip/shared';

/** What "Your workspace" shows (F3.1). */
export type WorkspaceMode = 'files' | 'editor' | 'sql' | 'whiteboard';
export type WorkspaceTab = 'board' | 'workspace';

export interface WorkspaceDefaults {
  mode: WorkspaceMode;
  /** Talk-only rounds start with the workspace folded to a rail. */
  collapsed: boolean;
}

const DEFAULTS: Record<InterviewType, WorkspaceDefaults> = {
  lld: { mode: 'files', collapsed: false },
  dsa: { mode: 'editor', collapsed: false },
  hld: { mode: 'whiteboard', collapsed: false },
  database: { mode: 'sql', collapsed: false },
  tech: { mode: 'editor', collapsed: false },
  mixed: { mode: 'editor', collapsed: false },
  behavioral: { mode: 'editor', collapsed: true },
  // Resume rounds are talk-first; the whiteboard is there for explaining a past architecture.
  resume: { mode: 'whiteboard', collapsed: true },
};

export function workspaceDefaults(config: Pick<InterviewConfig, 'type'>): WorkspaceDefaults {
  return DEFAULTS[config.type];
}

/** Right pane's share of the room's width. */
export const DEFAULT_WORKSPACE_SIZE = 0.56;
/** Lessons (F8.5): the board is the stage, so it gets more room. */
export const DEFAULT_LESSON_BOARD_SIZE = 0.62;
const SIZE_KEY = 'ip.workspace.size';
const LESSON_SIZE_KEY = 'ip.lesson.size';
const roomKey = (id: string) => `ip.workspace.${id}`;

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

interface RoomState {
  collapsed: boolean;
  tab: WorkspaceTab;
}

/**
 * Workspace layout for one interview room. The pane size is one global preference; collapsed and
 * the open tab are remembered per interview (first visit: the interview type's defaults).
 */
export function useWorkspaceLayout(
  interviewId: string,
  config: Pick<InterviewConfig, 'type'>,
  opts: { lesson?: boolean } = {},
) {
  // Lessons: the board opens first; whiteboard and files are one tab away for practice.
  const defaults: WorkspaceDefaults = opts.lesson ? { mode: 'whiteboard', collapsed: false } : workspaceDefaults(config);
  const sizeKey = opts.lesson ? LESSON_SIZE_KEY : SIZE_KEY;
  const [size, setSizeState] = useState(() => {
    const v = read<number>(sizeKey);
    return typeof v === 'number' && v > 0 && v < 1
      ? v
      : opts.lesson
        ? DEFAULT_LESSON_BOARD_SIZE
        : DEFAULT_WORKSPACE_SIZE;
  });
  const [room, setRoom] = useState<RoomState>(() => ({
    collapsed: defaults.collapsed,
    tab: opts.lesson ? 'board' : 'workspace',
    ...read<Partial<RoomState>>(roomKey(interviewId)),
  }));

  const setSize = useCallback(
    (v: number) => {
      setSizeState(v);
      localStorage.setItem(sizeKey, JSON.stringify(v));
    },
    [sizeKey],
  );

  const update = useCallback(
    (patch: Partial<RoomState>) =>
      setRoom((r) => {
        const next = { ...r, ...patch };
        localStorage.setItem(roomKey(interviewId), JSON.stringify(next));
        return next;
      }),
    [interviewId],
  );

  return { mode: defaults.mode, size, setSize, ...room, update };
}
