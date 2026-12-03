import { memo, useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ColumnsIcon,
  RowsIcon,
  SidebarSimpleIcon,
} from '@phosphor-icons/react';
import {
  AuxiliaryPaneHeader,
  type AuxiliaryBrowserTabItem,
  type AuxiliaryGitPillState,
  type AuxiliaryInspectorTabItem,
  type AuxiliaryPaneTabId,
} from '@vibe/ui/components/AuxiliaryPaneHeader';
import type { RepoWithTargetBranch, Workspace } from 'shared/types';
import { PROJECT_ISSUES_SHAPE } from 'shared/remote-types';
import {
  RIGHT_MAIN_PANEL_MODES,
  type RightMainPanelMode,
  useUiPreferencesStore,
  useWorkspacePanelState,
} from '@/shared/stores/useUiPreferencesStore';
import { useBrowserTabsStore } from '@/shared/stores/useBrowserTabsStore';
import {
  isImageFileOrMime,
  useWorkbenchInspectorStore,
} from '@/shared/stores/useWorkbenchInspectorStore';
import { useDiffs, useWorkspaceDiffStore } from '@/shared/stores/useWorkspaceDiffStore';
import { useDiffViewStore } from '@/shared/stores/useDiffViewStore';
import { useBranchStatus } from '@/shared/hooks/useBranchStatus';
import { useWorkspaceContext } from '@/shared/hooks/useWorkspaceContext';
import { useWorkspacesContext } from '@/shared/hooks/useWorkspacesContext';
import { kanbanApi } from '@/shared/lib/api';
import { refreshShapeSource } from '@/shared/lib/electric/collections';
import { revisionApprovalMatchesHead } from '@/features/kanban/ui/InReviewApprovalPopup';
import { cn } from '@/shared/lib/utils';
import { PreviewBrowserContainer } from './PreviewBrowserContainer';
import { ChangesPanelContainer } from './ChangesPanelContainer';
import { FileTreeContainer } from './FileTreeContainer';
import { LogsContentContainer } from './LogsContentContainer';
import { ProcessListContainer } from './ProcessListContainer';
import { WorkspaceArtifactsContainer } from './WorkspaceArtifactsContainer';
import { GitPanelContainer } from './GitPanelContainer';
import { WorkspaceNotesContainer } from './WorkspaceNotesContainer';
import { WorkbenchInspectorContainer } from './WorkbenchInspectorContainer';
import { HeadedSessionIds } from '@/pages/kanban/HeadedSessionIds';
import { PreviewControlsContainer } from './PreviewControlsContainer';
import { TerminalPanelContainer } from '@/shared/components/TerminalPanelContainer';
import { useDesktopShell } from '@/shared/components/ui-new/containers/DesktopShellContext';

export interface AuxiliaryPaneContainerProps {
  workspace: Workspace;
  repos: RepoWithTargetBranch[];
  activeMode: RightMainPanelMode;
  className?: string;
}

