import { useEffect, useMemo, useState } from 'react';
import { ClockIcon, LightningIcon, XIcon } from '@phosphor-icons/react';
import { cn } from '../lib/cn';

export interface ScheduledWakeupBannerProps {
  wakeAt: string;
  scheduledAt: string;
  delaySeconds: number;
  reason: string;
  chainedHop?: number;
  maxChainedWakeups?: number;
  isSessionIdle: boolean;
  isFiring?: boolean;
  isCancelling?: boolean;
  onFireNow: () => void;
  onCancel: () => void;
  isVietnamese?: boolean;
  className?: string;
}

function formatRemaining(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatWakeupTargetClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function ScheduledWakeupBanner({
  wakeAt,
  scheduledAt,
  delaySeconds,
  reason,
  chainedHop,
  maxChainedWakeups = 12,
  isSessionIdle,
  isFiring = false,
  isCancelling = false,
  onFireNow,
  onCancel,
  isVietnamese = false,
  className,
}: ScheduledWakeupBannerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [wakeAt]);

  const wakeMs = useMemo(() => new Date(wakeAt).getTime(), [wakeAt]);
  const scheduledMs = useMemo(
    () => new Date(scheduledAt).getTime(),
    [scheduledAt]
  );

  const msRemaining = Number.isFinite(wakeMs) ? Math.max(0, wakeMs - nowMs) : 0;
  const totalMs =
    Number.isFinite(wakeMs) &&
    Number.isFinite(scheduledMs) &&
    wakeMs > scheduledMs
      ? wakeMs - scheduledMs
      : Math.max(1, delaySeconds * 1000);
  const elapsedPct = Math.min(
    100,
    Math.max(4, Math.round(((totalMs - msRemaining) / totalMs) * 100))
  );
  const targetClock = formatWakeupTargetClock(wakeAt);
  const remainingText = formatRemaining(msRemaining);
  const isDue = msRemaining === 0;
  const busy = isFiring || isCancelling;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'border-b border-brand/25 bg-brand/[0.07] text-normal',
        className
      )}
    >
      <div className="h-[2px] w-full overflow-hidden bg-secondary">
        <div
          className="h-full bg-brand transition-[width] duration-500 motion-reduce:transition-none"
          style={{ width: `${elapsedPct}%` }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-double py-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex shrink-0 items-center gap-1.5 font-ibm-plex-mono text-xs font-semibold tabular-nums text-brand">
            <ClockIcon className="size-3.5 shrink-0" weight="bold" />
            {isDue ? (
              <span>
                {isVietnamese
                  ? `Đang đánh thức · ${targetClock}`
                  : `Waking now · ${targetClock}`}
              </span>
            ) : (
              <span>
                {isVietnamese
                  ? `Còn ${remainingText} · ${targetClock}`
                  : `In ${remainingText} · ${targetClock}`}
              </span>
            )}
          </span>

          <span
            title={reason}
            className="min-w-0 truncate text-xs text-high/95"
          >
            {reason}
          </span>

          {typeof chainedHop === 'number' && chainedHop > 1 && (
            <span className="shrink-0 rounded border border-border bg-secondary px-1.5 py-0.5 font-ibm-plex-mono text-xs text-low">
              {chainedHop}/{maxChainedWakeups}
            </span>
          )}

          {isSessionIdle && (
            <span className="hidden shrink-0 rounded border border-border bg-secondary/80 px-1.5 py-0.5 text-xs text-low sm:inline-flex">
              {isVietnamese
                ? 'Idle · Vẫn nhận tin nhắn'
                : 'Idle · You can still chat'}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={onFireNow}
            className="inline-flex cursor-pointer items-center gap-1 rounded bg-brand px-2.5 py-1 text-xs font-medium text-on-brand transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
          >
            <LightningIcon className="size-3.5 shrink-0" weight="bold" />
            <span>
              {isFiring
                ? isVietnamese
                  ? 'Đang gọi…'
                  : 'Waking…'
                : isVietnamese
                  ? 'Đánh thức ngay'
                  : 'Wake now'}
            </span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-secondary px-2 py-1 text-xs font-medium text-normal transition-colors hover:bg-panel hover:text-high focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
          >
            <XIcon className="size-3.5 shrink-0" weight="bold" />
            <span>{isVietnamese ? 'Huỷ hẹn' : 'Cancel'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
