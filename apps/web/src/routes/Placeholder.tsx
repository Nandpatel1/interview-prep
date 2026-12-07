import type { ReactNode } from 'react';
import { Badge, Card, EmptyState } from '@/components/ui';
import { PageHeader } from '@/components/shell/AppShell';

export function PlaceholderPage({
  title,
  description,
  icon,
  emptyTitle,
  emptyText,
  phase,
}: {
  title: string;
  description: string;
  icon: ReactNode;
  emptyTitle: string;
  emptyText: string;
  phase: number;
}) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <Card>
        <EmptyState
          icon={icon}
          title={emptyTitle}
          description={emptyText}
          action={<Badge tone="accent">Built in Phase {phase}</Badge>}
        />
      </Card>
    </>
  );
}
