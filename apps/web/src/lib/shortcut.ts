const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

const SYMBOLS: Record<string, string> = isMac
  ? { Alt: '⌥', Meta: '⌘', Ctrl: '⌃', Shift: '⇧', Space: 'Space', Escape: 'Esc', Enter: '↵' }
  : { Alt: 'Alt', Meta: 'Win', Ctrl: 'Ctrl', Shift: 'Shift', Space: 'Space', Escape: 'Esc', Enter: 'Enter' };

/** "Alt+Space" → ["⌥", "Space"] (on macOS). */
export function shortcutParts(combo: string): string[] {
  return combo.split('+').map((k) => SYMBOLS[k] ?? k);
}

/** True if a keyboard event matches a combo like "Alt+Space" exactly (no extra modifiers). */
export function matchesShortcut(e: KeyboardEvent, combo: string): boolean {
  const parts = combo.split('+');
  const key = parts.pop() ?? '';
  const mods = new Set(parts);
  if (e.altKey !== mods.has('Alt') || e.metaKey !== mods.has('Meta')) return false;
  if (e.ctrlKey !== mods.has('Ctrl') || e.shiftKey !== mods.has('Shift')) return false;
  // Use the physical key: with ⌥ held, macOS turns Space into a non-breaking space in `e.key`.
  if (key === 'Space') return e.code === 'Space';
  if (/^[A-Z]$/.test(key)) return e.code === `Key${key}`;
  return e.key === key || e.code === key;
}
