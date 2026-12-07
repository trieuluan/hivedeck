# ADR-048: Cross-Agent Shared Memory & Universal `/learn`

- **Status**: Accepted
- **Date**: 2026-12-07
- **Relates to**: ADR-016 (board orchestrator prompts), ADR-019 (global orchestrator prompt), ADR-023 (pinned MCP card-tool surface), ADR-029 (captain and crew), ADR-045 (per-run skill/MCP injection)

## Context

HiveDeck coordinates a Captain and a Crew of coding agents across multiple heterogeneous CLIs (Claude Code, Codex, Antigravity, Cursor, OpenCode, Gemini, Qwen, Droid). Each CLI keeps its own isolated session history or proprietary memory files, which causes two problems:

1. **Cross-CLI amnesia**: conventions, build/test commands, or subtle codebase pitfalls learned in a Codex or Antigravity session are invisible to subsequent Claude Code or Cursor cards.
2. **Git worktree pollution**: writing shared memory directly into repository files (such as `AGENTS.md` or `.claude/`) dirties worktrees and risks overlapping diffs across parallel cards.

## Decision

1. **SQLite as Single Source of Truth (`crates/db`)**:
   - Store shared project memories in `project_memories` (`id` `BLOB`, optional `project_id` `BLOB` where `NULL` = Global scope, `slug`, `category`, `content`, `rationale`, `inject_mode` = `always | on_demand`, `status` = `active | proposed`, `source` = `owner_learn | captain | crew`, plus provenance fields).
   - Partial unique indexes enforce unique `(project_id, slug)` only for `status = 'active'` rows, allowing Crew agents to propose updates to an existing active `slug` without constraint collisions until approved in an atomic transaction.
   - Store per-workspace `@[memory:<slug>]` attachments in `workspace_memories`.
   - Resolution walks `Board -> Parent -> ... -> Root` (16-hop cap + cycle guard, matching ADR-016) plus `Global`. More-specific scopes override matching `slug`s from broader scopes while distinct `slug`s compose additively.
2. **Role-Scoped MCP Surface (`crates/mcp`, `/mcp/memory/{workspace_id}`)**:
   - Captain (`/mcp`, global & orchestrator modes) receives `list_memories`, `upsert_memory`, `review_memory_proposal`, and `delete_memory`.
   - Crew workspaces automatically receive `/mcp/memory/{workspace_id}` exposing strictly `search_memories` and `propose_memory` (deduplicated per `(workspace_id, slug)` and capped per workspace).
3. **Cross-CLI Silent Injection & Prompt-Cache Preservation (`crates/local-deployment`, `crates/executors`)**:
   - `always` memories are resolved up to a default **1,500-token** budget (`DEFAULT_ALWAYS_TOKEN_BUDGET`) and injected into initial runs across all CLIs (`developer_instructions` for Codex; agent/initial prompt for other CLIs), along with `@[memory:<slug>]`-selected `on_demand` memories and an index of remaining `on_demand` slugs.
   - Follow-up turns check a per-session hash cache (`project_memory_delta_for_turn`), emitting **0 bytes** when the resolved memory block is unchanged.
4. **Universal `/learn` & Captain Curation**:
   - `/learn` works uniformly in chat across every CLI via `POST /api/workspaces/{workspace_id}/learn` (fast direct save for explicit rules, or 9router `fast`-role distillation for empty/hint invocations).
   - Captain checks `list_memories(status="proposed")` during ticks and surfaces proposals under `**Needs you:**`, or auto-approves clearly reusable technical `pitfall`/`command` proposals as `on_demand` when the optional `auto-curate-memory` directive is enabled.
5. **Frozen Wire Compatibility**:
   - `shared/remote-types.ts` and `api_types::Project` Electric fields remain untouched; UI sidebar counts come from `GET /api/memories/counts`.

## Consequences

- Every CLI in HiveDeck shares durable project knowledge without dirtying `git status`.
- Crew can propose hard-won bug lessons without polluting active prompts or bypassing Owner/Captain review.
- Prompt caches remain warm across follow-up turns unless the active memory block changes.
