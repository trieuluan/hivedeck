import { useCallback, useMemo } from 'react';
import { useLocation } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { DesktopTitlebar } from '@vibe/ui/components/DesktopTitlebar';
import { BrandLockup } from '@vibe/ui/components/Logo';
import type { NavbarBreadcrumbItem } from '@vibe/ui/components/Navbar';
import { NavbarActionGroups } from '@/shared/actions';
import { CommandBarDialog } from '@/shared/dialogs/command-bar/CommandBarDialog';
import { useActions } from '@/shared/hooks/useActions';
import { useActionVisibilityContext } from '@/shared/hooks/useActionVisibilityContext';
import { useAppNavigation } from '@/shared/hooks/useAppNavigation';
import { useCurrentAppDestination } from '@/shared/hooks/useCurrentAppDestination';
import { useProjects } from '@/shared/hooks/useProjects';
import { useSyncErrorContext } from '@/shared/hooks/useSyncErrorContext';
import { useDesktopFullscreen } from '@/shared/hooks/useDesktopFullscreen';
import { useDesktopHistoryNavigation } from '@/shared/hooks/useDesktopHistoryNavigation';
import { useWorkspaceContext } from '@/shared/hooks/useWorkspaceContext';
import { useWorkspacesContext } from '@/shared/hooks/useWorkspacesContext';
import { useShape } from '@/shared/integrations/electric/hooks';
import { getModifierKey, isDesktopMac } from '@/shared/lib/platform';
import { getProjectDestination } from '@/shared/lib/routes/appNavigation';
import type { ActionDefinition } from '@/shared/types/actions';
import { PROJECT_ISSUES_SHAPE } from 'shared/remote-types';
import { filterNavbarItems, toNavbarSectionItems } from './NavbarContainer';
import { RemoteIssueLink } from './RemoteIssueLink';

const DESKTOP_RIGHT_ACTIONS = NavbarActionGroups.right.filter(
  (item) => !('id' in item && item.id === 'open-command-bar')
);

function getProjectSubRouteLabel(kind: string): string {
  switch (kind) {
    case 'project-issue':
      return 'Issue';
    case 'project-issue-workspace':
    case 'project-workspace-create':
    case 'project-issue-workspace-create':
      return 'Workspace';
    case 'project-orchestrator-prompt':
      return 'Captain Prompt';
    case 'project-memories':
      return 'Project Memory';
    case 'project-issue-sub-board':
      return 'Sub-board';
    default:
      return kind;
  }
}

