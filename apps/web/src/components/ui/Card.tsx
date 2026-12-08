import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function Card({
  className,
  interactive,
  padding = 'p-6',
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  interactive?: boolean;
  /** Padding classes; replaces the default (`cn` doesn't merge conflicting classes). */
  padding?: string;
}) {
  return (
    <div
      className={cn(
        'rounded-card border border-line bg-panel shadow-raised',
        padding,
        interactive && 'transition-colors duration-150 hover:border-line-strong hover:bg-raised',
        className,
      )}
      {...rest}
    />
  );
}

export function CardHeader({
  title,
  description,
  action,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-5 flex items-start justify-between gap-4">
      <div>
        <h3 className="text-[15px] font-semibold tracking-tight text-fg">{title}</h3>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}
