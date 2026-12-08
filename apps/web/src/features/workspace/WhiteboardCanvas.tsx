import { Excalidraw, MainMenu, WelcomeScreen } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type { WhiteboardScene } from '@/lib/api';

type OnChange = (
  elements: readonly { id: string; version: number; isDeleted?: boolean }[],
  appState: { viewBackgroundColor?: string },
  files: Record<string, unknown>,
) => void;

/** The Excalidraw canvas itself (lazy chunk). No image tool, no AI, no social links. */
export default function WhiteboardCanvas({
  initial,
  readOnly,
  onChange,
}: {
  initial: WhiteboardScene | null;
  readOnly: boolean;
  onChange: OnChange;
}) {
  return (
    <div className="excalidraw-host h-full">
      <Excalidraw
        theme="dark"
        aiEnabled={false}
        viewModeEnabled={readOnly}
        initialData={{
          elements: (initial?.elements ?? []) as never,
          appState: { ...(initial?.appState ?? {}), theme: 'dark' } as never,
          files: (initial?.files ?? {}) as never,
          scrollToContent: true,
        }}
        onChange={(elements, appState, files) =>
          onChange(elements, appState, files as Record<string, unknown>)
        }
        UIOptions={{
          canvasActions: {
            loadScene: false,
            saveToActiveFile: false,
            export: false,
            toggleTheme: false,
            changeViewBackgroundColor: false,
            clearCanvas: !readOnly,
            saveAsImage: true,
          },
          tools: { image: false },
        }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.SaveAsImage />
          {!readOnly && <MainMenu.DefaultItems.ClearCanvas />}
          <MainMenu.DefaultItems.Help />
        </MainMenu>
        <WelcomeScreen>
          <WelcomeScreen.Hints.ToolbarHint />
          <WelcomeScreen.Center>
            <WelcomeScreen.Center.Heading>
              Sketch your design: boxes for components, arrows for calls.
              <br />
              Label them; the interviewer reads the labels when you share.
            </WelcomeScreen.Center.Heading>
          </WelcomeScreen.Center>
        </WelcomeScreen>
      </Excalidraw>
    </div>
  );
}