export function DesktopTitlebarContainer({
  isSidebarOpen,
  onToggleSidebar,
  hideNavigationCluster = false,
}: {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  hideNavigationCluster?: boolean;
}) {
  const { t } = useTranslation();
  const { executeAction } = useActions();
  const { workspace: selectedWorkspace, isCreateMode } = useWorkspaceContext();
  const { workspaces } = useWorkspacesContext();
  const syncErrorContext = useSyncErrorContext();
  const appNavigation = useAppNavigation();
  const destination = useCurrentAppDestination();
  const location = useLocation();
  const isFullscreen = useDesktopFullscreen();
  const isMacWindowed = isDesktopMac() && !isFullscreen;
  const { canGoBack, canGoForward, onGoBack, onGoForward } =
    useDesktopHistoryNavigation();

  const projectDestination = useMemo(
    () => getProjectDestination(destination),
    [destination]
  );
  const isOnProjectPage = projectDestination !== null;
  const projectId = projectDestination?.projectId ?? null;
  const isOnProjectSubRoute =
    projectDestination !== null && projectDestination.kind !== 'project';

  const linkedRemoteWorkspace = useMemo(() => {
    if (!selectedWorkspace?.id) return null;
    return (
      workspaces.find((w) => w.local_workspace_id === selectedWorkspace.id) ??
      null
    );
  }, [workspaces, selectedWorkspace?.id]);

  const actionCtx = useActionVisibilityContext();

  const handleExecuteAction = useCallback(
    (action: ActionDefinition) => {
      if (action.requiresTarget && selectedWorkspace?.id) {
        executeAction(action, selectedWorkspace.id);
      } else {
        executeAction(action);
      }
    },
    [executeAction, selectedWorkspace?.id]
  );

  const leftItems = useMemo(
    () =>
      toNavbarSectionItems(
        filterNavbarItems(NavbarActionGroups.left, actionCtx),
        actionCtx,
        handleExecuteAction
      ),
    [actionCtx, handleExecuteAction]
  );

  const rightItems = useMemo(
    () =>
      toNavbarSectionItems(
        filterNavbarItems(DESKTOP_RIGHT_ACTIONS, actionCtx),
        actionCtx,
        handleExecuteAction
      ),
    [actionCtx, handleExecuteAction]
  );

  const linkedProjectId = linkedRemoteWorkspace?.project_id ?? null;
  const linkedIssueId = linkedRemoteWorkspace?.issue_id ?? null;
  const shouldResolveWorkspaceBreadcrumbs =
    !isOnProjectPage && !isCreateMode && !!linkedProjectId;
  const shouldResolveIssueBreadcrumb =
    shouldResolveWorkspaceBreadcrumbs && !!linkedIssueId;

  const { data: allProjects = [], isLoading: isProjectsLoading } =
    useProjects();
  const { data: projectIssues, isLoading: isProjectIssuesLoading } = useShape(
    PROJECT_ISSUES_SHAPE,
    { project_id: linkedProjectId || '' },
    { enabled: shouldResolveIssueBreadcrumb }
  );

  const linkedProject = allProjects.find((p) => p.id === linkedProjectId);
  const isWaitingForBreadcrumbData =
    (shouldResolveWorkspaceBreadcrumbs &&
      !linkedProject &&
      isProjectsLoading) ||
    (shouldResolveIssueBreadcrumb && isProjectIssuesLoading);

  const breadcrumbs = useMemo((): NavbarBreadcrumbItem[] | undefined => {
    if (isOnProjectPage && projectId) {
      const proj = allProjects.find((p) => p.id === projectId);
      if (!proj) return undefined;
      return [
        {
          label: proj.name,
          onClick: isOnProjectSubRoute
            ? () => appNavigation.goToProject(projectId)
            : undefined,
        },
        {
          label: isOnProjectSubRoute
            ? getProjectSubRouteLabel(projectDestination.kind)
            : 'Board',
        },
      ];
    }

    if (
      shouldResolveWorkspaceBreadcrumbs &&
      linkedProjectId &&
      !isWaitingForBreadcrumbData &&
      linkedProject
    ) {
      const items: NavbarBreadcrumbItem[] = [
        {
          label: linkedProject.name,
          onClick: () => appNavigation.goToProject(linkedProjectId),
        },
      ];

      if (linkedIssueId) {
        const issue = projectIssues.find((i) => i.id === linkedIssueId);
        if (issue) {
          items.push({
            label: issue.simple_id,
            onClick: () =>
              appNavigation.goToProjectIssue(linkedProjectId, linkedIssueId),
          });
        }
      }

      const workspaceLabel =
        selectedWorkspace?.name || selectedWorkspace?.branch || '';
      if (workspaceLabel) {
        items.push({ label: workspaceLabel });
      }

      if (items.length > 1) return items;
    }

    if (location.pathname.startsWith('/artifacts')) {
      return [{ label: 'Artifacts' }];
    }
    if (location.pathname.startsWith('/router')) {
      return [{ label: t('common:sidebar.router') }];
    }
    if (location.pathname.startsWith('/workspaces')) {
      const wsLabel =
        selectedWorkspace?.name || selectedWorkspace?.branch || '';
      return wsLabel
        ? [
            {
              label: 'Spaces',
              onClick: () => appNavigation.goToWorkspaces(),
            },
            { label: wsLabel },
          ]
        : [{ label: 'Spaces' }];
    }

    return undefined;
  }, [
    isOnProjectPage,
    projectId,
    allProjects,
    isOnProjectSubRoute,
    projectDestination?.kind,
    shouldResolveWorkspaceBreadcrumbs,
    linkedProjectId,
    isWaitingForBreadcrumbData,
    linkedProject,
    linkedIssueId,
    projectIssues,
    selectedWorkspace?.name,
    selectedWorkspace?.branch,
    location.pathname,
    appNavigation,
    t,
  ]);

  const fallbackTitle = isCreateMode
    ? t('common:ui.createWorkspace')
    : selectedWorkspace?.branch || 'HiveKanban';

  const syncErrors = useMemo(
    () => (syncErrorContext?.errors ? [...syncErrorContext.errors] : []),
    [syncErrorContext?.errors]
  );

  const modKey = getModifierKey();

  return (
    <DesktopTitlebar
      brand={<BrandLockup />}
      onBrandClick={() => appNavigation.goToRoot()}
      isMacWindowed={isMacWindowed}
      isSidebarOpen={isSidebarOpen}
      onToggleSidebar={onToggleSidebar}
      sidebarShortcut={`${modKey}B`}
      canGoBack={canGoBack}
      canGoForward={canGoForward}
      onGoBack={onGoBack}
      onGoForward={onGoForward}
      onReload={() => window.location.reload()}
      onOpenCommandBar={() => CommandBarDialog.show()}
      commandShortcut={`${modKey}K`}
      breadcrumbs={breadcrumbs}
      fallbackTitle={fallbackTitle}
      leftItems={leftItems}
      rightItems={rightItems}
      syncErrors={syncErrors}
      hideNavigationCluster={hideNavigationCluster}
      leftSlot={
        !breadcrumbs &&
        !isWaitingForBreadcrumbData &&
        linkedRemoteWorkspace?.issue_id ? (
          <RemoteIssueLink
            projectId={linkedRemoteWorkspace.project_id}
            issueId={linkedRemoteWorkspace.issue_id}
          />
        ) : null
      }
    />
  );
}
