import type { PatchTypeWithKey } from '@/shared/hooks/useConversationHistory/types';
import { extractTodoSnapshots } from '@/features/workspace-chat/model/hooks/useTodos';
import {
  isHivekanbanArtifactFilePath,
  isPlanArtifactPath,
} from '@/shared/lib/planWorkflow';
import type { TodoInspectorPayload } from '@/shared/stores/useWorkbenchInspectorStore';

export type PlanLifecycleStage =
  | 'awaiting_approval'
  | 'running'
  | 'completed'
  | 'stopped';

export interface WorkspacePlanExecutionSummary {
  totalSteps: number;
  completedSteps: number;
  activeStepTitle: string | null;
  hasExecutionWorkAfterPlan: boolean;
  latestAgentProcessStatus:
    | 'running'
    | 'completed'
    | 'failed'
    | 'killed'
    | null;
  hasCompletedAgentProcess: boolean;
  todosPayload: TodoInspectorPayload | null;
}

function normalizeProcessStatus(
  raw: string | undefined
): WorkspacePlanExecutionSummary['latestAgentProcessStatus'] {
  if (
    raw === 'running' ||
    raw === 'completed' ||
    raw === 'failed' ||
    raw === 'killed'
  ) {
    return raw;
  }
  return null;
}

export function computeWorkspacePlanExecutionSummary(opts: {
  entries: PatchTypeWithKey[];
  processes: ReadonlyArray<{ run_reason?: string; status?: string }>;
  sessionId?: string;
}): WorkspacePlanExecutionSummary {
  const { entries, processes, sessionId } = opts;

  let lastPlanEntryIndex = -1;
  let lastDiskPlanEditIndex = -1;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (!entry || entry.type !== 'NORMALIZED_ENTRY') continue;
    const et = entry.content.entry_type;
    if (et.type !== 'tool_use') continue;

    if (et.action_type.action === 'plan_presentation') {
      lastPlanEntryIndex = i;
    } else if (
      et.action_type.action === 'file_edit' &&
      isPlanArtifactPath(et.action_type.path)
    ) {
      lastDiskPlanEditIndex = i;
    }
  }

  const anchorIndex = Math.max(lastPlanEntryIndex, lastDiskPlanEditIndex);
  const codingProcs = processes.filter((p) => p.run_reason === 'codingagent');
  const latestProc = codingProcs[codingProcs.length - 1];
  const latestAgentProcessStatus = normalizeProcessStatus(latestProc?.status);
  const hasCompletedAgentProcess = codingProcs.some(
    (p) => p.status === 'completed'
  );

  let hasExecutionWorkAfterPlan = false;
  if (anchorIndex >= 0) {
    for (let i = anchorIndex + 1; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!entry || entry.type !== 'NORMALIZED_ENTRY') continue;
      const et = entry.content.entry_type;
      if (et.type !== 'tool_use') continue;
      const action = et.action_type;
      if (
        (action.action === 'file_edit' &&
          !isHivekanbanArtifactFilePath(action.path)) ||
        action.action === 'command_run' ||
        action.action === 'task_create'
      ) {
        hasExecutionWorkAfterPlan = true;
        break;
      }
    }
  } else {
    hasExecutionWorkAfterPlan = codingProcs.length >= 2;
  }

  const snapshots = extractTodoSnapshots(entries);
  const snap = snapshots[snapshots.length - 1] ?? null;
  const totalSteps = snap ? snap.todos.length : 0;
  const completedSteps = snap
    ? snap.todos.filter(
        (t) => t.status === 'completed' || t.status === 'cancelled'
      ).length
    : 0;
  const activeStepTitle =
    snap?.todos
      .find((t) => t.status === 'in_progress' && t.content.trim().length > 0)
      ?.content.trim() ?? null;
  const todosPayload: TodoInspectorPayload | null = snap
    ? {
        expansionKey: snap.key,
        todos: snap.todos,
        snapshots,
        sessionId,
      }
    : null;

  return {
    totalSteps,
    completedSteps,
    activeStepTitle,
    hasExecutionWorkAfterPlan,
    latestAgentProcessStatus,
    hasCompletedAgentProcess,
    todosPayload,
  };
}

export function resolvePlanLifecycleStage(opts: {
  isAttemptRunning: boolean;
  isStartingExecution?: boolean;
  isInternalHandoff: boolean;
  isPendingToolApproval: boolean;
  isPlanApproved: boolean;
  planWorkflowStatus?: string | null;
  diffFilesChanged: number;
  executionSummary: WorkspacePlanExecutionSummary | null;
}): PlanLifecycleStage {
  if (opts.isPendingToolApproval) {
    return 'awaiting_approval';
  }

  const isUnapprovedPlanFirst =
    !opts.isPlanApproved &&
    (opts.planWorkflowStatus === 'planning' ||
      opts.planWorkflowStatus === 'awaiting_approval');

  if (opts.isStartingExecution || opts.isAttemptRunning) {
    if (!opts.isStartingExecution && isUnapprovedPlanFirst) {
      return 'awaiting_approval';
    }
    return 'running';
  }

  if (isUnapprovedPlanFirst) {
    return 'awaiting_approval';
  }

  const hasImplementationOccurred =
    opts.isInternalHandoff ||
    opts.isPlanApproved ||
    Boolean(opts.executionSummary?.hasExecutionWorkAfterPlan) ||
    (opts.diffFilesChanged > 0 &&
      opts.planWorkflowStatus !== 'awaiting_approval' &&
      opts.planWorkflowStatus !== 'planning');

  if (!hasImplementationOccurred) {
    return 'awaiting_approval';
  }

  const totalSteps = opts.executionSummary?.totalSteps ?? 0;
  const completedSteps = opts.executionSummary?.completedSteps ?? 0;
  const allStepsDone = totalSteps > 0 && completedSteps >= totalSteps;
  const latestStatus = opts.executionSummary?.latestAgentProcessStatus ?? null;

  if (
    (latestStatus === 'failed' || latestStatus === 'killed') &&
    !allStepsDone
  ) {
    return 'stopped';
  }

  return 'completed';
}
