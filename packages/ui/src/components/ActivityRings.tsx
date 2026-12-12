import { cn } from '../lib/cn';

export interface ActivityRingItem {
  label: string;
  pct: number;
  color: string;
}

export interface ActivityRingsProps {
  rings: readonly ActivityRingItem[];
  size?: number;
  className?: string;
}

export function ActivityRings({
  rings,
  size = 56,
  className,
}: ActivityRingsProps) {
  const radii = [24, 17, 10];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 60 60"
      className={cn('shrink-0 -rotate-90', className)}
      aria-hidden
    >
      {rings.slice(0, 3).map((ring, idx) => {
        const r = radii[idx] ?? 10;
        const c = 2 * Math.PI * r;
        const pct = Math.max(0, Math.min(100, ring.pct));
        const offset = c * (1 - pct / 100);
        return (
          <g key={ring.label}>
            <circle
              cx="30"
              cy="30"
              r={r}
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.14"
              strokeWidth="4.5"
            />
            <circle
              cx="30"
              cy="30"
              r={r}
              fill="none"
              stroke={ring.color}
              strokeWidth="4.5"
              strokeDasharray={c}
              strokeDashoffset={offset}
              strokeLinecap="round"
              className="transition-[stroke-dashoffset] duration-300 ease-out"
            />
          </g>
        );
      })}
    </svg>
  );
}
