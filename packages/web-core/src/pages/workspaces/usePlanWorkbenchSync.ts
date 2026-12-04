import { useEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useWorkspacesContext } from '@/shared/hooks/useWorkspacesContext';
import { kanbanApi } from '@/shared/lib/api';
import {
  getPlanWorkflowMeta,
  isPlanArtifactPath,
} from '@/shared/lib/planWorkflow';
import { openInWorkbench } from '@/shared/stores/useWorkbenchInspectorStore';
import { useUniversalPlanStore } from '@/shared/stores/useUniversalPlanStore';
import type { Artifact } from '@/pages/kanban/IssueArtifacts';
import type { PatchTypeWithKey } from '@/shared/hooks/useConversationHistory/types';

interface UsePlanWorkbenchSyncOptions {
  workspaceId: string | undefined;
  sessionId: string | undefined;
  entries: PatchTypeWithKey[];
  isAttemptRunning: boolean;
  pendingApproval?: {
    approvalId: string;
    executionProcessId: string;
  } | null;
}

/**
 * Keeps the Right Workbench synced with generated plans (`plan.md` artifacts or
 * native `plan_presentation` tool outputs) and advances a Plan-First card's
 * metadata to `awaiting_approval` as soon as planning yields `plan.md`.
 */
export function usePlanWorkbenchSync({
  workspaceId,
  sessionId,
  entries,
  isAttemptRunning,
  pendingApproval,
}: UsePlanWorkbenchSyncOptions): void {
  const queryClient = useQueryClient();
  const { workspaces: remoteWorkspaces } = useWorkspacesContext();
  const isPlanApprovedFn = useUniversalPlanStore((s) => s.isPlanApproved);
  const lastOpenedPlanSigRef = useRef<string | null>(null);
  const lastOpenedArtifactSigRef = useRef<string | null>(null);
  const markedAwaitingIssueIdRef = useRef<string | null>(null);

  const linkedIssueId = useMemo(() => {
    if (!workspaceId) return null;
    const match = remoteWorkspaces.find(
      (w) => w.local_workspace_id === workspaceId
    );
    return match?.issue_id ?? null;
  }, [remoteWorkspaces, workspaceId]);

  const effectiveIssueId = linkedIssueId ?? workspaceId;

  const { data: linkedIssue } = useQuery({
    queryKey: ['issue', linkedIssueId],
    queryFn: () => kanbanApi.getIssue(linkedIssueId!),
    enabled: Boolean(linkedIssueId),
    refetchInterval: 5000,
  });

  const { data: artifactFiles = [] } = useQuery<Artifact[]>({
    queryKey: ['artifacts', effectiveIssueId],
    queryFn: async () => {
      if (!effectiveIssueId) return [];
      const response = await fetch(`/api/issues/${effectiveIssueId}/artifacts`);
      if (!response.ok) return [];
      const body = await response.json();
      return body?.success && Array.isArray(body.data) ? body.data : [];
    },
    enabled: Boolean(effectiveIssueId),
    refetchInterval: isAttemptRunning ? 2500 : 5000,
  });

  const planArtifact = useMemo(() => {
    return (
      artifactFiles.find((f) => /(^|\/)plan\.md$/i.test(f.path)) ??
      artifactFiles.find((f) => isPlanArtifactPath(f.path)) ??
      null
    );
  }, [artifactFiles]);

  // 1. Auto-open artifact `plan.md` when newly written or awaiting approval
  useEffect(() => {
    if (!workspaceId || !effectiveIssueId || !planArtifact) return;
    const sig = `${effectiveIssueId}:${planArtifact.path}:${planArtifact.size}:${planArtifact.created_at ?? ''}`;
    if (lastOpenedArtifactSigRef.current === sig) return;

    const alreadyInitialized = lastOpenedArtifactSigRef.current !== null;
    const planWorkflow = getPlanWorkflowMeta(linkedIssue?.extension_metadata);
    const shouldAutoOpenOnMount =
      planWorkflow?.status === 'awaiting_approval' ||
      !isPlanApprovedFn(workspaceId, `artifact:${effectiveIssueId}:${planArtifact.path}`);

    lastOpenedArtifactSigRef.current = sig;

    if (alreadyInitialized || shouldAutoOpenOnMount) {
      void queryClient.invalidateQueries({
        queryKey: ['workbench-artifact-text', effectiveIssueId, planArtifact.path],
      });
      openInWorkbench(workspaceId, {
        type: 'artifact',
        issueId: effectiveIssueId,
        path: planArtifact.path,
        name: planArtifact.name,
        mime: planArtifact.mime,
        sizeBytes: planArtifact.size,
      });
    }
  }, [
    effectiveIssueId,
    isPlanApprovedFn,
    linkedIssue?.extension_metadata,
    planArtifact,
    queryClient,
    workspaceId,
  ]);

  // 2. Auto-open inline `plan_presentation` (Claude / Codex) when no disk plan.md overrides it
  const latestInlinePlan = useMemo(() => {
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const entry = entries[i];
      if (entry?.type !== 'NORMALIZED_ENTRY') continue;
      const et = entry.content.entry_type;
      if (
        et.type === 'tool_use' &&
        et.action_type.action === 'plan_presentation' &&
        et.action_type.plan.trim()
      ) {
        return {
          plan: et.action_type.plan,
          key: entry.patchKey,
          status: et.status,
        };
      }
    }
    return null;
  }, [entries]);

  useEffect(() => {
    if (!workspaceId || !latestInlinePlan || planArtifact) return;
    const approvalId =
      latestInlinePlan.status.status === 'pending_approval'
        ? latestInlinePlan.status.approval_id
        : pendingApproval?.approvalId;
    const sig = `${workspaceId}:${latestInlinePlan.key}:${latestInlinePlan.plan.length}:${approvalId ?? ''}`;
    if (lastOpenedPlanSigRef.current === sig) return;
    lastOpenedPlanSigRef.current = sig;

    openInWorkbench(workspaceId, {
      type: 'plan',
      title: 'plan.md',
      path: 'plan.md',
      issueId: effectiveIssueId,
      sessionId,
      inlineContent: latestInlinePlan.plan,
      planApprovalId: approvalId,
      planExecutionProcessId: pendingApproval?.executionProcessId,
    });
  }, [
    effectiveIssueId,
    latestInlinePlan,
    pendingApproval?.approvalId,
    pendingApproval?.executionProcessId,
    planArtifact,
    sessionId,
    workspaceId,
  ]);

  // 3. Flip single-card Plan-First metadata from `planning` -> `awaiting_approval`
  useEffect(() => {
    if (!linkedIssue || isAttemptRunning || !planArtifact) return;
    const wf = getPlanWorkflowMeta(linkedIssue.extension_metadata);
    if (!wf || wf.status !== 'planning') return;
    if (markedAwaitingIssueIdRef.current === linkedIssue.id) return;
    markedAwaitingIssueIdRef.current = linkedIssue.id;

    void kanbanApi
      .updateIssue(linkedIssue.id, {
        extension_metadata: {
          plan_workflow: {
            enabled: true,
            status: 'awaiting_approval',
            plan_path: planArtifact.path,
          },
        },
      })
      .then(() => {
        void queryClient.invalidateQueries({
          queryKey: ['issue', linkedIssue.id],
        });
      })
      .catch(() => {
        markedAwaitingIssueIdRef.current = null;
      });
  }, [isAttemptRunning, linkedIssue, planArtifact, queryClient]);
}
