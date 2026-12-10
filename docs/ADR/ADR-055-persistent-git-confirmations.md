# ADR-055: Persistent Zero-Timeout Git Confirmations (`0-process`) & Approval-Aware Stall Watchdog

- **Status:** Accepted
- **Date:** 2026-12-10
- **Supersedes / Extends:** [ADR-050](ADR-050-scheduled-session-wakeups-and-split-watchdogs.md), [ADR-054](ADR-054-decoupled-approval-tray.md)

## Context

Owner confirmation for destructive or remote git operations (`merge_issue`, `push_issue`, `create_release_tag`) triggered by Captain previously parked an in-memory `Approvals::create_and_wait_with_details` waiter inside the synchronous HTTP `/mcp/captain/{workspace_id}` request with `APPROVAL_TIMEOUT_SECONDS - 60` (~10 hours). That design had three structural failure modes:

1. **10-Minute Stall Watchdog Bug ([container.rs](file:///Users/louis/Development/hivedeck/crates/local-deployment/src/container.rs)):** `inspect_progress_snapshot` checked only `MsgStore` entries for `ToolStatus::PendingApproval`. Because Captain pre-allows `mcp__hivekanban` (and headed sessions park `PreToolUse` HTTP waits directly into `Approvals`), the entry remained `ToolStatus::Created` while waiting. Consequently `stall_future` killed the entire Captain process group at `600s` (10 minutes).
2. **CLI MCP HTTP Timeouts & Pinned Process:** Keeping a tool call open synchronously hits CLI client timeouts (Codex ~60s, Claude Undici ~5m), pins a live CLI process in RAM, and blocks Captain from managing other cards on the board.
3. **Ephemeral In-Memory State:** App restarts or sleeping overnight discarded pending confirmations.

## Decision

1. **Universal Watchdog Guard (`crates/services` & `crates/local-deployment`):**
   - Add `Approvals::has_pending_for_process(exec_id)` and include it alongside `MsgStore` in `container.rs`'s `stall_future` loop so no live approval (Bash/Edit, `ExitPlanMode`, `AskUserQuestion`, headed `PreToolUse` hook) is ever killed at 10 minutes.
2. **SQLite `pending_git_confirmations` Table (`crates/db`):**
   - Store pending confirmation state (`id`, `captain_workspace_id`, `captain_session_id`, `issue_id`, `workspace_id`, `repo_id`, `action_kind`, `request_payload_json`, `summary_json`, `expected_head_sha`, `status`, `error`, `created_at`, `resolved_at`) with **no `timeout_at` column**.
   - Provide idempotent `upsert_pending` (reuses unchanged pending requests; marks prior rows `superseded` if new commits advance `expected_head_sha`), atomic `claim_executing`, `requeue_pending_with_error` (surfacing git errors in chat), and startup recovery (`recover_interrupted_executing`).
3. **Immediate Non-Blocking MCP Return & 1-Click Direct Execution (`crates/server` & `crates/mcp`):**
   - `merge_issue`, `push_issue`, and `create_release_tag` post to `POST /api/git-confirmations/request` and return `status: "awaiting_owner_confirmation"` in ~5ms (unless an owner revision approval already matches local merge HEAD, which executes immediately). Captain ends its turn cleanly (`0 process`).
   - `POST /api/git-confirmations/{id}/confirm` verifies `expected_head_sha` (preventing silent stale merges on SHA drift), records owner revision approval (`DbIssue::set_approval`), executes the shared `execute_*_authorized` helper in Rust, and asynchronously wakes or queues a `GIT_CONFIRMATION_MARKER` notification into Captain's session so Captain moves closed cards to `Done`.
   - `POST /api/git-confirmations/{id}/deny` marks `denied` and notifies Captain with the owner's reason.
4. **Idle-Capable `PendingApprovalTray` (`packages/web-core` & `packages/ui`):**
   - Fetch `/api/git-confirmations` when viewing a Captain workspace even when Idle (`0` running processes), rendering FIFO confirmation cards (`isTimedOut: false` permanently, optional `1/N` queue badge, `[Xem diff]`, `[Từ chối…]`, `[✓ Xác nhận]`), and render `GIT_CONFIRMATION_MARKER` notifications as compact `ChatSystemMessage` dividers.

## Consequences

- **Positive:** Git confirmations survive indefinitely (hours/days/restarts) at zero idle CPU/RAM cost; Codex and Claude Captain no longer suffer 60s/5m/10m timeouts; stacked branch ships are validated once cleanly before stepping.
- **Trade-off:** Confirming executes git synchronously inside the server and wakes Captain asynchronously (~seconds later) to perform the `Done` board move, keeping the click instant while preserving Captain ownership of card statuses.
