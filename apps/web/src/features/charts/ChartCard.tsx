import { useState, type ReactNode } from 'react';
import { Card, CardHeader, SegmentedControl } from '@/components/ui';

type View = 'chart' | 'table';

/**
 * A chart with its table twin (dataviz: every chart has a table view, so no value hides behind a
 * tooltip or a colour).
 */
export function ChartCard({
  title,
  description,
  chart,
  table,
  legend,
}: {
  title: string;
  description?: ReactNode;
  chart: ReactNode;
  table: ReactNode;
  legend?: ReactNode;
}) {
  const [view, setView] = useState<View>('chart');
  return (
    <Card>
      <CardHeader
        title={title}
        description={description}
        action={
          <SegmentedControl<View>
            ariaLabel={`${title}: show as`}
            value={view}
            onChange={setView}
            options={[
              { value: 'chart', label: 'Chart' },
              { value: 'table', label: 'Table' },
            ]}
          />
        }
      />
      {view === 'chart' ? (
        <>
          {legend}
          {chart}
        </>
      ) : (
        <div className="animate-fade-in">{table}</div>
      )}
    </Card>
  );
}

/** Legend key: a rect for bars, a short line for lines and ticks (mirrors the mark). */
export function LegendItem({ kind, color, label }: { kind: 'bar' | 'tick'; color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-muted">
      {kind === 'bar' ? (
        <span className="h-2.5 w-4 rounded-[3px]" style={{ background: color }} />
      ) : (
        <span className="h-3.5 w-[3px] rounded-full" style={{ background: color }} />
      )}
      {label}
    </span>
  );
}

export function DataTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-[12px] uppercase tracking-wide text-faint">
            {head.map((h, i) => (
              <th key={h} className={i === 0 ? 'py-2 pr-4 font-medium' : 'px-4 py-2 text-right font-medium'}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, r) => (
            <tr key={r} className="border-b border-line/60 last:border-0">
              {cells.map((c, i) => (
                <td
                  key={i}
                  className={
                    i === 0 ? 'py-2.5 pr-4 text-fg' : 'px-4 py-2.5 text-right tabular-nums text-muted'
                  }
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
