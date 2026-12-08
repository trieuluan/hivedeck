use std::{collections::HashMap, sync::Arc, time::Duration};

use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::{ChildStdin, ChildStdout},
    sync::{Mutex, oneshot},
    time::Instant,
};
use tokio_util::sync::CancellationToken;

use super::types::{CLIMessage, ControlRequestType, ControlResponseMessage, ControlResponseType};
use crate::{
    approvals::ExecutorApprovalError,
    executors::{
        ExecutorError, ExecutorExitResult,
        claude::{
            client::ClaudeAgentClient,
            types::{Message, PermissionMode, SDKControlRequest, SDKControlRequestType},
        },
    },
};

const POST_TURN_BG_STALL_TIMEOUT: Duration = Duration::from_secs(120);
const POST_TURN_BG_MAX_TIMEOUT: Duration = Duration::from_secs(300);
const POST_TURN_BG_BASH_DEFAULT_TIMEOUT: Duration = Duration::from_secs(600);
const POST_TURN_BG_BASH_MIN_TIMEOUT: Duration = Duration::from_secs(120);
const POST_TURN_BG_BASH_MAX_TIMEOUT: Duration = Duration::from_secs(600);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum BgTaskKind {
    Subagent,
    Bash,
}

#[derive(Debug, Clone, Copy)]
struct BgTaskInfo {
    kind: BgTaskKind,
    timeout: Duration,
}

fn post_turn_bg_bash_default_timeout() -> Duration {
    let secs = std::env::var("HIVEKANBAN_BG_BASH_TIMEOUT_SECS")
        .ok()
        .and_then(|v| v.trim().parse::<u64>().ok())
        .unwrap_or(POST_TURN_BG_BASH_DEFAULT_TIMEOUT.as_secs());
    Duration::from_secs(secs.clamp(
        POST_TURN_BG_BASH_MIN_TIMEOUT.as_secs(),
        POST_TURN_BG_BASH_MAX_TIMEOUT.as_secs(),
    ))
}

fn resolve_bg_bash_timeout(input: Option<&serde_json::Value>) -> Duration {
    if let Some(ms) = input
        .and_then(|v| v.get("timeout"))
        .and_then(|v| v.as_u64())
        .filter(|&ms| ms > 0)
    {
        let secs = ms.div_ceil(1000);
        return Duration::from_secs(secs)
            .clamp(POST_TURN_BG_BASH_MIN_TIMEOUT, POST_TURN_BG_BASH_MAX_TIMEOUT);
    }
    post_turn_bg_bash_default_timeout()
}

fn compute_post_turn_watchdog_deadline(
    active_bg_tasks: &HashMap<String, BgTaskInfo>,
    last_step_progress_at: Instant,
    post_turn_started_at: Instant,
) -> Option<(Instant, BgTaskKind)> {
    if active_bg_tasks.is_empty() {
        return None;
    }

    let mut earliest: Option<(Instant, BgTaskKind)> = None;
    for info in active_bg_tasks.values() {
        let deadline = match info.kind {
            BgTaskKind::Subagent => {
                let stall_at = last_step_progress_at + POST_TURN_BG_STALL_TIMEOUT;
                let max_at = post_turn_started_at + POST_TURN_BG_MAX_TIMEOUT;
                stall_at.min(max_at)
            }
            BgTaskKind::Bash => post_turn_started_at + info.timeout,
        };
        if earliest.is_none_or(|(best, _)| deadline < best) {
            earliest = Some((deadline, info.kind));
        }
    }
    earliest
}

fn bg_wait_status_line(count: usize) -> String {
    serde_json::json!({
        "type": "system",
        "subtype": "hivekanban_bg_wait",
        "summary": format!("Waiting for {count} background task(s) to finish")
    })
    .to_string()
}

/// Handles bidirectional control protocol communication
#[derive(Clone)]
pub struct ProtocolPeer {
    stdin: Arc<Mutex<Option<ChildStdin>>>,
}

impl ProtocolPeer {
    pub fn spawn(
        stdin: ChildStdin,
        stdout: ChildStdout,
        client: Arc<ClaudeAgentClient>,
        cancel: CancellationToken,
        exit_signal_tx: Option<oneshot::Sender<ExecutorExitResult>>,
    ) -> Self {
        let peer = Self {
            stdin: Arc::new(Mutex::new(Some(stdin))),
        };

        let reader_peer = peer.clone();
        tokio::spawn(async move {
            if let Err(e) = reader_peer
                .read_loop(stdout, client, cancel, exit_signal_tx)
                .await
            {
                tracing::error!("Protocol reader loop error: {}", e);
            }
        });

        peer
    }

