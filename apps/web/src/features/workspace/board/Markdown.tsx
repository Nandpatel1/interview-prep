import type { ReactNode } from 'react';
import { CodeBlock } from './CodeBlock';

/**
 * Small, safe markdown renderer for board text and tables (F3.2): headings, paragraphs, lists,
 * tables, fenced code, **bold**, *italic* and `code`. Builds React nodes, never raw HTML.
 */
export function Markdown({ source }: { source: string }) {
  return <div className="flex flex-col gap-3 text-[14px] leading-relaxed text-fg/90">{blocks(source)}</div>;
}

function inline(text: string, key = 0): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    const k = `${key}-${i++}`;
    if (t.startsWith('`'))
      out.push(
        <code key={k} className="rounded bg-raised px-1.5 py-0.5 font-mono text-[0.88em] text-fg">
          {t.slice(1, -1)}
        </code>,
      );
    else if (t.startsWith('**') || t.startsWith('__'))
      out.push(
        <strong key={k} className="font-semibold text-fg">
          {t.slice(2, -2)}
        </strong>,
      );
    else out.push(<em key={k}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const isTableRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isDivider = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = (l: string) =>
  l
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

function blocks(src: string): ReactNode[] {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const key = out.length;
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = line.match(/^\s*```\s*([\w+#-]*)/);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i]!)) body.push(lines[i++]!);
      i++;
      out.push(<CodeBlock key={key} code={body.join('\n')} language={fence[1]} />);
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) {
      out.push(
        <p
          key={key}
          className={h[1]!.length <= 2 ? 'text-[15px] font-semibold text-fg' : 'font-semibold text-fg'}
        >
          {inline(h[2]!, key)}
        </p>,
      );
      i++;
      continue;
    }
    if (isTableRow(line) || (line.includes('|') && lines[i + 1] && isDivider(lines[i + 1]!))) {
      const rows: string[][] = [];
      let header: string[] | null = null;
      while (i < lines.length && lines[i]!.includes('|')) {
        if (isDivider(lines[i]!)) header = rows.pop() ?? null;
        else rows.push(cells(lines[i]!));
        i++;
      }
      out.push(<Table key={key} header={header} rows={rows} />);
      continue;
    }
    const list = line.match(/^\s*([-*+]|\d+[.)])\s+/);
    if (list) {
      const ordered = /\d/.test(list[1]!);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i]!))
        items.push(lines[i++]!.replace(/^\s*([-*+]|\d+[.)])\s+/, ''));
      const Tag = ordered ? 'ol' : 'ul';
      out.push(
        <Tag
          key={key}
          className={`${ordered ? 'list-decimal' : 'list-disc'} flex flex-col gap-1 pl-5 marker:text-faint`}
        >
          {items.map((it, j) => (
            <li key={j}>{inline(it, j)}</li>
          ))}
        </Tag>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^\s*(```|#{1,4}\s|[-*+]\s|\d+[.)]\s|\|)/.test(lines[i]!))
      para.push(lines[i++]!.trim());
    if (!para.length) para.push(lines[i++]!.trim());
    out.push(<p key={key}>{inline(para.join(' '), key)}</p>);
  }
  return out;
}

function Table({ header, rows }: { header: string[] | null; rows: string[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full border-collapse text-left text-[13px]">
        {header && (
          <thead className="bg-raised/70">
            <tr>
              {header.map((c, j) => (
                <th
                  key={j}
                  className="border-b border-line px-3 py-2 font-semibold whitespace-nowrap text-fg"
                >
                  {inline(c, j)}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((r, j) => (
            <tr key={j} className="border-b border-line/60 last:border-0 odd:bg-white/[0.015]">
              {r.map((c, k) => (
                <td key={k} className="px-3 py-1.5 align-top font-mono text-[12.5px] text-fg/90">
                  {inline(c, k)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
