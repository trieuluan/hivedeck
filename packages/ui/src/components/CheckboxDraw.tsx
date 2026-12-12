import { cn } from '../lib/cn';

export interface CheckboxDrawProps {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
  className?: string;
}

export function CheckboxDraw({
  checked,
  onChange,
  label,
  disabled = false,
  className,
}: CheckboxDrawProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={cn(
        'inline-flex items-center gap-2 text-left text-xs transition-colors',
        disabled && 'cursor-not-allowed opacity-50',
        className
      )}
    >
      <svg
        className="size-4 shrink-0"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden
      >
        <rect
          x="2"
          y="2"
          width="16"
          height="16"
          rx="4"
          stroke={checked ? 'hsl(var(--brand))' : 'currentColor'}
          strokeOpacity={checked ? 1 : 0.35}
          strokeWidth="1.5"
          fill={checked ? 'hsl(var(--brand))' : 'transparent'}
        />
        {checked && (
          <path
            d="M5.5 10.5L8.5 13.5L14.5 7"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="sen-check-draw"
          />
        )}
      </svg>
      {label && (
        <span className={cn(checked && 'text-low line-through')}>{label}</span>
      )}
    </button>
  );
}
