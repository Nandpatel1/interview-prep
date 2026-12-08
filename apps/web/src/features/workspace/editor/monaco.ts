/**
 * Monaco, bundled locally (no CDN): the editor core, its built-in contributions (find, folding,
 * bracket matching …) and Monarch syntax highlighting for every language. The heavy language
 * services (TypeScript/JSON/CSS/HTML workers) are left out on purpose: an interview editor needs
 * colours, not IntelliSense, and they would add megabytes and extra workers.
 */
import 'monaco-editor/features/register.all';
import 'monaco-editor/languages/definitions/register.all';
import * as monaco from 'monaco-editor/editor/editor.api';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import { loader } from '@monaco-editor/react';
import { MONACO_THEME } from './theme';

export const THEME = 'interview-dark';

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });
monaco.editor.defineTheme(THEME, MONACO_THEME);
// Monaco measures glyphs once; re-measure when JetBrains Mono has actually loaded.
void document.fonts?.ready.then(() => monaco.editor.remeasureFonts());

export { monaco };
