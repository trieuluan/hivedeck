import { useState, type ReactNode } from 'react';
import { cn } from '../lib/cn';

interface SparkBurst {
  id: number;
  x: number;
  y: number;
}

export interface ClickSparkProps {
  children: ReactNode;
  className?: string;
}

export function ClickSpark({ children, className }: ClickSparkProps) {
  const [bursts, setBursts] = useState<SparkBurst[]>([]);

  return (
    <span
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const id = Date.now() + Math.random();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        setBursts((prev) => [...prev, { id, x, y }]);
        window.setTimeout(() => {
          setBursts((prev) => prev.filter((b) => b.id !== id));
        }, 480);
      }}
      className={cn('relative inline-flex', className)}
    >
      {children}
      {bursts.map((burst) => (
        <span
          key={burst.id}
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-visible"
        >
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <span
              key={deg}
              className="sen-spark absolute h-2.5 w-0.5 rounded-full bg-brand"
              style={{
                left: burst.x,
                top: burst.y,
                ['--ang' as string]: `${deg}deg`,
              }}
            />
          ))}
        </span>
      ))}
    </span>
  );
}
