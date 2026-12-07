import type { ReactNode } from 'react';
import {
  ArrowClockwise as ArrowClockwiseIcon,
  CaretLeft as CaretLeftIcon,
  CaretRight as CaretRightIcon,
  SidebarSimple as SidebarSimpleIcon,
} from '@phosphor-icons/react';
import { cn } from '../lib/cn';
import {
  NavbarIconButton,
  type NavbarBreadcrumbItem,
  type NavbarSectionItem,
} from './Navbar';
import {
  SyncErrorIndicator,
  type SyncErrorIndicatorError,
} from './SyncErrorIndicator';
import { Tooltip } from './Tooltip';

function isDivider(item: NavbarSectionItem): item is { type: 'divider' } {
  return item.type === 'divider';
}

export interface DesktopTitlebarProps {
  brand: ReactNode;
  onBrandClick?: () => void;
  isMacWindowed: boolean;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  sidebarShortcut?: string;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onReload: () => void;
  onOpenCommandBar: () => void;
  commandShortcut?: string;
  breadcrumbs?: readonly NavbarBreadcrumbItem[];
  fallbackTitle?: string;
  leftItems?: readonly NavbarSectionItem[];
  leftSlot?: ReactNode;
  rightItems?: readonly NavbarSectionItem[];
  syncErrors?: readonly SyncErrorIndicatorError[];
  /**
   * When true, sidebar toggle, Back/Forward, and divider live inside DesktopSidebarHeader
   * so DesktopTitlebar starts cleanly at the left edge of the Center column.
   */
  hideNavigationCluster?: boolean;
}

function renderSectionItem(item: NavbarSectionItem, key: string) {
  if (isDivider(item)) {
    return <div key={key} className="mx-1 h-4 w-px shrink-0 bg-border" />;
  }
  return (
    <NavbarIconButton
      key={key}
      icon={item.icon}
      isActive={item.isActive}
      onClick={item.onClick}
      aria-label={item.tooltip}
      tooltip={item.tooltip}
      shortcut={item.shortcut}
      disabled={!!item.disabled}
      className={item.disabled ? 'cursor-not-allowed opacity-40' : undefined}
    />
  );
}

/**
 * Full-width top bar rendered only in the Tauri desktop app.
 * Replaces the content-column Navbar so there is a single unified header bar
 * with macOS traffic-light clearance, history navigation, and a command pill.
 */
