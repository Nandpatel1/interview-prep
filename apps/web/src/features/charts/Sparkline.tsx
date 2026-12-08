/**
 * The last 10 scores on a type card (F5.1): a quiet line in the de-emphasis ink with the latest
 * score as an accent dot. Decorative (the card states the numbers; the progress page has the
 * full chart and table), so it's hidden from screen readers.
 */
export function Sparkline({
  values,
  width = 120,
  height = 36,
}: {
  values: number[];
  width?: number;
  height?: number;
}) {
  if (values.length === 0) return <div style={{ width, height }} />;
  const pad = 5;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = Math.max(10, hi - lo); // flat-ish runs don't exaggerate tiny changes
  const mid = (lo + hi) / 2;
  const x = (i: number) =>
    values.length === 1 ? width - pad : pad + (i * (width - 2 * pad)) / (values.length - 1);
  const y = (v: number) => height / 2 - ((v - mid) / span) * (height - 2 * pad);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = values.length - 1;
  return (
    <svg width={width} height={height} aria-hidden className="block overflow-visible">
      {values.length > 1 && (
        <path
          d={d}
          fill="none"
          className="stroke-faint"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
      <circle cx={x(last)} cy={y(values[last]!)} r={4} className="fill-accent stroke-panel" strokeWidth={2} />
    </svg>
  );
}
