import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface LighthouseBeamProps {
  active?: boolean;
  children: ReactNode;
  className?: string;
}

export function LighthouseBeam({
  active = false,
  children,
  className,
}: LighthouseBeamProps) {
  return (
    <div
      className={cn(
        'relative flex items-center justify-center overflow-hidden',
        className
      )}
    >
      {active && (
        <span
          aria-hidden
          className="sen-beam-sweep pointer-events-none absolute -top-3 h-7 w-7 rounded-full bg-gradient-to-t from-brand/45 to-transparent"
        />
      )}
      <span className="relative z-10 flex items-center justify-center">
        {children}
      </span>
    </div>
  );
}
