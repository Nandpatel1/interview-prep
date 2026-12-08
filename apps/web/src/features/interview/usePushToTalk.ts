import { useEffect } from 'react';
import type { PttMode } from '@ip/shared';
import { matchesShortcut } from '@/lib/shortcut';
import type { InterviewClient } from './client';

/** The combo's main key was released (modifiers may already be up). */
function releasesKey(e: KeyboardEvent, combo: string): boolean {
  const key = combo.split('+').pop() ?? '';
  if (key === 'Space') return e.code === 'Space';
  if (/^[A-Z]$/.test(key)) return e.code === `Key${key}`;
  return e.key === key || e.code === key;
}

/**
 * Global push-to-talk (F1.2, hold mode F7.2). Listens in the capture phase so it works even while
 * focus is in the code editor or whiteboard, and prevents the key from typing anything.
 * toggle: press to start, press again to send · hold: talk while held, release to send.
 */
export function usePushToTalk(client: InterviewClient | null, combo: string, mode: PttMode = 'toggle') {
  useEffect(() => {
    if (!client) return;
    let held = false;
    const onKey = (e: KeyboardEvent) => {
      if (matchesShortcut(e, combo)) {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        if (mode === 'hold') {
          if (client.snap.phase !== 'recording') {
            held = true;
            void client.startPtt();
          }
        } else void client.togglePtt();
        return;
      }
      if (e.key === 'Escape' && client.snap.phase === 'recording') {
        e.preventDefault();
        e.stopPropagation();
        held = false;
        client.cancelPtt();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (held && releasesKey(e, combo)) {
        e.preventDefault();
        e.stopPropagation();
        held = false;
        if (client.snap.phase === 'recording') client.stopPtt();
        return;
      }
      swallow(e);
    };
    // Also swallow the matching keyup/keypress so nothing downstream reacts to it.
    const swallow = (e: KeyboardEvent) => {
      if (matchesShortcut(e, combo)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    // Holding the key while switching windows never delivers the keyup: send what was said.
    const onBlur = () => {
      if (!held) return;
      held = false;
      if (client.snap.phase === 'recording') client.stopPtt();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    window.addEventListener('keypress', swallow, { capture: true });
    window.addEventListener('keyup', onUp, { capture: true });
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey, { capture: true });
      window.removeEventListener('keypress', swallow, { capture: true });
      window.removeEventListener('keyup', onUp, { capture: true });
      window.removeEventListener('blur', onBlur);
    };
  }, [client, combo, mode]);
}
