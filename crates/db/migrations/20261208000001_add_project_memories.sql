CREATE TABLE IF NOT EXISTS project_memories (
    id                  BLOB PRIMARY KEY NOT NULL,
    project_id          BLOB REFERENCES projects(id) ON DELETE CASCADE,
    slug                TEXT NOT NULL,
    category            TEXT NOT NULL DEFAULT 'convention',
    content             TEXT NOT NULL,
    rationale           TEXT,
    inject_mode         TEXT NOT NULL DEFAULT 'always',
    status              TEXT NOT NULL DEFAULT 'active',
    source              TEXT NOT NULL DEFAULT 'owner_learn',
    source_cli          TEXT,
    source_issue_id     BLOB REFERENCES issues(id) ON DELETE SET NULL,
    source_workspace_id BLOB REFERENCES workspaces(id) ON DELETE SET NULL,
    created_at          TEXT NOT NULL DEFAULT (datetime('now','subsec')),
    updated_at          TEXT NOT NULL DEFAULT (datetime('now','subsec'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_project_memories_active_global_slug
    ON project_memories(slug)
    WHERE project_id IS NULL AND status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_project_memories_active_scoped_slug
    ON project_memories(project_id, slug)
    WHERE project_id IS NOT NULL AND status = 'active';

CREATE INDEX IF NOT EXISTS idx_project_memories_lookup
    ON project_memories(project_id, status, inject_mode);

CREATE TABLE IF NOT EXISTS workspace_memories (
    workspace_id BLOB NOT NULL,
    memory_slug  TEXT NOT NULL,
    PRIMARY KEY (workspace_id, memory_slug),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
);
