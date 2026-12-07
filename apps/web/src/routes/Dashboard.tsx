import { Link } from 'react-router';
import { LineChart, Mic } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Kbd } from '@/components/ui';
import { PageHeader } from '@/components/shell/AppShell';

export default function Dashboard() {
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
      <Card>
        <EmptyState
          icon={<LineChart size={24} />}
          title="No interviews yet"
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
