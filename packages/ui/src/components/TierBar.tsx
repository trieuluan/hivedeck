import { cn } from '../lib/cn';

export interface TierBarSegment {
  label: string;
  pct: number;
  tone?: 'success' | 'warning' | 'error' | 'brand';
}

export interface TierBarProps {
  segments: readonly TierBarSegment[];
  className?: string;
}

export function TierBar({ segments, className }: TierBarProps) {
  const toneClass = (tone?: TierBarSegment['tone']) => {
    switch (tone) {
      case 'warning':
        return 'bg-amber-400';
      case 'error':
        return 'bg-rose-400';
      case 'brand':
        return 'bg-brand';
      case 'success':
      default:
        return 'bg-emerald-400';
    }
  };

  return (
    <div
      className={cn(
        'flex h-2.5 w-full overflow-hidden rounded-full border border-border bg-secondary',
        className
      )}
    >
      {segments.map((seg) => (
        <div
          key={seg.label}
          title={`${seg.label}: ${seg.pct}%`}
          className={cn(
            'h-full transition-[width] duration-300 ease-out',
            toneClass(seg.tone)
          )}
          style={{ width: `${Math.max(0, Math.min(100, seg.pct))}%` }}
        />
      ))}
    </div>
  );
}
