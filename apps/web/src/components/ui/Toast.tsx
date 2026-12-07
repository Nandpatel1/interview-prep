import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Toast as T } from 'radix-ui';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/cn';

type Tone = 'info' | 'success' | 'warning' | 'danger';
interface ToastItem {
  id: number;
  tone: Tone;
  title: string;
  description?: string;
}
type ToastInput = Omit<ToastItem, 'id' | 'tone'> & { tone?: Tone };

const ToastContext = createContext<((t: ToastInput) => void) | null>(null);

const icons: Record<Tone, ReactNode> = {
  info: <Info size={16} className="text-accent" />,
  success: <CheckCircle2 size={16} className="text-success" />,
  warning: <AlertTriangle size={16} className="text-warning" />,
  danger: <XCircle size={16} className="text-danger" />,
};

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((t: ToastInput) => {
    setItems((xs) => [
      ...xs,
      { id: nextId++, tone: t.tone ?? 'info', title: t.title, description: t.description },
    ]);
  }, []);
  const remove = (id: number) => setItems((xs) => xs.filter((x) => x.id !== id));

  return (
    <ToastContext.Provider value={push}>
      <T.Provider swipeDirection="right" duration={4500}>
        {children}
        {items.map((t) => (
          <T.Root
            key={t.id}
            onOpenChange={(open) => !open && remove(t.id)}
            className={cn(
              'flex animate-slide-up items-start gap-3 rounded-xl border border-line-strong bg-raised p-4 shadow-overlay',
              'data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[state=closed]:opacity-0 data-[state=closed]:transition-opacity',
            )}
          >
            <span className="mt-0.5">{icons[t.tone]}</span>
            <div className="min-w-0 flex-1">
              <T.Title className="text-sm font-medium text-fg">{t.title}</T.Title>
              {t.description && (
                <T.Description className="mt-1 text-[13px] text-muted">{t.description}</T.Description>
              )}
            </div>
            <T.Close aria-label="Dismiss" className="cursor-pointer rounded p-0.5 text-muted hover:text-fg">
              <X size={14} />
            </T.Close>
          </T.Root>
        ))}
        <T.Viewport className="fixed bottom-6 right-6 z-[60] flex w-[360px] max-w-[calc(100vw-48px)] flex-col gap-2.5 outline-none" />
      </T.Provider>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const push = useContext(ToastContext);
  if (!push) throw new Error('useToast must be used inside <ToastProvider>');
  return useMemo(() => ({ show: push }), [push]);
}
