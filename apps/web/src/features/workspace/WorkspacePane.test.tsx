// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { BoardItem } from '@ip/shared';
import { ToastProvider, TooltipProvider } from '@/components/ui';
import { WorkspacePane } from './WorkspacePane';
import { workspaceDefaults, type WorkspaceTab } from './layout';

afterEach(cleanup);
// The pane loads the file tree on mount: an empty workspace.
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ files: [], dirs: [], readOnly: false }))),
  );
});

const item = (n: number): BoardItem => ({
  id: `b${n}`,
  kind: 'code',
  title: `Snippet ${n}`,
  content: `int x = ${n};`,
  language: 'java',
  createdAt: new Date(0).toISOString(),
});

function pane(props: { board: BoardItem[]; tab?: WorkspaceTab; collapsed?: boolean; onChange?: () => void }) {
  return (
    <ToastProvider>
      <TooltipProvider>
        <input aria-label="editor stand-in" />
        <WorkspacePane
          interviewId="iv-test"
          config={{ type: 'lld' }}
          board={props.board}
          mode="files"
          tab={props.tab ?? 'workspace'}
          collapsed={props.collapsed ?? false}
          onChange={props.onChange ?? (() => {})}
        />
      </TooltipProvider>
    </ToastProvider>
  );
}

describe('workspace defaults by interview type', () => {
  it('matches the F3.1 table', () => {
    expect(workspaceDefaults({ type: 'lld' })).toEqual({ mode: 'files', collapsed: false });
    expect(workspaceDefaults({ type: 'dsa' })).toEqual({ mode: 'editor', collapsed: false });
    expect(workspaceDefaults({ type: 'hld' })).toEqual({ mode: 'whiteboard', collapsed: false });
    expect(workspaceDefaults({ type: 'database' })).toEqual({ mode: 'sql', collapsed: false });
    expect(workspaceDefaults({ type: 'behavioral' }).collapsed).toBe(true);
  });
});

describe('WorkspacePane', () => {
  it('badges new board items without switching tabs or stealing focus', () => {
    const onChange = vi.fn();
    const { rerender } = render(pane({ board: [item(1)], onChange }));
    // Items already on the board when the room opens are not "new".
    expect(screen.queryByLabelText(/new$/)).toBeNull();

    const editor = screen.getByLabelText('editor stand-in');
    editor.focus();
    rerender(pane({ board: [item(1), item(2), item(3)], onChange }));

    expect(screen.getByLabelText('2 new')).toBeTruthy();
    expect(document.activeElement).toBe(editor);
    expect(screen.getByRole('tab', { name: /Your workspace/ }).getAttribute('aria-selected')).toBe('true');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('clears the badge once the board is shown', () => {
    const { rerender } = render(pane({ board: [] }));
    rerender(pane({ board: [item(1)] }));
    expect(screen.getByLabelText('1 new')).toBeTruthy();
    rerender(pane({ board: [item(1)], tab: 'board' }));
    expect(screen.queryByLabelText('1 new')).toBeNull();
    expect(screen.getByText('Snippet 1')).toBeTruthy();
    rerender(pane({ board: [item(1)], tab: 'workspace' }));
    expect(screen.queryByLabelText(/new$/)).toBeNull();
  });

  it('collapsed: the rail marks new items and opens the board on click', () => {
    const onChange = vi.fn();
    const { rerender } = render(pane({ board: [], collapsed: true, onChange }));
    rerender(pane({ board: [item(1)], collapsed: true, onChange }));
    fireEvent.click(screen.getByRole('button', { name: 'Board · 1 new' }));
    expect(onChange).toHaveBeenCalledWith({ collapsed: false, tab: 'board' });
  });

  it('⌘\\ toggles the workspace', () => {
    const onChange = vi.fn();
    render(pane({ board: [], onChange }));
    fireEvent.keyDown(window, { key: '\\', code: 'Backslash', metaKey: true });
    expect(onChange).toHaveBeenCalledWith({ collapsed: true });
  });
});
