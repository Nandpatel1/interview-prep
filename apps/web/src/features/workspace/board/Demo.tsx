import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minimize2 } from 'lucide-react';
import { Button, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';

/**
 * The model wrote this code, so it runs boxed in (F8.3):
 * - `sandbox="allow-scripts"` without `allow-same-origin`: an opaque origin, so no cookies,
 *   storage, or access to this page or the app's API;
 * - a CSP with `default-src 'none'`: no network at all (fetch, images, fonts, frames);
 * - no forms, popups, modals or top navigation (not allowed by the sandbox).
 * Its only way out is postMessage, and the page only listens for its height.
 */
const CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";

export function frameDoc(html: string, key: string): string {
  const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;background:#0e1117;color:#e7eaf0;font-family:Inter,system-ui,sans-serif}</style>`;
  const report = `<script>(()=>{const k=${JSON.stringify(key)};const send=()=>parent.postMessage({demoKey:k,height:Math.ceil(document.documentElement.scrollHeight)},'*');new ResizeObserver(send).observe(document.documentElement);addEventListener('load',send);send();})()</script>`;
  // The CSP must come before any of the demo's own scripts, so it goes first in <head>.
  let doc: string;
  const HEAD = /<head(\s[^>]*)?>/i; // not <header>
  const HTML = /<html(\s[^>]*)?>/i;
  if (HEAD.test(html)) doc = html.replace(HEAD, (m) => `${m}${head}`);
  else if (HTML.test(html)) doc = html.replace(HTML, (m) => `${m}<head>${head}</head>`);
  else return `<!doctype html><html><head>${head}</head><body>${html}${report}</body></html>`;
  return /<\/body>/i.test(doc) ? doc.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${report}</body>`) : doc + report;
}

const MIN_H = 160;
const MAX_H = 1400;

/** An interactive demo built for the lesson, playable on the board and in a large view. */
export function Demo({ html, title }: { html: string; title: string }) {
  const key = useId();
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(360);
  const [big, setBig] = useState(false);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const d = e.data as { demoKey?: unknown; height?: unknown } | null;
      if (d?.demoKey !== key || typeof d.height !== 'number' || !Number.isFinite(d.height)) return;
      setHeight(Math.max(MIN_H, Math.min(MAX_H, d.height)));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [key]);

  useEffect(() => {
    if (!big) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setBig(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [big]);

  const toggle = (
    <Tooltip content={big ? 'Back to the board (Esc)' : 'Open large'}>
      <Button
        variant="secondary"
        size="sm"
        aria-label={big ? 'Back to the board' : 'Open large'}
        icon={big ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        onClick={() => setBig((v) => !v)}
        className="px-2"
      />
    </Tooltip>
  );

  const iframe = (
    <iframe
      ref={frame}
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={frameDoc(html, key)}
      style={big ? undefined : { height }}
      className={cn('w-full rounded-lg border-0 bg-[#0e1117]', big && 'min-h-0 flex-1')}
    />
  );

  // Large view: the same iframe would reload if it moved in the DOM, so the large view has its own.
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <p className="text-xs text-muted">Interactive: try the controls.</p>
        {toggle}
      </div>
      {!big && iframe}
      {big &&
        createPortal(
          <div className="fixed inset-0 z-50 flex animate-fade-in items-center justify-center bg-black/70 p-6 backdrop-blur-[2px]">
            <div className="flex h-full w-full max-w-6xl flex-col gap-3 rounded-card border border-line bg-panel p-4 shadow-overlay">
              <div className="flex items-center justify-between gap-2 px-1">
                <p className="truncate text-sm font-medium">{title}</p>
                {toggle}
              </div>
              {iframe}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
