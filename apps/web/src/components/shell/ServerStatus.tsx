import { useEffect, useState } from 'react';
import type { HealthResponse } from '@ip/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Tooltip } from '@/components/ui';

type State = { kind: 'loading' } | { kind: 'ok'; health: HealthResponse } | { kind: 'down' };

export function useHealth(pollMs = 10_000): State {
  const [state, setState] = useState<State>({ kind: 'loading' });
  useEffect(() => {
    let alive = true;
    const check = () =>
      api
        .health()
        .then((health) => alive && setState({ kind: 'ok', health }))
        .catch(() => alive && setState({ kind: 'down' }));
    void check();
    const t = setInterval(check, pollMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pollMs]);
  return state;
}

export function ServerStatus({ compact }: { compact?: boolean }) {
  const s = useHealth();
  const label = s.kind === 'ok' ? 'Server connected' : s.kind === 'down' ? 'Server offline' : 'Connecting…';
  const dot = (
    <span
      className={cn(
        'size-2 shrink-0 rounded-full',
        s.kind === 'ok' && 'bg-success shadow-[0_0_8px_rgb(62_207_142/0.6)]',
        s.kind === 'down' && 'bg-danger',
        s.kind === 'loading' && 'animate-pulse bg-muted',
      )}
    />
  );
  if (compact)
    return (
      <Tooltip content={label} side="right">
        <span
          data-testid="server-status"
          data-state={s.kind}
          className="flex size-9 items-center justify-center"
        >
          {dot}
        </span>
      </Tooltip>
    );
  return (
    <div
      data-testid="server-status"
      data-state={s.kind}
      className="flex items-center gap-2.5 px-3 text-xs text-muted"
    >
      {dot}
      {label}
      {s.kind === 'ok' && <span className="ml-auto text-faint">v{s.health.version}</span>}
    </div>
  );
}