    pub async fn close_stdin(&self) {
        let mut guard = self.stdin.lock().await;
        if let Some(mut stdin) = guard.take() {
            let _ = stdin.shutdown().await;
        }
    }

    async fn read_loop(
        &self,
        stdout: ChildStdout,
        client: Arc<ClaudeAgentClient>,
        cancel: CancellationToken,
        mut exit_signal_tx: Option<oneshot::Sender<ExecutorExitResult>>,
    ) -> Result<(), ExecutorError> {
        let mut reader = BufReader::new(stdout);
        let mut buffer = String::new();
        let mut interrupt_sent = false;
        let mut active_bg_tasks: HashMap<String, BgTaskInfo> = HashMap::new();
        let mut main_turn_finished = false;
        let mut last_step_progress_at = Instant::now();
        let mut post_turn_started_at: Option<Instant> = None;

        loop {
            buffer.clear();
            let watchdog_target = if main_turn_finished && !active_bg_tasks.is_empty() {
                let post_turn_start = post_turn_started_at.unwrap_or(last_step_progress_at);
                compute_post_turn_watchdog_deadline(
                    &active_bg_tasks,
                    last_step_progress_at,
                    post_turn_start,
                )
            } else {
                None
            };
            let watchdog_deadline = watchdog_target.map(|(deadline, _)| deadline);

            tokio::select! {
                biased;
                _ = cancel.cancelled(), if !interrupt_sent => {
                    interrupt_sent = true;
                    tracing::info!("Cancellation received in read_loop, sending interrupt to Claude");
                    if let Err(e) = self.interrupt().await {
                        tracing::warn!("Failed to send interrupt to Claude: {e}");
                    }
                    // Continue the loop to read Claude's response (it should send a result)
                }
                _ = async {
                    if let Some(deadline) = watchdog_deadline {
                        tokio::time::sleep_until(deadline).await;
                    } else {
                        std::future::pending::<()>().await;
                    }
                }, if watchdog_deadline.is_some() => {
                    let expired_kind = watchdog_target
                        .map(|(_, kind)| kind)
                        .unwrap_or(BgTaskKind::Subagent);
                    let summary = match expired_kind {
                        BgTaskKind::Subagent => {
                            "Background subagent stalled after main turn completed (no step progress for 2m); automatically stopping session."
                        }
                        BgTaskKind::Bash => {
                            "Background bash command exceeded post-turn timeout (up to 10m); automatically stopping session. For waits > 2m, prefer calling `schedule_wakeup` and ending the turn."
                        }
                    };
                    tracing::warn!(
                        "Post-turn background task(s) ({:?}) exceeded deadline ({:?}); interrupting and terminating session",
                        expired_kind,
                        active_bg_tasks.keys().collect::<Vec<_>>()
                    );
                    let err_line = serde_json::json!({
                        "type": "system",
                        "subtype": "hivekanban_watchdog_error",
                        "summary": summary
                    })
                    .to_string();
                    let _ = client.log_message(&err_line).await;
                    if !interrupt_sent {
                        let _ = self.interrupt().await;
                    }
                    self.close_stdin().await;
                    if let Some(tx) = exit_signal_tx.take() {
                        let _ = tx.send(ExecutorExitResult::Failure);
                    }
                    break;
                }
                line_result = reader.read_line(&mut buffer) => {
                    match line_result {
                        Ok(0) => break, // EOF
                        Ok(_) => {
                            let line = buffer.trim();
                            if line.is_empty() {
                                continue;
                            }
                            client.log_message(line).await?;

                            if let Ok(val) = serde_json::from_str::<serde_json::Value>(line) {
                                let msg_type = val.get("type").and_then(|v| v.as_str());
                                let subtype = val.get("subtype").and_then(|v| v.as_str());
                                match msg_type {
                                    Some("system") => match subtype {
                                        Some("task_started") => {
                                            if let Some(id) = val
                                                .get("tool_use_id")
                                                .and_then(|v| v.as_str())
                                                .filter(|s| !s.is_empty())
                                            {
                                                // Preserve `BgTaskKind::Bash` if already recorded from the assistant tool_use.
                                                active_bg_tasks.entry(id.to_string()).or_insert(
                                                    BgTaskInfo {
                                                        kind: BgTaskKind::Subagent,
                                                        timeout: POST_TURN_BG_MAX_TIMEOUT,
                                                    },
                                                );
                                                last_step_progress_at = Instant::now();
                                            }
                                        }
                                        Some("task_notification") => {
                                            if let Some(id) =
                                                val.get("tool_use_id").and_then(|v| v.as_str())
                                            {
                                                active_bg_tasks.remove(id);
                                                last_step_progress_at = Instant::now();
                                                if main_turn_finished {
                                                    if active_bg_tasks.is_empty() {
                                                        self.close_stdin().await;
                                                    } else {
                                                        let _ = client
                                                            .log_message(&bg_wait_status_line(
                                                                active_bg_tasks.len(),
                                                            ))
                                                            .await;
                                                    }
                                                }
                                            }
                                        }
                                        _ => {}
                                    },
                                    Some("assistant") => {
                                        if let Some(items) = val
                                            .pointer("/message/content")
                                            .and_then(|v| v.as_array())
                                        {
                                            for item in items {
                                                if item.get("type").and_then(|v| v.as_str())
                                                    == Some("tool_use")
                                                    && item
                                                        .pointer("/input/run_in_background")
                                                        .and_then(|v| v.as_bool())
                                                        == Some(true)
                                                    && let Some(id) =
                                                        item.get("id").and_then(|v| v.as_str())
                                                {
                                                    let is_bash = item
                                                        .get("name")
                                                        .and_then(|v| v.as_str())
                                                        .is_some_and(|n| {
                                                            n.eq_ignore_ascii_case("bash")
                                                        });
                                                    let info = if is_bash {
                                                        BgTaskInfo {
                                                            kind: BgTaskKind::Bash,
                                                            timeout: resolve_bg_bash_timeout(
                                                                item.get("input"),
                                                            ),
                                                        }
                                                    } else {
                                                        BgTaskInfo {
                                                            kind: BgTaskKind::Subagent,
                                                            timeout: POST_TURN_BG_MAX_TIMEOUT,
                                                        }
                                                    };
                                                    active_bg_tasks.insert(id.to_string(), info);
                                                }
                                            }
                                        }
                                        last_step_progress_at = Instant::now();
                                    }
                                    Some("user") => {
                                        last_step_progress_at = Instant::now();
                                    }
                                    // Intentionally ignore `tool_progress` heartbeats when updating
                                    // `last_step_progress_at` so a hung child command (e.g. `find /`)
                                    // cannot keep the watchdog alive indefinitely.
                                    _ => {}
                                }
                            }

                            // Parse and handle control messages
                            match serde_json::from_str::<CLIMessage>(line) {
                                Ok(CLIMessage::ControlRequest {
                                    request_id,
                                    request,
                                }) => {
                                    self.handle_control_request(&client, request_id, request)
                                        .await;
                                }
                                Ok(CLIMessage::Result(_)) => {
                                    main_turn_finished = true;
                                    if post_turn_started_at.is_none() {
                                        post_turn_started_at = Some(Instant::now());
                                    }
                                    if active_bg_tasks.is_empty() {
                                        self.close_stdin().await;
                                    } else {
                                        let _ = client
                                            .log_message(&bg_wait_status_line(
                                                active_bg_tasks.len(),
                                            ))
                                            .await;
                                    }
                                }
                                _ => {}
                            }
                        }
                        Err(e) => {
                            tracing::error!("Error reading stdout: {}", e);
                            break;
                        }
                    }
                }
            }
        }

        // If the child closed stdout naturally (not via watchdog), give the OS exit watcher
        // time to observe the real process exit code before dropping exit_signal_tx.
        if let Some(tx) = exit_signal_tx.take() {
            tokio::spawn(async move {
                tokio::time::sleep(Duration::from_millis(600)).await;
                drop(tx);
            });
        }
        Ok(())
    }

