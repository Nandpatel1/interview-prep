// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { comboFromEvent, shortcutConflict } from './shortcuts';

const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);

describe('push-to-talk rebinding (F7.2)', () => {
  it('reads combos from the physical key, ignoring a lone modifier', () => {
    // ⌥ Space on macOS reports a non-breaking space as `key`; the code is what matters.
    expect(comboFromEvent(key({ key: ' ', code: 'Space', altKey: true }))).toBe('Alt+Space');
    expect(comboFromEvent(key({ key: 'K', code: 'KeyK', metaKey: true, shiftKey: true }))).toBe(
      'Meta+Shift+K',
    );
    expect(comboFromEvent(key({ key: 'F8', code: 'F8' }))).toBe('F8');
    expect(comboFromEvent(key({ key: 'Alt', code: 'AltLeft', altKey: true }))).toBeNull();
  });

  it('explains conflicts and allows sensible combos', () => {
    expect(shortcutConflict('Meta+Space')).toMatch(/Spotlight/);
    expect(shortcutConflict('Ctrl+Space')).toMatch(/input source/);
    expect(shortcutConflict('Alt+T')).toMatch(/transcript/);
    expect(shortcutConflict('K')).toMatch(/modifier/);
    expect(shortcutConflict('Shift+K')).toMatch(/types a character/);
    expect(shortcutConflict('Alt+Space')).toBeNull();
    expect(shortcutConflict('Ctrl+Shift+K')).toBeNull();
    expect(shortcutConflict('F8')).toBeNull();
  });
});
