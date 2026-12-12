import { useRef, useState, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface CompareSliderProps {
  before: ReactNode;
  after: ReactNode;
  beforeLabel?: string;
  afterLabel?: string;
  initialPosition?: number;
  className?: string;
}

export function CompareSlider({
  before,
  after,
  beforeLabel = 'Trước',
  afterLabel = 'Sau',
  initialPosition = 50,
  className,
}: CompareSliderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(Math.max(5, Math.min(95, initialPosition)));

  const updateFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPos(Math.max(5, Math.min(95, Math.round(pct))));
  };

  return (
    <div className={cn('space-y-2', className)}>
      <div
        ref={containerRef}
        onPointerMove={(e) => {
          if (e.buttons === 1) updateFromClientX(e.clientX);
        }}
        onPointerDown={(e) => updateFromClientX(e.clientX)}
        className="relative overflow-hidden rounded-lg border border-border bg-secondary select-none cursor-ew-resize"
      >
        <div className="relative w-full">
          {after}
          <span className="pointer-events-none absolute right-2 top-2 rounded bg-primary/85 px-1.5 py-0.5 text-[10px] font-medium text-high border border-border">
            {afterLabel}
          </span>
        </div>

        <div
          className="absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
        >
          {before}
          <span className="pointer-events-none absolute left-2 top-2 rounded bg-primary/85 px-1.5 py-0.5 text-[10px] font-medium text-normal border border-border">
            {beforeLabel}
          </span>
        </div>

        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-brand"
          style={{ left: `${pos}%` }}
        >
          <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full bg-brand text-[11px] font-bold text-on-brand shadow">
            ↔
          </div>
        </div>
      </div>

      <input
        type="range"
        min={5}
        max={95}
        value={pos}
        onChange={(e) => setPos(Number(e.target.value))}
        aria-label="Tỷ lệ so sánh Trước và Sau"
        className="w-full accent-brand"
      />
    </div>
  );
}
