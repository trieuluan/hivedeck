use db::models::requests::{
    CreateAndStartWorkspaceRequest, CreateAndStartWorkspaceResponse, LinkedIssueInfo,
    WorkspaceRepoInput,
};
use executors::profile::ExecutorConfig;
use rmcp::{
    ErrorData, handler::server::wrapper::Parameters, model::CallToolResult, schemars, tool,
    tool_router,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::McpServer;

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct McpWorkspaceRepoInput {
    #[schemars(description = "The repository ID")]
    repo_id: Uuid,
    #[schemars(
        description = "Base branch for the worktree — MUST be an existing branch in the repo (e.g. 'main'). If it does not exist, the server falls back to the repo's default branch, then 'main'/'master'. Prefer 'main' unless you have confirmed another branch exists."
    )]
    branch: String,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct StartWorkspaceRequest {
    #[schemars(description = "Name for the workspace")]
    name: String,
    #[schemars(
        description = "Optional prompt for the first workspace session. If omitted/empty, the linked issue title/description is used."
    )]
    prompt: Option<String>,
    #[schemars(
        description = "The coding agent executor to run ('CLAUDE_CODE', 'AMP', 'GEMINI', 'CODEX', 'OPENCODE', 'CURSOR_AGENT', 'QWEN_CODE', 'COPILOT', 'DROID', 'ANTIGRAVITY')"
    )]
    executor: String,
    #[schemars(
        description = "Optional executor profile variant (e.g. 'PLAN', 'FAST', 'DEFAULT'). Pass 'PLAN' for complex UX/UI architecture or plan-first Antigravity cards, 'FAST' for cheap small tasks."
    )]
    variant: Option<String>,
    #[schemars(description = "Repository selection for the workspace")]
    repositories: Vec<McpWorkspaceRepoInput>,
    #[schemars(
        description = "Optional issue ID to link the workspace to. When provided, the workspace will be associated with this remote issue."
    )]
    issue_id: Option<Uuid>,
    #[schemars(
        description = "Optional list of on-demand MCP server names (e.g. ['higgsfield']) to inject into this workspace's crew sessions. Always-on MCPs (e.g. codemap) are included automatically."
    )]
    mcp_servers: Option<Vec<String>>,
    #[schemars(
        description = "Optional list of on-demand skill names to inject into this workspace's crew sessions. Skills bundled with an enabled on-demand MCP are included automatically."
    )]
    skills: Option<Vec<String>>,
    #[schemars(
        description = "When true, runs the initial session in Plan-First mode (produces `plan.md` and pauses for owner approval on the Right Workbench before implementation). If `issue_id` is linked, also records `plan_workflow` on the issue."
    )]
    #[serde(default)]
    plan_first: Option<bool>,
}

#[derive(Debug, Serialize, schemars::JsonSchema)]
struct StartWorkspaceResponse {
    workspace_id: String,
    #[schemars(
        description = "Session ID of the started session — pass to run_session_prompt / list_sessions."
    )]
    session_id: String,
    #[schemars(
        description = "Execution ID of the first (kickoff) execution started by this call — pass to get_execution / list_pending_approvals to monitor it."
    )]
    execution_id: String,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct LinkWorkspaceIssueRequest {
    #[schemars(description = "The workspace ID to link")]
    workspace_id: Uuid,
    #[schemars(description = "The issue ID to link the workspace to")]
    issue_id: Uuid,
}

#[derive(Debug, Serialize, schemars::JsonSchema)]
struct LinkWorkspaceIssueResponse {
    #[schemars(description = "Whether the linking was successful")]
    success: bool,
    #[schemars(description = "The workspace ID that was linked")]
    workspace_id: String,
    #[schemars(description = "The issue ID it was linked to")]
    issue_id: String,
}

fn build_workspace_prompt_from_issue(issue: &api_types::Issue) -> Option<String> {
    let title = issue.title.trim();
    let description = issue
        .description
        .as_deref()
        .map(str::trim)
        .filter(|d| !d.is_empty())
        .unwrap_or_default();

    if title.is_empty() && description.is_empty() {
        return None;
    }

    if description.is_empty() {
        return Some(title.to_string());
    }

    if title.is_empty() {
        return Some(description.to_string());
    }

    Some(format!("{title}\n\n{description}"))
}

