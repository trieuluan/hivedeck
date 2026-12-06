import type { KeyboardEvent, ReactNode } from 'react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CaretDownIcon,
  CpuIcon,
  CheckCircleIcon,
  XCircleIcon,
  CircleNotchIcon,
} from '@phosphor-icons/react';
import { cn } from '../lib/cn';
import type { ToolStatusLike } from './ToolStatusDot';

export interface ChatSubagentResultLike {
  value?: unknown | null;
}

export interface ChatSubagentStepLike {
  id: string;
  kind: string;
  label: string;
  target?: string | null;
  status?: string | null;
}

export interface ChatSubagentEntryRenderProps {
  content: string;
  workspaceId?: string;
}

interface ChatSubagentEntryProps {
  description: string;
  subagentType?: string | null;
  result?: ChatSubagentResultLike | null;
  steps?: ChatSubagentStepLike[] | null;
  expanded?: boolean;
  onToggle?: () => void;
  onInspect?: () => void;
  className?: string;
  status?: ToolStatusLike;
  workspaceId?: string;
  renderMarkdown: (props: ChatSubagentEntryRenderProps) => ReactNode;
}

/**
 * Renders a collapsible subagent (Task tool) entry showing:
 * - Header with subagent type and description
 * - Expandable content showing the subagent's output/conversation
 */
export function ChatSubagentEntry({
  description,
  subagentType,
  result,
  steps,
  expanded = false,
  onToggle,
  onInspect,
  className,
  status,
  workspaceId,
  renderMarkdown,
}: ChatSubagentEntryProps) {
  const { t } = useTranslation('common');

  // Determine status icon - consistent with ToolStatusDot
  const StatusIcon = useMemo(() => {
    if (!status) return null;
    const statusType = status.status;

    // Map status to visual state (consistent with ToolStatusDot)
    const isSuccess = statusType === 'success';
    const isError =
      statusType === 'failed' ||
      statusType === 'denied' ||
      statusType === 'timed_out';
    const isPending =
      statusType === 'created' || statusType === 'pending_approval';

    if (isSuccess) {
      return (
        <CheckCircleIcon className="size-icon-xs text-success" weight="fill" />
      );
    }
    if (isError) {
      return <XCircleIcon className="size-icon-xs text-error" weight="fill" />;
    }
    if (isPending) {
      return <CircleNotchIcon className="size-icon-xs text-low animate-spin" />;
    }
    return null;
  }, [status]);

  // Determine if status is an error state (for styling)
  const isErrorStatus = useMemo(() => {
    if (!status) return false;
    return (
      status.status === 'failed' ||
      status.status === 'denied' ||
      status.status === 'timed_out'
    );
  }, [status]);

  // Format the subagent type for display
  const formattedType = useMemo(() => {
    if (!subagentType) return t('conversation.subagent.defaultType');
    // Capitalize first letter and format
    return subagentType.charAt(0).toUpperCase() + subagentType.slice(1);
  }, [subagentType, t]);

  // Extract the result content for display
  const resultContent = useMemo(() => {
    if (!result?.value) return null;

    // Handle both string and object values
    if (typeof result.value === 'string') {
      return result.value;
    }

    // For JSON results, stringify with formatting
    return JSON.stringify(result.value, null, 2);
  }, [result]);

  // Determine if we have content to show (description while running, or output when finished)
  const hasSteps = Boolean(steps && steps.length > 0);
  const lastStep = hasSteps ? steps![steps!.length - 1] : null;
  const isRunning =
    status?.status === 'created' || status?.status === 'pending_approval';
  const hasContent = Boolean(resultContent || description || hasSteps);
  const primaryAction = onInspect ?? onToggle;
  const isInteractive = Boolean(primaryAction && hasContent);
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isInteractive || event.target !== event.currentTarget) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    primaryAction?.();
  };

  return (
    <div
      className={cn(
        'rounded-sm border overflow-hidden transition-colors',
        isErrorStatus && 'border-error bg-error/5',
        status?.status === 'success' && 'border-success/40 bg-success/[0.03]',
        !isErrorStatus && status?.status !== 'success' && 'border-border bg-secondary/20',
        isInteractive && 'hover:border-high/30',
        className
      )}
    >
      {/* Header */}
      <div
        className={cn(
          'flex items-center px-double py-base gap-base',
          isErrorStatus && 'bg-error/10',
          status?.status === 'success' && 'bg-success/5',
          isInteractive && 'cursor-pointer'
        )}
        onClick={isInteractive ? primaryAction : undefined}
        onKeyDown={handleKeyDown}
        role={isInteractive ? 'button' : undefined}
        aria-expanded={!onInspect && isInteractive ? expanded : undefined}
        tabIndex={isInteractive ? 0 : undefined}
        data-scroll-anchor-target={isInteractive ? '' : undefined}
      >
        <span className="relative shrink-0">
          <CpuIcon className="size-icon-base text-low" />
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-base">
            <span className="text-xs font-medium text-low uppercase tracking-wide">
              {formattedType}
            </span>
            {StatusIcon}
            {hasSteps ? (
              <span className="text-[11px] text-low">
                · {steps!.length} bước
              </span>
            ) : isRunning ? (
              <span className="text-[11px] text-low">· Đang xử lý ngầm...</span>
            ) : resultContent ? (
              <span className="text-[11px] text-low">· Có kết quả</span>
            ) : null}
          </div>
          <span className="text-sm text-normal truncate block">
            {description}
          </span>
          {hasSteps && lastStep && (
            <span className="text-[11px] text-low truncate block mt-0.5 font-ibm-plex-mono">
              {lastStep.label}
              {lastStep.target ? `: ${lastStep.target}` : ''}
            </span>
          )}
        </div>
        {onInspect ? (
          <span className="text-xs text-brand shrink-0 font-medium">
            Xem chi tiết ›
          </span>
        ) : (
          isInteractive && (
            <CaretDownIcon
              className={cn(
                'size-icon-xs shrink-0 text-low transition-transform',
                !expanded && '-rotate-90'
              )}
            />
          )
        )}
      </div>

      {/* Expanded content - shows prompt/task description and subagent output */}
      {expanded && hasContent && (
        <div className="border-t p-double bg-panel/50 flex flex-col gap-double">
          {description && (
            <div className="text-sm text-normal whitespace-pre-wrap break-words">
              {description}
            </div>
          )}
          {resultContent && (
            <div>
              <div className="text-xs font-medium text-low pb-base uppercase tracking-wide">
                {t('conversation.output')}
              </div>
              <div className="prose prose-sm dark:prose-invert max-w-none">
                {renderMarkdown({ content: resultContent, workspaceId })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
