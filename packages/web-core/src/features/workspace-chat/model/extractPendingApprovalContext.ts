import type { ApprovalInfo, AskUserQuestionItem } from 'shared/types';
import type { PatchTypeWithKey } from '@/shared/hooks/useConversationHistory/types';
import type { GitActionApprovalInfo } from '@vibe/ui/components/PendingApprovalTray';

export interface ExtractedPendingApproval {
  approvalId: string;
  toolName: string;
  timeoutAt: string;
  executionProcessId: string;
  questions?: AskUserQuestionItem[];
  isQuestion: boolean;
  gitAction?: GitActionApprovalInfo;
  isPlanApproval: boolean;
  entryPatchKey?: string;
  toolTitle: string;
  toolSubject?: string;
  planContent?: string;
}

function collapseSingleLine(
  value: string | null | undefined,
  maxLen: number
): string | undefined {
  if (!value) return undefined;
  const collapsed = value.replace(/\s+/g, ' ').trim();
  if (!collapsed) return undefined;
  if (collapsed.length <= maxLen) return collapsed;
  return `${collapsed.slice(0, maxLen - 1)}…`;
}

function formatMcpToolName(rawName: string): string {
  const cleaned = rawName.replace(/^mcp__/, '').trim();
  if (!cleaned) return 'Tool';
  return cleaned.includes('__') ? cleaned.replace(/__/g, ' · ') : cleaned;
}

function formatCompactArgs(args: unknown, maxLen: number): string | undefined {
  if (args == null) return undefined;
  if (typeof args === 'string') return collapseSingleLine(args, maxLen);
  if (typeof args === 'object' && !Array.isArray(args)) {
    const entries = Object.entries(args as Record<string, unknown>);
    if (entries.length === 0) return undefined;
    const parts = entries.slice(0, 3).map(([k, v]) => {
      const rendered =
        typeof v === 'string'
          ? v
          : typeof v === 'number' || typeof v === 'boolean'
            ? String(v)
            : JSON.stringify(v);
      return `${k}: ${rendered}`;
    });
    const joined =
      entries.length > 3 ? `${parts.join(', ')}, …` : parts.join(', ');
    return collapseSingleLine(joined, maxLen);
  }
  return collapseSingleLine(JSON.stringify(args), maxLen);
}

