import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  CaretDownIcon,
  LighthouseIcon,
} from '@phosphor-icons/react';
import { cn } from '../lib/cn';
import { AnimatedTabs, type AnimatedTabItem } from './AnimatedTabs';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './DropdownMenu';
import { Tooltip } from './Tooltip';
import type { CaptainState } from './outliner/types';

export interface ProjectCrewSwitcherItem {
  id: string;
  label: string;
  title?: string;
  isActive: boolean;
  isRunning: boolean;
  needsAttention: boolean;
  attentionLabel?: string;
  isFailed?: boolean;
}

export interface ProjectCrewSwitcherBarProps {
  projectName: string;
  onBackToBoard: () => void;
  issueLabel?: string | null;
  onOpenIssue?: () => void;
  captain: {
    workspaceId: string | null;
    state: CaptainState;
    isActive: boolean;
  } | null;
  onSelectCaptain: () => void;
  crews: readonly ProjectCrewSwitcherItem[];
  onSelectCrew: (workspaceId: string) => void;
  maxVisibleCrews?: number;
  className?: string;
}

function getCaptainDotClass(state: CaptainState): string {
  switch (state) {
    case 'running':
      return 'bg-emerald-400 animate-pulse';
    case 'watching':
      return 'bg-emerald-400';
    case 'waiting':
      return 'bg-amber-400 animate-pulse';
    case 'error':
      return 'bg-rose-400';
    case 'stopped':
    default:
      return 'bg-low/50';
  }
}

function getCrewDotClass(crew: ProjectCrewSwitcherItem): string {
  if (crew.isFailed) return 'bg-rose-400';
  if (crew.needsAttention) return 'bg-amber-400 animate-pulse';
  if (crew.isRunning) return 'bg-emerald-400 animate-pulse';
  return 'bg-low/50';
}

export function ProjectCrewSwitcherBar({
  projectName,
  onBackToBoard,
  issueLabel,
  onOpenIssue,
  captain,
  onSelectCaptain,
  crews,
  onSelectCrew,
  maxVisibleCrews = 5,
  className,
}: ProjectCrewSwitcherBarProps) {
  const visibleCrews = crews.slice(0, maxVisibleCrews);
  const overflowCrews = crews.slice(maxVisibleCrews);
  const CAPTAIN_TAB_ID = '__captain__';
  const activeTabId = captain?.isActive
    ? CAPTAIN_TAB_ID
    : (visibleCrews.find((c) => c.isActive)?.id ?? null);

  const tabItems: AnimatedTabItem[] = [
    {
      id: CAPTAIN_TAB_ID,
      title: captain?.workspaceId
        ? 'Mở Thuyền trưởng'
        : 'Khởi động Thuyền trưởng',
      ariaCurrent: captain?.isActive ? 'page' : undefined,
      label: (
        <>
          <LighthouseIcon
            className={cn(
              'size-3.5 shrink-0',
              captain?.isActive ? 'text-brand' : 'text-low'
            )}
            weight="duotone"
          />
          <span>Thuyền trưởng</span>
          {captain && (
            <span
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                getCaptainDotClass(captain.state)
              )}
              aria-hidden
            />
          )}
        </>
      ),
    },
    ...visibleCrews.map((crew) => ({
      id: crew.id,
      title: crew.title ? `${crew.label} · ${crew.title}` : crew.label,
      ariaCurrent: crew.isActive ? ('page' as const) : undefined,
      label: (
        <>
          <span
            className={cn(
              'size-1.5 shrink-0 rounded-full',
              getCrewDotClass(crew)
            )}
            aria-hidden
          />
          <span className="shrink-0 font-ibm-plex-mono text-[11px]">
            {crew.label}
          </span>
          {crew.title && (
            <span className="max-w-[110px] truncate text-[11px] text-low">
              · {crew.title}
            </span>
          )}
          {crew.needsAttention && crew.attentionLabel && (
            <span className="shrink-0 rounded bg-amber-500/20 px-1 text-[10px] font-medium text-amber-300">
              {crew.attentionLabel}
            </span>
          )}
        </>
      ),
    })),
  ];

  return (
    <nav
      aria-label="Chuyển nhanh trong project"
      className={cn(
        'flex h-9 w-full shrink-0 items-center gap-2 border-b border-border bg-secondary/60 px-base text-xs',
        className
      )}
    >
      <div className="flex shrink-0 items-center gap-1">
        <Tooltip content={`Mở bảng Kanban · ${projectName}`}>
          <button
            type="button"
            onClick={onBackToBoard}
            className="inline-flex h-6 items-center gap-1 rounded border border-border/80 bg-primary/70 px-2 font-medium text-normal transition-colors hover:border-brand/60 hover:bg-primary hover:text-high"
          >
            <ArrowLeftIcon className="size-3 shrink-0" weight="bold" />
            <span>Board</span>
          </button>
        </Tooltip>

        {issueLabel && onOpenIssue && (
          <Tooltip content={`Mở chi tiết card ${issueLabel}`}>
            <button
              type="button"
              onClick={onOpenIssue}
              className="inline-flex h-6 items-center gap-0.5 rounded border border-border/70 bg-primary/50 px-1.5 font-ibm-plex-mono text-[11px] text-low transition-colors hover:border-brand/60 hover:text-high"
            >
              <span>{issueLabel}</span>
              <ArrowUpRightIcon className="size-3 shrink-0" weight="bold" />
            </button>
          </Tooltip>
        )}
      </div>

      <div className="h-4 w-px shrink-0 bg-border" />

      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar">
        <AnimatedTabs
          items={tabItems}
          activeId={activeTabId}
          onSelect={(id) => {
            if (id === CAPTAIN_TAB_ID) {
              onSelectCaptain();
            } else {
              onSelectCrew(id);
            }
          }}
          tabClassName="h-6 border border-border/80 bg-primary/60"
          activeTabClassName="border-transparent bg-transparent"
        />

        {overflowCrews.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-border/80 bg-primary/60 px-2 text-[11px] font-medium text-low transition-colors hover:border-border-strong hover:text-high"
                aria-label={`Xem thêm ${overflowCrews.length} crew`}
              >
                <span>+{overflowCrews.length}</span>
                <CaretDownIcon className="size-3" weight="bold" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[220px]">
              {overflowCrews.map((crew) => (
                <DropdownMenuItem
                  key={crew.id}
                  onSelect={() => onSelectCrew(crew.id)}
                  className={cn(crew.isActive && 'bg-brand/15 font-medium')}
                >
                  <span
                    className={cn(
                      'mr-2 size-1.5 shrink-0 rounded-full',
                      getCrewDotClass(crew)
                    )}
                  />
                  <span className="mr-1.5 font-ibm-plex-mono text-[11px]">
                    {crew.label}
                  </span>
                  {crew.title && (
                    <span className="truncate text-low">{crew.title}</span>
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </nav>
  );
}