    async fn handle_control_request(
        &self,
        client: &Arc<ClaudeAgentClient>,
        request_id: String,
        request: ControlRequestType,
    ) {
        match request {
            ControlRequestType::CanUseTool {
                tool_name,
                input,
                permission_suggestions,
                blocked_paths: _,
                tool_use_id,
            } => {
                match client
                    .on_can_use_tool(tool_name, input, permission_suggestions, tool_use_id)
                    .await
                {
                    Ok(result) => {
                        if let Err(e) = self
                            .send_hook_response(request_id, serde_json::to_value(result).unwrap())
                            .await
                        {
                            tracing::error!("Failed to send permission result: {e}");
                        }
                    }
                    Err(ExecutorError::ExecutorApprovalError(ExecutorApprovalError::Cancelled)) => {
                    }
                    Err(e) => {
                        tracing::error!("Error in on_can_use_tool: {e}");
                        if let Err(e2) = self.send_error(request_id, e.to_string()).await {
                            tracing::error!("Failed to send error response: {e2}");
                        }
                    }
                }
            }
            ControlRequestType::HookCallback {
                callback_id,
                input,
                tool_use_id,
            } => {
                match client
                    .on_hook_callback(callback_id, input, tool_use_id)
                    .await
                {
                    Ok(hook_output) => {
                        if let Err(e) = self.send_hook_response(request_id, hook_output).await {
                            tracing::error!("Failed to send hook callback result: {e}");
                        }
                    }
                    Err(e) => {
                        tracing::error!("Error in on_hook_callback: {e}");
                        if let Err(e2) = self.send_error(request_id, e.to_string()).await {
                            tracing::error!("Failed to send error response: {e2}");
                        }
                    }
                }
            }
        }
    }

