import { useQuery } from '@tanstack/react-query';
import { kanbanApi, type WorkspaceLineageNode } from '@/shared/lib/api';

export function useProjectWorkspaceLineage(projectId?: string) {
  return useQuery<WorkspaceLineageNode[]>({
    queryKey: ['projectWorkspaceLineage', projectId],
    queryFn: () => kanbanApi.getProjectWorkspaceLineage(projectId!),
    enabled: Boolean(projectId),
    staleTime: 10_000,
  });
}

export function useIssueWorkspaceLineage(issueId?: string) {
  return useQuery<WorkspaceLineageNode[]>({
    queryKey: ['issueWorkspaceLineage', issueId],
    queryFn: () => kanbanApi.getIssueWorkspaceLineage(issueId!),
    enabled: Boolean(issueId),
    staleTime: 10_000,
  });
}

export function useWorkspaceLineage(workspaceId?: string) {
  return useQuery<WorkspaceLineageNode[]>({
    queryKey: ['workspaceLineage', workspaceId],
    queryFn: () => kanbanApi.getWorkspaceLineage(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 10_000,
  });
}