function parsePlanHeadingAndSummary(planContent: string | undefined): {
  title: string;
  subject?: string;
} {
  if (!planContent || !planContent.trim()) {
    return { title: 'Duyệt kế hoạch (ExitPlanMode)' };
  }
  const headingMatch = planContent.match(/^#\s+(.+)$/m);
  const title = headingMatch?.[1]?.trim() || 'Duyệt kế hoạch (ExitPlanMode)';
  const sectionCount = (planContent.match(/^#{2,3}\s+/gm) ?? []).length;
  const lineCount = planContent.trim().split('\n').length;
  const subject =
    sectionCount > 0
      ? `${sectionCount} mục · ${lineCount} dòng`
      : `${lineCount} dòng`;
  return { title, subject };
}

function parseGitAction(info: ApprovalInfo): GitActionApprovalInfo | undefined {
  if (
    (info.tool_name !== 'merge_issue' &&
      info.tool_name !== 'push_issue' &&
      info.tool_name !== 'create_release_tag') ||
    !info.plan_content
  ) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(info.plan_content) as {
      action?: string;
      issue_id?: string;
      issue_key?: string;
      project_id?: string;
      workspace_id?: string;
      branch?: string;
      destination?: string;
      head_sha?: string | null;
      push_after?: boolean;
      repo_name?: string;
      tag_name?: string;
      latest_tag?: string | null;
      commits_ahead?: number;
      warning?: string | null;
    };
    if (
      info.tool_name === 'create_release_tag' &&
      parsed.tag_name &&
      parsed.destination
    ) {
      return {
        action: parsed.action ?? 'release_tag',
        destination: parsed.destination,
        headSha: parsed.head_sha ?? null,
        pushAfter: Boolean(parsed.push_after),
        repoName: parsed.repo_name,
        tagName: parsed.tag_name,
        latestTag: parsed.latest_tag ?? null,
        commitsAhead: parsed.commits_ahead ?? 0,
        warning: parsed.warning ?? null,
      };
    }
    if (parsed.issue_id && parsed.branch && parsed.destination) {
      return {
        action: parsed.action ?? 'merge',
        issueId: parsed.issue_id,
        issueKey: parsed.issue_key ?? 'ISSUE',
        projectId: parsed.project_id ?? '',
        workspaceId: parsed.workspace_id ?? '',
        branch: parsed.branch,
        destination: parsed.destination,
        headSha: parsed.head_sha ?? null,
        pushAfter: Boolean(parsed.push_after),
      };
    }
  } catch {
    // Ignore malformed metadata
  }
  return undefined;
}

export function extractPendingApprovalContext(
  info: ApprovalInfo,
  entries: PatchTypeWithKey[]
): ExtractedPendingApproval {
  let matchedPatchKey: string | undefined;
  let matchedEntryContent = '';
  let matchedEntryType:
    | Extract<
        Extract<
          PatchTypeWithKey,
          { type: 'NORMALIZED_ENTRY' }
        >['content']['entry_type'],
        { type: 'tool_use' }
      >
    | undefined;

  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry.type !== 'NORMALIZED_ENTRY') continue;
    const entryType = entry.content.entry_type;
    if (
      entryType.type === 'tool_use' &&
      entryType.status.status === 'pending_approval' &&
      entryType.status.approval_id === info.approval_id
    ) {
      matchedPatchKey = entry.patchKey;
      matchedEntryContent = entry.content.content;
      matchedEntryType = entryType;
      break;
    }
  }

  const matchedAction = matchedEntryType?.action_type;

  let questions: AskUserQuestionItem[] | undefined;
  if (matchedAction?.action === 'ask_user_question') {
    questions = matchedAction.questions;
  } else if (info.questions && info.questions.length > 0) {
    questions = info.questions.map((q) => ({
      question: q.question,
      header: q.header ?? '',
      multiSelect: q.multiSelect,
      options: q.options.map((o) => ({
        label: o.label,
        description: o.description ?? '',
      })),
    }));
  } else if (info.is_question || info.kind === 'question') {
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      if (entry.type !== 'NORMALIZED_ENTRY') continue;
      const entryType = entry.content.entry_type;
      if (
        entryType.type === 'tool_use' &&
        entryType.action_type.action === 'ask_user_question' &&
        entryType.action_type.questions.length > 0
      ) {
        questions = entryType.action_type.questions;
        matchedPatchKey = matchedPatchKey ?? entry.patchKey;
        break;
      }
    }
  }

  const isQuestion = Boolean(
    info.is_question ||
      info.kind === 'question' ||
      (questions && questions.length > 0)
  );
  const gitAction = parseGitAction(info);
  const isPlanApproval =
    !gitAction &&
    !isQuestion &&
    (info.kind === 'plan_approval' ||
      info.tool_name === 'ExitPlanMode' ||
      info.tool_name === 'codex.plan' ||
      info.tool_name === 'plan' ||
      matchedAction?.action === 'plan_presentation');

  const planContent =
    matchedAction?.action === 'plan_presentation'
      ? matchedAction.plan
      : info.plan_content;

  let toolTitle = formatMcpToolName(info.tool_name || 'Tool');
  let toolSubject: string | undefined;

  if (isPlanApproval) {
    const parsedPlan = parsePlanHeadingAndSummary(planContent);
    toolTitle = parsedPlan.title;
    toolSubject = parsedPlan.subject;
  } else if (matchedAction) {
    switch (matchedAction.action) {
      case 'command_run':
        toolTitle = info.tool_name || 'Bash';
        toolSubject = collapseSingleLine(matchedAction.command, 140);
        break;
      case 'file_edit':
        toolTitle = info.tool_name || 'Edit';
        toolSubject = matchedAction.path;
        break;
      case 'file_read':
        toolTitle = info.tool_name || 'Read';
        toolSubject = matchedAction.path;
        break;
      case 'web_fetch':
        toolTitle = info.tool_name || 'Fetch';
        toolSubject = matchedAction.url;
        break;
      case 'search':
        toolTitle = info.tool_name || 'Search';
        toolSubject = matchedAction.query;
        break;
      case 'task_create':
        toolTitle = info.tool_name || 'Task';
        toolSubject = collapseSingleLine(matchedAction.description, 120);
        break;
      case 'tool':
        toolTitle = formatMcpToolName(
          matchedAction.tool_name || info.tool_name
        );
        toolSubject = formatCompactArgs(matchedAction.arguments, 120);
        break;
      case 'other':
        toolTitle = info.tool_name || 'Tool';
        toolSubject = collapseSingleLine(
          matchedAction.description || matchedEntryContent,
          120
        );
        break;
      default:
        toolTitle = formatMcpToolName(info.tool_name || 'Tool');
    }
  }

  return {
    approvalId: info.approval_id,
    toolName: info.tool_name,
    timeoutAt: info.timeout_at,
    executionProcessId: info.execution_process_id,
    questions,
    isQuestion,
    gitAction,
    isPlanApproval,
    entryPatchKey: matchedPatchKey,
    toolTitle,
    toolSubject,
    planContent,
  };
}
