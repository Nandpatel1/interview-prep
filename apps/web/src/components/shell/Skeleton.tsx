import { cn } from '@/lib/cn';

/** A placeholder block that pulses while data loads (F7.1). */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-control bg-raised/70', className)} />;
}

type Shape = 'dashboard' | 'list' | 'report' | 'cards';

/**
 * Page-shaped loading state: roughly the layout that's about to appear, so nothing jumps.
 * Shows `error` instead when loading failed.
 */
export function PageSkeleton({ shape, error }: { shape: Shape; error?: string | null }) {
  if (error)
    return (
      <p role="alert" className="py-24 text-center text-sm text-danger">
        {error}
      </p>
    );
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-6">
      {shape !== 'list' && shape !== 'cards' && (
        <div className="mb-4 flex flex-col gap-3">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-96" />
        </div>
      )}
      {shape === 'dashboard' && (
        <>
          <div className="grid grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24 rounded-card" />
            ))}
          </div>
          <div className="grid grid-cols-3 gap-4">
            <Skeleton className="col-span-2 h-64 rounded-card" />
            <Skeleton className="h-64 rounded-card" />
          </div>
        </>
      )}
      {shape === 'report' && (
        <>
          <div className="flex items-center gap-8">
            <Skeleton className="size-32 rounded-full" />
            <div className="flex flex-1 flex-col gap-3">
              <Skeleton className="h-5 w-1/3" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          </div>
          <Skeleton className="h-56 rounded-card" />
        </>
      )}
      {shape === 'list' && [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-16 rounded-card" />)}
      {shape === 'cards' && (
        <>
          <Skeleton className="h-40 rounded-card" />
          <Skeleton className="h-64 rounded-card" />
        </>
      )}
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-6">
      <div className="mb-4 flex flex-col gap-3">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-96" />
      </div>
      <Skeleton className="h-80 rounded-card" />
      <Skeleton className="h-40 rounded-card" />
      <Skeleton className="h-40 rounded-card" />
    </div>
  );
}
