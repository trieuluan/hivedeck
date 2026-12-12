import { cn } from '../lib/cn';

export interface ThinkingIndicatorProps {
  label?: string;
  className?: string;
  barClassName?: string;
}

export function ThinkingIndicator({
  label,
  className,
  barClassName,
}: ThinkingIndicatorProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 text-xs text-normal',
        className
      )}
    >
      <span aria-hidden className="inline-flex h-3.5 items-end gap-0.5">
        <span
          className={cn(
            'sen-bar-1 h-2 w-0.5 rounded-full bg-brand',
            barClassName
          )}
        />
        <span
          className={cn(
            'sen-bar-2 h-3.5 w-0.5 rounded-full bg-brand',
            barClassName
          )}
        />
        <span
          className={cn(
            'sen-bar-3 h-2.5 w-0.5 rounded-full bg-brand',
            barClassName
          )}
        />
      </span>
      {label && <span className="truncate">{label}</span>}
    </span>
  );
}
