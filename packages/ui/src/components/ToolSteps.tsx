import { useId, useState, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface ToolStepItem {
  id: string;
  label: ReactNode;
  status: 'done' | 'running' | 'failed';
  meta?: ReactNode;
}

export interface ToolStepsProps {
  steps: readonly ToolStepItem[];
  title?: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}

export function ToolSteps({
  steps,
  title,
  defaultOpen = false,
  className,
}: ToolStepsProps) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();

  if (steps.length === 0) return null;

  return (
    <div className={cn('text-xs', className)}>
      {title && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={contentId}
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 text-low transition-colors hover:text-high"
        >
          <span>{title}</span>
          <span className="font-ibm-plex-mono text-[10px]">
            {open ? '▾' : '▸'}
          </span>
        </button>
      )}
      {open && (
        <div
          id={contentId}
          className="mt-1.5 space-y-1 border-l border-border pl-2.5"
        >
          {steps.map((step) => (
            <div
              key={step.id}
              className="flex items-center justify-between gap-2"
            >
              <span
                className={cn(
                  'inline-flex min-w-0 items-center gap-1.5 truncate',
                  step.status === 'running'
                    ? 'text-brand'
                    : step.status === 'failed'
                      ? 'text-error'
                      : 'text-normal'
                )}
              >
                <span aria-hidden className="shrink-0 font-ibm-plex-mono">
                  {step.status === 'done'
                    ? '✓'
                    : step.status === 'failed'
                      ? '✕'
                      : '●'}
                </span>
                <span className="truncate">{step.label}</span>
              </span>
              {step.meta && (
                <span className="shrink-0 font-ibm-plex-mono text-[10px] text-low">
                  {step.meta}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
