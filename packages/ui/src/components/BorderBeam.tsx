import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface BorderBeamProps {
  active?: boolean;
  tone?: 'warning' | 'brand';
  children: ReactNode;
  className?: string;
  innerClassName?: string;
}

export function BorderBeam({
  active = true,
  tone = 'warning',
  children,
  className,
  innerClassName,
}: BorderBeamProps) {
  if (!active) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div
      className={cn(
        'sen-border-beam rounded-lg p-[1.5px]',
        tone === 'brand' && 'sen-border-beam-brand',
        className
      )}
    >
      <div
        className={cn(
          'sen-border-beam-inner rounded-[calc(theme(borderRadius.lg)-1.5px)] bg-primary',
          innerClassName
        )}
      >
        {children}
      </div>
    </div>
  );
}
