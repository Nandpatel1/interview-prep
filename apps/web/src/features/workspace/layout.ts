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
const SIZE_KEY = 'ip.workspace.size';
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
export function useWorkspaceLayout(interviewId: string, config: Pick<InterviewConfig, 'type'>) {
  const defaults = workspaceDefaults(config);
  const [size, setSizeState] = useState(() => {
    const v = read<number>(SIZE_KEY);
    return typeof v === 'number' && v > 0 && v < 1 ? v : DEFAULT_WORKSPACE_SIZE;
  });
  const [room, setRoom] = useState<RoomState>(() => ({
    collapsed: defaults.collapsed,
    tab: 'workspace',
    ...read<Partial<RoomState>>(roomKey(interviewId)),
  }));

  const setSize = useCallback((v: number) => {
    setSizeState(v);
    localStorage.setItem(SIZE_KEY, JSON.stringify(v));
  }, []);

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
