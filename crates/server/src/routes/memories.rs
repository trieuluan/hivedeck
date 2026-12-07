use axum::{
    Json, Router,
    extract::{Path, Query, State},
    response::Json as ResponseJson,
    routing::{get, patch, post},
};
use db::models::{
    issue_workspace::IssueWorkspace,
    project::Project,
    project_memory::{
        ApproveProposalOverrides, CreateMemoryProposalInput, MemoryCategory, MemoryInjectMode,
        MemorySource, MemoryStatus, ProjectMemory, ProjectMemoryCountsResponse, ResolvedMemoryItem,
        ResolvedProjectMemories, UpdateMemoryFieldsInput, UpsertActiveMemoryInput,
        infer_memory_category, normalize_memory_slug,
    },
    session::Session,
    workspace::Workspace,
};
use deployment::Deployment;
use serde::{Deserialize, Serialize};
use services::services::nine_router::{self, ComboRole};
use ts_rs::TS;
use utils::response::ApiResponse;
use uuid::Uuid;

use crate::{DeploymentImpl, error::ApiError};

#[derive(Debug, Deserialize, Default)]
pub struct MemoryFilterQuery {
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub q: Option<String>,
}

#[derive(Debug, Deserialize, TS)]
pub struct UpsertProjectMemoryRequest {
    pub slug: String,
    #[serde(default)]
    pub category: Option<MemoryCategory>,
    pub content: String,
    #[serde(default)]
    pub rationale: Option<String>,
    #[serde(default)]
    pub inject_mode: Option<MemoryInjectMode>,
    #[serde(default)]
    pub source: Option<MemorySource>,
    #[serde(default)]
    pub source_cli: Option<String>,
    #[serde(default)]
    pub source_issue_id: Option<Uuid>,
    #[serde(default)]
    pub source_workspace_id: Option<Uuid>,
}

#[derive(Debug, Deserialize, TS)]
pub struct UpdateProjectMemoryRequest {
    #[serde(default)]
    pub slug: Option<String>,
    #[serde(default)]
    pub category: Option<MemoryCategory>,
    #[serde(default)]
    pub content: Option<String>,
    #[serde(default)]
    pub rationale: Option<Option<String>>,
    #[serde(default)]
    pub inject_mode: Option<MemoryInjectMode>,
}

#[derive(Debug, Deserialize, Default, TS)]
pub struct ApproveMemoryProposalRequest {
    #[serde(default)]
    pub slug: Option<String>,
    #[serde(default)]
    pub category: Option<MemoryCategory>,
    #[serde(default)]
    pub content: Option<String>,
    #[serde(default)]
    pub inject_mode: Option<MemoryInjectMode>,
}

#[derive(Debug, Deserialize, TS)]
pub struct ProposeWorkspaceMemoryRequest {
    pub slug: String,
    #[serde(default)]
    pub category: Option<MemoryCategory>,
    pub content: String,
    #[serde(default)]
    pub rationale: Option<String>,
    #[serde(default)]
    pub inject_mode: Option<MemoryInjectMode>,
}

#[derive(Debug, Serialize, Deserialize, TS)]
pub struct ProjectMemoriesPageResponse {
    pub project_id: Uuid,
    pub project_name: String,
    pub direct: Vec<ProjectMemory>,
    pub inherited: Vec<ResolvedMemoryItem>,
    pub proposals: Vec<ProjectMemory>,
    pub resolved: ResolvedProjectMemories,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum LearnMemoryMode {
    Direct,
    Distilled9Router,
    DistilledFallback,
}

#[derive(Debug, Deserialize, Default, TS)]
pub struct LearnMemoryRequest {
    #[serde(default)]
    pub instruction: Option<String>,
    #[serde(default)]
    pub source_cli: Option<String>,
    #[serde(default)]
    pub inject_mode: Option<MemoryInjectMode>,
    #[serde(default)]
    pub scope_global: Option<bool>,
}

#[derive(Debug, Serialize, Deserialize, TS)]
pub struct LearnMemoryResponse {
    pub memory: ProjectMemory,
    pub mode: LearnMemoryMode,
}

fn parse_status(raw: Option<&str>) -> Option<MemoryStatus> {
    raw.and_then(MemoryStatus::from_str_lossy)
}

fn parse_category(raw: Option<&str>) -> Option<MemoryCategory> {
    raw.and_then(MemoryCategory::from_str_lossy)
}

fn derive_slug_from_text(text: &str) -> String {
    let preview: String = text
        .split_whitespace()
        .take(7)
        .collect::<Vec<_>>()
        .join(" ");
    normalize_memory_slug(&preview)
}

fn is_meta_distill_trigger(text: &str) -> bool {
    let lower = text.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return true;
    }
    matches!(
        lower.as_str(),
        "distill"
            | "auto"
            | "session"
            | "tự rút trích"
            | "tu rut trich"
            | "rút trích"
            | "rut trich"
    )
}

