import type { CreateModeInitialState } from '@/shared/types/createMode';
import type { DraftWorkspaceData, ExecutorConfig } from 'shared/types';
import { BaseCodingAgent, ScratchType } from 'shared/types';
import type { AppRuntime } from '@/shared/hooks/useAppRuntime';
import { scratchApi } from '@/shared/lib/api';
import { localStorageScratchUpdate } from '@/shared/hooks/useLocalStorageScratch';

interface WorkspaceDefaultsLike {
  preferredRepos?: CreateModeInitialState['preferredRepos'];
  project_id?: string | null;
}

interface LocalWorkspaceLike {
  id: string;
}

interface LinkedIssueSource {
  id: string;
  simple_id: string;
  title: string;
}

export const DEFAULT_WORKSPACE_CREATE_DRAFT_ID =
  '00000000-0000-0000-0000-000000000001';

export function buildWorkspaceCreatePrompt(
  title: string | null | undefined,
  description: string | null | undefined
): string | null {
  const trimmedTitle = title?.trim();
  if (!trimmedTitle) return null;

  const trimmedDescription = description?.trim();
  return trimmedDescription
    ? `${trimmedTitle}\n\n${trimmedDescription}`
    : trimmedTitle;
}

export function buildLinkedIssueCreateState(
  issue: LinkedIssueSource | null | undefined,
  projectId: string
): NonNullable<CreateModeInitialState['linkedIssue']> | null {
  if (!issue) return null;
  return {
    issueId: issue.id,
    simpleId: issue.simple_id,
    title: issue.title,
    remoteProjectId: projectId,
  };
}

const AGENT_ALIAS_MAP: Record<string, BaseCodingAgent> = {
  AGY: BaseCodingAgent.ANTIGRAVITY,
  MIMO: BaseCodingAgent.MIMO_CODE,
  QWEN: BaseCodingAgent.QWEN_CODE,
  CURSOR: BaseCodingAgent.CURSOR_AGENT,
};

function parseBaseCodingAgent(raw: string | null | undefined): BaseCodingAgent | null {
  const normalized = raw?.trim().toUpperCase();
  if (!normalized) return null;
  if (normalized in AGENT_ALIAS_MAP) {
    return AGENT_ALIAS_MAP[normalized]!;
  }
  const known = Object.values(BaseCodingAgent) as string[];
  return known.includes(normalized) ? (normalized as BaseCodingAgent) : null;
}

/**
 * Resolve initial executor & variant from card description tags
 * (`Execution agent: ...` / pipeline directive and `Tier: fast|design|strong`).
 */
export function resolveExecutorConfigFromDescription(
  description: string | null | undefined,
  defaultExecutor?: BaseCodingAgent | null
): ExecutorConfig | null {
  const desc = description ?? '';
  const agentMatch =
    desc.match(/^\s*Execution agent:\s*([A-Za-z0-9_-]+)/im) ??
    desc.match(/^- Run this card with the \*\*([A-Za-z0-9_-]+)\*\* execution agent:/im);
  const tierMatch = desc.match(/^\s*Tier:\s*([A-Za-z0-9_-]+)/im);

  const explicitExecutor = parseBaseCodingAgent(agentMatch?.[1]);
  const tier = tierMatch?.[1]?.trim().toLowerCase() ?? null;

  let executor = explicitExecutor;
  if (!executor) {
    if (tier === 'fast') {
      executor = BaseCodingAgent.CODEX;
    } else if (tier === 'design') {
      executor = BaseCodingAgent.ANTIGRAVITY;
    } else if (tier === 'strong') {
      executor = defaultExecutor ?? null;
    }
  }

  if (!executor) return null;

  const variant =
    tier === 'fast'
      ? 'FAST'
      : tier === 'design' || tier === 'strong'
        ? 'DEFAULT'
        : null;

  return {
    executor,
    variant,
    model_id: null,
    agent_id: null,
    reasoning_id: null,
    permission_policy: null,
  };
}

export function buildWorkspaceCreateInitialState(args: {
  prompt: string | null;
  defaults?: WorkspaceDefaultsLike | null;
  linkedIssue?: CreateModeInitialState['linkedIssue'];
  executorConfig?: CreateModeInitialState['executorConfig'];
}): CreateModeInitialState {
  return {
    initialPrompt: args.prompt,
    preferredRepos: args.defaults?.preferredRepos ?? null,
    project_id: args.defaults?.project_id ?? null,
    linkedIssue: args.linkedIssue ?? null,
    executorConfig: args.executorConfig ?? null,
  };
}

export function buildLocalWorkspaceIdSet(
  activeWorkspaces: LocalWorkspaceLike[],
  archivedWorkspaces: LocalWorkspaceLike[]
): Set<string> {
  return new Set([
    ...activeWorkspaces.map((workspace) => workspace.id),
    ...archivedWorkspaces.map((workspace) => workspace.id),
  ]);
}

export function toDraftWorkspaceData(
  initialState: CreateModeInitialState
): DraftWorkspaceData {
  return {
    message: initialState.initialPrompt ?? '',
    repos:
      initialState.preferredRepos?.map((repo) => ({
        repo_id: repo.repo_id,
        target_branch: repo.target_branch ?? '',
      })) ?? [],
    executor_config: initialState.executorConfig ?? null,
    linked_issue: initialState.linkedIssue
      ? {
          issue_id: initialState.linkedIssue.issueId,
          simple_id: initialState.linkedIssue.simpleId ?? '',
          title: initialState.linkedIssue.title ?? '',
          remote_project_id: initialState.linkedIssue.remoteProjectId,
        }
      : null,
    attachments: [],
  };
}

export async function persistWorkspaceCreateDraft(
  initialState: CreateModeInitialState,
  draftId = DEFAULT_WORKSPACE_CREATE_DRAFT_ID,
  runtime: AppRuntime = 'local'
): Promise<string | null> {
  const draftData = toDraftWorkspaceData(initialState);
  const payload = {
    type: 'DRAFT_WORKSPACE' as const,
    data: draftData,
  };

  try {
    if (runtime === 'remote') {
      const didPersist = localStorageScratchUpdate(
        ScratchType.DRAFT_WORKSPACE,
        draftId,
        {
          payload,
        }
      );
      if (!didPersist) {
        throw new Error('Failed to persist create-workspace draft in storage');
      }
    } else {
      await scratchApi.update(ScratchType.DRAFT_WORKSPACE, draftId, {
        payload,
      });
    }
    return draftId;
  } catch (error) {
    console.error('Failed to persist create-workspace draft:', error);
    return null;
  }
}
