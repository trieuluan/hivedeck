import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { cn } from '../lib/cn';

export interface AnimatedTabItem {
  id: string;
  label: ReactNode;
  title?: string;
  disabled?: boolean;
  ariaCurrent?: 'page' | 'step' | 'true' | undefined;
}

export interface AnimatedTabsProps {
  items: readonly AnimatedTabItem[];
  activeId: string | null;
  onSelect: (id: string) => void;
  className?: string;
  pillClassName?: string;
  tabClassName?: string;
  activeTabClassName?: string;
  inactiveTabClassName?: string;
}

export function AnimatedTabs({
  items,
  activeId,
  onSelect,
  className,
  pillClassName,
  tabClassName,
  activeTabClassName,
  inactiveTabClassName,
}: AnimatedTabsProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [pillRect, setPillRect] = useState<{
    left: number;
    width: number;
  } | null>(null);

  const measure = useCallback(() => {
    if (!activeId) {
      setPillRect(null);
      return;
    }
    const btn = btnRefs.current.get(activeId);
    if (!btn) {
      setPillRect(null);
      return;
    }
    setPillRect({
      left: btn.offsetLeft,
      width: btn.offsetWidth,
    });
  }, [activeId]);

  useLayoutEffect(() => {
    measure();
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(track);
    return () => observer.disconnect();
  }, [measure, items]);

  return (
    <div
      ref={trackRef}
      className={cn('relative flex items-center gap-1', className)}
    >
      {pillRect && (
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute top-0 bottom-0 rounded-md border border-brand/60 bg-brand/15 transition-[left,width] duration-200 ease-out motion-reduce:transition-none',
            pillClassName
          )}
          style={{ left: pillRect.left, width: pillRect.width }}
        />
      )}
      {items.map((item) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            ref={(el) => {
              if (el) btnRefs.current.set(item.id, el);
              else btnRefs.current.delete(item.id);
            }}
            type="button"
            disabled={item.disabled}
            onClick={() => onSelect(item.id)}
            title={item.title}
            aria-current={item.ariaCurrent ?? (isActive ? 'page' : undefined)}
            className={cn(
              'relative z-10 inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors',
              tabClassName,
              isActive
                ? cn('font-medium text-high', activeTabClassName)
                : cn(
                    'text-normal hover:bg-primary/60 hover:text-high',
                    inactiveTabClassName
                  )
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