async fn resolve_workspace_project_and_issue(
    pool: &sqlx::SqlitePool,
    workspace_id: Uuid,
) -> Result<(Option<Uuid>, Option<Uuid>), ApiError> {
    if let Some((issue_id, project_id)) =
        IssueWorkspace::find_issue_and_project_by_workspace(pool, workspace_id).await?
    {
        return Ok((Some(project_id), Some(issue_id)));
    }
    if let Some(project_id) = Workspace::captain_project_id(pool, workspace_id).await? {
        return Ok((Some(project_id), None));
    }
    Ok((None, None))
}

async fn resolve_workspace_cli(pool: &sqlx::SqlitePool, workspace_id: Uuid) -> Option<String> {
    Session::find_latest_by_workspace_id(pool, workspace_id)
        .await
        .ok()
        .flatten()
        .and_then(|s| s.executor)
}

#[derive(Debug, Deserialize)]
struct DistilledJsonPayload {
    slug: String,
    #[serde(default)]
    category: Option<String>,
    #[serde(default)]
    inject_mode: Option<String>,
    content: String,
    #[serde(default)]
    rationale: Option<String>,
}

async fn try_distill_via_9router(
    port: u16,
    model: &str,
    hint: Option<&str>,
    turns: &[(Option<String>, Option<String>)],
) -> Option<DistilledJsonPayload> {
    if !nine_router::is_reachable(port).await {
        return None;
    }
    let mut transcript = String::new();
    for (idx, (prompt, summary)) in turns.iter().rev().enumerate() {
        if let Some(p) = prompt.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let clipped: String = p.chars().take(700).collect();
            transcript.push_str(&format!("[Turn {} User/Prompt]: {}\n", idx + 1, clipped));
        }
        if let Some(s) = summary.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let clipped: String = s.chars().take(900).collect();
            transcript.push_str(&format!("[Turn {} Summary]: {}\n", idx + 1, clipped));
        }
    }
    if transcript.trim().is_empty() && hint.is_none_or(|h| h.trim().is_empty()) {
        return None;
    }

    let user_msg = format!(
        "Owner hint: {}\n\nRecent session turns:\n{}\n\nReturn ONLY a valid JSON object with keys: slug (kebab-case ASCII <= 50 chars), category (one of: pitfall, convention, architecture, command, preference), inject_mode (always or on_demand), content (1-3 concise durable sentences in the same language as the conversation/hint, <= 500 chars, no task progress), rationale (short 1-sentence reason).",
        hint.unwrap_or(
            "(none — distill the most important reusable convention or pitfall from the turns)"
        ),
        transcript
    );

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .ok()?;
    let resp = client
        .post(format!("http://127.0.0.1:{port}/v1/chat/completions"))
        .json(&serde_json::json!({
            "model": model,
            "temperature": 0.1,
            "max_tokens": 350,
            "messages": [
                {
                    "role": "system",
                    "content": "You extract durable cross-agent engineering memory for HiveKanban. Output raw JSON only, no markdown fences."
                },
                {
                    "role": "user",
                    "content": user_msg
                }
            ]
        }))
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }
    let body: serde_json::Value = resp.json().await.ok()?;
    let raw_text = body
        .get("choices")?
        .as_array()?
        .first()?
        .get("message")?
        .get("content")?
        .as_str()?
        .trim();

    let json_slice = raw_text
        .strip_prefix("```json")
        .or_else(|| raw_text.strip_prefix("```"))
        .and_then(|s| s.strip_suffix("```"))
        .map(str::trim)
        .unwrap_or(raw_text);

    serde_json::from_str::<DistilledJsonPayload>(json_slice).ok()
}

