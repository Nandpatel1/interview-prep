import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { Spinner } from '@/components/ui';
import { cn } from '@/lib/cn';
import type { WhiteboardScene } from '@/lib/api';
import type { WhiteboardStore } from './whiteboardStore';

// Excalidraw's fonts are served locally by the Vite plugin in vite.config.ts.
(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = '/excalidraw-assets/';

const Canvas = lazy(() => import('./WhiteboardCanvas'));

/** HLD whiteboard (F3.7): Excalidraw, dark, autosaved to the workspace folder. */
export function Whiteboard({ store, readOnly }: { store: WhiteboardStore; readOnly: boolean }) {
  const [scene, setScene] = useState<WhiteboardScene | null | undefined>(undefined);
  const save = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    let alive = true;
    store
      .load()
      .then((s) => alive && setScene(s))
      .catch(() => alive && setScene(null));
    return () => {
      alive = false;
    };
  }, [store]);

  const loading = (
    <div className="flex h-full items-center justify-center">
      <Spinner />
    </div>
  );
  if (scene === undefined) return loading;
  return (
    <div className="relative h-full">
      <Suspense fallback={loading}>
        <Canvas initial={scene} readOnly={readOnly} onChange={(e, a, f) => store.change(e, a, f)} />
      </Suspense>
      {!readOnly && (
        <span
          aria-live="polite"
          className={cn(
            'pointer-events-none absolute right-3 bottom-3 rounded-full bg-panel/80 px-2.5 py-1 text-[11px] text-faint backdrop-blur transition-opacity',
            save === 'saved' && 'opacity-0',
            save === 'error' && 'text-danger',
          )}
        >
          {save === 'error' ? 'Not saved' : save === 'saved' ? 'Saved' : 'Saving…'}
        </span>
      )}
    </div>
  );
}
