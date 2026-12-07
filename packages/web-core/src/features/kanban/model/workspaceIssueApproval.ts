import { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PROJECT_ISSUES_SHAPE, type Issue, type ProjectStatus } from 'shared/remote-types';
import type { RepoBranchStatus } from 'shared/types';
import { ConfirmDialog } from '@vibe/ui/components/ConfirmDialog';
import { kanbanApi } from '@/shared/lib/api';
import { bulkUpdateIssues, makeRequest } from '@/shared/lib/remoteApi';
import { refreshShapeSource } from '@/shared/lib/electric/collections';
import { revisionApprovalMatchesHead } from '../ui/InReviewApprovalPopup';
import {
  isCancelledStatusName,
  isDoneStatus,
} from './useCollapsedStatuses';

export interface WorkspaceHasCodeChangesInput {
  diffsCount: number;
  summaryFilesChanged?: number | null;
  branchStatus?: RepoBranchStatus[] | null;
}

export interface ProjectStatusSummary {
  id: string;
  name: string;
  sort_order: number;
  is_terminal?: boolean;
}

export interface ResolveWorkspaceApprovalStateInput {
  issue: Issue | null | undefined;
  headOid: string | null | undefined;
  hasCodeChanges: boolean;
  branchStatusLoaded: boolean;
  isMerged: boolean;
  projectStatuses?: ProjectStatusSummary[];
}

export interface WorkspaceApprovalState {
  mode: 'code' | 'no_code';
  isApproved: boolean;
  needsApproval: boolean;
  doneStatusId: string | null;
}

export interface UseWorkspaceIssueApprovalParams {
  linkedIssue: Issue | null | undefined;
  headOid: string | null | undefined;
  diffsCount: number;
  summaryFilesChanged?: number | null;
  branchStatus?: RepoBranchStatus[];
  branchStatusLoaded: boolean;
  isMerged: boolean;
}

export interface UseWorkspaceIssueApprovalResult extends WorkspaceApprovalState {
  hasCodeChanges: boolean;
  approving: boolean;
  approve: () => Promise<void>;
}

const DEFAULT_APPROVAL_OWNER = 'owner';

/** Returns true when an agent proposed a revision awaiting owner confirmation. */
export function hasPendingApprovalProposal(issue: Issue): boolean {
  const metadata = issue.extension_metadata;
  return Boolean(
    metadata &&
      typeof metadata === 'object' &&
      !Array.isArray(metadata) &&
      'hivekanban_approval_proposal' in metadata
  );
}

/** Returns true when the issue itself (no code diff) has been approved by owner. */
export function isIssueScopeApproved(issue: Issue): boolean {
  return (
    !hasPendingApprovalProposal(issue) &&
    issue.approval_scope === 'issue' &&
    Boolean(issue.approval_owner)
  );
}

/**
 * Determines whether a workspace has any actual outgoing code work
 * (diffs, unmerged commits ahead, uncommitted changes, or rebase conflicts).
 */
export function computeWorkspaceHasCodeChanges({
  diffsCount,
  summaryFilesChanged,
  branchStatus,
}: WorkspaceHasCodeChangesInput): boolean {
  const commitsAhead = (branchStatus ?? []).reduce(
    (sum, s) => sum + (s.commits_ahead ?? 0),
    0
  );
  const uncommittedCount = (branchStatus ?? []).reduce(
    (sum, s) => sum + (s.uncommitted_count ?? 0),
    0
  );
  const hasConflicts = Boolean(
    branchStatus?.some(
      (s) => s.is_rebase_in_progress || (s.conflicted_files?.length ?? 0) > 0
    )
  );
  return (
    diffsCount > 0 ||
    (summaryFilesChanged ?? 0) > 0 ||
    commitsAhead > 0 ||
    uncommittedCount > 0 ||
    hasConflicts
  );
}

/** Picks the project's primary non-cancelled Done/terminal column ID. */
export function resolveDoneStatusId(
  projectStatuses?: ProjectStatusSummary[]
): string | null {
  if (!projectStatuses || projectStatuses.length === 0) return null;
  const sorted = [...projectStatuses].sort((a, b) => a.sort_order - b.sort_order);
  return (
    sorted.find((s) => isDoneStatus(s) && !isCancelledStatusName(s.name))?.id ??
    null
  );
}

/** Computes workspace approval status and required action mode (code vs no_code). */
export function resolveWorkspaceApprovalState({
  issue,
  headOid,
  hasCodeChanges,
  branchStatusLoaded,
  isMerged,
  projectStatuses,
}: ResolveWorkspaceApprovalStateInput): WorkspaceApprovalState {
  const mode: 'code' | 'no_code' = hasCodeChanges ? 'code' : 'no_code';
  const doneStatusId = resolveDoneStatusId(projectStatuses);
  const currentStatus = projectStatuses?.find((s) => s.id === issue?.status_id);
  const isIssueCancelled = Boolean(
    currentStatus && isCancelledStatusName(currentStatus.name)
  );
  const isIssueDone = Boolean(
    currentStatus && isDoneStatus(currentStatus) && !isIssueCancelled
  );

  if (isMerged) {
    return {
      mode,
      isApproved: true,
      needsApproval: false,
      doneStatusId,
    };
  }

  if (hasCodeChanges) {
    const isApproved = Boolean(
      issue && revisionApprovalMatchesHead(issue, headOid)
    );
    const needsApproval = Boolean(
      issue && headOid && !isApproved && !isIssueCancelled
    );
    return {
      mode,
      isApproved,
      needsApproval,
      doneStatusId,
    };
  }

  // Wait for initial branch status before surfacing a no-code action so
  // workspaces with commits ahead do not flicker "Duyệt & Hoàn thành".
  if (!branchStatusLoaded) {
    return {
      mode,
      isApproved: false,
      needsApproval: false,
      doneStatusId,
    };
  }

  const isApproved = Boolean(
    issue &&
      (isIssueScopeApproved(issue) ||
        revisionApprovalMatchesHead(issue, headOid) ||
        isIssueDone)
  );
  const needsApproval = Boolean(issue && !isApproved && !isIssueCancelled);
  return {
    mode,
    isApproved,
    needsApproval,
    doneStatusId,
  };
}

