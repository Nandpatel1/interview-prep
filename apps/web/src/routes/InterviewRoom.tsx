import { Link, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { Badge, Button, Kbd } from '@/components/ui';

/** Focus mode: rendered without the sidebar. Real room arrives in Phases 1–3. */
export default function InterviewRoom() {
  const { id } = useParams();
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-16 items-center justify-between border-b border-line px-6">
        <Link to="/">
          <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />}>
            Leave
          </Button>
        </Link>
        <Badge tone="neutral">Interview · {id}</Badge>
        <span className="w-20" />
      </header>
      <div className="flex flex-1 flex-col items-center justify-center gap-10">
        <div className="relative flex size-40 items-center justify-center">
          <div className="absolute inset-0 animate-pulse rounded-full bg-accent/10 blur-2xl" />
          <div className="size-28 rounded-full bg-[radial-gradient(circle_at_35%_30%,#9bb3ff,#5b74d6_55%,#2a3466)] shadow-glow" />
        </div>
        <p className="text-sm text-muted">
          The voice room is built in Phase 1. Press <Kbd combo="Alt+Space" className="mx-1 align-middle" /> to
          talk.
        </p>
      </div>
    </div>
  );
}
