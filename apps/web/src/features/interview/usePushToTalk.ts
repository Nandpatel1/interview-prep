import { useEffect } from 'react';
import { matchesShortcut } from '@/lib/shortcut';
import type { InterviewClient } from './client';

/**
 * Global push-to-talk (F1.2). Listens in the capture phase so it works even while focus is in
 * the code editor or whiteboard, and prevents the key from typing anything.
 */
export function usePushToTalk(client: InterviewClient | null, combo: string) {
  useEffect(() => {
    if (!client) return;
    const onKey = (e: KeyboardEvent) => {
      if (matchesShortcut(e, combo)) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) void client.togglePtt();
        return;
      }
      if (e.key === 'Escape' && client.snap.phase === 'recording') {
        e.preventDefault();
        e.stopPropagation();
        client.cancelPtt();
      }
    };
    // Also swallow the matching keyup/keypress so nothing downstream reacts to it.
    const swallow = (e: KeyboardEvent) => {
      if (matchesShortcut(e, combo)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    window.addEventListener('keypress', swallow, { capture: true });
    window.addEventListener('keyup', swallow, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKey, { capture: true });
      window.removeEventListener('keypress', swallow, { capture: true });
      window.removeEventListener('keyup', swallow, { capture: true });
    };
  }, [client, combo]);
}
