import { describe, expect, it } from 'vitest';
import type { ApprovalInfo } from 'shared/types';
import type { PatchTypeWithKey } from '@/shared/hooks/useConversationHistory/types';
import { extractPendingApprovalContext } from './extractPendingApprovalContext';

function makeToolEntry(
  patchKey: string,
  approvalId: string,
  toolName: string,
  actionType: Extract<
    Extract<
      PatchTypeWithKey,
      { type: 'NORMALIZED_ENTRY' }
    >['content']['entry_type'],
    { type: 'tool_use' }
  >['action_type']
): PatchTypeWithKey {
  return {
    type: 'NORMALIZED_ENTRY',
    patchKey,
    executionProcessId: 'proc-1',
    content: {
      timestamp: null,
      content: '',
      entry_type: {
        type: 'tool_use',
        tool_name: toolName,
        action_type: actionType,
        status: {
          status: 'pending_approval',
          approval_id: approvalId,
          requested_at: '2026-12-09T10:00:00Z',
          timeout_at: '2026-12-09T10:05:00Z',
        },
      },
    },
  };
}

function makeApprovalInfo(overrides: Partial<ApprovalInfo>): ApprovalInfo {
  return {
    approval_id: 'appr-1',
    tool_name: 'Bash',
    execution_process_id: 'proc-1',
    is_question: false,
    kind: 'tool',
    created_at: '2026-12-09T10:00:00Z',
    timeout_at: '2026-12-09T10:05:00Z',
    ...overrides,
  };
}

describe('extractPendingApprovalContext', () => {
  it('extracts Bash command summary and entry patchKey', () => {
    const info = makeApprovalInfo({
      approval_id: 'appr-bash',
      tool_name: 'Bash',
    });
    const entries = [
      makeToolEntry('patch-bash', 'appr-bash', 'Bash', {
        action: 'command_run',
        command: 'cargo test -p server\n--nocapture',
        result: null,
        category: 'other',
      }),
    ];

    const res = extractPendingApprovalContext(info, entries);
    expect(res.toolTitle).toBe('Bash');
    expect(res.toolSubject).toBe('cargo test -p server --nocapture');
    expect(res.entryPatchKey).toBe('patch-bash');
    expect(res.isPlanApproval).toBe(false);
    expect(res.isQuestion).toBe(false);
  });

  it('extracts file path for Edit tool', () => {
    const info = makeApprovalInfo({
      approval_id: 'appr-edit',
      tool_name: 'Edit',
    });
    const entries = [
      makeToolEntry('patch-edit', 'appr-edit', 'Edit', {
        action: 'file_edit',
        path: 'packages/ui/src/components/SessionChatBox.tsx',
        changes: [],
      }),
    ];

    const res = extractPendingApprovalContext(info, entries);
    expect(res.toolTitle).toBe('Edit');
    expect(res.toolSubject).toBe(
      'packages/ui/src/components/SessionChatBox.tsx'
    );
    expect(res.entryPatchKey).toBe('patch-edit');
  });

  it('formats MCP tool name and compact arguments', () => {
    const info = makeApprovalInfo({
      approval_id: 'appr-mcp',
      tool_name: 'mcp__hivekanban__merge_issue',
    });
    const entries = [
      makeToolEntry('patch-mcp', 'appr-mcp', 'mcp__hivekanban__merge_issue', {
        action: 'tool',
        tool_name: 'mcp__hivekanban__merge_issue',
        arguments: { issue_id: 'HK-142', branch: 'feat/steer' },
        result: null,
      }),
    ];

    const res = extractPendingApprovalContext(info, entries);
    expect(res.toolTitle).toBe('hivekanban · merge_issue');
    expect(res.toolSubject).toBe('issue_id: HK-142, branch: feat/steer');
  });

  it('extracts ExitPlanMode title and section/line summary', () => {
    const planText =
      '# Implementation Plan\n\n## Phase 1\nStep A\n\n## Phase 2\nStep B\n';
    const info = makeApprovalInfo({
      approval_id: 'appr-plan',
      tool_name: 'ExitPlanMode',
      kind: 'plan_approval',
    });
    const entries = [
      makeToolEntry('patch-plan', 'appr-plan', 'ExitPlanMode', {
        action: 'plan_presentation',
        plan: planText,
      }),
    ];

    const res = extractPendingApprovalContext(info, entries);
    expect(res.isPlanApproval).toBe(true);
    expect(res.toolTitle).toBe('Implementation Plan');
    expect(res.toolSubject).toBe('2 mục · 7 dòng');
    expect(res.planContent).toBe(planText);
  });

  it('uses clear fallback title when ExitPlanMode has no inline content yet', () => {
    const info = makeApprovalInfo({
      approval_id: 'appr-plan-empty',
      tool_name: 'ExitPlanMode',
      kind: 'plan_approval',
    });

    const res = extractPendingApprovalContext(info, []);
    expect(res.isPlanApproval).toBe(true);
    expect(res.toolTitle).toBe('Duyệt kế hoạch (ExitPlanMode)');
    expect(res.toolSubject).toBeUndefined();
  });

  it('parses merge_issue git action metadata without marking it as plan approval', () => {
    const info = makeApprovalInfo({
      approval_id: 'appr-git',
      tool_name: 'merge_issue',
      kind: 'plan_approval',
      plan_content: JSON.stringify({
        action: 'merge',
        issue_id: 'id-1',
        issue_key: 'HK-142',
        project_id: 'proj-1',
        workspace_id: 'ws-1',
        branch: 'feat/steer',
        destination: 'main',
        head_sha: 'abcdef123456',
        push_after: true,
      }),
    });

    const res = extractPendingApprovalContext(info, []);
    expect(res.isPlanApproval).toBe(false);
    expect(res.gitAction).toEqual({
      action: 'merge',
      issueId: 'id-1',
      issueKey: 'HK-142',
      projectId: 'proj-1',
      workspaceId: 'ws-1',
      branch: 'feat/steer',
      destination: 'main',
      headSha: 'abcdef123456',
      pushAfter: true,
    });
  });

  it('extracts AskUserQuestion questions from matching entry or fallback', () => {
    const info = makeApprovalInfo({
      approval_id: 'appr-q',
      tool_name: 'AskUserQuestion',
      is_question: true,
      kind: 'question',
    });
    const entries = [
      makeToolEntry('patch-q', 'appr-q', 'AskUserQuestion', {
        action: 'ask_user_question',
        questions: [
          {
            question: 'Which mode?',
            header: 'Mode',
            multiSelect: false,
            options: [{ label: 'FIFO', description: 'One by one' }],
          },
        ],
      }),
    ];

    const res = extractPendingApprovalContext(info, entries);
    expect(res.isQuestion).toBe(true);
    expect(res.questions).toHaveLength(1);
    expect(res.questions?.[0]?.question).toBe('Which mode?');
    expect(res.entryPatchKey).toBe('patch-q');
  });
});
