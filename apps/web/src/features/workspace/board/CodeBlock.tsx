import { useEffect, useState } from 'react';
import { highlight } from './highlight';

/**
 * Syntax-highlighted code (Shiki). Shows plain text until the highlighter is ready. `lines`
 * (lessons) lights up those lines and dims the rest.
 */
export function CodeBlock({ code, language, lines }: { code: string; language?: string; lines?: number[] }) {
  const [html, setHtml] = useState<{ for: string; html: string } | null>(null);
  const key = `${language}\n${lines?.join(',') ?? ''}\n${code}`;
  useEffect(() => {
    let alive = true;
    highlight(code, language, lines)
      .then((h) => alive && setHtml({ for: key, html: h }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // `key` covers `lines` (a new array each render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, language, key]);

  const cls =
    'overflow-x-auto rounded-lg bg-[#0e1117] px-4 py-3 font-mono text-[13px] leading-[1.6] [&_pre]:!bg-transparent [&_code]:font-mono ' +
    '[&_.line]:inline-block [&_.line]:w-full [&_.line]:transition-opacity [&_.has-hl_.line:not(.hl)]:opacity-40 ' +
    '[&_.hl]:-mx-4 [&_.hl]:!w-[calc(100%+2rem)] [&_.hl]:border-l-2 [&_.hl]:border-warning [&_.hl]:bg-warning/10 [&_.hl]:px-[14px]';
  // While a new highlight is on its way, keep showing the previous one (no flash of plain text).
  return html ? (
    // Shiki escapes the code; the HTML is only its <pre><span style> markup.
    <div className={cls} dangerouslySetInnerHTML={{ __html: html.html }} />
  ) : (
    <pre className={`${cls} whitespace-pre text-fg/90`}>{code}</pre>
  );
}