async function fetchProjectStatuses(
  projectId: string
): Promise<ProjectStatus[]> {
  const response = await makeRequest(
    `/v1/fallback/project_statuses?project_id=${encodeURIComponent(projectId)}`
  );
  if (!response.ok) return [];
  const data = (await response.json()) as {
    project_statuses?: ProjectStatus[];
  };
  return Array.isArray(data.project_statuses) ? data.project_statuses : [];
}

/**
 * Shared hook synchronizing Workspace approval state & actions with Kanban:
 * - Code changes present -> revision-scoped approval (`scope: 'revision'`)
 * - No code changes -> issue-scoped approval (`scope: 'issue'`) + move to Done
 */
export function useWorkspaceIssueApproval({
  linkedIssue,
  headOid,
  diffsCount,
  summaryFilesChanged,
  branchStatus,
  branchStatusLoaded,
  isMerged,
}: UseWorkspaceIssueApprovalParams): UseWorkspaceIssueApprovalResult {
  const queryClient = useQueryClient();
  const [approving, setApproving] = useState(false);

  const projectId = linkedIssue?.project_id ?? null;
  const { data: projectStatuses = [] } = useQuery<ProjectStatus[]>({
    queryKey: ['project-statuses', projectId],
    queryFn: () => fetchProjectStatuses(projectId!),
    enabled: Boolean(projectId),
    staleTime: 30_000,
  });

  const hasCodeChanges = useMemo(
    () =>
      computeWorkspaceHasCodeChanges({
        diffsCount,
        summaryFilesChanged,
        branchStatus,
      }),
    [diffsCount, summaryFilesChanged, branchStatus]
  );

  const state = useMemo(
    () =>
      resolveWorkspaceApprovalState({
        issue: linkedIssue,
        headOid,
        hasCodeChanges,
        branchStatusLoaded,
        isMerged,
        projectStatuses,
      }),
    [
      linkedIssue,
      headOid,
      hasCodeChanges,
      branchStatusLoaded,
      isMerged,
      projectStatuses,
    ]
  );

  const approve = useCallback(async () => {
    if (!linkedIssue || approving) return;
    if (hasCodeChanges && !headOid) return;

    setApproving(true);
    try {
      if (hasCodeChanges) {
        await kanbanApi.approveIssue(linkedIssue.id, {
          owner: DEFAULT_APPROVAL_OWNER,
          scope: 'revision',
          revision: headOid!,
        });
      } else {
        await kanbanApi.approveIssue(linkedIssue.id, {
          owner: DEFAULT_APPROVAL_OWNER,
          scope: 'issue',
          revision: null,
        });

        let targetDoneStatusId = state.doneStatusId;
        if (!targetDoneStatusId) {
          const freshStatuses = await fetchProjectStatuses(
            linkedIssue.project_id
          );
          targetDoneStatusId = resolveDoneStatusId(freshStatuses);
        }

        if (targetDoneStatusId && linkedIssue.status_id !== targetDoneStatusId) {
          try {
            await bulkUpdateIssues([
              {
                id: linkedIssue.id,
                changes: { status_id: targetDoneStatusId },
              },
            ]);
          } catch (err) {
            void ConfirmDialog.show({
              title: 'Đã duyệt nghiệm thu nhưng chưa thể chuyển sang Done',
              message: err instanceof Error ? err.message : String(err),
              confirmText: 'Đã hiểu',
              showCancelButton: false,
              variant: 'info',
            });
          }
        }
      }

      await queryClient.invalidateQueries({
        queryKey: ['issue', linkedIssue.id],
      });
      await queryClient.invalidateQueries({
        queryKey: ['project-statuses', linkedIssue.project_id],
      });
      await refreshShapeSource(PROJECT_ISSUES_SHAPE, {
        project_id: linkedIssue.project_id,
      });
    } catch (err) {
      void ConfirmDialog.show({
        title: 'Không thể duyệt thẻ công việc',
        message: err instanceof Error ? err.message : String(err),
        confirmText: 'Đã hiểu',
        showCancelButton: false,
        variant: 'destructive',
      });
    } finally {
      setApproving(false);
    }
  }, [
    linkedIssue,
    approving,
    hasCodeChanges,
    headOid,
    state.doneStatusId,
    queryClient,
  ]);

  return {
    ...state,
    hasCodeChanges,
    approving,
    approve,
  };
}