pub async fn get_memory_counts(
    State(deployment): State<DeploymentImpl>,
) -> Result<ResponseJson<ApiResponse<ProjectMemoryCountsResponse>>, ApiError> {
    let counts = ProjectMemory::counts(&deployment.db().pool).await?;
    Ok(ResponseJson(ApiResponse::success(counts)))
}

pub async fn list_global_memories(
    State(deployment): State<DeploymentImpl>,
    Query(filter): Query<MemoryFilterQuery>,
) -> Result<ResponseJson<ApiResponse<Vec<ProjectMemory>>>, ApiError> {
    let items = ProjectMemory::list_global(
        &deployment.db().pool,
        parse_status(filter.status.as_deref()),
        parse_category(filter.category.as_deref()),
        filter.q.as_deref(),
    )
    .await?;
    Ok(ResponseJson(ApiResponse::success(items)))
}

pub async fn upsert_global_memory(
    State(deployment): State<DeploymentImpl>,
    Json(payload): Json<UpsertProjectMemoryRequest>,
) -> Result<ResponseJson<ApiResponse<ProjectMemory>>, ApiError> {
    let category = payload
        .category
        .unwrap_or_else(|| infer_memory_category(&payload.content));
    let memory = ProjectMemory::upsert_active(
        &deployment.db().pool,
        UpsertActiveMemoryInput {
            project_id: None,
            slug: &payload.slug,
            category,
            content: &payload.content,
            rationale: payload.rationale.as_deref(),
            inject_mode: payload.inject_mode.unwrap_or(MemoryInjectMode::Always),
            source: payload.source.unwrap_or(MemorySource::OwnerLearn),
            source_cli: payload.source_cli.as_deref(),
            source_issue_id: payload.source_issue_id,
            source_workspace_id: payload.source_workspace_id,
        },
    )
    .await?;
    Ok(ResponseJson(ApiResponse::success(memory)))
}

pub async fn resolve_global_memories(
    State(deployment): State<DeploymentImpl>,
) -> Result<ResponseJson<ApiResponse<ResolvedProjectMemories>>, ApiError> {
    let resolved = ProjectMemory::resolve_stack(&deployment.db().pool, None, &[]).await?;
    Ok(ResponseJson(ApiResponse::success(resolved)))
}

pub async fn get_project_memories_page(
    Path(project_id): Path<Uuid>,
    State(deployment): State<DeploymentImpl>,
    Query(filter): Query<MemoryFilterQuery>,
) -> Result<ResponseJson<ApiResponse<ProjectMemoriesPageResponse>>, ApiError> {
    let pool = &deployment.db().pool;
    let project = Project::find_by_id(pool, project_id)
        .await?
        .ok_or_else(|| ApiError::NotFound(format!("Project {project_id} not found")))?;

    let direct = ProjectMemory::list_by_project(
        pool,
        project_id,
        Some(MemoryStatus::Active),
        parse_category(filter.category.as_deref()),
        filter.q.as_deref(),
    )
    .await?;
    let proposals = ProjectMemory::list_proposals_for_project_tree(pool, project_id).await?;
    let resolved = ProjectMemory::resolve_stack(pool, Some(project_id), &[]).await?;
    let all_active = ProjectMemory::search_resolved(
        pool,
        Some(project_id),
        filter.q.as_deref(),
        parse_category(filter.category.as_deref()),
    )
    .await?;
    let inherited = all_active
        .into_iter()
        .filter(|item| item.memory.project_id != Some(project_id))
        .collect();

    Ok(ResponseJson(ApiResponse::success(
        ProjectMemoriesPageResponse {
            project_id,
            project_name: project.name,
            direct,
            inherited,
            proposals,
            resolved,
        },
    )))
}

