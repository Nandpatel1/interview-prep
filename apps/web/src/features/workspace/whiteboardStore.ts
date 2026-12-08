import { api, type WhiteboardScene } from '@/lib/api';

export const WHITEBOARD_SAVE_MS = 1000;

type SaveState = 'saved' | 'pending' | 'saving' | 'error';

interface SceneElement {
  id: string;
  version: number;
  isDeleted?: boolean;
}

/**
 * The HLD whiteboard's persistence (F3.7): loads the scene, saves it about a second after the last
 * real change (not on every pointer move or scroll), and can flush before Share.
 */
export class WhiteboardStore {
  private listeners = new Set<() => void>();
  private timer: number | undefined;
  private pending: WhiteboardScene | null = null;
  private signature = '';
  private saving: Promise<void> | null = null;
  state: SaveState = 'saved';

  constructor(
    readonly interviewId: string,
    private readonly onError: (message: string) => void,
  ) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getState = () => this.state;
  private setState(s: SaveState) {
    this.state = s;
    for (const l of this.listeners) l();
  }

  async load(): Promise<WhiteboardScene | null> {
    const scene = await api.workspace.whiteboard(this.interviewId);
    this.signature = scene ? signatureOf(scene.elements as SceneElement[], scene.files) : signatureOf([], {});
    return scene;
  }

  /** Called from Excalidraw's onChange (fires on every frame); saves only real edits. */
  change(
    elements: readonly SceneElement[],
    appState: { viewBackgroundColor?: string },
    files: Record<string, unknown>,
  ) {
    const sig = signatureOf(elements, files);
    if (sig === this.signature) return;
    this.signature = sig;
    this.pending = {
      elements: elements.filter((e) => !e.isDeleted),
      appState: { viewBackgroundColor: appState.viewBackgroundColor },
      files,
    };
    this.setState('pending');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), WHITEBOARD_SAVE_MS);
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    await this.saving;
    const scene = this.pending;
    if (!scene) return;
    this.pending = null;
    this.setState('saving');
    this.saving = api.workspace
      .saveWhiteboard(this.interviewId, scene)
      .then(() => this.setState(this.pending ? 'pending' : 'saved'))
      .catch((err: Error) => {
        this.pending ??= scene;
        this.setState('error');
        this.onError(err.message);
      })
      .finally(() => (this.saving = null));
    await this.saving;
  }

  dispose(): void {
    void this.flush();
  }
}

function signatureOf(elements: readonly SceneElement[], files: Record<string, unknown> | undefined): string {
  let s = `${Object.keys(files ?? {}).length}|`;
  for (const e of elements) if (!e.isDeleted) s += `${e.id}:${e.version},`;
  return s;
}
