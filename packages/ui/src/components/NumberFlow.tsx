import { cn } from '../lib/cn';

export interface NumberFlowProps {
  value: number | string;
  className?: string;
}

export function NumberFlow({ value, className }: NumberFlowProps) {
  const str = String(value);
  return (
    <span className={cn('inline-flex tabular-nums', className)}>
      {str.split('').map((ch, idx) => (
        <span key={`${idx}-${ch}`} className="sen-digit inline-block">
          {ch}
        </span>
      ))}
    </span>
  );
}