export function DesktopTitlebar({
  brand,
  onBrandClick,
  isMacWindowed,
  isSidebarOpen,
  onToggleSidebar,
  sidebarShortcut,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  onReload,
  onOpenCommandBar,
  commandShortcut,
  breadcrumbs,
  fallbackTitle,
  leftItems = [],
  leftSlot,
  rightItems = [],
  syncErrors,
  hideNavigationCluster = false,
}: DesktopTitlebarProps) {
  return (
    <header
      data-desktop-drag-region
      className="flex h-[40px] w-full shrink-0 select-none items-center justify-between gap-base border-b border-border bg-secondary px-base"
    >
      {/* Left cluster: optional traffic-light clearance + nav controls + brand */}
      <div
        data-desktop-drag-region
        className={cn(
          'flex min-w-0 shrink-0 items-center gap-1 transition-[padding] duration-150',
          !hideNavigationCluster && isMacWindowed && 'pl-[68px]'
        )}
      >
        {!hideNavigationCluster && (
          <div className="flex items-center gap-1 animate-in fade-in-0 slide-in-from-left-2 duration-200 ease-out motion-reduce:animate-none">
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
                  'flex h-7 w-7 items-center justify-center rounded-sm text-low hover:bg-primary/60 hover:text-high transition-[transform,background-color,color] duration-150 ease-out active:scale-95 motion-reduce:transition-none',
                  isSidebarOpen && 'text-normal'
                )}
              >
                <SidebarSimpleIcon
                  className="size-icon-base"
                  weight={isSidebarOpen ? 'fill' : 'regular'}
                />
              </button>
            </Tooltip>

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

            <div className="mx-1.5 h-6 w-px shrink-0 bg-border" />
          </div>
        )}

        {onBrandClick ? (
          <button
            type="button"
            onClick={onBrandClick}
            className="flex shrink-0 items-center rounded-sm px-1 py-0.5 transition-[opacity,transform] duration-150 ease-out hover:opacity-90 active:scale-[0.98] motion-reduce:transition-none [&_img]:size-5 [&_[data-brand-wordmark]>span]:text-[13px]"
          >
            {brand}
          </button>
        ) : (
          <span className="flex shrink-0 items-center px-1 [&_img]:size-5 [&_[data-brand-wordmark]>span]:text-[13px]">
            {brand}
          </span>
        )}

        {leftItems.map((item, index) =>
          renderSectionItem(
            item,
            `left-${isDivider(item) ? 'divider' : item.id}-${index}`
          )
        )}
        {leftSlot}
      </div>

      {/* Center cluster: Breadcrumb + Command Palette pill */}
      <div
        data-desktop-drag-region
        className="flex min-w-0 flex-1 items-center justify-center px-base"
      >
        <div className="flex w-full max-w-[460px] min-w-0 items-center justify-between gap-2 rounded-md border border-border bg-primary/80 px-2.5 py-1 transition-[border-color,background-color,transform] duration-150 ease-out hover:border-low/60 active:scale-[0.99] motion-reduce:transition-none">
          {breadcrumbs && breadcrumbs.length > 0 ? (
            <div className="flex min-w-0 flex-1 items-center gap-1.5 truncate">
              {breadcrumbs.map((crumb, index) => {
                const isLast = index === breadcrumbs.length - 1;
                return (
                  <span
                    key={`${crumb.label}-${index}`}
                    className="flex min-w-0 items-center gap-1.5"
                  >
                    {index > 0 && (
                      <span className="shrink-0 select-none text-low/60">
                        /
                      </span>
                    )}
                    {crumb.onClick && !isLast ? (
                      <button
                        type="button"
                        onClick={crumb.onClick}
                        className="truncate text-base text-low transition-colors hover:text-high cursor-pointer"
                      >
                        {crumb.label}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onOpenCommandBar}
                        className={cn(
                          'truncate text-left text-base cursor-pointer',
                          isLast
                            ? 'font-medium text-high'
                            : 'text-low hover:text-high'
                        )}
                      >
                        {crumb.label}
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenCommandBar}
              className="min-w-0 flex-1 truncate text-left text-base text-low hover:text-normal cursor-pointer"
            >
              {fallbackTitle || 'HiveKanban'}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenCommandBar}
            aria-label="Open Command Bar"
            className="shrink-0 rounded border border-border bg-secondary px-1.5 py-0.5 font-ibm-plex-mono text-sm leading-none text-low hover:text-high cursor-pointer"
          >
            {commandShortcut ?? '⌘K'}
          </button>
        </div>
      </div>

      {/* Right cluster: Sync indicator + contextual workspace/global tools + Reload */}
      <div
        data-desktop-drag-region
        className="flex shrink-0 items-center justify-end gap-1"
      >
        <SyncErrorIndicator errors={syncErrors} />
        {rightItems.map((item, index) =>
          renderSectionItem(
            item,
            `right-${isDivider(item) ? 'divider' : item.id}-${index}`
          )
        )}
        <Tooltip content="Reload">
          <button
            type="button"
            onClick={onReload}
            aria-label="Reload"
            className="flex h-7 w-7 items-center justify-center rounded-sm text-low hover:bg-primary/60 hover:text-high transition-[transform,background-color,color] duration-150 ease-out active:scale-95 motion-reduce:transition-none"
          >
            <ArrowClockwiseIcon className="size-icon-base" />
          </button>
        </Tooltip>
      </div>
    </header>
  );
}
