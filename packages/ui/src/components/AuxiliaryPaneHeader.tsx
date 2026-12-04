import { useEffect, useRef, useState } from 'react';
import {
  ArrowsInSimpleIcon,
  ArrowsOutSimpleIcon,
  CheckIcon,
  CodeIcon,
  FileTextIcon,
  FolderOpenIcon,
  GitBranchIcon,
  GitDiffIcon,
  GlobeIcon,
  ImageIcon,
  LightningIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  SidebarSimpleIcon,
  SpinnerIcon,
  TerminalWindowIcon,
  WarningCircleIcon,
  XIcon,
} from '@phosphor-icons/react';
import { cn } from '../lib/cn';
import { Tooltip } from './Tooltip';

export type AuxiliaryPaneTabId =
  | 'preview'
  | 'changes'
  | 'artifacts'
  | 'logs'
  | 'git'
  | 'inspector';

export interface AuxiliaryInspectorTabItem {
  id: string;
  title: string;
  iconKind: 'doc' | 'image' | 'code';
}

export interface AuxiliaryBrowserTabItem {
  id: string;
  url: string;
  title: string;
  isLoading?: boolean;
  agentControlled?: boolean;
}

export interface AuxiliaryGitPillState {
  branchName: string;
  shortSha?: string | null;
  uncommittedCount?: number;
  status: 'merged' | 'approved' | 'needs_approval' | 'dirty' | 'clean';
  isDirectFolder?: boolean;
  approving?: boolean;
  approveLabel?: string;
  approveTitle?: string;
  approvedLabel?: string;
  onApprove?: () => void;
  onOpenGitTab?: () => void;
}

export interface AuxiliaryPaneHeaderProps {
  openTabs: AuxiliaryPaneTabId[];
  activeMode: AuxiliaryPaneTabId;
  hiddenTabIds?: AuxiliaryPaneTabId[];
  onSelectMode: (mode: AuxiliaryPaneTabId) => void;
  onOpenTab: (mode: AuxiliaryPaneTabId) => void;
  onCloseTab: (mode: AuxiliaryPaneTabId) => void;
  browserTabs?: AuxiliaryBrowserTabItem[];
  activeBrowserTabId?: string | null;
  onSelectBrowserTab?: (tabId: string) => void;
  onCloseBrowserTab?: (tabId: string) => void;
  inspectorTabs?: AuxiliaryInspectorTabItem[];
  activeInspectorTabId?: string | null;
  onSelectInspectorTab?: (tabId: string) => void;
  onCloseInspectorTab?: (tabId: string) => void;
  onLaunchBrowserUrl?: (url: string) => void;
  autoDetectedUrl?: string | null;
  diffCount?: number;
  artifactsCount?: number;
  browserErrorCount?: number;
  gitPill?: AuxiliaryGitPillState;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  onClose: () => void;
  isDesktopDragEnabled?: boolean;
  showTrafficLightClearance?: boolean;
  onToggleLeftSidebar?: () => void;
  leftSidebarShortcut?: string;
  className?: string;
}

interface TabDef {
  id: AuxiliaryPaneTabId;
  label: string;
  menuLabel: string;
  icon: typeof GlobeIcon;
}

const TABS: TabDef[] = [
  {
    id: 'preview',
    label: 'Browser',
    menuLabel: 'Tab Browser mới (Chromium 120fps)',
    icon: GlobeIcon,
  },
  {
    id: 'changes',
    label: 'Changes',
    menuLabel: 'Changes (Diff)',
    icon: GitDiffIcon,
  },
  {
    id: 'artifacts',
    label: 'Artifacts',
    menuLabel: 'Artifacts',
    icon: ImageIcon,
  },
  {
    id: 'logs',
    label: 'Tasks',
    menuLabel: 'Tasks & Terminal',
    icon: TerminalWindowIcon,
  },
  {
    id: 'git',
    label: 'Git',
    menuLabel: 'Git & Notes',
    icon: GitBranchIcon,
  },
];

const TAB_BY_ID: Record<Exclude<AuxiliaryPaneTabId, 'inspector'>, TabDef> = {
  preview: TABS[0],
  changes: TABS[1],
  artifacts: TABS[2],
  logs: TABS[3],
  git: TABS[4],
};

