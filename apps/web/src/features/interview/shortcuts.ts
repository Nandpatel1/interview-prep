import { SHARE_KEY, TOGGLE_WORKSPACE_KEY } from '@/features/workspace/WorkspacePane';

/** Interview-room shortcuts besides push-to-talk (F7.5). Shown in the `?` overlay. */
export const ROOM_KEYS = {
  pause: 'Alt+P',
  transcript: 'Alt+T',
  end: 'Alt+E',
  latency: 'Meta+Shift+L',
  workspace: TOGGLE_WORKSPACE_KEY,
  share: SHARE_KEY,
  help: '?',
} as const;

export const ROOM_SHORTCUT_LIST: { combo: string; label: string }[] = [
  { combo: ROOM_KEYS.pause, label: 'Pause or resume' },
  { combo: ROOM_KEYS.end, label: 'End the interview (asks first)' },
  { combo: ROOM_KEYS.transcript, label: 'Show or hide the transcript' },
  { combo: ROOM_KEYS.workspace, label: 'Show or hide the workspace' },
  { combo: ROOM_KEYS.share, label: 'Share your workspace with the interviewer' },
  { combo: ROOM_KEYS.latency, label: 'Latency overlay' },
  { combo: ROOM_KEYS.help, label: 'This list' },
];

/** Combos the browser or macOS keeps for itself, or that break typing. */
const RESERVED: Record<string, string> = {
  'Meta+Space': 'opens Spotlight',
  'Ctrl+Space': 'switches the keyboard input source on macOS',
  'Meta+Tab': 'switches apps',
  'Meta+Q': 'quits the browser',
  'Meta+W': 'closes the tab',
  'Meta+T': 'opens a new tab',
  'Meta+N': 'opens a new window',
  'Meta+R': 'reloads the page',
  'Meta+L': 'focuses the address bar',
  'Meta+H': 'hides the browser',
  'Meta+M': 'minimises the window',
  'Meta+C': 'is copy',
  'Meta+V': 'is paste',
  'Meta+X': 'is cut',
  'Meta+Z': 'is undo',
  'Meta+A': 'is select all',
  'Meta+S': 'saves in the editor',
  Escape: 'cancels a recording',
  Enter: 'sends typed answers',
  Space: 'types a space in the editor',
  Tab: 'moves focus',
};

/**
 * Why a push-to-talk combo is a bad idea, or null if it's fine (F7.2). A bare letter or digit
 * would fire while typing in the editor, so it needs a modifier.
 */
export function shortcutConflict(combo: string): string | null {
  if (RESERVED[combo]) return `${combo.replace(/\+/g, ' + ')} ${RESERVED[combo]}.`;
  const room = ROOM_SHORTCUT_LIST.find((s) => s.combo === combo);
  if (room) return `Already used in the room: ${room.label.toLowerCase()}.`;
  const parts = combo.split('+');
  const key = parts.at(-1) ?? '';
  const mods = parts.slice(0, -1);
  if (mods.length === 0 && !/^F\d{1,2}$/.test(key))
    return 'Add a modifier (⌥, ⌃ or ⌘), otherwise it fires while you type.';
  if (mods.length === 1 && mods[0] === 'Shift') return 'Shift plus a key types a character; add ⌥, ⌃ or ⌘.';
  return null;
}

/** A keydown event as a combo string ("Alt+Space"), or null for a lone modifier. */
export function comboFromEvent(e: KeyboardEvent | React.KeyboardEvent): string | null {
  if (['Alt', 'Control', 'Meta', 'Shift', 'CapsLock', 'Fn'].includes(e.key)) return null;
  let key: string;
  if (e.code === 'Space') key = 'Space';
  else if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else if (/^F\d{1,2}$/.test(e.key)) key = e.key;
  else if (['Escape', 'Enter', 'Tab'].includes(e.key)) key = e.key;
  else return null;
  const mods = [e.altKey && 'Alt', e.ctrlKey && 'Ctrl', e.metaKey && 'Meta', e.shiftKey && 'Shift'].filter(
    Boolean,
  );
  return [...mods, key].join('+');
}

/** Focus is somewhere that takes typing (inputs, the code editor, the whiteboard text). */
export function isTyping(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  return (
    el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || !!el.closest('.cm-editor')
  );
}
