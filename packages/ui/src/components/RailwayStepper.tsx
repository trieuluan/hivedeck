import { cn } from '../lib/cn';

export interface RailwayStepperProps {
  stages: readonly string[];
  activeIndex: number;
  onSelectStage?: (index: number) => void;
  className?: string;
}

export function RailwayStepper({
  stages,
  activeIndex,
  onSelectStage,
  className,
}: RailwayStepperProps) {
  if (stages.length === 0) return null;
  const clamped = Math.max(0, Math.min(stages.length - 1, activeIndex));
  const pct = stages.length > 1 ? (clamped / (stages.length - 1)) * 100 : 0;

  return (
    <div
      className={cn(
        'relative flex items-center justify-between pt-1.5 text-[10px]',
        className
      )}
    >
      <div
        aria-hidden
        className="absolute left-2.5 right-2.5 top-[13px] h-0.5 bg-border"
      />
      <div
        aria-hidden
        className="absolute left-2.5 top-[13px] h-0.5 bg-brand transition-[width] duration-300 ease-out motion-reduce:transition-none"
        style={{ width: `calc(${pct}% - 10px)` }}
      />
      {stages.map((stage, idx) => {
        const passed = idx <= clamped;
        const current = idx === clamped;
        const Comp = onSelectStage ? 'button' : 'div';
        return (
          <Comp
            key={`${stage}-${idx}`}
            {...(onSelectStage
              ? {
                  type: 'button' as const,
                  onClick: () => onSelectStage(idx),
                }
              : {})}
            className="relative z-10 flex flex-col items-center gap-0.5"
          >
            <span
              className={cn(
                'size-3 rounded-full border-2 transition-transform duration-200',
                current
                  ? 'scale-110 border-brand bg-brand'
                  : passed
                    ? 'border-brand bg-primary'
                    : 'border-border bg-primary'
              )}
            />
            <span
              className={cn(
                'max-w-[56px] truncate',
                current ? 'font-semibold text-brand' : 'text-low'
              )}
            >
              {stage}
            </span>
          </Comp>
        );
      })}
    </div>
  );
}
