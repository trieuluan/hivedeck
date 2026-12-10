CREATE TABLE IF NOT EXISTS pending_git_confirmations (
    id                    BLOB PRIMARY KEY NOT NULL,
    project_id            BLOB REFERENCES projects(id) ON DELETE CASCADE,
    captain_workspace_id  BLOB NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    captain_session_id    BLOB REFERENCES sessions(id) ON DELETE SET NULL,
    issue_id              BLOB REFERENCES issues(id) ON DELETE CASCADE,
    workspace_id          BLOB REFERENCES workspaces(id) ON DELETE CASCADE,
    repo_id               BLOB REFERENCES repos(id) ON DELETE CASCADE,
    action_kind           TEXT NOT NULL,
    request_payload_json  TEXT NOT NULL,
    summary_json          TEXT NOT NULL,
    expected_head_sha     TEXT,
    status                TEXT NOT NULL DEFAULT 'pending',
    error                 TEXT,
    created_at            TEXT NOT NULL DEFAULT (datetime('now','subsec')),
    resolved_at           TEXT
);

CREATE INDEX IF NOT EXISTS idx_pending_git_confirmations_captain_pending
    ON pending_git_confirmations (captain_workspace_id, status, created_at ASC)
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_pending_git_confirmations_project_pending
    ON pending_git_confirmations (project_id, status, created_at ASC)
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_pending_git_confirmations_issue_pending
    ON pending_git_confirmations (issue_id, status)
    WHERE status = 'pending';
