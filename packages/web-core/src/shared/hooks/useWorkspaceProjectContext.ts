import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import type { Project as RemoteProject } from 'shared/remote-types';
import type { OrchestratorStatus } from 'shared/types';
import type { CaptainState } from '@vibe/ui/components/outliner/types';
import { orchestratorStatusKey } from '@/shared/dialogs/orchestrator/SpawnOrchestratorDialog';
import { useProjects } from '@/shared/hooks/useProjects';
import { useWorkspaceContext } from '@/shared/hooks/useWorkspaceContext';
import { useWorkspacesContext } from '@/shared/hooks/useWorkspacesContext';
import type { SidebarWorkspace } from '@/shared/hooks/useWorkspaces';
import { workspacesApi } from '@/shared/lib/api';

export interface ProjectCaptainInfo {
  workspaceId: string | null;
  active: boolean;
  state: CaptainState;
  workspace: SidebarWorkspace | null;
}

export interface ProjectCrewWorkspace {
  workspace: SidebarWorkspace;
  issueId: string | null;
}

export interface WorkspaceProjectContextResult {
  projectId: string | null;
  project: RemoteProject | null;
  isCaptainWorkspace: boolean;
  linkedIssueId: string | null;
  captain: ProjectCaptainInfo | null;
  crewWorkspaces: ProjectCrewWorkspace[];
  isLoading: boolean;
}

export function resolveProjectCaptainState(
  status: OrchestratorStatus | undefined,
  captainWorkspace: SidebarWorkspace | undefined | null
): CaptainState {
  if (captainWorkspace?.hasPendingApproval) return 'waiting';
  if (captainWorkspace?.latestProcessStatus === 'failed') return 'error';
  if (!status?.active) return 'stopped';
  if (captainWorkspace?.isRunning) return 'running';
  return 'watching';
}

function getCrewPriority(ws: SidebarWorkspace): number {
  const needsAttention =
    Boolean(ws.hasPendingApproval) ||
    ws.latestProcessStatus === 'failed' ||
    Boolean(ws.hasUnseenActivity);
  if (needsAttention) return 0;
  if (ws.isRunning) return 1;
  return 2;
}

export function sortProjectCrewWorkspaces(
  crews: readonly ProjectCrewWorkspace[]
): ProjectCrewWorkspace[] {
  return [...crews].sort((a, b) => {
    const priorityDiff =
      getCrewPriority(a.workspace) - getCrewPriority(b.workspace);
    if (priorityDiff !== 0) return priorityDiff;
    const aTime = Date.parse(a.workspace.updatedAt) || 0;
    const bTime = Date.parse(b.workspace.updatedAt) || 0;
    return bTime - aTime;
  });
}

export function useWorkspaceProjectContext(
  workspaceId?: string | null
): WorkspaceProjectContextResult {
  const { data: projects = [], isLoading: isProjectsLoading } = useProjects();
  const { workspaces: remoteWorkspaces } = useWorkspacesContext();
  const { activeWorkspaces } = useWorkspaceContext();

  const captainStatuses = useQueries({
    queries: projects.map((project) => ({
      queryKey: orchestratorStatusKey(project.id),
      queryFn: () => workspacesApi.orchestratorStatus(project.id),
      refetchInterval: 10_000,
      staleTime: 10_000,
    })),
  });

  const activeWorkspaceById = useMemo(() => {
    const map = new Map<string, SidebarWorkspace>();
    for (const ws of activeWorkspaces) {
      map.set(ws.id, ws);
    }
    return map;
  }, [activeWorkspaces]);

  const captainLookup = useMemo(() => {
    const byProjectId = new Map<string, ProjectCaptainInfo>();
    const projectIdByCaptainWorkspaceId = new Map<string, string>();

    projects.forEach((project, index) => {
      const status = captainStatuses[index]?.data;
      if (!status?.workspace_id) return;
      const ws = activeWorkspaceById.get(status.workspace_id) ?? null;
      byProjectId.set(project.id, {
        workspaceId: status.workspace_id,
        active: status.active,
        state: resolveProjectCaptainState(status, ws),
        workspace: ws,
      });
      projectIdByCaptainWorkspaceId.set(status.workspace_id, project.id);
    });

    return { byProjectId, projectIdByCaptainWorkspaceId };
  }, [projects, captainStatuses, activeWorkspaceById]);

  const linkedRemoteWorkspace = useMemo(() => {
    if (!workspaceId) return null;
    return (
      remoteWorkspaces.find((w) => w.local_workspace_id === workspaceId) ?? null
    );
  }, [remoteWorkspaces, workspaceId]);

  const captainProjectId = workspaceId
    ? (captainLookup.projectIdByCaptainWorkspaceId.get(workspaceId) ?? null)
    : null;

  const projectId =
    linkedRemoteWorkspace?.project_id ?? captainProjectId ?? null;
  const isCaptainWorkspace = Boolean(workspaceId && captainProjectId !== null);
  const linkedIssueId = linkedRemoteWorkspace?.issue_id ?? null;

  const project = useMemo(
    () =>
      projectId ? (projects.find((p) => p.id === projectId) ?? null) : null,
    [projects, projectId]
  );

  const captain = useMemo(() => {
    if (!projectId) return null;
    return captainLookup.byProjectId.get(projectId) ?? null;
  }, [projectId, captainLookup]);

  const crewWorkspaces = useMemo(() => {
    if (!projectId) return [];
    const issueByLocalWsId = new Map<string, string | null>();
    for (const row of remoteWorkspaces) {
      if (row.project_id !== projectId || !row.local_workspace_id) continue;
      if (!issueByLocalWsId.has(row.local_workspace_id)) {
        issueByLocalWsId.set(row.local_workspace_id, row.issue_id ?? null);
      }
    }

    const crews: ProjectCrewWorkspace[] = [];
    for (const [localWsId, issueId] of issueByLocalWsId.entries()) {
      const ws = activeWorkspaceById.get(localWsId);
      if (!ws || ws.kind === 'orchestrator' || ws.kind === 'recurrent') {
        continue;
      }
      crews.push({ workspace: ws, issueId });
    }

    return sortProjectCrewWorkspaces(crews);
  }, [projectId, remoteWorkspaces, activeWorkspaceById]);

  return {
    projectId,
    project,
    isCaptainWorkspace,
    linkedIssueId,
    captain,
    crewWorkspaces,
    isLoading: isProjectsLoading,
  };
}
