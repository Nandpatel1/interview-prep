import { shortcutParts } from '@/lib/shortcut';
import { cn } from '@/lib/cn';

/** Renders a shortcut like "Alt+Space" as ⌥ Space keycaps. */
export function Kbd({ combo, className }: { combo: string; className?: string }) {
  return (
    <span
      className={cn('inline-flex items-center gap-1', className)}
      aria-label={combo.replace('+', ' plus ')}
    >
      {shortcutParts(combo).map((k) => (
        <kbd
          key={k}
          className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-line-strong border-b-2 bg-raised px-1.5 font-sans text-xs font-medium text-fg"
        >
          {k}
        </kbd>
      ))}
    </span>
  );
}
