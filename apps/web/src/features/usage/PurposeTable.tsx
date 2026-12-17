import { USAGE_PURPOSES, type TokenCounts, type UsagePurpose, type UsageTotals } from '@ip/shared';
import { cn } from '@/lib/cn';
import { formatCount } from '@/lib/format';

export const PURPOSE_LABELS: Record<UsagePurpose, string> = {
  interview: 'Interview',
  debrief: 'Discussion',
  lesson: 'Lessons',
  evaluation: 'Evaluation',
  background: 'Background',
};

export const sumTokens = (t: UsageTotals, f: (c: TokenCounts) => number) =>
  Object.values(t.claude).reduce((n, c) => n + f(c), 0);

/** Everything sent to Claude: fresh input plus cache reads and writes. */
export const allInput = (c: TokenCounts) => c.input + c.cacheRead + c.cacheWrite;

/** Claude tokens split by kind of work (F5.6). */
export function PurposeTable({ totals }: { totals: UsageTotals }) {
  const rows = USAGE_PURPOSES.map((p) => [p, totals.claude[p]] as const);
  const total: TokenCounts = {
    input: sumTokens(totals, (c) => c.input),
    cacheRead: sumTokens(totals, (c) => c.cacheRead),
    cacheWrite: sumTokens(totals, (c) => c.cacheWrite),
    output: sumTokens(totals, (c) => c.output),
  };
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-line text-left text-[12px] uppercase tracking-wide text-faint">
          <th className="py-2 pr-3 font-medium">Claude tokens</th>
          <th className="px-3 py-2 text-right font-medium">Input</th>
          <th className="px-3 py-2 text-right font-medium">Cache read</th>
          <th className="px-3 py-2 text-right font-medium">Cache write</th>
          <th className="py-2 pl-3 text-right font-medium">Output</th>
        </tr>
      </thead>
      <tbody>
        {[...rows, ['total', total] as const].map(([p, c]) => (
          <tr key={p} className="border-b border-line/60 last:border-0">
            <td className={cn('py-2 pr-3', p === 'total' ? 'font-medium text-fg' : 'text-muted')}>
              {p === 'total' ? 'Total' : PURPOSE_LABELS[p]}
            </td>
            {[c.input, c.cacheRead, c.cacheWrite, c.output].map((v, i) => (
              <td
                key={i}
                className={cn(
                  'py-2 text-right tabular-nums',
                  i === 3 ? 'pl-3' : 'px-3',
                  p === 'total' ? 'font-medium text-fg' : 'text-muted',
                )}
              >
                {formatCount(v)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
