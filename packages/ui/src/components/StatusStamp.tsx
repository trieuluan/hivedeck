import { cn } from '../lib/cn';

export interface StatusStampProps {
  label: string;
  tone?: 'success' | 'warning' | 'brand';
  className?: string;
}

export function StatusStamp({
  label,
  tone = 'success',
  className,
}: StatusStampProps) {
  const toneCls =
    tone === 'warning'
      ? 'border-warning text-warning'
      : tone === 'brand'
        ? 'border-brand text-brand'
        : 'border-success text-success';

  return (
    <span
      className={cn(
        'sen-stamp inline-block rounded border-2 px-1.5 py-0.5 font-ibm-plex-mono text-[10px] font-bold uppercase tracking-wider',
        toneCls,
        className
      )}
    >
      {label}
    </span>
  );
}