export function AuxiliaryPaneHeader({
  openTabs,
  activeMode,
  hiddenTabIds,
  onSelectMode,
  onOpenTab,
  onCloseTab,
  browserTabs,
  activeBrowserTabId,
  onSelectBrowserTab,
  onCloseBrowserTab,
  inspectorTabs,
  activeInspectorTabId,
  onSelectInspectorTab,
  onCloseInspectorTab,
  onLaunchBrowserUrl,
  autoDetectedUrl,
  diffCount,
  artifactsCount,
  browserErrorCount,
  gitPill,
  isMaximized,
  onToggleMaximize,
  onClose,
  isDesktopDragEnabled = false,
  showTrafficLightClearance = false,
  onToggleLeftSidebar,
  leftSidebarShortcut,
  className,
}: AuxiliaryPaneHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [launcherInput, setLauncherInput] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);
  const launcherInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const focusTimer = window.setTimeout(() => {
      launcherInputRef.current?.focus();
    }, 30);
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [menuOpen]);

  const hiddenSet = new Set(hiddenTabIds ?? []);
  const rawVisibleTabs = openTabs.length > 0 ? openTabs : [activeMode];
  const visibleTabs = rawVisibleTabs.filter((id) => !hiddenSet.has(id));
  const menuTabs = TABS.filter((tab) => !hiddenSet.has(tab.id));
  const hasMultiBrowserTabs = Boolean(browserTabs && browserTabs.length > 0);

  const handleLauncherSubmit = () => {
    const trimmed = launcherInput.trim();
    if (!trimmed) return;
    if (onLaunchBrowserUrl) {
      onLaunchBrowserUrl(trimmed);
    } else {
      onOpenTab('preview');
    }
    setLauncherInput('');
    setMenuOpen(false);
  };

  return (
    <div
      data-desktop-drag-region={isDesktopDragEnabled ? '' : undefined}
      className={cn(
        'flex h-[40px] flex-nowrap items-center justify-between gap-1.5 border-b border-border bg-secondary px-2 shrink-0 min-w-0 select-none transition-[padding] duration-150',
        showTrafficLightClearance && 'pl-[80px]',
        className
      )}
    >
      {/* Dynamic Tabs + Antigravity Launcher (+) */}
      <div
        data-desktop-drag-region={isDesktopDragEnabled ? '' : undefined}
        className="flex flex-1 flex-nowrap items-center gap-1 min-w-0"
      >
        {showTrafficLightClearance && onToggleLeftSidebar && (
          <>
            <Tooltip content="Show Sidebar" shortcut={leftSidebarShortcut}>
              <button
                type="button"
                onClick={onToggleLeftSidebar}
                aria-label="Show Sidebar"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-low hover:bg-primary/60 hover:text-high transition-[transform,background-color,color] duration-150 ease-out active:scale-95 motion-reduce:transition-none"
              >
                <SidebarSimpleIcon className="size-icon-base" weight="regular" />
              </button>
            </Tooltip>
            <div className="mx-1 h-5 w-px shrink-0 bg-border" />
          </>
        )}
        <div
          role="tablist"
          aria-label="Workspace auxiliary tabs"
          className="flex flex-nowrap items-center gap-1 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {visibleTabs.map((tabId) => {
            if (tabId === 'preview' && hasMultiBrowserTabs && browserTabs) {
              return browserTabs.map((bTab, idx) => {
                const isBrowserActive =
                  activeMode === 'preview' &&
                  (activeBrowserTabId
                    ? activeBrowserTabId === bTab.id
                    : idx === 0);
                const isLocalhost =
                  bTab.url.includes('localhost') ||
                  bTab.url.includes('127.0.0.1');
                return (
                  <div
                    key={bTab.id}
                    className={cn(
                      'group flex items-center rounded-sm border text-xs font-medium transition-[transform,background-color,color,border-color,box-shadow] duration-150 ease-out active:scale-[0.97] shrink-0 motion-reduce:transition-none',
                      isBrowserActive
                        ? 'bg-primary text-high shadow-xs border-border'
                        : 'text-low hover:text-normal hover:bg-primary/50 border-transparent'
                    )}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isBrowserActive}
                      data-testid={idx === 0 ? 'aux-tab-preview' : `aux-tab-${bTab.id}`}
                      onClick={() => {
                        onSelectMode('preview');
                        onSelectBrowserTab?.(bTab.id);
                      }}
                      className="flex items-center gap-1.5 pl-2 pr-1 py-1 whitespace-nowrap max-w-[170px]"
                    >
                      {bTab.isLoading || bTab.agentControlled ? (
                        <SpinnerIcon className="size-icon-xs text-brand animate-spin shrink-0" />
                      ) : isLocalhost ? (
                        <LightningIcon
                          className={cn(
                            'size-icon-xs shrink-0',
                            isBrowserActive ? 'text-brand' : 'text-low'
                          )}
                          weight={isBrowserActive ? 'fill' : 'regular'}
                        />
                      ) : (
                        <GlobeIcon
                          className={cn(
                            'size-icon-xs shrink-0',
                            isBrowserActive ? 'text-brand' : 'text-low'
                          )}
                          weight={isBrowserActive ? 'bold' : 'regular'}
                        />
                      )}
                      <span className="truncate">{bTab.title || 'Browser'}</span>
                      {isBrowserActive &&
                        browserErrorCount !== undefined &&
                        browserErrorCount > 0 && (
                          <span className="inline-flex items-center justify-center rounded-full px-1 py-px text-[10px] font-ibm-plex-mono leading-tight bg-error/20 text-error shrink-0">
                            {browserErrorCount}
                          </span>
                        )}
                    </button>
                    <button
                      type="button"
                      data-testid={idx === 0 ? 'aux-close-preview' : `aux-close-${bTab.id}`}
                      aria-label={`Đóng tab ${bTab.title || 'Browser'}`}
                      title={`Đóng tab ${bTab.title || 'Browser'}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onCloseBrowserTab) {
                          onCloseBrowserTab(bTab.id);
                        } else {
                          onCloseTab('preview');
                        }
                      }}
                      className="mr-1 p-0.5 rounded-sm text-low hover:text-normal hover:bg-secondary transition-colors"
                    >
                      <XIcon className="size-3" />
                    </button>
                  </div>
                );
              });
            }

            if (tabId === 'inspector') {
              return (inspectorTabs ?? []).map((iTab, idx) => {
                const isInspectorActive =
                  activeMode === 'inspector' &&
                  (activeInspectorTabId
                    ? activeInspectorTabId === iTab.id
                    : idx === 0);
                const InspectorIcon =
                  iTab.iconKind === 'image'
                    ? ImageIcon
                    : iTab.iconKind === 'code'
                      ? CodeIcon
                      : FileTextIcon;
                return (
                  <div
                    key={iTab.id}
                    className={cn(
                      'group flex items-center rounded-sm border text-xs font-medium transition-[transform,background-color,color,border-color,box-shadow] duration-150 ease-out active:scale-[0.97] shrink-0 motion-reduce:transition-none',
                      isInspectorActive
                        ? 'bg-primary text-high shadow-xs border-border'
                        : 'text-low hover:text-normal hover:bg-primary/50 border-transparent'
                    )}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isInspectorActive}
                      data-testid={`aux-inspector-tab-${iTab.id}`}
                      onClick={() => {
                        onSelectMode('inspector');
                        onSelectInspectorTab?.(iTab.id);
                      }}
                      className="flex items-center gap-1.5 pl-2 pr-1 py-1 whitespace-nowrap max-w-[190px]"
                    >
                      <InspectorIcon
                        className={cn(
                          'size-icon-xs shrink-0',
                          isInspectorActive ? 'text-brand' : 'text-low'
                        )}
                        weight={isInspectorActive ? 'bold' : 'regular'}
                      />
                      <span className="truncate font-ibm-plex-mono">
                        {iTab.title}
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid={`aux-close-inspector-${iTab.id}`}
                      aria-label={`Đóng tab ${iTab.title}`}
                      title={`Đóng tab ${iTab.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onCloseInspectorTab) {
                          onCloseInspectorTab(iTab.id);
                        } else {
                          onCloseTab('inspector');
                        }
                      }}
                      className="mr-1 p-0.5 rounded-sm text-low hover:text-normal hover:bg-secondary transition-colors"
                    >
                      <XIcon className="size-3" />
                    </button>
                  </div>
                );
              });
            }

            const tab = TAB_BY_ID[tabId];
            if (!tab) return null;
            const Icon = tab.icon;
            const isActive = activeMode === tab.id;
            let badge: number | undefined;
            let badgeTone = 'bg-primary text-low';
            if (tab.id === 'changes' && diffCount && diffCount > 0) {
              badge = diffCount;
            } else if (
              tab.id === 'artifacts' &&
              artifactsCount &&
              artifactsCount > 0
            ) {
              badge = artifactsCount;
            } else if (
              tab.id === 'preview' &&
              browserErrorCount &&
              browserErrorCount > 0
            ) {
              badge = browserErrorCount;
              badgeTone = 'bg-error/20 text-error';
            }

            return (
              <div
                key={tab.id}
                className={cn(
                  'group flex items-center rounded-sm border text-xs font-medium transition-[transform,background-color,color,border-color,box-shadow] duration-150 ease-out active:scale-[0.97] shrink-0 motion-reduce:transition-none',
                  isActive
                    ? 'bg-primary text-high shadow-xs border-border'
                    : 'text-low hover:text-normal hover:bg-primary/50 border-transparent'
                )}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`aux-tab-${tab.id}`}
                  onClick={() => onSelectMode(tab.id)}
                  className="flex items-center gap-1 pl-2 pr-1 py-1 whitespace-nowrap"
                >
                  <Icon
                    className={cn(
                      'size-icon-xs shrink-0',
                      isActive ? 'text-brand' : 'text-low'
                    )}
                    weight={isActive ? 'bold' : 'regular'}
                  />
                  <span>{tab.label}</span>
                  {badge !== undefined && (
                    <span
                      className={cn(
                        'inline-flex items-center justify-center rounded-full px-1 py-px text-[10px] font-ibm-plex-mono leading-tight',
                        badgeTone
                      )}
                    >
                      {badge}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  data-testid={`aux-close-${tab.id}`}
                  aria-label={`Đóng tab ${tab.label}`}
                  title={`Đóng tab ${tab.label}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  className="mr-1 p-0.5 rounded-sm text-low hover:text-normal hover:bg-secondary transition-colors"
                >
                  <XIcon className="size-3" />
                </button>
              </div>
            );
          })}
        </div>

        {/* Add Tab (+) Trigger & Antigravity Launcher Popover */}
        <div ref={menuRef} data-no-drag className="relative shrink-0">
          <button
            type="button"
            data-testid="aux-add-tab"
            aria-label="Mở thêm tab"
            title="Mở tab Browser hoặc Panel mới"
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex items-center justify-center size-6 rounded-sm border border-dashed border-border text-low hover:text-normal hover:border-brand/60 transition-[transform,color,border-color,background-color] duration-150 ease-out active:scale-95 motion-reduce:transition-none"
          >
            <PlusIcon className="size-3.5" weight="bold" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label="Open workbench tab"
              className="absolute left-0 top-7 z-40 w-72 rounded-md border border-border bg-primary shadow-xl p-1.5 space-y-1.5 origin-top-left animate-in fade-in-0 zoom-in-95 slide-in-from-top-1 duration-150 ease-out motion-reduce:animate-none"
            >
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-sm border border-border bg-secondary/40 focus-within:border-brand">
                <MagnifyingGlassIcon className="size-3.5 text-low shrink-0" />
                <input
                  ref={launcherInputRef}
                  type="text"
                  value={launcherInput}
                  onChange={(e) => setLauncherInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleLauncherSubmit();
                    } else if (e.key === 'Escape') {
                      setMenuOpen(false);
                    }
                  }}
                  placeholder="Nhập URL hoặc tìm kiếm web..."
                  className="flex-1 min-w-0 bg-transparent outline-none text-xs text-normal placeholder:text-low font-ibm-plex-mono"
                />
              </div>

              <div className="space-y-0.5">
                {autoDetectedUrl && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      if (onLaunchBrowserUrl) {
                        onLaunchBrowserUrl(autoDetectedUrl);
                      } else {
                        onOpenTab('preview');
                      }
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-sm text-xs text-normal hover:bg-secondary/70 transition-colors"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <LightningIcon
                        className="size-icon-xs text-emerald-400 shrink-0"
                        weight="fill"
                      />
                      <span className="truncate font-ibm-plex-mono">
                        {autoDetectedUrl}
                      </span>
                    </span>
                    <span className="text-[10px] text-emerald-400 shrink-0">
                      Dev Server
                    </span>
                  </button>
                )}

                {menuTabs.map((tab) => {
                  const Icon = tab.icon;
                  const isOpen = openTabs.includes(tab.id);
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="menuitem"
                      data-testid={`aux-spawn-${tab.id}`}
                      onClick={() => {
                        if (tab.id === 'preview' && onLaunchBrowserUrl) {
                          onLaunchBrowserUrl('https://www.google.com');
                        } else {
                          onOpenTab(tab.id);
                        }
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-sm text-xs text-normal hover:bg-secondary/70 transition-colors"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <Icon className="size-icon-xs text-low shrink-0" />
                        <span className="truncate">{tab.menuLabel}</span>
                      </span>
                      {tab.id !== 'preview' && isOpen && (
                        <CheckIcon
                          className="size-3 text-brand shrink-0"
                          weight="bold"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Remaining horizontal space serves as native desktop window drag handle */}
        <div
          data-desktop-drag-region={isDesktopDragEnabled ? '' : undefined}
          className="h-full flex-1 min-w-3"
        />
      </div>

      {/* Right side: Quick Git Pill + Maximize + Close */}
      <div data-no-drag className="flex items-center gap-1 shrink-0 ml-auto">
        {gitPill && (
          <div className="flex items-center gap-1 rounded-sm border border-border bg-primary/70 px-1.5 py-0.5 text-[11px] max-w-[230px]">
            <button
              type="button"
              onClick={gitPill.onOpenGitTab}
              disabled={!gitPill.onOpenGitTab}
              title={
                gitPill.isDirectFolder
                  ? `Chế độ Folder trực tiếp: ${gitPill.branchName}`
                  : `Branch: ${gitPill.branchName}${gitPill.shortSha ? ` (${gitPill.shortSha})` : ''}`
              }
              className={cn(
                'flex items-center gap-1 text-normal transition-colors min-w-0',
                gitPill.onOpenGitTab ? 'hover:text-high' : 'cursor-default'
              )}
            >
              {gitPill.isDirectFolder ? (
                <FolderOpenIcon
                  className="size-3 shrink-0 text-sky-400"
                  weight="bold"
                />
              ) : (
                <GitBranchIcon className="size-3 shrink-0 text-low" />
              )}
              <span
                className={cn(
                  'truncate font-ibm-plex-mono max-w-[96px]',
                  gitPill.isDirectFolder && 'text-sky-300'
                )}
              >
                {gitPill.branchName}
              </span>
              {!gitPill.isDirectFolder &&
                gitPill.uncommittedCount !== undefined &&
                gitPill.uncommittedCount > 0 && (
                  <span className="text-warning font-ibm-plex-mono shrink-0">
                    +{gitPill.uncommittedCount}
                  </span>
                )}
            </button>

            {gitPill.status === 'merged' && (
              <span className="inline-flex items-center gap-0.5 rounded px-1 py-px bg-emerald-500/15 text-emerald-400 font-medium shrink-0">
                <CheckIcon className="size-2.5" weight="bold" />
                Merged
              </span>
            )}
            {gitPill.status === 'approved' && (
              <span className="inline-flex items-center gap-0.5 rounded px-1 py-px bg-emerald-500/15 text-emerald-400 font-medium shrink-0">
                <CheckIcon className="size-2.5" weight="bold" />
                {gitPill.approvedLabel ?? 'Approved'}
              </span>
            )}
            {gitPill.status === 'needs_approval' && gitPill.onApprove && (
              <button
                type="button"
                disabled={gitPill.approving}
                onClick={gitPill.onApprove}
                className="inline-flex items-center gap-1 rounded px-1.5 py-px bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-medium transition-[transform,background-color] duration-150 ease-out active:scale-95 shrink-0 disabled:opacity-60 motion-reduce:transition-none whitespace-nowrap"
                title={gitPill.approveTitle ?? 'Approve current HEAD revision'}
              >
                {gitPill.approving ? (
                  <SpinnerIcon className="size-2.5 animate-spin" />
                ) : (
                  <WarningCircleIcon className="size-2.5" weight="bold" />
                )}
                {gitPill.approveLabel ?? 'Approve'}
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onToggleMaximize}
          aria-label={isMaximized ? 'Restore layout' : 'Maximize pane'}
          title={isMaximized ? 'Restore layout' : 'Maximize pane'}
          className="p-1 rounded-sm text-low hover:text-normal hover:bg-primary/60 transition-[transform,background-color,color] duration-150 ease-out active:scale-95 motion-reduce:transition-none"
        >
          {isMaximized ? (
            <ArrowsInSimpleIcon className="size-icon-sm" />
          ) : (
            <ArrowsOutSimpleIcon className="size-icon-sm" />
          )}
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close auxiliary pane"
          title="Thu gọn Right Workbench"
          className="p-1 rounded-sm text-low hover:text-normal hover:bg-primary/60 transition-[transform,background-color,color] duration-150 ease-out active:scale-95 motion-reduce:transition-none"
        >
          <XIcon className="size-icon-sm" />
        </button>
      </div>
    </div>
  );
}
