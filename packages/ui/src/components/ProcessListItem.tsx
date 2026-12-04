import {
  TerminalIcon,
  GearIcon,
  CodeIcon,
  GlobeIcon,
  StopIcon,
  XIcon,
} from '@phosphor-icons/react';
import { cn } from '../lib/cn';
import { RunningDots } from './RunningDots';

interface ProcessListItemProps {
  runReason: string;
  status: string;
  startedAt: string;
  labelOverride?: string;
  subtitle?: string;
  selected?: boolean;
  onClick?: () => void;
  onDismiss?: () => void;
  onStop?: () => void;
  className?: string;
}

function getRunReasonLabel(runReason: string): string {
  switch (runReason) {
    case 'codingagent':
      return 'Coding Agent';
    case 'setupscript':
      return 'Setup Script';
    case 'cleanupscript':
      return 'Cleanup Script';
    case 'archivescript':
      return 'Archive Script';
    case 'devserver':
      return 'Dev Server';
    default:
      return runReason;
  }
}

function getRunReasonIcon(runReason: string): typeof TerminalIcon {
  switch (runReason) {
    case 'codingagent':
      return CodeIcon;
    case 'setupscript':
    case 'cleanupscript':
    case 'archivescript':
      return GearIcon;
    case 'devserver':
      return GlobeIcon;
    default:
      return TerminalIcon;
  }
}

function getStatusColor(status: string): string {
  switch (status) {
    case 'running':
      return 'bg-info';
    case 'completed':
      return 'bg-success';
    case 'failed':
      return 'bg-destructive';
    case 'killed':
      return 'bg-low';
    default:
      return 'bg-low';
  }
}

function formatRelativeElapsed(dateString: string): string {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffSecs < 60) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  return `${diffDays}d ago`;
}

export function ProcessListItem({
  runReason,
  status,
  startedAt,
  labelOverride,
  subtitle,
  selected,
  onClick,
  onDismiss,
  onStop,
  className,
}: ProcessListItemProps) {
  const IconComponent = getRunReasonIcon(runReason);
  const label = labelOverride || getRunReasonLabel(runReason);
  const statusColor = getStatusColor(status);

  const isRunning = status === 'running';
  const hasHoverAction = (isRunning && Boolean(onStop)) || (!isRunning && Boolean(onDismiss));

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick?.();
        }
      }}
      title={subtitle ? `${label} · ${subtitle}` : label}
      className={cn(
        'group w-full h-[26px] flex items-center gap-half px-half rounded-sm text-left transition-colors cursor-pointer',
        selected ? 'bg-primary border border-border/80' : 'hover:bg-primary/50',
        className
      )}
    >
      <IconComponent
        className="size-icon-sm flex-shrink-0 text-low"
        weight="regular"
      />
      {isRunning ? (
        <RunningDots />
      ) : (
        <span
          className={cn('size-dot rounded-full flex-shrink-0', statusColor)}
          title={status}
        />
      )}
      <span
        className={cn(
          'text-sm truncate flex-1',
          selected ? 'text-high' : 'text-normal'
        )}
      >
        {label}
      </span>
      <span
        className={cn(
          'text-xs text-low flex-shrink-0',
          hasHoverAction && 'group-hover:hidden'
        )}
      >
        {formatRelativeElapsed(startedAt)}
      </span>
      {isRunning && onStop && (
        <button
          type="button"
          title="Dừng tiến trình"
          aria-label="Dừng tiến trình"
          onClick={(e) => {
            e.stopPropagation();
            onStop();
          }}
          className="hidden group-hover:inline-flex items-center justify-center rounded p-0.5 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 flex-shrink-0"
        >
          <StopIcon className="size-3.5" weight="fill" />
        </button>
      )}
      {!isRunning && onDismiss && (
        <button
          type="button"
          title="Xoá khỏi danh sách"
          aria-label="Xoá khỏi danh sách"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          className="hidden group-hover:inline-flex items-center justify-center rounded p-0.5 text-low hover:bg-primary hover:text-normal flex-shrink-0"
        >
          <XIcon className="size-3.5" weight="bold" />
        </button>
      )}
    </div>
  );
}