export const AuxiliaryPaneContainer = memo(function AuxiliaryPaneContainer({
  workspace,
  repos,
  activeMode,
  className,
}: AuxiliaryPaneContainerProps) {
  const desktopShell = useDesktopShell();
  const queryClient = useQueryClient();
  const diffs = useDiffs();
  const diffViewMode = useDiffViewStore((s) => s.mode);
  const toggleDiffViewMode = useDiffViewStore((s) => s.toggle);
  const expandedMap = useUiPreferencesStore((s) => s.expanded);
  const setExpandedAll = useUiPreferencesStore((s) => s.setExpandedAll);
  const { activeWorkspaces, archivedWorkspaces } = useWorkspaceContext();
  const { workspaces: remoteWorkspaces } = useWorkspacesContext();
  const { data: branchStatus } = useBranchStatus(workspace.id);

  const {
    openTabs,
    isLeftMainPanelVisible,
    setRightMainPanelMode,
    openAuxiliaryTab,
    closeAuxiliaryTab,
    setLeftMainPanelVisible,
  } = useWorkspacePanelState(workspace.id);

  const [showFileTree, setShowFileTree] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 1400
  );
  const [showProcessDrawer, setShowProcessDrawer] = useState(true);
  const [showTerminalDrawer, setShowTerminalDrawer] = useState(false);
  const [approvingRevision, setApprovingRevision] = useState(false);

  const linkedIssueId = useMemo(() => {
    const match = remoteWorkspaces.find(
      (w) => w.local_workspace_id === workspace.id
    );
    return match?.issue_id ?? null;
  }, [remoteWorkspaces, workspace.id]);

  const { data: linkedIssue } = useQuery({
    queryKey: ['issue', linkedIssueId],
    queryFn: () => kanbanApi.getIssue(linkedIssueId!),
    enabled: !!linkedIssueId,
  });

  const effectiveArtifactsId = linkedIssueId ?? workspace.id;
  const { data: artifactFiles = [] } = useQuery<unknown[]>({
    queryKey: ['artifacts', effectiveArtifactsId],
    queryFn: async () => {
      const response = await fetch(`/api/issues/${effectiveArtifactsId}/artifacts`);
      if (!response.ok) return [];
      const body = await response.json();
      return body?.success && Array.isArray(body.data) ? body.data : [];
    },
    refetchInterval: 5000,
  });

  const headOid = useMemo(() => {
    if (!branchStatus || branchStatus.length === 0) return null;
    const primaryRepoId = repos[0]?.id;
    const matching = primaryRepoId
      ? branchStatus.find((s) => s.repo_id === primaryRepoId)
      : undefined;
    return matching?.head_oid ?? branchStatus[0]?.head_oid ?? null;
  }, [branchStatus, repos]);

  const selectedSummaryWs = useMemo(
    () =>
      activeWorkspaces.find((w) => w.id === workspace.id) ??
      archivedWorkspaces.find((w) => w.id === workspace.id),
    [workspace.id, activeWorkspaces, archivedWorkspaces]
  );

  const isMerged =
    selectedSummaryWs?.prStatus === 'merged' ||
    Boolean(
      branchStatus?.some((repoStatus) =>
        repoStatus.merges.some(
          (m) =>
            m.type === 'direct' ||
            (m.type === 'pr' && m.pr_info.status === 'merged')
        )
      )
    );

  const isRevisionApproved = Boolean(
    linkedIssue && revisionApprovalMatchesHead(linkedIssue, headOid)
  );

  const handleApproveRevision = useCallback(async () => {
    if (!linkedIssue || !headOid || approvingRevision) return;
    setApprovingRevision(true);
    try {
      await kanbanApi.approveIssue(linkedIssue.id, {
        owner: 'owner',
        scope: 'revision',
        revision: headOid,
      });
      await queryClient.invalidateQueries({
        queryKey: ['issue', linkedIssue.id],
      });
      await refreshShapeSource(PROJECT_ISSUES_SHAPE, {
        project_id: linkedIssue.project_id,
      });
    } finally {
      setApprovingRevision(false);
    }
  }, [linkedIssue, headOid, approvingRevision, queryClient]);

  const gitPill = useMemo<AuxiliaryGitPillState>(() => {
    const uncommittedCount = branchStatus?.reduce(
      (sum, r) => sum + (r.uncommitted_count ?? 0),
      0
    );
    let status: AuxiliaryGitPillState['status'] = 'clean';
    if (isMerged) status = 'merged';
    else if (isRevisionApproved) status = 'approved';
    else if (linkedIssue && headOid) status = 'needs_approval';
    else if (uncommittedCount && uncommittedCount > 0) status = 'dirty';

    return {
      branchName: workspace.branch,
      shortSha: headOid ? headOid.slice(0, 7) : null,
      uncommittedCount,
      status,
      approving: approvingRevision,
      onApprove:
        status === 'needs_approval' ? handleApproveRevision : undefined,
      onOpenGitTab: () => openAuxiliaryTab(RIGHT_MAIN_PANEL_MODES.GIT),
    };
  }, [
    approvingRevision,
    branchStatus,
    handleApproveRevision,
    headOid,
    isMerged,
    isRevisionApproved,
    linkedIssue,
    openAuxiliaryTab,
    workspace.branch,
  ]);

  const handleSelectMode = useCallback(
    (mode: AuxiliaryPaneTabId) => {
      setRightMainPanelMode(mode);
    },
    [setRightMainPanelMode]
  );

  const handleOpenTab = useCallback(
    (mode: AuxiliaryPaneTabId) => {
      openAuxiliaryTab(mode);
    },
    [openAuxiliaryTab]
  );

  const handleCloseTab = useCallback(
    (mode: AuxiliaryPaneTabId) => {
      closeAuxiliaryTab(mode);
    },
    [closeAuxiliaryTab]
  );

  const handleToggleAllDiffs = useCallback(() => {
    const diffPaths = Array.from(useWorkspaceDiffStore.getState().diffPaths);
    const keys = diffPaths.map((p) => `diff:${p}`);
    const isAllExpanded =
      keys.length > 0 && keys.every((k) => expandedMap[k] !== false);
    setExpandedAll(keys, !isAllExpanded);
  }, [expandedMap, setExpandedAll]);

  const handleToggleMaximize = useCallback(() => {
    setLeftMainPanelVisible(!isLeftMainPanelVisible);
  }, [isLeftMainPanelVisible, setLeftMainPanelVisible]);

  const handleClose = useCallback(() => {
    if (!isLeftMainPanelVisible) {
      setLeftMainPanelVisible(true);
    }
    setRightMainPanelMode(null);
    useUiPreferencesStore.getState().setTerminalVisible(false);
  }, [isLeftMainPanelVisible, setLeftMainPanelVisible, setRightMainPanelMode]);

  const isPreview = activeMode === RIGHT_MAIN_PANEL_MODES.PREVIEW;
  const isChanges = activeMode === RIGHT_MAIN_PANEL_MODES.CHANGES;
  const isArtifacts = activeMode === RIGHT_MAIN_PANEL_MODES.ARTIFACTS;
  const isLogs = activeMode === RIGHT_MAIN_PANEL_MODES.LOGS;
  const isGit = activeMode === RIGHT_MAIN_PANEL_MODES.GIT;
  const isInspector = activeMode === RIGHT_MAIN_PANEL_MODES.INSPECTOR;
  const isPreviewTabOpen = openTabs.includes(RIGHT_MAIN_PANEL_MODES.PREVIEW);

  const rawInspectorTabs = useWorkbenchInspectorStore(
    (s) => s.tabsByWorkspace[workspace.id]
  );
  const activeInspectorTabId = useWorkbenchInspectorStore(
    (s) => s.activeTabIdByWorkspace[workspace.id] ?? null
  );
  const headerInspectorTabs = useMemo<
    AuxiliaryInspectorTabItem[] | undefined
  >(() => {
    if (!rawInspectorTabs || rawInspectorTabs.length === 0) return undefined;
    return rawInspectorTabs.map((t) => ({
      id: t.id,
      title: t.title,
      iconKind:
        t.kind === 'image' ||
        (t.kind === 'artifact' && isImageFileOrMime(t.path, t.mime))
          ? 'image'
          : t.kind === 'file'
            ? 'code'
            : 'doc',
    }));
  }, [rawInspectorTabs]);

  const handleSelectInspectorTab = useCallback(
    (tabId: string) => {
      useWorkbenchInspectorStore
        .getState()
        .setActiveInspectorTab(workspace.id, tabId);
    },
    [workspace.id]
  );

  const handleCloseInspectorTab = useCallback(
    (tabId: string) => {
      useWorkbenchInspectorStore
        .getState()
        .closeInspectorTab(workspace.id, tabId);
    },
    [workspace.id]
  );

  const rawBrowserTabs = useBrowserTabsStore(
    (s) => s.tabsByWorkspace[workspace.id]
  );
  const activeBrowserTabId = useBrowserTabsStore(
    (s) => s.activeTabIdByWorkspace[workspace.id] ?? null
  );
  const headerBrowserTabs = useMemo<AuxiliaryBrowserTabItem[] | undefined>(() => {
    if (!isPreviewTabOpen || !rawBrowserTabs || rawBrowserTabs.length === 0) {
      return undefined;
    }
    return rawBrowserTabs.map((t) => ({
      id: t.id,
      url: t.url,
      title: t.title,
      isLoading: t.isLoading,
      agentControlled: t.agentControlled,
    }));
  }, [isPreviewTabOpen, rawBrowserTabs]);

  const handleSelectBrowserTab = useCallback(
    (tabId: string) => {
      useBrowserTabsStore.getState().setActiveTab(workspace.id, tabId);
      setRightMainPanelMode(RIGHT_MAIN_PANEL_MODES.PREVIEW);
    },
    [setRightMainPanelMode, workspace.id]
  );

  const handleCloseBrowserTab = useCallback(
    (tabId: string) => {
      const remaining = useBrowserTabsStore
        .getState()
        .closeTab(workspace.id, tabId);
      if (remaining === 0) {
        closeAuxiliaryTab(RIGHT_MAIN_PANEL_MODES.PREVIEW);
      }
    },
    [closeAuxiliaryTab, workspace.id]
  );

  const handleLaunchBrowserUrl = useCallback(
    (rawUrl: string) => {
      const store = useBrowserTabsStore.getState();
      const trimmed = rawUrl.trim();
      const normalized = /^artifact:\/\//i.test(trimmed)
        ? `${window.location.origin}/api/artifact-preview/${workspace.id}/${trimmed.replace(/^artifact:\/\//i, '').replace(/^\/+/, '')}`
        : /^https?:\/\//i.test(trimmed)
          ? trimmed
          : /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?/i.test(trimmed)
            ? `http://${trimmed}`
            : /^[^\s]+\.[^\s]+$/.test(trimmed)
              ? `https://${trimmed}`
              : `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;
      store.createTab(workspace.id, normalized, { activate: true });
      openAuxiliaryTab(RIGHT_MAIN_PANEL_MODES.PREVIEW);
    },
    [openAuxiliaryTab, workspace.id]
  );

  const showTrafficLightClearance = Boolean(
    desktopShell?.isDesktopApp &&
      desktopShell.isMacWindowed &&
      !desktopShell.isSidebarOpen &&
      !isLeftMainPanelVisible
  );

  return (
    <div
      data-testid="unified-auxiliary-pane"
      className={cn(
        'flex flex-col h-full w-full overflow-hidden bg-primary animate-in fade-in-0 slide-in-from-right-3 duration-200 ease-out motion-reduce:animate-none',
        className
      )}
    >
      <AuxiliaryPaneHeader
        openTabs={openTabs as AuxiliaryPaneTabId[]}
        activeMode={activeMode as AuxiliaryPaneTabId}
        onSelectMode={handleSelectMode}
        onOpenTab={handleOpenTab}
        onCloseTab={handleCloseTab}
        browserTabs={headerBrowserTabs}
        activeBrowserTabId={activeBrowserTabId}
        onSelectBrowserTab={handleSelectBrowserTab}
        onCloseBrowserTab={handleCloseBrowserTab}
        inspectorTabs={headerInspectorTabs}
        activeInspectorTabId={activeInspectorTabId}
        onSelectInspectorTab={handleSelectInspectorTab}
        onCloseInspectorTab={handleCloseInspectorTab}
        onLaunchBrowserUrl={handleLaunchBrowserUrl}
        diffCount={diffs.length}
        artifactsCount={artifactFiles.length}
        gitPill={gitPill}
        isMaximized={!isLeftMainPanelVisible}
        onToggleMaximize={handleToggleMaximize}
        onClose={handleClose}
        isDesktopDragEnabled={Boolean(desktopShell?.isDesktopApp)}
        showTrafficLightClearance={showTrafficLightClearance}
        onToggleLeftSidebar={desktopShell?.onToggleSidebar}
        leftSidebarShortcut={desktopShell?.sidebarShortcut}
      />

      {/* Keep PreviewBrowser mounted whenever the Browser tab is open so webview / debugger stay attached */}
      {(isPreviewTabOpen || isPreview) && (
        <div
          className={cn(
            'flex-1 min-h-0 flex flex-col',
            isPreview
              ? 'animate-in fade-in-0 duration-150 ease-out motion-reduce:animate-none'
              : 'hidden'
          )}
        >
          <PreviewBrowserContainer
            workspaceId={workspace.id}
            projectKey={linkedIssue?.project_id ?? 'default'}
            className="flex-1 min-h-0"
          />
        </div>
      )}

      {/* Changes Tab: Diff view + collapsible File Tree + internal Diff controls */}
      {isChanges && (
        <div className="flex flex-1 min-h-0 overflow-hidden relative animate-in fade-in-0 duration-150 ease-out motion-reduce:animate-none">
          <div
            aria-hidden={!showFileTree}
            className={cn(
              'shrink-0 h-full overflow-hidden bg-secondary/40 transition-[width,opacity,border-color] duration-200 ease-out motion-reduce:transition-none',
              showFileTree
                ? 'w-[220px] opacity-100 border-r border-border'
                : 'w-0 opacity-0 border-r-0 pointer-events-none'
            )}
          >
            <div className="w-[220px] h-full overflow-auto">
              <FileTreeContainer
                key={workspace.id}
                workspaceId={workspace.id}
                diffs={diffs}
                className=""
              />
            </div>
          </div>
          <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 border-b border-border bg-secondary/30 shrink-0 whitespace-nowrap">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowFileTree((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs text-low hover:text-normal transition-[transform,color] duration-150 ease-out active:scale-95 shrink-0 motion-reduce:transition-none"
                >
                  <SidebarSimpleIcon className="size-3.5" />
                  <span>{showFileTree ? 'Ẩn cây thư mục' : 'Hiện cây thư mục'}</span>
                </button>
                <span className="text-[11px] font-ibm-plex-mono text-low shrink-0">
                  {diffs.length} files changed
                </span>
              </div>
              {diffs.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={toggleDiffViewMode}
                    title={
                      diffViewMode === 'split'
                        ? 'Switch to Unified Diff'
                        : 'Switch to Split Diff'
                    }
                    className="inline-flex items-center gap-1 rounded-sm border border-border bg-primary/70 px-1.5 py-0.5 text-[11px] text-low hover:text-normal transition-colors"
                  >
                    {diffViewMode === 'split' ? (
                      <RowsIcon className="size-3" />
                    ) : (
                      <ColumnsIcon className="size-3" />
                    )}
                    <span>{diffViewMode === 'split' ? 'Split' : 'Unified'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleAllDiffs}
                    className="rounded-sm border border-border bg-primary/70 px-1.5 py-0.5 text-[11px] text-low hover:text-normal transition-colors"
                  >
                    Thu gọn / Mở tất cả
                  </button>
                </div>
              )}
            </div>
            <ChangesPanelContainer
              className="flex-1 min-h-0"
              workspaceId={workspace.id}
            />
          </div>
        </div>
      )}

      {/* Artifacts Tab */}
      {isArtifacts && (
        <WorkspaceArtifactsContainer
          workspaceId={workspace.id}
          className="flex-1 min-h-0 animate-in fade-in-0 duration-150 ease-out motion-reduce:animate-none"
        />
      )}

      {/* Dynamic Inspector Tab (Docs, Images, Code/Diff) */}
      {isInspector && (
        <WorkbenchInspectorContainer
          workspaceId={workspace.id}
          className="flex-1 min-h-0 animate-in fade-in-0 duration-150 ease-out motion-reduce:animate-none"
        />
      )}

      {/* Tasks & Terminal Tab */}
      {isLogs && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden animate-in fade-in-0 duration-150 ease-out motion-reduce:animate-none">
          <div className="flex items-center justify-between px-2 py-1 border-b border-border bg-secondary/30 text-xs shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowProcessDrawer((v) => !v)}
                className={cn(
                  'px-2 py-0.5 rounded-sm transition-[transform,background-color,color,border-color] duration-150 ease-out active:scale-95 motion-reduce:transition-none',
                  showProcessDrawer
                    ? 'bg-primary text-high border border-border'
                    : 'text-low hover:text-normal'
                )}
              >
                Processes
              </button>
              <button
                type="button"
                onClick={() => setShowTerminalDrawer((v) => !v)}
                className={cn(
                  'px-2 py-0.5 rounded-sm transition-[transform,background-color,color,border-color] duration-150 ease-out active:scale-95 motion-reduce:transition-none',
                  showTerminalDrawer
                    ? 'bg-primary text-high border border-border'
                    : 'text-low hover:text-normal'
                )}
              >
                Terminal
              </button>
            </div>
          </div>

          <div className="flex flex-1 min-h-0 overflow-hidden">
            <div
              aria-hidden={!showProcessDrawer}
              className={cn(
                'shrink-0 h-full overflow-hidden bg-secondary/30 transition-[width,opacity,border-color] duration-200 ease-out motion-reduce:transition-none',
                showProcessDrawer
                  ? 'w-[240px] opacity-100 border-r border-border'
                  : 'w-0 opacity-0 border-r-0 pointer-events-none'
              )}
            >
              <div className="w-[240px] h-full overflow-y-auto">
                <ProcessListContainer />
              </div>
            </div>
            <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
              <LogsContentContainer className="flex-1 min-h-0" />
              {showTerminalDrawer && (
                <div className="h-[240px] shrink-0 border-t border-border overflow-hidden animate-in fade-in-0 slide-in-from-bottom-2 duration-150 ease-out motion-reduce:animate-none">
                  <TerminalPanelContainer />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Git & Notes Tab */}
      {isGit && (
        <div className="flex-1 min-h-0 overflow-y-auto bg-primary animate-in fade-in-0 duration-150 ease-out motion-reduce:animate-none">
          <HeadedSessionIds workspace={workspace} />
          <div className="border-b border-border">
            <GitPanelContainer selectedWorkspace={workspace} repos={repos} />
          </div>
          <PreviewControlsContainer workspaceId={workspace.id} className="border-b border-border" />
          <div className="min-h-[300px]">
            <WorkspaceNotesContainer />
          </div>
        </div>
      )}
    </div>
  );
});
