import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

const KEY_STEP = 0.02;

/**
 * Two panes side by side with a draggable divider. `size` is the right pane's share of the
 * width (0–1). While `collapsed`, the right pane shrinks to `railWidth` px and the divider hides.
 * Drag, arrow keys or double-click (reset) change the size; `onSize` fires when a change ends.
 */
export function SplitView({
  left,
  right,
  size,
  onSize,
  defaultSize,
  minLeft = 360,
  minRight = 360,
  collapsed = false,
  railWidth = 48,
  label = 'Resize panes',
  className,
}: {
  left: ReactNode;
  right: ReactNode;
  size: number;
  onSize: (size: number) => void;
  defaultSize: number;
  minLeft?: number;
  minRight?: number;
  collapsed?: boolean;
  railWidth?: number;
  label?: string;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const current = drag ?? size;

  const clamp = (v: number) => {
    const w = box.current?.getBoundingClientRect().width ?? 0;
    if (w <= minLeft + minRight) return 0.5;
    return Math.min(1 - minLeft / w, Math.max(minRight / w, v));
  };

  const fromPointer = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return clamp((r.right - e.clientX) / r.width);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection; also blocks default focus, so focus by hand
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(fromPointer(e));
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag !== null) setDrag(fromPointer(e));
  };
  const onPointerUp = () => {
    if (drag === null) return;
    onSize(drag);
    setDrag(null);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: KEY_STEP, ArrowRight: -KEY_STEP }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    onSize(clamp(current + step));
  };

  return (
    <div ref={box} className={cn('relative flex min-h-0 min-w-0 flex-1', className)}>
      <div className="flex min-w-0 flex-1 flex-col" style={{ minWidth: collapsed ? undefined : minLeft }}>
        {left}
      </div>

      {!collapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round((1 - current) * 100)}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
          onDoubleClick={() => onSize(clamp(defaultSize))}
          className="group relative z-10 -mx-1 w-2 shrink-0 cursor-col-resize touch-none outline-none"
        >
          <div
            className={cn(
              'mx-auto h-full w-px bg-line transition-colors duration-150',
              'group-hover:bg-accent/50 group-focus-visible:bg-accent',
              drag !== null && 'bg-accent',
            )}
          />
        </div>
      )}

      <div
        className={cn(
          'flex min-w-0 shrink-0 flex-col',
          drag === null && 'transition-[flex-basis] duration-200 ease-[var(--ease-out-soft)]',
        )}
        style={
          collapsed
            ? { flexBasis: railWidth }
            : { flexBasis: `${current * 100}%`, maxWidth: `calc(100% - ${minLeft}px)` }
        }
      >
        {right}
      </div>

      {/* Keep the cursor and stop text selection everywhere while dragging. */}
      {drag !== null && <div className="fixed inset-0 z-50 cursor-col-resize" />}
    </div>
  );
}
