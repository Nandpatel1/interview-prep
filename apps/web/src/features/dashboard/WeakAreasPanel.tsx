import { useNavigate } from 'react-router';
import { Crosshair, Target } from 'lucide-react';
import type { WeakArea } from '@ip/shared';
import { Button, Card, CardHeader } from '@/components/ui';
import { TYPE_INFO } from '@/features/setup/types';
import { relativeDay } from '@/lib/format';

/**
 * The top weak spots (F5.4). Renders whatever `WeakArea`s it's given; the server decides where
 * they come from (remembered weaknesses, else recent evaluations).
 */
export function WeakAreasPanel({ areas }: { areas: WeakArea[] }) {
  const navigate = useNavigate();
  return (
    <Card className="flex flex-col">
      <CardHeader title="Weak areas" description="What the interviewer keeps seeing you struggle with." />
      {areas.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center">
          <Target size={20} className="text-faint" />
          <p className="max-w-xs text-sm text-muted">
            Nothing yet. Weak spots show up here after a scored interview.
          </p>
        </div>
      ) : (
        <ol className="-mx-2 flex flex-col">
          {areas.map((a) => (
            <li
              key={a.key}
              className="flex items-start gap-4 rounded-xl px-2 py-3.5 transition-colors hover:bg-raised/60"
            >
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-medium">{a.theme}</p>
                {a.advice && (
                  <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-muted">{a.advice}</p>
                )}
                <p className="mt-1.5 text-xs text-faint">
                  {a.count === 1 ? 'Once' : `${a.count} times`} · last seen {relativeDay(a.lastSeen)} ·{' '}
                  {a.types.map((t) => TYPE_INFO[t].label).join(', ')}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                icon={<Crosshair size={14} />}
                className="shrink-0"
                onClick={() =>
                  void navigate('/new', { state: { type: a.practice.type, focus: a.practice.focus } })
                }
              >
                Practice this
              </Button>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
