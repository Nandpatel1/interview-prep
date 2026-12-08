import Editor, { type OnMount } from '@monaco-editor/react';
import { THEME } from './monaco';
import { Spinner } from '@/components/ui';

/**
 * The candidate's code editor (F3.3). Loaded lazily (Monaco is large). One Monaco model per path,
 * so every open file keeps its own undo history and cursor.
 */
export default function CodeEditor({
  path,
  value,
  language,
  readOnly,
  onChange,
  onMount,
}: {
  path: string;
  value: string;
  language: string;
  readOnly?: boolean;
  onChange: (value: string) => void;
  onMount?: OnMount;
}) {
  return (
    <Editor
      path={path}
      value={value}
      language={language}
      theme={THEME}
      onChange={(v) => onChange(v ?? '')}
      onMount={onMount}
      loading={<Spinner />}
      options={{
        readOnly,
        domReadOnly: readOnly,
        fontFamily: "'JetBrains Mono Variable', ui-monospace, Menlo, monospace",
        fontSize: 14,
        lineHeight: 22,
        fontLigatures: true,
        minimap: { enabled: false },
        bracketPairColorization: { enabled: true },
        guides: { bracketPairs: 'active', indentation: true },
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        cursorBlinking: 'smooth',
        cursorSmoothCaretAnimation: 'on',
        renderLineHighlight: 'line',
        padding: { top: 14, bottom: 14 },
        automaticLayout: true,
        tabSize: language === 'python' || language === 'java' ? 4 : 2,
        detectIndentation: true,
        wordWrap: 'off',
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
        stickyScroll: { enabled: false },
        quickSuggestions: false,
        suggestOnTriggerCharacters: false,
        wordBasedSuggestions: 'off',
        parameterHints: { enabled: false },
        contextmenu: true,
        fixedOverflowWidgets: true,
      }}
    />
  );
}
