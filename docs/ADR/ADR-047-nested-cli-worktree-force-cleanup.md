# ADR-047: Force-Clean Nested CLI Subagent Worktrees and Branches on Card Completion

> Keep turn-end nested worktree pruning clean-only, and force-clean nested `.<cli>/worktrees/*` directories and orphan subagent branches (`worktree-agent-*`) when cards finish, guarded against parallel runs on the same repository.

- **Status**: Accepted
- **Date**: 2026-12-07

## Context

Coding CLI executors (Claude Code, Cursor, Codex, OpenCode, Gemini, Antigravity, etc.) spawn subagents inside nested ephemeral worktrees (`<dir>/.<cli>/worktrees/*`), either inside a card's isolated workspace worktree or at the shared repository root via `--git-common-dir`, along with temporary branches such as `worktree-agent-*`.

Turn-end pruning (`prune_orphan_nested_worktrees` in `crates/executors/src/runtime_ignore.rs`) deliberately skips dirty nested worktrees so mid-card follow-up turns never lose uncommitted subagent changes. Consequently, once a card is merged, approved, archived, moved to a terminal status (`Done`/`Cancelled`), or deleted, dirty/locked nested worktrees and `worktree-agent-*` branches remained on disk and in `.git`.

## Decision

1. **Multi-CLI discovery (`crates/executors`)**:
   - Register nested worktree globs across all `BaseCodingAgent` variants in `runtime_ephemeral_globs()`, and generalize `@` file search (`crates/services/src/services/file_search.rs`) and workspace file walks (`crates/server/src/routes/workspaces/files.rs`) to use `is_nested_worktree_rel_path` / `is_nested_worktree_dir`.
   - Provide `force_clean_nested_worktrees_in_dir` (captures checked-out branch names, runs `git worktree remove --force --force` + directory fallback + empty parent shell removal without touching sibling dirs like `.claude/skills/`, and prunes git worktree metadata) and `cleanup_nested_worktree_branches` (deletes captured subagent branches and, when sweeping repo root, `worktree-agent-*` branches while protecting built-in branches, active workspace/target branches, and any branch checked out in a worktree).
2. **Keep turn-end pruning clean-only**:
   - `prune_orphan_nested_worktrees` continues to preserve dirty nested worktrees at the end of normal turns, while removing empty `.<cli>/worktrees` shells.
3. **Lifecycle force-clean with parallel-card & Captain guard (`crates/db`, `crates/services`, `crates/local-deployment`, `crates/server`)**:
   - Trigger `ContainerService::force_clean_workspace_nested_worktrees` / `force_clean_issue_nested_worktrees` on `merge_workspace`, `ship_issue_workspaces`, `ship_workspace`, `archive_workspace`, `approve_issue`, `confirm_revision`, issue status moves to finished columns (`Done`/`Cancelled`/terminal), `delete_workspace_and_cleanup`, periodic `cleanup_workspace`, and `finalize_completed_execution` (when archived or linked issue is finished).
   - Card-isolated worktree directories (`~/.hivedeck*/worktrees/<id>/<repo>`) are force-cleaned immediately once the card itself has no active non-devserver execution.
   - Shared repository roots and `worktree-agent-*` sweeps are guarded by `ExecutionProcess::repo_running_activity`: skipped if any sibling card workspace is running on that repo, or deferred into `deferred_nested_cleanup_repos` and flushed in `finalize_completed_execution` if only a linked/global Captain orchestrator is mid-turn.

## Consequences

- Finished cards leave zero leftover `.<cli>/worktrees/*` copies or `worktree-agent-*` branches in either card worktrees or the shared repository root, reducing disk usage, git graph noise, and IDE indexing overhead.
- Parallel Crew cards and mid-card follow-up runs remain completely isolated from premature cleanup.
