import { describe, expect, it } from 'vitest';
import type { PendingGitConfirmation } from 'shared/types';
import { parsePendingGitConfirmation } from './usePendingGitConfirmations';

function makeConfirmation(
  overrides: Partial<PendingGitConfirmation> = {}
): PendingGitConfirmation {
  return {
    id: 'conf-1',
    project_id: 'proj-1',
    captain_workspace_id: 'cap-1',
    captain_session_id: 'sess-1',
    issue_id: 'issue-1',
    workspace_id: 'ws-1',
    repo_id: 'repo-1',
    action_kind: 'merge_workspace',
    request_payload_json: '{}',
    summary_json: JSON.stringify({
      action: 'merge',
      issue_id: 'issue-1',
      issue_key: 'HK-12',
      project_id: 'proj-1',
      workspace_id: 'ws-1',
      branch: 'hk/12-fix',
      destination: 'main',
      head_sha: 'deadbeef123456',
      push_after: true,
    }),
    expected_head_sha: 'deadbeef123456',
    status: 'pending',
    error: null,
    created_at: '2026-12-10T00:00:00Z',
    resolved_at: null,
    ...overrides,
  };
}

describe('parsePendingGitConfirmation', () => {
  it('parses issue merge and push confirmations into GitActionApprovalInfo', () => {
    const parsed = parsePendingGitConfirmation(makeConfirmation());
    expect(parsed).not.toBeNull();
    expect(parsed!.toolTitle).toBe('merge_issue');
    expect(parsed!.gitAction).toEqual({
      action: 'merge',
      issueId: 'issue-1',
      issueKey: 'HK-12',
      projectId: 'proj-1',
      workspaceId: 'ws-1',
      branch: 'hk/12-fix',
      destination: 'main',
      headSha: 'deadbeef123456',
      pushAfter: true,
    });
  });

  it('parses release_tag confirmations without issue_id', () => {
    const parsed = parsePendingGitConfirmation(
      makeConfirmation({
        issue_id: null,
        workspace_id: null,
        action_kind: 'release_tag',
        expected_head_sha: 'cafe1234',
        summary_json: JSON.stringify({
          action: 'release_tag',
          repo_id: 'repo-1',
          repo_name: 'hivedeck',
          destination: 'main',
          head_sha: 'cafe1234',
          latest_tag: 'v0.9.0',
          tag_name: 'v0.10.0',
          push_after: true,
          commits_ahead: 3,
          warning: '1 card in review',
        }),
      })
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.toolTitle).toBe('create_release_tag');
    expect(parsed!.gitAction.tagName).toBe('v0.10.0');
    expect(parsed!.gitAction.commitsAhead).toBe(3);
    expect(parsed!.gitAction.warning).toBe('1 card in review');
  });

  it('returns null gracefully on malformed summary_json', () => {
    expect(
      parsePendingGitConfirmation(makeConfirmation({ summary_json: '{bad' }))
    ).toBeNull();
  });
});
