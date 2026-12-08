CREATE TABLE IF NOT EXISTS session_wakeups (
    id            BLOB PRIMARY KEY NOT NULL,
    workspace_id  BLOB NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    session_id    BLOB NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    scheduled_at  TEXT NOT NULL,
    wake_at       TEXT NOT NULL,
    delay_seconds INTEGER NOT NULL,
    reason        TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'pending',
    chained_hop   INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL DEFAULT (datetime('now','subsec')),
    fired_at      TEXT,
    cancelled_at  TEXT,
    error         TEXT
);

CREATE INDEX IF NOT EXISTS idx_session_wakeups_due
    ON session_wakeups (status, wake_at)
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_session_wakeups_session
    ON session_wakeups (session_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_session_wakeups_workspace_pending
    ON session_wakeups (workspace_id, status)
    WHERE status = 'pending';