    pub async fn send_hook_response(
        &self,
        request_id: String,
        hook_output: serde_json::Value,
    ) -> Result<(), ExecutorError> {
        self.send_json(&ControlResponseMessage::new(ControlResponseType::Success {
            request_id,
            response: Some(hook_output),
        }))
        .await
    }

    /// Send error response to CLI
    async fn send_error(&self, request_id: String, error: String) -> Result<(), ExecutorError> {
        self.send_json(&ControlResponseMessage::new(ControlResponseType::Error {
            request_id,
            error: Some(error),
        }))
        .await
    }

    async fn send_json<T: serde::Serialize>(&self, message: &T) -> Result<(), ExecutorError> {
        let json = serde_json::to_string(message)?;
        let mut guard = self.stdin.lock().await;
        let Some(stdin) = guard.as_mut() else {
            return Ok(());
        };
        stdin.write_all(json.as_bytes()).await?;
        stdin.write_all(b"\n").await?;
        stdin.flush().await?;
        Ok(())
    }

    pub async fn send_user_message(&self, content: String) -> Result<(), ExecutorError> {
        let message = Message::new_user(content);
        self.send_json(&message).await
    }

    pub async fn initialize(&self, hooks: Option<serde_json::Value>) -> Result<(), ExecutorError> {
        self.send_json(&SDKControlRequest::new(SDKControlRequestType::Initialize {
            hooks,
        }))
        .await
    }
    pub async fn interrupt(&self) -> Result<(), ExecutorError> {
        self.send_json(&SDKControlRequest::new(SDKControlRequestType::Interrupt {}))
            .await
    }

    pub async fn set_permission_mode(&self, mode: PermissionMode) -> Result<(), ExecutorError> {
        self.send_json(&SDKControlRequest::new(
            SDKControlRequestType::SetPermissionMode { mode },
        ))
        .await
    }
}

#[cfg(test)]
mod tests {
    use std::{collections::HashMap, time::Duration};

    use tokio::time::Instant;

    use super::{
        BgTaskInfo, BgTaskKind, POST_TURN_BG_BASH_MAX_TIMEOUT, POST_TURN_BG_BASH_MIN_TIMEOUT,
        POST_TURN_BG_STALL_TIMEOUT, compute_post_turn_watchdog_deadline, resolve_bg_bash_timeout,
    };

    #[test]
    fn resolves_bg_bash_timeout_with_clamping() {
        assert_eq!(
            resolve_bg_bash_timeout(Some(&serde_json::json!({ "timeout": 240_000 }))),
            Duration::from_secs(240)
        );
        assert_eq!(
            resolve_bg_bash_timeout(Some(&serde_json::json!({ "timeout": 30_000 }))),
            POST_TURN_BG_BASH_MIN_TIMEOUT
        );
        assert_eq!(
            resolve_bg_bash_timeout(Some(&serde_json::json!({ "timeout": 1_200_000 }))),
            POST_TURN_BG_BASH_MAX_TIMEOUT
        );
    }

    #[test]
    fn splits_bash_and_subagent_post_turn_deadlines() {
        let t0 = Instant::now();
        let mut tasks = HashMap::new();
        tasks.insert(
            "bash_1".to_string(),
            BgTaskInfo {
                kind: BgTaskKind::Bash,
                timeout: Duration::from_secs(600),
            },
        );

        let (deadline, kind) = compute_post_turn_watchdog_deadline(&tasks, t0, t0).unwrap();
        assert_eq!(kind, BgTaskKind::Bash);
        assert_eq!(deadline, t0 + Duration::from_secs(600));

        // Adding a stalled subagent tightens the earliest deadline to 2m for the subagent.
        tasks.insert(
            "task_1".to_string(),
            BgTaskInfo {
                kind: BgTaskKind::Subagent,
                timeout: Duration::from_secs(300),
            },
        );
        let (sub_deadline, sub_kind) = compute_post_turn_watchdog_deadline(&tasks, t0, t0).unwrap();
        assert_eq!(sub_kind, BgTaskKind::Subagent);
        assert_eq!(sub_deadline, t0 + POST_TURN_BG_STALL_TIMEOUT);
    }
}
