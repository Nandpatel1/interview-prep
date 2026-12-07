import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, LineChart, Mic, Radio } from 'lucide-react';
import type { InterviewInfo } from '@ip/shared';
import { api } from '@/lib/api';
import { Badge, Button, Card, EmptyState, Kbd } from '@/components/ui';
import { PageHeader } from '@/components/shell/AppShell';
import { LEVEL_LABELS, TYPE_INFO } from '@/features/setup/types';

export default function Dashboard() {
  const [active, setActive] = useState<InterviewInfo[]>([]);
  useEffect(() => {
    void api
      .activeInterviews()
      .then(setActive)
      .catch(() => {});
  }, []);

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Your progress across interview types."
        action={
          <Link to="/new">
            <Button variant="primary" icon={<Mic size={16} />}>
              Start an interview
            </Button>
          </Link>
        }
      />
      {active.map((iv) => (
        <Card key={iv.id} className="mb-6 flex items-center gap-4 border-accent/30 py-5">
          <div className="flex size-10 items-center justify-center rounded-full bg-accent/15 text-accent">
            <Radio size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-medium">
              {TYPE_INFO[iv.config.type].label}
              {iv.config.tech ? ` · ${iv.config.tech}` : ''} is still open
            </p>
            <p className="mt-0.5 text-sm text-muted">
              {LEVEL_LABELS[iv.config.level]} · {iv.config.durationMin} min ·{' '}
              {iv.status === 'paused' ? 'paused' : 'in progress'}
            </p>
          </div>
          <Link to={`/interview/${iv.id}`}>
            <Button variant="primary" size="sm">
              Rejoin <ArrowRight size={14} />
            </Button>
          </Link>
        </Card>
      ))}
      <Card>
        <EmptyState
          icon={<LineChart size={24} />}
          title="No scores yet"
          description={
            <>
              Scores and trends for each interview type will show up here after your first session. When
              you're in the room, press <Kbd combo="Alt+Space" className="mx-0.5 align-middle" /> to talk.
            </>
          }
          action={<Badge tone="accent">Built in Phase 5</Badge>}
        />
      </Card>
    </>
  );
}
