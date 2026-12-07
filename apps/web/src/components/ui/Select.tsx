import { Select as S } from 'radix-ui';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
}

export function Select({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  ariaLabel,
  className,
}: {
  value?: string;
  onChange: (v: string) => void;
  options: SelectOption[];
  placeholder?: string;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <S.Root value={value} onValueChange={onChange}>
      <S.Trigger
        aria-label={ariaLabel}
        className={cn(
          'inline-flex h-10 min-w-48 cursor-pointer items-center justify-between gap-3 rounded-control border border-line bg-raised px-3.5 text-sm text-fg',
          'transition-colors hover:border-line-strong data-[placeholder]:text-muted',
          className,
        )}
      >
        <S.Value placeholder={placeholder} />
        <S.Icon>
          <ChevronDown size={16} className="text-muted" />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content
          position="popper"
          sideOffset={6}
          className="z-50 max-h-72 min-w-[var(--radix-select-trigger-width)] animate-fade-in overflow-hidden rounded-xl border border-line-strong bg-raised p-1 shadow-overlay"
        >
          <S.Viewport>
            {options.map((o) => (
              <S.Item
                key={o.value}
                value={o.value}
                className="relative flex cursor-pointer select-none items-center justify-between gap-4 rounded-lg py-2 pl-3 pr-8 text-sm text-fg outline-none data-[highlighted]:bg-hover"
              >
                <S.ItemText>{o.label}</S.ItemText>
                {o.hint && <span className="text-xs text-muted">{o.hint}</span>}
                <S.ItemIndicator className="absolute right-2.5">
                  <Check size={14} className="text-accent" />
                </S.ItemIndicator>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