#[tool_router(router = task_attempts_tools_router, vis = "pub")]
impl McpServer {
    #[tool(description = "Create a new workspace and start its first session.")]
    async fn start_workspace(
        &self,
        Parameters(StartWorkspaceRequest {
            name,
            prompt,
            executor,
            variant,
            repositories,
            issue_id,
            mcp_servers,
            skills,
            plan_first,
        }): Parameters<StartWorkspaceRequest>,
    ) -> Result<CallToolResult, ErrorData> {
        if repositories.is_empty() {
            return Self::err("At least one repository must be specified.", None::<&str>);
        }

        let executor_trimmed = executor.trim();
        if executor_trimmed.is_empty() {
            return Self::err("Executor must not be empty.", None::<&str>);
        }

        let prompt = prompt.and_then(|prompt| {
            let trimmed = prompt.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        });

        let (base_executor, inline_variant) =
            match executors::profile::parse_executor_and_variant(executor_trimmed) {
                Some(parsed) => parsed,
                None => {
                    return Self::err(
                        format!("Unknown executor '{executor_trimmed}'."),
                        None::<String>,
                    );
                }
            };

        let mut variant = variant
            .and_then(|v| {
                let trimmed = v.trim();
                if trimmed.is_empty() {
                    None
                } else {
                    let canon = executors::profile::canonical_variant_key(trimmed);
                    (canon != "DEFAULT").then_some(canon)
                }
            })
            .or(inline_variant);

        let workspace_repos: Vec<WorkspaceRepoInput> = repositories
            .into_iter()
            .map(|r| WorkspaceRepoInput {
                repo_id: r.repo_id,
                target_branch: r.branch,
            })
            .collect();

        let (linked_issue, issue_prompt, issue_plan_first) = if let Some(issue_id) = issue_id {
            let issue_url = self.url(&format!("/api/issues/{issue_id}"));
            let mut issue: api_types::Issue =
                match self.send_json(self.client.get(&issue_url)).await {
                    Ok(issue) => issue,
                    Err(e) => return Ok(Self::tool_error(e)),
                };

            let existing_plan_workflow = issue.extension_metadata.get("plan_workflow");
            let existing_enabled = existing_plan_workflow
                .and_then(|v| v.get("enabled"))
                .and_then(|v| v.as_bool())
                == Some(true);
            let existing_approved = existing_plan_workflow
                .and_then(|v| v.get("status"))
                .and_then(|v| v.as_str())
                == Some("approved");

            if plan_first == Some(true) && !existing_enabled {
                let patch = api_types::UpdateIssueRequest {
                    status_id: None,
                    title: None,
                    description: None,
                    priority: None,
                    start_date: None,
                    target_date: None,
                    completed_at: None,
                    sort_order: None,
                    parent_issue_id: None,
                    parent_issue_sort_order: None,
                    extension_metadata: Some(serde_json::json!({
                        "plan_workflow": {
                            "enabled": true,
                            "status": "planning"
                        }
                    })),
                };
                if let Err(e) = self
                    .send_json::<api_types::MutationResponse<api_types::Issue>>(
                        self.client.patch(&issue_url).json(&patch),
                    )
                    .await
                {
                    tracing::warn!(
                        "failed to mark issue {issue_id} as plan_workflow.enabled=true: {e}"
                    );
                } else {
                    issue.extension_metadata = serde_json::json!({
                        "plan_workflow": { "enabled": true, "status": "planning" }
                    });
                }
            }

            (
                Some(LinkedIssueInfo {
                    remote_project_id: issue.project_id,
                    issue_id,
                }),
                build_workspace_prompt_from_issue(&issue),
                (plan_first == Some(true)) || (existing_enabled && !existing_approved),
            )
        } else {
            (None, None, plan_first == Some(true))
        };

        let mut workspace_prompt = match prompt.or(issue_prompt) {
            Some(prompt) => prompt,
            None => {
                return Self::err(
                    "Provide `prompt`, or `issue_id` that has a non-empty title/description.",
                    None::<&str>,
                );
            }
        };

        let mut permission_policy = None;
        if issue_plan_first {
            let native_plan = matches!(
                base_executor,
                executors::executors::BaseCodingAgent::ClaudeCode
                    | executors::executors::BaseCodingAgent::ClaudeCodeHeaded
                    | executors::executors::BaseCodingAgent::Codex
            );
            if native_plan {
                permission_policy = Some(executors::model_selector::PermissionPolicy::Plan);
            } else if !workspace_prompt.contains("<!-- vk:plan-mode:start -->") {
                let block = [
                    "<!-- vk:plan-mode:start -->",
                    "## Chế độ Lên Plan (Read-Only trước khi Code)",
                    "- CHỈ đọc và khảo sát codebase để thiết kế kế hoạch kỹ thuật. **TUYỆT ĐỐI KHÔNG sửa, tạo mới hoặc xoá bất kỳ file mã nguồn nào trong git repository, và không chạy lệnh thay đổi code/migration.**",
                    "- Ghi bản kế hoạch chi tiết chuẩn Markdown (chia mục `## ...`, nêu rõ các file liên quan kèm dòng tham chiếu, luồng dữ liệu, và danh sách kiểm thử xác minh) vào `$HIVEKANBAN_ARTIFACTS_DIR/plan.md`.",
                    "- Nếu yêu cầu có liên quan đến giao diện UI/UX hoặc màn hình, hãy tạo thêm mockup HTML/CSS tương tác tự chạy được vào `$HIVEKANBAN_ARTIFACTS_DIR/mockup.html` để người dùng xem trực tiếp trên Browser tab.",
                    "- Tóm tắt ngắn gọn các ý chính trong Chat và DỪNG LẠI chờ người dùng duyệt trên Right Workbench trước khi bắt đầu code.",
                    "<!-- vk:plan-mode:end -->",
                ]
                .join("\n");
                workspace_prompt = format!("{block}\n\n{workspace_prompt}");
            }
        }

        if variant.is_none() {
            let profiles = executors::profile::ExecutorConfigs::get_cached();
            if issue_plan_first && profiles.has_variant(base_executor, "PLAN") {
                variant = Some("PLAN".to_string());
            } else if let Some(inferred) =
                executors::profile::infer_variant_from_card_text(&workspace_prompt, base_executor)
                && profiles.has_variant(base_executor, &inferred)
            {
                variant = Some(inferred);
            }
        }

        let create_and_start_payload = CreateAndStartWorkspaceRequest {
            name: Some(name.clone()),
            repos: workspace_repos,
            linked_issue,
            executor_config: ExecutorConfig {
                executor: base_executor,
                variant,
                model_id: None,
                agent_id: None,
                reasoning_id: None,
                permission_policy,
            },
            prompt: workspace_prompt,
            attachment_ids: None,
            kind: None,
            mcp_servers,
            skills,
        };

        let create_and_start_url = self.url("/api/workspaces/start");
        let create_and_start_response: CreateAndStartWorkspaceResponse = match self
            .send_json(
                self.client
                    .post(&create_and_start_url)
                    .json(&create_and_start_payload),
            )
            .await
        {
            Ok(response) => response,
            Err(e) => return Ok(Self::tool_error(e)),
        };

        // Link workspace to remote issue if issue_id is provided
        if let Some(issue_id) = issue_id
            && let Err(e) = self
                .link_workspace_to_issue(create_and_start_response.workspace.id, issue_id)
                .await
        {
            return Ok(Self::tool_error(e));
        }

        let response = StartWorkspaceResponse {
            workspace_id: create_and_start_response.workspace.id.to_string(),
            session_id: create_and_start_response
                .execution_process
                .session_id
                .to_string(),
            execution_id: create_and_start_response.execution_process.id.to_string(),
        };

        McpServer::success(&response)
    }

    #[tool(
        description = "Link an existing workspace to a remote issue. This associates the workspace with the issue for tracking."
    )]
    async fn link_workspace_issue(
        &self,
        Parameters(LinkWorkspaceIssueRequest {
            workspace_id,
            issue_id,
        }): Parameters<LinkWorkspaceIssueRequest>,
    ) -> Result<CallToolResult, ErrorData> {
        if let Err(e) = self.link_workspace_to_issue(workspace_id, issue_id).await {
            return Ok(Self::tool_error(e));
        }

        McpServer::success(&LinkWorkspaceIssueResponse {
            success: true,
            workspace_id: workspace_id.to_string(),
            issue_id: issue_id.to_string(),
        })
    }
}
