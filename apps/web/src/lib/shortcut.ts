const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

const SYMBOLS: Record<string, string> = isMac
  ? { Alt: '⌥', Meta: '⌘', Ctrl: '⌃', Shift: '⇧', Space: 'Space', Escape: 'Esc', Enter: '↵' }
  : { Alt: 'Alt', Meta: 'Win', Ctrl: 'Ctrl', Shift: 'Shift', Space: 'Space', Escape: 'Esc', Enter: 'Enter' };

/** "Alt+Space" → ["⌥", "Space"] (on macOS). */
export function shortcutParts(combo: string): string[] {
  return combo.split('+').map((k) => SYMBOLS[k] ?? k);
}