pub async fn upsert_project_memory(
    Path(project_id): Path<Uuid>,
    State(deployment): State<DeploymentImpl>,
    Json(payload): Json<UpsertProjectMemoryRequest>,
) -> Result<ResponseJson<ApiResponse<ProjectMemory>>, ApiError> {
    let pool = &deployment.db().pool;
    if Project::find_by_id(pool, project_id).await?.is_none() {
        return Err(ApiError::NotFound(format!(
            "Project {project_id} not found"
        )));
    }
    let category = payload
        .category
        .unwrap_or_else(|| infer_memory_category(&payload.content));
    let memory = ProjectMemory::upsert_active(
        pool,
        UpsertActiveMemoryInput {
            project_id: Some(project_id),
            slug: &payload.slug,
            category,
            content: &payload.content,
            rationale: payload.rationale.as_deref(),
            inject_mode: payload.inject_mode.unwrap_or(MemoryInjectMode::Always),
            source: payload.source.unwrap_or(MemorySource::OwnerLearn),
            source_cli: payload.source_cli.as_deref(),
            source_issue_id: payload.source_issue_id,
            source_workspace_id: payload.source_workspace_id,
        },
    )
    .await?;
    Ok(ResponseJson(ApiResponse::success(memory)))
}

pub async fn resolve_project_memories(
    Path(project_id): Path<Uuid>,
    State(deployment): State<DeploymentImpl>,
) -> Result<ResponseJson<ApiResponse<ResolvedProjectMemories>>, ApiError> {
    let resolved =
        ProjectMemory::resolve_stack(&deployment.db().pool, Some(project_id), &[]).await?;
    Ok(ResponseJson(ApiResponse::success(resolved)))
}

pub async fn update_memory(
    Path(memory_id): Path<Uuid>,
    State(deployment): State<DeploymentImpl>,
    Json(payload): Json<UpdateProjectMemoryRequest>,
) -> Result<ResponseJson<ApiResponse<ProjectMemory>>, ApiError> {
    let rationale_opt = payload.rationale.as_ref().map(|opt| opt.as_deref());
    let updated = ProjectMemory::update_fields(
        &deployment.db().pool,
        memory_id,
        UpdateMemoryFieldsInput {
            slug: payload.slug.as_deref(),
            category: payload.category,
            content: payload.content.as_deref(),
            rationale: rationale_opt,
            inject_mode: payload.inject_mode,
        },
    )
    .await?;
    Ok(ResponseJson(ApiResponse::success(updated)))
}

pub async fn approve_memory_proposal(
    Path(memory_id): Path<Uuid>,
    State(deployment): State<DeploymentImpl>,
    payload: Option<Json<ApproveMemoryProposalRequest>>,
) -> Result<ResponseJson<ApiResponse<ProjectMemory>>, ApiError> {
    let body = payload.map(|j| j.0).unwrap_or_default();
    let approved = ProjectMemory::approve_proposal(
        &deployment.db().pool,
        memory_id,
        ApproveProposalOverrides {
            slug: body.slug.as_deref(),
            category: body.category,
            content: body.content.as_deref(),
            inject_mode: body.inject_mode,
        },
    )
    .await?;
    Ok(ResponseJson(ApiResponse::success(approved)))
}

pub async fn delete_memory(
    Path(memory_id): Path<Uuid>,
    State(deployment): State<DeploymentImpl>,
) -> Result<ResponseJson<ApiResponse<()>>, ApiError> {
    let deleted = ProjectMemory::delete(&deployment.db().pool, memory_id).await?;
    if !deleted {
        return Err(ApiError::NotFound(format!("Memory {memory_id} not found")));
    }
    Ok(ResponseJson(ApiResponse::success(())))
}

