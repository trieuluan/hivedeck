import { describe, expect, it } from 'vitest';
import type { Issue } from 'shared/remote-types';
import type { RepoBranchStatus } from 'shared/types';
import {
  computeWorkspaceHasCodeChanges,
  isIssueScopeApproved,
  resolveDoneStatusId,
  resolveWorkspaceApprovalState,
  type ProjectStatusSummary,
} from './workspaceIssueApproval';

function makeIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    id: 'issue-1',
    project_id: 'project-1',
    issue_number: 9,
    simple_id: 'MOBI-9',
    status_id: 'status-review',
    title: 'MOBI-9 full UI/UX mockup',
    description: null,
    priority: null,
    start_date: null,
    target_date: null,
    completed_at: null,
    sort_order: 1,
    parent_issue_id: null,
    parent_issue_sort_order: null,
    extension_metadata: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeBranchStatus(
  overrides: Partial<RepoBranchStatus> = {}
): RepoBranchStatus {
  return {
    repo_id: 'repo-1',
    repo_name: 'mobileapp.tourscomplete.com',
    commits_behind: 0,
    commits_ahead: 0,
    has_uncommitted_changes: false,
    head_oid: '5156ad89abcdef1234567890abcdef1234567890',
    uncommitted_count: 0,
    untracked_count: 0,
    target_branch_name: 'ver3.1-currency',
    remote_commits_behind: 0,
    remote_commits_ahead: 0,
    merges: [],
    is_rebase_in_progress: false,
    conflict_op: null,
    conflicted_files: [],
    is_target_remote: false,
    ...overrides,
  };
}

const PROJECT_STATUSES: ProjectStatusSummary[] = [
  { id: 'status-todo', name: 'To Do', sort_order: 1, is_terminal: false },
  {
    id: 'status-review',
    name: 'In Review',
    sort_order: 2,
    is_terminal: false,
  },
  { id: 'status-done', name: 'Done', sort_order: 3, is_terminal: true },
  {
    id: 'status-cancelled',
    name: 'Cancelled',
    sort_order: 4,
    is_terminal: true,
  },
];

describe('workspaceIssueApproval', () => {
  it('treats workspaces with only commits_behind (e.g. down 2) and 0 diffs/ahead/uncommitted as no-code', () => {
    expect(
      computeWorkspaceHasCodeChanges({
        diffsCount: 0,
        summaryFilesChanged: 0,
        branchStatus: [makeBranchStatus({ commits_behind: 2 })],
      })
    ).toBe(false);

    expect(
      computeWorkspaceHasCodeChanges({
        diffsCount: 0,
        summaryFilesChanged: 0,
        branchStatus: [makeBranchStatus({ commits_ahead: 1 })],
      })
    ).toBe(true);

    expect(
      computeWorkspaceHasCodeChanges({
        diffsCount: 2,
        summaryFilesChanged: 0,
        branchStatus: [makeBranchStatus()],
      })
    ).toBe(true);

    expect(
      computeWorkspaceHasCodeChanges({
        diffsCount: 0,
        summaryFilesChanged: 0,
        branchStatus: [makeBranchStatus({ uncommitted_count: 1 })],
      })
    ).toBe(true);

    expect(
      computeWorkspaceHasCodeChanges({
        diffsCount: 0,
        summaryFilesChanged: 0,
        branchStatus: [makeBranchStatus({ is_rebase_in_progress: true })],
      })
    ).toBe(true);
  });

  it('requires no-code approval in In Review, then recognizes scope=issue or Done', () => {
    const headOid = '5156ad89abcdef1234567890abcdef1234567890';

    expect(resolveDoneStatusId(PROJECT_STATUSES)).toBe('status-done');

    const pendingNoCode = resolveWorkspaceApprovalState({
      issue: makeIssue(),
      headOid,
      hasCodeChanges: false,
      branchStatusLoaded: true,
      isMerged: false,
      projectStatuses: PROJECT_STATUSES,
    });
    expect(pendingNoCode).toEqual({
      mode: 'no_code',
      isApproved: false,
      needsApproval: true,
      doneStatusId: 'status-done',
    });

    const approvedIssue = makeIssue({
      approval_scope: 'issue',
      approval_owner: 'owner',
      approval_revision: null,
    });
    expect(isIssueScopeApproved(approvedIssue)).toBe(true);
    expect(
      resolveWorkspaceApprovalState({
        issue: approvedIssue,
        headOid,
        hasCodeChanges: false,
        branchStatusLoaded: true,
        isMerged: false,
        projectStatuses: PROJECT_STATUSES,
      })
    ).toEqual({
      mode: 'no_code',
      isApproved: true,
      needsApproval: false,
      doneStatusId: 'status-done',
    });

    const alreadyDone = makeIssue({ status_id: 'status-done' });
    expect(
      resolveWorkspaceApprovalState({
        issue: alreadyDone,
        headOid,
        hasCodeChanges: false,
        branchStatusLoaded: true,
        isMerged: false,
        projectStatuses: PROJECT_STATUSES,
      })
    ).toEqual({
      mode: 'no_code',
      isApproved: true,
      needsApproval: false,
      doneStatusId: 'status-done',
    });
  });

  it('waits until branchStatus loads before surfacing no_code approval button', () => {
    expect(
      resolveWorkspaceApprovalState({
        issue: makeIssue(),
        headOid: null,
        hasCodeChanges: false,
        branchStatusLoaded: false,
        isMerged: false,
        projectStatuses: PROJECT_STATUSES,
      })
    ).toEqual({
      mode: 'no_code',
      isApproved: false,
      needsApproval: false,
      doneStatusId: 'status-done',
    });
  });

  it('still requires revision approval matching HEAD when workspace has code changes', () => {
    const headOid = '5156ad89abcdef1234567890abcdef1234567890';
    const issueWithIssueScopeOnly = makeIssue({
      approval_scope: 'issue',
      approval_owner: 'owner',
      approval_revision: null,
    });

    expect(
      resolveWorkspaceApprovalState({
        issue: issueWithIssueScopeOnly,
        headOid,
        hasCodeChanges: true,
        branchStatusLoaded: true,
        isMerged: false,
        projectStatuses: PROJECT_STATUSES,
      })
    ).toEqual({
      mode: 'code',
      isApproved: false,
      needsApproval: true,
      doneStatusId: 'status-done',
    });

    expect(
      resolveWorkspaceApprovalState({
        issue: makeIssue({
          approval_scope: 'revision',
          approval_owner: 'owner',
          approval_revision: headOid,
        }),
        headOid,
        hasCodeChanges: true,
        branchStatusLoaded: true,
        isMerged: false,
        projectStatuses: PROJECT_STATUSES,
      })
    ).toEqual({
      mode: 'code',
      isApproved: true,
      needsApproval: false,
      doneStatusId: 'status-done',
    });
  });
});
