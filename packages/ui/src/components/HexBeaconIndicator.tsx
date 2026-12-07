import { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/cn';

const PING_FLASH_DURATION_MS = 700;

export interface HexBeaconIndicatorProps {
  /** Monotonic heartbeat counter from `NormalizedEntryType::Heartbeat`. */
  heartbeatCount?: number;
  /** True when the agent has gone silent beyond the stale threshold. */
  stale?: boolean;
  className?: string;
}

/**
 * HiveKanban's signature 2A + 2C "Hex Beacon Sonar" live status indicator.
 * Shows a calm rotating dashed hexagon shell around a breathing core while
 * working, and fires an emerald-to-gold hexagonal sonar wave whenever a
 * heartbeat / keep_alive increment arrives.
 */
export function HexBeaconIndicator({
  heartbeatCount = 0,
  stale = false,
  className,
}: HexBeaconIndicatorProps) {
  const prevCountRef = useRef(heartbeatCount);
  const [pingTick, setPingTick] = useState(0);
  const [isPinging, setIsPinging] = useState(false);

  useEffect(() => {
    if (heartbeatCount <= prevCountRef.current) {
      prevCountRef.current = heartbeatCount;
      return;
    }

    prevCountRef.current = heartbeatCount;
    setPingTick((n) => n + 1);
    setIsPinging(true);

    const timer = window.setTimeout(() => {
      setIsPinging(false);
    }, PING_FLASH_DURATION_MS);

    return () => window.clearTimeout(timer);
  }, [heartbeatCount]);

  return (
    <span
      aria-hidden="true"
      data-testid="hex-beacon-indicator"
      data-pinging={isPinging ? 'true' : 'false'}
      data-stale={stale ? 'true' : 'false'}
      className={cn(
        'hd-hex-beacon relative inline-flex size-4 shrink-0 items-center justify-center overflow-visible',
        isPinging && 'is-ping',
        stale && 'is-stale',
        className
      )}
    >
      <svg
        className="size-full overflow-visible"
        viewBox="0 0 18 18"
        fill="none"
      >
        <polygon
          key={pingTick}
          className="hd-hex-sonar-burst"
          points="9,1.8 15.2,5.4 15.2,12.6 9,16.2 2.8,12.6 2.8,5.4"
          strokeLinejoin="round"
        />
        <g className="hd-hex-ring-spin">
          <polygon
            className="hd-hex-shell"
            points="9,2.1 15,5.55 15,12.45 9,15.9 3,12.45 3,5.55"
            strokeWidth="1.3"
            strokeDasharray="4.2 2.4"
            strokeLinejoin="round"
          />
        </g>
        <polygon
          className="hd-hex-core"
          points="9,5.6 11.9,7.3 11.9,10.7 9,12.4 6.1,10.7 6.1,7.3"
        />
      </svg>
    </span>
  );
}
