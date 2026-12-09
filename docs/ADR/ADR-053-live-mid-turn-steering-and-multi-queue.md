# ADR-053: Live Mid-Turn Steering & Multi-Message FIFO Queue

**Status**: Accepted  
**Date**: 2026-12-09  
**Relates to**: ADR-029 (Captain & Crew), ADR-033 (Headless Claude Captain), ADR-035 (Event-driven Captain Wakeups), ADR-050 (Scheduled Session Wakeups)

## Context

Previously, `SessionChatBox` locked its composer (`isComposerDisabled = true`) whenever a session's status was `running`, `queued`, or `headed-busy`. Whenever Captain auto-ticked (`captain_loop`) or a scheduled wake-up fired while the owner was composing, the editor locked underneath them, and `QueuedMessageService` only supported a single slot backed by `DraftFollowUp` scratch.

Additionally, `LocalContainerService::finalize_completed_execution` finalized and exited early when `should_start_next == false` (every run with zero git commits, which includes 100% of Captain runs and read-only/plan Crew runs), bypassing the queue drain path and silently stranding queued messages, while `Failed`/`Killed` runs discarded queued messages outright.

## Decision

1. **Always-Unlocked Queue-First Composer (`SessionChatBox` & `SessionChatBoxContainer`):**
   - Typing and submitting (`Enter` / `⌘+Enter` according to `sendShortcut`) while an agent is running **always enqueues** into a multi-message FIFO queue (`QueuedMessageService`), immediately clearing the editor so the owner can draft the next message or attach files uninterrupted.
   - `DraftFollowUp` scratch stays dedicated to the owner's unsent draft rather than being locked or overwritten by queued items (`routes/scratch.rs`).
   - When the session returns to `idle` after a failure or manual `Stop` (`Killed`), queued messages are preserved in the Queue Tray with a one-click `Run now` (`▶ Chạy ngay`) action.

2. **Explicit Click-in-Queue Live Mid-Turn Steering (`POST /api/sessions/{id}/queue/{item_id}/steer`):**
   - Mid-turn steering is triggered exclusively by clicking `⚡ Lái ngay` / `⚡ Ngắt & Lái` on a specific row inside `QueuedMessagesTray`, eliminating accidental mid-turn interruptions from keyboard shortcuts.
   - `ExecutorSteerHandle` on `SpawnedChild` provides native mid-turn delivery for:
     - **Claude Code (headless):** injects a user frame into the open `ChildStdin` (`--input-format=stream-json`) via `ProtocolPeer::read_loop`, with an `unconsumed_steers` grace guard against `CLIMessage::Result` stdin-close races.
     - **Codex (`app-server`):** tracks `active_turn_id` and dispatches JSON-RPC `ClientRequest::TurnSteer` (`turn/steer`).
     - **Headed (`ClaudeCodeHeaded`, `OpencodeHeaded`):** delivers into the live tmux session and emits a steered `UserMessage` entry into `MsgStore`.
     - **One-shot / HTTP CLIs (`OpenCode`, `Gemini`, `CursorAgent`, etc.):** performs a soft-interrupt (`stop_execution` guarded by `interrupt_steering`) followed immediately by `--resume` (`run_follow_up`).
   - Steered prompts emit `NormalizedEntryType::UserMessage` with `metadata: {"steer": true}`, which `deriveConversationSemanticTimeline` preserves inline inside the active turn with a `⚡ Đã lái giữa lượt` badge.

3. **Zero-Commit Queue Drain & Race Guards (`container.rs`, `routes/sessions/*`, `captain_loop.rs`, `wakeup_scheduler.rs`):**
   - `finalize_completed_execution` drains `pop_front` FIFO even when `should_start_next == false` (0 commits).
   - `POST /queue` executes immediately if the session just became idle with an empty queue; headless `POST /follow-up` auto-enqueues if a turn (such as Captain auto-tick) started milliseconds earlier; `captain_loop` and `wakeup_scheduler` yield whenever owner messages are queued or `interrupt_steering` is active.

## Consequences

- Both Captain and Crew chat boxes remain writable 100% of the time during active turns, auto-ticks, and scheduled wakeups.
- Multi-message queues drain turn-by-turn FIFO so subsequent queued messages remain editable, removable, or promotable to live steer while earlier turns execute.
