import { useEffect, useState } from 'react';
import { highlight } from './highlight';

/** Syntax-highlighted code (Shiki). Shows plain text until the highlighter is ready. */
export function CodeBlock({ code, language }: { code: string; language?: string }) {
  const [html, setHtml] = useState<{ for: string; html: string } | null>(null);
  const key = `${language}\n${code}`;
  useEffect(() => {
    let alive = true;
    highlight(code, language)
      .then((h) => alive && setHtml({ for: key, html: h }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [code, language, key]);

  const cls =
    'overflow-x-auto rounded-lg bg-[#0e1117] px-4 py-3 font-mono text-[13px] leading-[1.6] [&_pre]:!bg-transparent [&_code]:font-mono';
  return html?.for === key ? (
    // Shiki escapes the code; the HTML is only its <pre><span style> markup.
    <div className={cls} dangerouslySetInnerHTML={{ __html: html.html }} />
  ) : (
    <pre className={`${cls} whitespace-pre text-fg/90`}>{code}</pre>
  );
}
