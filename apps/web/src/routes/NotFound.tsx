import { Link } from 'react-router';
import { Compass } from 'lucide-react';
import { Button, EmptyState } from '@/components/ui';

export default function NotFound() {
  return (
    <EmptyState
      className="h-full"
      icon={<Compass size={24} />}
      title="Page not found"
      description="That page doesn't exist."
      action={
        <Link to="/">
          <Button>Back to dashboard</Button>
        </Link>
      }
    />
  );
}
