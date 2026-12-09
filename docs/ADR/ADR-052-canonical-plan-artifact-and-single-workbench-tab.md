# ADR-052: Canonical `plan.md` Artifact & Single Right Workbench Plan Tab

**Status**: Accepted  
**Date**: 2026-12-09  
**Relates to**: ADR-030 (in-repo captain), ADR-032 (project cockpit), ADR-051 (captain read & web permissions)

## Context

Previously, Plan mode produced two separate plan representations that could diverge and open two simultaneous tabs in the Right Workbench:

1. **Inline `ExitPlanMode` / `PlanPresentation` snapshots** stored in the conversation stream (`plan-flow:<sessionId>`). Native plan tools pause execution for instant in-session approval (`ExitPlanMode` / `codex.plan`), but their payload was not materialized on disk, so Captain (`list_artifacts` / `read_artifact`) and downstream cards could not read it when the agent relied solely on `ExitPlanMode`.
2. **On-disk `$HIVEKANBAN_ARTIFACTS_DIR/plan.md`** (`plan:<workspaceId>`). This works across all 13 CLIs, survives context compaction and follow-up edits, and is readable by Captain, but opening it alongside `plan-flow:<sessionId>` created duplicate `Chờ duyệt Plan` tabs with stale vs. updated content.

## Decision

Standardize on **`$HIVEKANBAN_ARTIFACTS_DIR/plan.md` as the single canonical plan document**, while keeping native plan tools (`ExitPlanMode`, Codex `ThreadItem::Plan`, etc.) as the pause/approval signal:

- **Backend automatic mirroring (`crates/executors/src/logs/mod.rs`):**
  - `mirror_plan_to_artifacts_dir` and `mirror_plan_from_tool_input` atomically write non-empty plan markdown to `<artifacts_dir>/plan.md` (skipping short post-approval resume confirmations and protecting freshly written detailed `plan.md` files from being overwritten by short pointer summaries).
  - Wired synchronously into pre-approval gates (`ClaudeAgentClient::on_can_use_tool`, `headed_approval_request`, Codex `AppServerClient::on_notification`) and universally across all CLIs via a `MsgStore::JsonPatch` watcher in `services::pipeline_stage::spawn_pipeline_stage_tracker`.
  - Standalone coding workspaces (not linked to an issue) also receive `HIVEKANBAN_ARTIFACTS_DIR` (`<artifacts_dir>/<workspace_id>`).
- **Frontend single unified Plan tab (`plan:<workspaceId>`):**
  - `useWorkbenchInspectorStore` normalizes all primary plan tabs (`plan-flow:*`, `plan:<ws>`, and `plan.md` artifacts) into `canonicalPlanTabId(workspaceId)` titled `plan.md`, merging live `planApprovalId`, `planExecutionProcessId`, and milestone metadata.
  - `InlineArtifactDocViewer` displays on-disk `plan.md` (`fetchedContent`) by default when available, falling back to `activeMilestone.markdown` / `inlineContent` before disk sync and offering milestone chips (`📄 plan.md`, `①`, `②`, …) when multi-hop milestones exist.
  - `useUniversalPlanStore::isPlanApproved` treats primary `plan.md` artifact keys consistently across workspace- and issue-scoped path formats.

## Consequences

- Only one `plan.md` tab opens in the Right Workbench, always showing the latest disk-backed content while retaining instant `ExitPlanMode` approval unlocking.
- Captain and cross-card workflows can always rely on `$HIVEKANBAN_ARTIFACTS_DIR/plan.md` regardless of which CLI authored the plan.
