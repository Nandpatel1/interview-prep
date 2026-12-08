import { useEffect, useId, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type mermaidModule from 'mermaid';
import { CodeBlock } from './CodeBlock';

type MermaidApi = typeof mermaidModule;
let ready: Promise<MermaidApi> | null = null;

/** Mermaid, loaded on first use, dark theme in the app's colours, strict security (sanitised SVG). */
function loadMermaid(): Promise<MermaidApi> {
  ready ??= import('mermaid').then(({ default: m }) => {
    m.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      fontFamily: "'Inter Variable', ui-sans-serif, system-ui, sans-serif",
      themeVariables: {
        darkMode: true,
        background: '#0e1117',
        primaryColor: '#181c25',
        primaryBorderColor: '#7c9cff',
        primaryTextColor: '#e7eaf0',
        secondaryColor: '#1f2430',
        secondaryBorderColor: '#2e3447',
        tertiaryColor: '#12151c',
        lineColor: '#8a93a6',
        textColor: '#e7eaf0',
        mainBkg: '#181c25',
        nodeBorder: '#7c9cff',
        clusterBkg: '#12151c',
        clusterBorder: '#2e3447',
        edgeLabelBackground: '#12151c',
        noteBkgColor: '#1f2430',
        noteTextColor: '#e7eaf0',
        noteBorderColor: '#2e3447',
        actorBkg: '#181c25',
        actorBorder: '#7c9cff',
        actorTextColor: '#e7eaf0',
        signalColor: '#8a93a6',
        signalTextColor: '#e7eaf0',
        fontSize: '14px',
      },
    });
    return m;
  });
  return ready;
}

/** A Mermaid diagram from the interviewer (F3.2). Falls back to the source if it doesn't parse. */
export function Mermaid({ source }: { source: string }) {
  const id = `mmd-${useId().replace(/[^\w-]/g, '')}`;
  const [out, setOut] = useState<{ for: string; svg?: string; error?: string } | null>(null);
  useEffect(() => {
    let alive = true;
    loadMermaid()
      // Parse first: a failed render can leave a stray error node in <body>.
      .then(async (m) => (await m.parse(source), m.render(id, source)))
      .then(({ svg }) => alive && setOut({ for: source, svg }))
      .catch((err: Error) => alive && setOut({ for: source, error: err.message }));
    return () => {
      alive = false;
    };
  }, [id, source]);

  if (out?.for === source && out.svg)
    return (
      <div
        className="flex justify-center overflow-x-auto rounded-lg bg-[#0e1117] p-4 [&_svg]:h-auto [&_svg]:max-w-full"
        // Rendered by mermaid with securityLevel "strict" (DOMPurify-sanitised).
        dangerouslySetInnerHTML={{ __html: out.svg }}
      />
    );
  if (out?.for === source && out.error)
    return (
      <div className="flex flex-col gap-2">
        <p className="flex items-center gap-1.5 text-xs text-warning">
          <AlertTriangle size={13} /> This diagram couldn't be drawn; here is its source.
        </p>
        <CodeBlock code={source} language="mermaid" />
      </div>
    );
  return <div className="h-24 animate-pulse rounded-lg bg-raised/40" />;
}
