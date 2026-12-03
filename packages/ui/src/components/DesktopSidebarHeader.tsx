import {
  CaretLeft as CaretLeftIcon,
  CaretRight as CaretRightIcon,
  SidebarSimple as SidebarSimpleIcon,
} from '@phosphor-icons/react';
import { cn } from '../lib/cn';
import { Tooltip } from './Tooltip';

export interface DesktopSidebarHeaderProps {
  isMacWindowed: boolean;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  sidebarShortcut?: string;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  className?: string;
}

/**
 * Top 40px header sitting inside the 304px Left Sidebar column so its border-b
 * aligns with the desktop horizon and Back/Forward buttons hug the x=304px divider.
 */
export function DesktopSidebarHeader({
  isMacWindowed,
  isSidebarOpen,
  onToggleSidebar,
  sidebarShortcut,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  className,
}: DesktopSidebarHeaderProps) {
  return (
    <div
      data-desktop-drag-region
      className={cn(
        'flex h-[40px] w-full shrink-0 select-none items-center justify-between border-b border-border bg-secondary pr-2 transition-[padding] duration-150',
        isMacWindowed ? 'pl-[80px]' : 'pl-3',
        className
      )}
    >
      <Tooltip
        content={isSidebarOpen ? 'Hide Sidebar' : 'Show Sidebar'}
        shortcut={sidebarShortcut}
      >
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={isSidebarOpen ? 'Hide Sidebar' : 'Show Sidebar'}
          aria-pressed={isSidebarOpen}
          className={cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-low hover:bg-primary/60 hover:text-high transition-[transform,background-color,color] duration-150 ease-out active:scale-95 motion-reduce:transition-none',
            isSidebarOpen && 'text-normal'
          )}
        >
          <SidebarSimpleIcon
            className="size-icon-base"
            weight={isSidebarOpen ? 'fill' : 'regular'}
          />
        </button>
      </Tooltip>

      <div data-desktop-drag-region className="h-full flex-1 min-w-2" />

      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Tooltip content="Back">
          <button
            type="button"
            onClick={onGoBack}
            disabled={!canGoBack}
            aria-label="Back"
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-sm text-low hover:bg-primary/60 hover:text-high transition-[transform,background-color,color] duration-150 ease-out active:scale-95 disabled:active:scale-100 motion-reduce:transition-none',
              !canGoBack &&
                'cursor-not-allowed opacity-35 hover:bg-transparent hover:text-low'
            )}
          >
            <CaretLeftIcon className="size-icon-sm" weight="bold" />
          </button>
        </Tooltip>

        <Tooltip content="Forward">
          <button
            type="button"
            onClick={onGoForward}
            disabled={!canGoForward}
            aria-label="Forward"
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-sm text-low hover:bg-primary/60 hover:text-high transition-[transform,background-color,color] duration-150 ease-out active:scale-95 disabled:active:scale-100 motion-reduce:transition-none',
              !canGoForward &&
                'cursor-not-allowed opacity-35 hover:bg-transparent hover:text-low'
            )}
          >
            <CaretRightIcon className="size-icon-sm" weight="bold" />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