pub async fn search_workspace_memories(
    Path(workspace_id): Path<Uuid>,
    State(deployment): State<DeploymentImpl>,
    Query(filter): Query<MemoryFilterQuery>,
) -> Result<ResponseJson<ApiResponse<Vec<ResolvedMemoryItem>>>, ApiError> {
    let pool = &deployment.db().pool;
    let (project_id, _) = resolve_workspace_project_and_issue(pool, workspace_id).await?;
    let items = ProjectMemory::search_resolved(
        pool,
        project_id,
        filter.q.as_deref(),
        parse_category(filter.category.as_deref()),
    )
    .await?;
    Ok(ResponseJson(ApiResponse::success(items)))
}

pub async fn propose_workspace_memory(
    Path(workspace_id): Path<Uuid>,
    State(deployment): State<DeploymentImpl>,
    Json(payload): Json<ProposeWorkspaceMemoryRequest>,
) -> Result<ResponseJson<ApiResponse<ProjectMemory>>, ApiError> {
    let pool = &deployment.db().pool;
    let (project_id, issue_id) = resolve_workspace_project_and_issue(pool, workspace_id).await?;
    let Some(project_id) = project_id else {
        return Err(ApiError::BadRequest(
            "Cannot propose project memory: workspace is not linked to a project".to_string(),
        ));
    };
    let source_cli = resolve_workspace_cli(pool, workspace_id).await;
    let category = payload
        .category
        .unwrap_or_else(|| infer_memory_category(&payload.content));

    let proposed = ProjectMemory::create_or_update_proposal(
        pool,
        CreateMemoryProposalInput {
            project_id,
            slug: &payload.slug,
            category,
            content: &payload.content,
            rationale: payload.rationale.as_deref(),
            inject_mode: payload.inject_mode.unwrap_or(MemoryInjectMode::OnDemand),
            source_cli: source_cli.as_deref(),
            source_issue_id: issue_id,
            source_workspace_id: workspace_id,
        },
    )
    .await?;
    Ok(ResponseJson(ApiResponse::success(proposed)))
}

