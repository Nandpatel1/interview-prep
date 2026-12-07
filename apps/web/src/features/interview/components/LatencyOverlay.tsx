import type { TurnMetrics } from '@ip/shared';

const COLS: { key: keyof TurnMetrics; label: string }[] = [
  { key: 'stopToFinal', label: 'stop→stt' },
  { key: 'finalToFirstDelta', label: 'stt→claude' },
  { key: 'firstDeltaToSentence', label: '→sentence' },
  { key: 'sentenceToFirstAudio', label: '→tts' },
  { key: 'firstAudioToPlayback', label: '→play' },
  { key: 'total', label: 'total' },
];

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

/** Dev overlay (⌘⇧L): where time goes in each turn (F1.8). */
export function LatencyOverlay({ metrics, onClose }: { metrics: TurnMetrics[]; onClose: () => void }) {
  const rows = metrics.slice(-8);
  const med = Object.fromEntries(
    COLS.map((c) => [
      c.key,
      median(metrics.map((m) => m[c.key]).filter((v): v is number => typeof v === 'number')),
    ]),
  );
  const cell = (v: number | null | undefined, k: keyof TurnMetrics) => (
    <td
      className={`px-2 py-1 text-right ${k === 'total' && typeof v === 'number' && v > 2500 ? 'text-warning' : ''}`}
    >
      {typeof v === 'number' ? v : '–'}
    </td>
  );
  return (
    <div className="fixed bottom-5 left-5 z-50 animate-fade-in rounded-xl border border-line-strong bg-raised/95 p-3 font-mono text-[11px] text-muted shadow-overlay backdrop-blur">
      <div className="mb-2 flex items-center justify-between gap-6 px-2 font-sans text-xs">
        <span className="font-medium text-fg">Latency (ms)</span>
        <button onClick={onClose} className="cursor-pointer text-faint hover:text-fg">
          ⌘⇧L to hide
        </button>
      </div>
      <table className="tabular-nums">
        <thead>
          <tr className="text-faint">
            <th className="px-2 py-1 text-left font-normal">#</th>
            {COLS.map((c) => (
              <th key={c.key} className="px-2 py-1 text-right font-normal">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.replyId}>
              <td className="px-2 py-1">{m.replyId}</td>
              {COLS.map((c) => cell(m[c.key], c.key))}
            </tr>
          ))}
          <tr className="border-t border-line text-fg">
            <td className="px-2 py-1">med</td>
            {COLS.map((c) => cell(med[c.key], c.key))}
          </tr>
        </tbody>
      </table>
      {rows.length === 0 && <p className="px-2 pt-1 font-sans">No turns yet.</p>}
    </div>
  );
}
