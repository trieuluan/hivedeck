use serde::{Deserialize, Serialize};
use ts_rs::TS;
use workspace_utils::approvals::{ApprovalStatus, QuestionStatus};

use crate::logs::utils::shell_command_parsing::CommandCategory;

pub mod plain_text_processor;
pub mod stderr_processor;
pub mod utils;

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ToolResultValueType {
    Markdown,
    Json,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct ToolResult {
    pub r#type: ToolResultValueType,
    /// For Markdown, this will be a JSON string; for JSON, a structured value
    pub value: serde_json::Value,
}

impl ToolResult {
    pub fn markdown<S: Into<String>>(markdown: S) -> Self {
        Self {
            r#type: ToolResultValueType::Markdown,
            value: serde_json::Value::String(markdown.into()),
        }
    }

    pub fn json(value: serde_json::Value) -> Self {
        Self {
            r#type: ToolResultValueType::Json,
            value,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum CommandExitStatus {
    ExitCode { code: i32 },
    Success { success: bool },
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct CommandRunResult {
    pub exit_status: Option<CommandExitStatus>,
    pub output: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct NormalizedConversation {
    pub entries: Vec<NormalizedEntry>,
    pub session_id: Option<String>,
    pub executor_type: String,
    pub prompt: Option<String>,
    pub summary: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum NormalizedEntryError {
    SetupRequired,
    Other,
}

#[allow(clippy::large_enum_variant)]
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum NormalizedEntryType {
    UserMessage,
    UserFeedback {
        denied_tool: String,
    },
    AssistantMessage,
    ToolUse {
        tool_name: String,
        action_type: ActionType,
        status: ToolStatus,
    },
    SystemMessage,
    ErrorMessage {
        error_type: NormalizedEntryError,
    },
    Thinking,
    Loading,
    /// Non-visible marker emitted when an assistant message ends a conversational
    /// turn (`stop_reason == "end_turn"`). Used by interactive (headed) sessions,
    /// which stay `running` across turns, to drive the per-turn "working" spinner
    /// from the transcript instead of the process status. Filtered out of the
    /// rendered timeline; never shown to the user.
    TurnComplete,
    NextAction {
        failed: bool,
        execution_processes: usize,
        needs_setup: bool,
    },
    TokenUsageInfo(TokenUsageInfo),
    UserAnsweredQuestions {
        answers: Vec<AnsweredQuestion>,
    },
}

/// A question–answer pair from a completed AskUserQuestion interaction.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct AnsweredQuestion {
    pub question: String,
    pub answer: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq)]
#[ts(export)]
pub struct ContextCategoryMetric {
    pub key: String,
    pub tokens: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub count: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq)]
#[ts(export)]
pub struct ContextBreakdown {
    pub source: String,
    pub categories: Vec<ContextCategoryMetric>,
    pub payload_tokens: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub upstream: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input_tokens: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_tokens: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_read_tokens: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_creation_tokens: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_context_window: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct TokenUsageInfo {
    pub total_tokens: u32,
    pub model_context_window: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input_tokens: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_tokens: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_read_tokens: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_creation_tokens: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct NormalizedEntry {
    pub timestamp: Option<String>,
    pub entry_type: NormalizedEntryType,
    pub content: String,
    #[ts(skip)]
    pub metadata: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, Default)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum ToolStatus {
    #[default]
    Created,
    Success,
    Failed,
    Denied {
        reason: Option<String>,
    },
    PendingApproval {
        approval_id: String,
    },
    TimedOut,
}

impl ToolStatus {
    pub fn from_approval_status(status: &ApprovalStatus) -> Option<Self> {
        match status {
            ApprovalStatus::Approved => Some(ToolStatus::Created),
            ApprovalStatus::Denied { reason } => Some(ToolStatus::Denied {
                reason: reason.clone(),
            }),
            ApprovalStatus::TimedOut => Some(ToolStatus::TimedOut),
            ApprovalStatus::Pending => None,
        }
    }

    pub fn from_question_status(status: &QuestionStatus) -> Self {
        match status {
            QuestionStatus::Answered { .. } => ToolStatus::Success,
            QuestionStatus::TimedOut => ToolStatus::TimedOut,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct TodoItem {
    pub content: String,
    pub status: String,
    #[serde(default)]
    pub priority: Option<String>,
}

/// Types of tool actions that can be performed
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum ActionType {
    FileRead {
        path: String,
    },
    FileEdit {
        path: String,
        changes: Vec<FileChange>,
    },
    CommandRun {
        command: String,
        #[serde(default)]
        result: Option<CommandRunResult>,
        #[serde(default)]
        category: CommandCategory,
    },
    Search {
        query: String,
    },
    WebFetch {
        url: String,
    },
    /// Generic tool with optional arguments and result for rich rendering
    Tool {
        tool_name: String,
        #[serde(default)]
        arguments: Option<serde_json::Value>,
        #[serde(default)]
        result: Option<ToolResult>,
    },
    TaskCreate {
        description: String,
        #[serde(default)]
        subagent_type: Option<String>,
        #[serde(default)]
        result: Option<ToolResult>,
        #[serde(default)]
        steps: Option<Vec<SubagentStep>>,
    },
    PlanPresentation {
        plan: String,
    },
    TodoManagement {
        todos: Vec<TodoItem>,
        operation: String,
    },
    AskUserQuestion {
        questions: Vec<AskUserQuestionItem>,
    },
    Other {
        description: String,
    },
}

/// A single child activity step executed inside a subagent.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct SubagentStep {
    pub id: String,
    pub kind: String,
    pub label: String,
    #[serde(default)]
    pub target: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
}

/// Maps generic tool calls representing subagent delegation across CLIs into `ActionType::TaskCreate`.
pub fn try_subagent_action_from_tool(
    tool_name: &str,
    arguments: Option<&serde_json::Value>,
    result: Option<ToolResult>,
) -> Option<ActionType> {
    let normalized = tool_name.trim().to_ascii_lowercase();
    let is_subagent = matches!(
        normalized.as_str(),
        "task"
            | "subagent"
            | "invoke_subagent"
            | "spawn_agent"
            | "delegate"
            | "run_subagent"
            | "agent"
    ) || normalized.ends_with("_subagent");
    if !is_subagent {
        return None;
    }

    let extract_str = |keys: &[&str]| -> Option<String> {
        let obj = arguments?.as_object()?;
        for key in keys {
            if let Some(val) = obj.get(*key).and_then(|v| v.as_str()) {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
        }
        None
    };

    let description = extract_str(&["description", "prompt", "task", "instruction", "title"])
        .unwrap_or_else(|| "Subagent task".to_string());
    let subagent_type = extract_str(&[
        "subagent_type",
        "agent_type",
        "type",
        "role",
        "agent",
        "subagent",
    ]);

    Some(ActionType::TaskCreate {
        description,
        subagent_type,
        result,
        steps: None,
    })
}

/// A single question in an AskUserQuestion tool call.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct AskUserQuestionItem {
    pub question: String,
    pub header: String,
    pub options: Vec<AskUserQuestionOption>,
    #[serde(rename = "multiSelect")]
    pub multi_select: bool,
}

/// An option for an AskUserQuestion question.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct AskUserQuestionOption {
    pub label: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum FileChange {
    /// Create a file if it doesn't exist, and overwrite its content.
    Write { content: String },
    /// Delete a file.
    Delete,
    /// Rename a file.
    Rename { new_path: String },
    /// Edit a file with a unified diff.
    Edit {
        /// Unified diff containing file header and hunks.
        unified_diff: String,
        /// Whether line number in the hunks are reliable.
        has_line_numbers: bool,
    },
}

/// Inspect normalized entry history in `msg_store` and finalize any tool/subagent
/// entries still left in `Created` or `PendingApproval` when the execution ends.
/// Idempotent: already-finalized entries produce no extra patches.
pub fn finalize_dangling_entries_in_store(
    msg_store: &workspace_utils::msg_store::MsgStore,
    fallback_status: ToolStatus,
) {
    let history = msg_store.get_history();
    let mut latest_entries: std::collections::BTreeMap<usize, NormalizedEntry> =
        std::collections::BTreeMap::new();
    let mut saw_timeout_or_stall = false;

    for msg in history {
        if let workspace_utils::log_msg::LogMsg::JsonPatch(patch) = msg
            && let Some((idx, entry)) =
                crate::logs::utils::patch::extract_normalized_entry_from_patch(&patch)
        {
            if matches!(entry.entry_type, NormalizedEntryType::ErrorMessage { .. }) {
                let lower = entry.content.to_ascii_lowercase();
                if lower.contains("timed out")
                    || lower.contains("timeout")
                    || lower.contains("10m after the last turn")
                    || lower.contains("stalled")
                    || lower.contains("quá thời gian")
                    || lower.contains("tự động ngắt")
                    || lower.contains("stopping the session")
                {
                    saw_timeout_or_stall = true;
                }
            }
            latest_entries.insert(idx, entry);
        }
    }

    let resolved_status = if saw_timeout_or_stall || matches!(fallback_status, ToolStatus::TimedOut)
    {
        ToolStatus::TimedOut
    } else {
        fallback_status
    };

    for (idx, entry) in latest_entries {
        if let NormalizedEntryType::ToolUse {
            tool_name,
            mut action_type,
            status,
        } = entry.entry_type
            && matches!(
                status,
                ToolStatus::Created | ToolStatus::PendingApproval { .. }
            )
        {
            if let ActionType::TaskCreate {
                steps: Some(ref mut steps),
                ..
            } = action_type
            {
                for step in steps.iter_mut() {
                    if step.status.is_none() || step.status.as_deref() == Some("running") {
                        step.status = Some("failed".to_string());
                    }
                }
            }

            let updated_entry = NormalizedEntry {
                timestamp: entry.timestamp,
                entry_type: NormalizedEntryType::ToolUse {
                    tool_name,
                    action_type,
                    status: resolved_status.clone(),
                },
                content: entry.content,
                metadata: entry.metadata,
            };
            msg_store.push_patch(crate::logs::utils::ConversationPatch::replace(
                idx,
                updated_entry,
            ));
        }
    }
}

/// Wrap normalizer task handles so that once all log-processing tasks finish
/// (after `LogMsg::Finished`), any remaining dangling tool/subagent entries are
/// finalized in `msg_store`.
pub fn wrap_normalizer_handles(
    msg_store: std::sync::Arc<workspace_utils::msg_store::MsgStore>,
    handles: Vec<tokio::task::JoinHandle<()>>,
) -> Vec<tokio::task::JoinHandle<()>> {
    let coordinator = tokio::spawn(async move {
        for handle in handles {
            let _ = handle.await;
        }
        finalize_dangling_entries_in_store(&msg_store, ToolStatus::Failed);
    });
    vec![coordinator]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn try_subagent_action_maps_known_tool_names() {
        let args = serde_json::json!({
            "description": "Audit backup routes",
            "subagent_type": "explore"
        });
        let action = try_subagent_action_from_tool("spawn_agent", Some(&args), None);
        match action {
            Some(ActionType::TaskCreate {
                description,
                subagent_type,
                ..
            }) => {
                assert_eq!(description, "Audit backup routes");
                assert_eq!(subagent_type.as_deref(), Some("explore"));
            }
            other => panic!("expected TaskCreate, got {other:?}"),
        }
        assert!(try_subagent_action_from_tool("read_file", Some(&args), None).is_none());
    }

    #[test]
    fn finalize_dangling_entries_marks_subagent_and_steps_timed_out_and_is_idempotent() {
        let store = workspace_utils::msg_store::MsgStore::new();
        let entry = NormalizedEntry {
            timestamp: None,
            entry_type: NormalizedEntryType::ToolUse {
                tool_name: "Task".to_string(),
                action_type: ActionType::TaskCreate {
                    description: "Implement backup".to_string(),
                    subagent_type: Some("general-purpose".to_string()),
                    result: None,
                    steps: Some(vec![
                        SubagentStep {
                            id: "s1".to_string(),
                            kind: "command".to_string(),
                            label: "Chạy lệnh".to_string(),
                            target: Some("git status".to_string()),
                            status: Some("done".to_string()),
                        },
                        SubagentStep {
                            id: "s2".to_string(),
                            kind: "command".to_string(),
                            label: "Chạy lệnh".to_string(),
                            target: Some("find /".to_string()),
                            status: Some("running".to_string()),
                        },
                    ]),
                },
                status: ToolStatus::Created,
            },
            content: "Implement backup".to_string(),
            metadata: None,
        };
        store.push_patch(crate::logs::utils::ConversationPatch::add_normalized_entry(
            0, entry,
        ));
        store.push_patch(crate::logs::utils::ConversationPatch::add_normalized_entry(
            1,
            NormalizedEntry {
                timestamp: None,
                entry_type: NormalizedEntryType::ErrorMessage {
                    error_type: NormalizedEntryError::Other,
                },
                content:
                    "Background tasks still running 10m after the last turn; stopping the session."
                        .to_string(),
                metadata: None,
            },
        ));

        finalize_dangling_entries_in_store(&store, ToolStatus::Failed);

        let patches_after_first = store
            .get_history()
            .into_iter()
            .filter_map(|m| match m {
                workspace_utils::log_msg::LogMsg::JsonPatch(p) => {
                    crate::logs::utils::patch::extract_normalized_entry_from_patch(&p)
                }
                _ => None,
            })
            .filter(|(idx, _)| *idx == 0)
            .collect::<Vec<_>>();
        let last = &patches_after_first.last().unwrap().1;
        match &last.entry_type {
            NormalizedEntryType::ToolUse {
                status,
                action_type: ActionType::TaskCreate { steps, .. },
                ..
            } => {
                assert!(matches!(status, ToolStatus::TimedOut));
                let steps = steps.as_ref().unwrap();
                assert_eq!(steps[0].status.as_deref(), Some("done"));
                assert_eq!(steps[1].status.as_deref(), Some("failed"));
            }
            other => panic!("unexpected entry type: {other:?}"),
        }

        let len_before = store.get_history().len();
        finalize_dangling_entries_in_store(&store, ToolStatus::Failed);
        assert_eq!(store.get_history().len(), len_before);
    }
}
