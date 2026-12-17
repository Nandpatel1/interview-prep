import type { HighlighterCore } from 'shiki/core';
import { SHIKI_THEME } from '../editor/theme';
import { findLang } from '../languages';

let highlighter: Promise<HighlighterCore> | null = null;

/**
 * Shiki (F3.2), loaded on first use with the JavaScript regex engine (no WASM). Grammars load on
 * demand, one per language actually shown. Output is escaped HTML from Shiki.
 */
export async function highlight(code: string, language?: string, lines?: number[]): Promise<string> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
      import('shiki/core'),
      import('shiki/engine/javascript'),
    ]);
    return createHighlighterCore({ themes: [SHIKI_THEME], langs: [], engine: createJavaScriptRegexEngine() });
  })();
  const h = await highlighter;
  let lang = findLang(language)?.shiki ?? (language?.toLowerCase() || 'text');
  if (lang !== 'text' && !h.getLoadedLanguages().includes(lang)) {
    try {
      const { bundledLanguages } = await import('shiki/langs');
      const load = bundledLanguages[lang as keyof typeof bundledLanguages];
      if (load) await h.loadLanguage(load);
      else lang = 'text';
    } catch {
      lang = 'text';
    }
  }
  const marked = new Set(lines ?? []);
  return h.codeToHtml(code, {
    lang,
    theme: SHIKI_THEME.name,
    // Lessons (F8.3): the lines the teacher is talking about.
    transformers: marked.size
      ? [
          {
            pre(node) {
              this.addClassToHast(node, 'has-hl');
            },
            line(node, line) {
              if (marked.has(line)) this.addClassToHast(node, 'hl');
            },
          },
        ]
      : [],
  });
}