pub async fn learn_from_workspace(
    Path(workspace_id): Path<Uuid>,
    State(deployment): State<DeploymentImpl>,
    Json(payload): Json<LearnMemoryRequest>,
) -> Result<ResponseJson<ApiResponse<LearnMemoryResponse>>, ApiError> {
    let pool = &deployment.db().pool;
    if Workspace::find_by_id(pool, workspace_id).await?.is_none() {
        return Err(ApiError::NotFound(format!(
            "Workspace {workspace_id} not found"
        )));
    }
    let (resolved_project_id, issue_id) =
        resolve_workspace_project_and_issue(pool, workspace_id).await?;
    let target_project_id = if payload.scope_global.unwrap_or(false) {
        None
    } else {
        resolved_project_id
    };
    let source_cli = payload
        .source_cli
        .clone()
        .or(resolve_workspace_cli(pool, workspace_id).await);

    let trimmed_instruction = payload
        .instruction
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    // Direct mode: explicit rule provided by owner.
    if let Some(rule) = trimmed_instruction
        && rule.chars().count() >= 12
        && !is_meta_distill_trigger(rule)
    {
        let slug = derive_slug_from_text(rule);
        let category = infer_memory_category(rule);
        let inject_mode = payload.inject_mode.unwrap_or(MemoryInjectMode::Always);
        let memory = ProjectMemory::upsert_active(
            pool,
            UpsertActiveMemoryInput {
                project_id: target_project_id,
                slug: &slug,
                category,
                content: rule,
                rationale: None,
                inject_mode,
                source: MemorySource::OwnerLearn,
                source_cli: source_cli.as_deref(),
                source_issue_id: issue_id,
                source_workspace_id: Some(workspace_id),
            },
        )
        .await?;
        return Ok(ResponseJson(ApiResponse::success(LearnMemoryResponse {
            memory,
            mode: LearnMemoryMode::Direct,
        })));
    }

    // Distill mode: extract from recent session turns via 9router `fast` combo if available.
    let turns = ProjectMemory::recent_workspace_turns(pool, workspace_id, 6).await?;
    let router_cfg = deployment.config().read().await.nine_router.clone();
    let fast_model = router_cfg
        .roles
        .get(ComboRole::Fast)
        .or_else(|| router_cfg.roles.get(ComboRole::Coder))
        .or_else(|| router_cfg.roles.get(ComboRole::Planner))
        .map(str::to_string);

    if let Some(model) = fast_model
        && let Some(distilled) =
            try_distill_via_9router(router_cfg.port, &model, trimmed_instruction, &turns).await
    {
        let category = distilled
            .category
            .as_deref()
            .and_then(MemoryCategory::from_str_lossy)
            .unwrap_or_else(|| infer_memory_category(&distilled.content));
        let inject_mode = payload
            .inject_mode
            .or_else(|| {
                distilled
                    .inject_mode
                    .as_deref()
                    .and_then(MemoryInjectMode::from_str_lossy)
            })
            .unwrap_or(MemoryInjectMode::Always);
        let memory = ProjectMemory::upsert_active(
            pool,
            UpsertActiveMemoryInput {
                project_id: target_project_id,
                slug: &distilled.slug,
                category,
                content: &distilled.content,
                rationale: distilled.rationale.as_deref(),
                inject_mode,
                source: MemorySource::OwnerLearn,
                source_cli: source_cli.as_deref(),
                source_issue_id: issue_id,
                source_workspace_id: Some(workspace_id),
            },
        )
        .await?;
        return Ok(ResponseJson(ApiResponse::success(LearnMemoryResponse {
            memory,
            mode: LearnMemoryMode::Distilled9Router,
        })));
    }

    // Deterministic fallback when 9router is unreachable or no fast combo is configured.
    let fallback_text = trimmed_instruction
        .map(str::to_string)
        .or_else(|| {
            turns.iter().find_map(|(prompt, summary)| {
                summary
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .or_else(|| prompt.as_deref().map(str::trim).filter(|s| !s.is_empty()))
                    .map(|s| s.chars().take(400).collect::<String>())
            })
        })
        .ok_or_else(|| {
            ApiError::BadRequest(
                "No session history to distill yet — pass a rule like `/learn Never edit shared/types.ts directly`."
                    .to_string(),
            )
        })?;

    let slug = derive_slug_from_text(&fallback_text);
    let category = infer_memory_category(&fallback_text);
    let memory = ProjectMemory::upsert_active(
        pool,
        UpsertActiveMemoryInput {
            project_id: target_project_id,
            slug: &slug,
            category,
            content: &fallback_text,
            rationale: Some("Extracted from recent workspace turn"),
            inject_mode: payload.inject_mode.unwrap_or(MemoryInjectMode::Always),
            source: MemorySource::OwnerLearn,
            source_cli: source_cli.as_deref(),
            source_issue_id: issue_id,
            source_workspace_id: Some(workspace_id),
        },
    )
    .await?;

    Ok(ResponseJson(ApiResponse::success(LearnMemoryResponse {
        memory,
        mode: LearnMemoryMode::DistilledFallback,
    })))
}

pub fn router() -> Router<DeploymentImpl> {
    Router::new()
        .route("/memories/counts", get(get_memory_counts))
        .route(
            "/memories/global",
            get(list_global_memories).post(upsert_global_memory),
        )
        .route("/memories/global/resolve", get(resolve_global_memories))
        .route(
            "/memories/{memory_id}",
            patch(update_memory).delete(delete_memory),
        )
        .route(
            "/memories/{memory_id}/approve",
            post(approve_memory_proposal),
        )
        .route(
            "/projects/{project_id}/memories",
            get(get_project_memories_page).post(upsert_project_memory),
        )
        .route(
            "/projects/{project_id}/memories/resolve",
            get(resolve_project_memories),
        )
        .route(
            "/workspaces/{workspace_id}/memories/search",
            get(search_workspace_memories),
        )
        .route(
            "/workspaces/{workspace_id}/memories/propose",
            post(propose_workspace_memory),
        )
        .route(
            "/workspaces/{workspace_id}/learn",
            post(learn_from_workspace),
        )
}
