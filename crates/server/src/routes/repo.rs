use std::path::PathBuf;

use axum::{
    Router,
    extract::{Path, Query, State},
    http::StatusCode,
    response::Json as ResponseJson,
    routing::{get, post},
};
use db::models::repo::{Repo, SearchResult, UpdateRepo, is_direct_branch};
use deployment::Deployment;
use git::{GitBranch, GitCli, GitRemote, ReleaseBranchSnapshot};
use git_host::{GitHostError, GitHostProvider, GitHostService, ProviderKind, PullRequestDetail};
use serde::{Deserialize, Serialize};
use services::services::{
    approvals::ApprovalDetails,
    file_search::SearchQuery,
    repo::{InspectFolderResult, RegisterRepoMode},
};
use ts_rs::TS;
use utils::{
    approvals::{APPROVAL_TIMEOUT_SECONDS, ApprovalOutcome, ApprovalRequest},
    response::ApiResponse,
};
use uuid::Uuid;

use crate::{DeploymentImpl, error::ApiError};

#[derive(serde::Deserialize)]
pub struct OpenEditorRequest {
    pub editor_type: Option<String>,
    pub git_repo_path: Option<PathBuf>,
}

#[derive(Debug, serde::Serialize, ts_rs::TS)]
pub struct OpenEditorResponse {
    pub url: Option<String>,
}

#[derive(Debug, Deserialize, TS)]
pub struct InspectFolderRequest {
    pub path: String,
}

#[derive(Debug, Deserialize, TS)]
pub struct RegisterRepoRequest {
    pub path: String,
    pub display_name: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub mode: Option<RegisterRepoMode>,
    #[serde(default)]
    #[ts(optional)]
    pub default_target_branch: Option<String>,
}

#[derive(Debug, Deserialize, TS)]
pub struct InitRepoRequest {
    pub parent_path: String,
    pub folder_name: String,
    #[serde(default)]
    #[ts(optional)]
    pub init_git: Option<bool>,
}

#[derive(Debug, Deserialize, TS)]
pub struct BatchRepoRequest {
    pub ids: Vec<Uuid>,
}

pub async fn inspect_folder(
    State(deployment): State<DeploymentImpl>,
    ResponseJson(payload): ResponseJson<InspectFolderRequest>,
) -> Result<ResponseJson<ApiResponse<InspectFolderResult>>, ApiError> {
    let result = deployment
        .repo()
        .inspect_folder(&deployment.db().pool, deployment.git(), &payload.path)
        .await?;

    Ok(ResponseJson(ApiResponse::success(result)))
}

pub async fn register_repo(
    State(deployment): State<DeploymentImpl>,
    ResponseJson(payload): ResponseJson<RegisterRepoRequest>,
) -> Result<ResponseJson<ApiResponse<Repo>>, ApiError> {
    let repo = deployment
        .repo()
        .register_with_options(
            &deployment.db().pool,
            deployment.git(),
            &payload.path,
            payload.display_name.as_deref(),
            payload.mode,
            payload.default_target_branch.as_deref(),
        )
        .await?;

    Ok(ResponseJson(ApiResponse::success(repo)))
}

pub async fn init_repo(
    State(deployment): State<DeploymentImpl>,
    ResponseJson(payload): ResponseJson<InitRepoRequest>,
) -> Result<ResponseJson<ApiResponse<Repo>>, ApiError> {
    let repo = deployment
        .repo()
        .init_repo_with_options(
            &deployment.db().pool,
            deployment.git(),
            &payload.parent_path,
            &payload.folder_name,
            payload.init_git.unwrap_or(true),
        )
        .await?;

    Ok(ResponseJson(ApiResponse::success(repo)))
}

pub async fn get_repo_branches(
    State(deployment): State<DeploymentImpl>,
    Path(repo_id): Path<Uuid>,
) -> Result<ResponseJson<ApiResponse<Vec<GitBranch>>>, ApiError> {
    let repo = deployment
        .repo()
        .get_by_id(&deployment.db().pool, repo_id)
        .await?;

    if !repo.path.join(".git").exists() {
        return Ok(ResponseJson(ApiResponse::success(Vec::new())));
    }

    let branches = deployment.git().get_all_branches(&repo.path)?;
    Ok(ResponseJson(ApiResponse::success(branches)))
}

pub async fn get_repo_remotes(
    State(deployment): State<DeploymentImpl>,
    Path(repo_id): Path<Uuid>,
) -> Result<ResponseJson<ApiResponse<Vec<GitRemote>>>, ApiError> {
    let repo = deployment
        .repo()
        .get_by_id(&deployment.db().pool, repo_id)
        .await?;

    let remotes = deployment.git().list_remotes(&repo.path)?;
    Ok(ResponseJson(ApiResponse::success(remotes)))
}

pub async fn get_repos_batch(
    State(deployment): State<DeploymentImpl>,
    ResponseJson(payload): ResponseJson<BatchRepoRequest>,
) -> Result<ResponseJson<ApiResponse<Vec<Repo>>>, ApiError> {
    let repos = Repo::find_by_ids(&deployment.db().pool, &payload.ids).await?;
    Ok(ResponseJson(ApiResponse::success(repos)))
}

pub async fn get_repos(
    State(deployment): State<DeploymentImpl>,
) -> Result<ResponseJson<ApiResponse<Vec<Repo>>>, ApiError> {
    let repos = Repo::list_all(&deployment.db().pool).await?;
    Ok(ResponseJson(ApiResponse::success(repos)))
}

pub async fn get_recent_repos(
    State(deployment): State<DeploymentImpl>,
) -> Result<ResponseJson<ApiResponse<Vec<Repo>>>, ApiError> {
    let repos = Repo::list_by_recent_workspace_usage(&deployment.db().pool).await?;
    Ok(ResponseJson(ApiResponse::success(repos)))
}

pub async fn get_repo(
    State(deployment): State<DeploymentImpl>,
    Path(repo_id): Path<Uuid>,
) -> Result<ResponseJson<ApiResponse<Repo>>, ApiError> {
    let repo = deployment
        .repo()
        .get_by_id(&deployment.db().pool, repo_id)
        .await?;
    Ok(ResponseJson(ApiResponse::success(repo)))
}

pub async fn update_repo(
    State(deployment): State<DeploymentImpl>,
    Path(repo_id): Path<Uuid>,
    ResponseJson(payload): ResponseJson<UpdateRepo>,
) -> Result<ResponseJson<ApiResponse<Repo>>, ApiError> {
    let repo = Repo::update(&deployment.db().pool, repo_id, &payload).await?;
    Ok(ResponseJson(ApiResponse::success(repo)))
}

pub async fn open_repo_in_editor(
    State(deployment): State<DeploymentImpl>,
    Path(repo_id): Path<Uuid>,
    ResponseJson(payload): ResponseJson<Option<OpenEditorRequest>>,
) -> Result<ResponseJson<ApiResponse<OpenEditorResponse>>, ApiError> {
    let repo = deployment
        .repo()
        .get_by_id(&deployment.db().pool, repo_id)
        .await?;

    let editor_config = {
        let config = deployment.config().read().await;
        let editor_type_str = payload.as_ref().and_then(|req| req.editor_type.as_deref());
        config.editor.with_override(editor_type_str)
    };

    match editor_config.open_file(&repo.path).await {
        Ok(url) => {
            tracing::info!(
                "Opened editor for repo {} at path: {}{}",
                repo_id,
                repo.path.to_string_lossy(),
                if url.is_some() { " (remote mode)" } else { "" }
            );

            Ok(ResponseJson(ApiResponse::success(OpenEditorResponse {
                url,
            })))
        }
        Err(e) => {
            tracing::error!("Failed to open editor for repo {}: {:?}", repo_id, e);
            Err(ApiError::EditorOpen(e))
        }
    }
}

pub async fn search_repo(
    State(deployment): State<DeploymentImpl>,
    Path(repo_id): Path<Uuid>,
    Query(search_query): Query<SearchQuery>,
) -> Result<ResponseJson<ApiResponse<Vec<SearchResult>>>, StatusCode> {
    if search_query.q.trim().is_empty() {
        return Ok(ResponseJson(ApiResponse::error(
            "Query parameter 'q' is required and cannot be empty",
        )));
    }

    let repo = match deployment
        .repo()
        .get_by_id(&deployment.db().pool, repo_id)
        .await
    {
        Ok(repo) => repo,
        Err(e) => {
            tracing::error!("Failed to get repo {}: {}", repo_id, e);
            return Err(StatusCode::NOT_FOUND);
        }
    };

    match deployment
        .file_search_cache()
        .search_repo(&repo.path, &search_query.q, search_query.mode)
        .await
    {
        Ok(results) => Ok(ResponseJson(ApiResponse::success(results))),
        Err(e) => {
            tracing::error!("Failed to search files in repo {}: {}", repo_id, e);
            Err(StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
#[ts(tag = "type", rename_all = "snake_case")]
pub enum ListPrsError {
    CliNotInstalled { provider: ProviderKind },
    AuthFailed { message: String },
    UnsupportedProvider,
}

#[derive(Debug, Deserialize)]
pub struct ListPrsQuery {
    pub remote: Option<String>,
}

pub async fn list_open_prs(
    State(deployment): State<DeploymentImpl>,
    Path(repo_id): Path<Uuid>,
    Query(query): Query<ListPrsQuery>,
) -> Result<ResponseJson<ApiResponse<Vec<PullRequestDetail>, ListPrsError>>, ApiError> {
    let repo = deployment
        .repo()
        .get_by_id(&deployment.db().pool, repo_id)
        .await?;

    let remote = match query.remote {
        Some(name) => GitRemote {
            url: deployment.git().get_remote_url(&repo.path, &name)?,
            name,
        },
        None => deployment.git().get_default_remote(&repo.path)?,
    };

    let git_host = match GitHostService::from_url(&remote.url) {
        Ok(host) => host,
        Err(GitHostError::UnsupportedProvider) => {
            return Ok(ResponseJson(ApiResponse::error_with_data(
                ListPrsError::UnsupportedProvider,
            )));
        }
        Err(e) => {
            tracing::error!("Failed to create git host service: {}", e);
            return Ok(ResponseJson(ApiResponse::error(&e.to_string())));
        }
    };

    match git_host.list_open_prs(&repo.path, &remote.url).await {
        Ok(prs) => Ok(ResponseJson(ApiResponse::success(prs))),
        Err(GitHostError::CliNotInstalled { provider }) => Ok(ResponseJson(
            ApiResponse::error_with_data(ListPrsError::CliNotInstalled { provider }),
        )),
        Err(GitHostError::AuthFailed(message)) => Ok(ResponseJson(ApiResponse::error_with_data(
            ListPrsError::AuthFailed { message },
        ))),
        Err(GitHostError::UnsupportedProvider) => Ok(ResponseJson(ApiResponse::error_with_data(
            ListPrsError::UnsupportedProvider,
        ))),
        Err(e) => {
            tracing::error!("Failed to list open PRs for repo {}: {}", repo_id, e);
            Ok(ResponseJson(ApiResponse::error(&e.to_string())))
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct PrInfoQuery {
    pub url: String,
}

pub async fn get_pr_info(
    State(_deployment): State<DeploymentImpl>,
    Query(query): Query<PrInfoQuery>,
) -> Result<ResponseJson<ApiResponse<PullRequestDetail, ListPrsError>>, ApiError> {
    let git_host = match GitHostService::from_url(&query.url) {
        Ok(host) => host,
        Err(GitHostError::UnsupportedProvider) => {
            return Ok(ResponseJson(ApiResponse::error_with_data(
                ListPrsError::UnsupportedProvider,
            )));
        }
        Err(e) => {
            tracing::error!("Failed to create git host service: {}", e);
            return Ok(ResponseJson(ApiResponse::error(&e.to_string())));
        }
    };

    match git_host.get_pr_status(&query.url).await {
        Ok(info) => Ok(ResponseJson(ApiResponse::success(info))),
        Err(GitHostError::CliNotInstalled { provider }) => Ok(ResponseJson(
            ApiResponse::error_with_data(ListPrsError::CliNotInstalled { provider }),
        )),
        Err(GitHostError::AuthFailed(message)) => Ok(ResponseJson(ApiResponse::error_with_data(
            ListPrsError::AuthFailed { message },
        ))),
        Err(GitHostError::UnsupportedProvider) => Ok(ResponseJson(ApiResponse::error_with_data(
            ListPrsError::UnsupportedProvider,
        ))),
        Err(e) => {
            tracing::error!("Failed to get PR info for {}: {}", query.url, e);
            Ok(ResponseJson(ApiResponse::error(&e.to_string())))
        }
    }
}

#[derive(Debug, Serialize, TS)]
pub struct DeleteRepoConflict {
    pub message: String,
    pub workspaces: Vec<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
pub struct ReleasePreflightQuery {
    pub project_id: Option<Uuid>,
}

#[derive(Debug, Serialize, Deserialize, TS)]
pub struct RepoReleasePreflight {
    pub repo_id: Uuid,
    pub repo_name: String,
    pub is_direct_folder: bool,
    pub has_remote: bool,
    pub remote_name: Option<String>,
    pub remote_url: Option<String>,
    pub target_branch: String,
    pub head_oid: Option<String>,
    pub head_summary: Option<String>,
    pub commits_ahead: usize,
    pub commits_since_latest_tag: Option<usize>,
    pub latest_tag: Option<String>,
    pub suggested_tag: Option<String>,
    pub ready_release_tag: Option<String>,
    pub detected_manifest_version: Option<String>,
    pub detected_manifest_source: Option<String>,
    pub existing_tags: Vec<String>,
    pub unmerged_review_issues: Vec<String>,
}

#[derive(Debug, Deserialize, Serialize, TS)]
pub struct CreateReleaseTagRequest {
    pub tag_name: String,
    #[serde(default)]
    #[ts(optional)]
    pub message: Option<String>,
    #[serde(default = "default_true")]
    pub push_target_branch: bool,
    #[serde(default)]
    pub await_approval: bool,
    #[serde(default)]
    #[ts(optional)]
    pub project_id: Option<Uuid>,
    #[serde(default)]
    #[ts(optional)]
    pub expected_head_oid: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, TS)]
pub struct CreateReleaseTagResponse {
    pub repo_id: Uuid,
    pub tag_name: String,
    pub target_branch: String,
    pub head_oid: String,
    pub pushed_target_branch: bool,
    pub remote_name: String,
}

async fn find_unmerged_review_issues(
    pool: &sqlx::SqlitePool,
    project_id: Option<Uuid>,
) -> Result<Vec<String>, sqlx::Error> {
    let Some(pid) = project_id else {
        return Ok(Vec::new());
    };
    sqlx::query_scalar::<_, String>(
        r#"SELECT i.simple_id || ' · ' || i.title
           FROM issues i
           JOIN project_statuses ps ON ps.id = i.status_id
           WHERE i.project_id = ?
             AND ps.is_terminal = FALSE
             AND ps.hidden = FALSE
             AND (LOWER(ps.name) LIKE '%review%' OR LOWER(ps.name) LIKE '%duyệt%')
           ORDER BY i.updated_at DESC
           LIMIT 5"#,
    )
    .bind(pid)
    .fetch_all(pool)
    .await
}

async fn find_running_orchestrator_execution_for_project(
    pool: &sqlx::SqlitePool,
    project_id: Option<Uuid>,
) -> Result<Option<Uuid>, sqlx::Error> {
    sqlx::query_scalar::<_, Uuid>(
        r#"SELECT ep.id
           FROM execution_processes ep
           JOIN sessions s ON s.id = ep.session_id
           JOIN workspaces w ON w.id = s.workspace_id
           WHERE w.kind = 'orchestrator'
             AND w.archived = FALSE
             AND ep.status = 'running'
             AND ep.run_reason = 'codingagent'
           ORDER BY CASE WHEN w.captain_project_id = ? THEN 0 ELSE 1 END,
                    ep.started_at DESC
           LIMIT 1"#,
    )
    .bind(project_id)
    .fetch_optional(pool)
    .await
}

fn build_release_tag_warning(
    snapshot: &ReleaseBranchSnapshot,
    tag_name: &str,
    unmerged_review_issues: &[String],
) -> Option<String> {
    let mut warnings = Vec::new();
    let normalized_tag = tag_name
        .trim()
        .strip_prefix(['v', 'V'])
        .unwrap_or(tag_name.trim());
    if let Some(manifest_ver) = snapshot.detected_manifest_version.as_deref() {
        let normalized_manifest = manifest_ver
            .trim()
            .strip_prefix(['v', 'V'])
            .unwrap_or(manifest_ver.trim());
        if normalized_manifest != normalized_tag {
            let source = snapshot
                .detected_manifest_source
                .as_deref()
                .unwrap_or("manifest");
            warnings.push(format!(
                "Version trong {source} trên '{}' đang là {manifest_ver} (khác tag {tag_name}).",
                snapshot.target_branch
            ));
        }
    }
    if !unmerged_review_issues.is_empty() {
        warnings.push(format!(
            "Còn {} card đang chờ review chưa merge: {}.",
            unmerged_review_issues.len(),
            unmerged_review_issues.join(", ")
        ));
    }
    if warnings.is_empty() {
        None
    } else {
        Some(warnings.join(" "))
    }
}

pub async fn get_repo_release_preflight(
    State(deployment): State<DeploymentImpl>,
    Path(repo_id): Path<Uuid>,
    Query(query): Query<ReleasePreflightQuery>,
) -> Result<ResponseJson<ApiResponse<RepoReleasePreflight>>, ApiError> {
    let repo = deployment
        .repo()
        .get_by_id(&deployment.db().pool, repo_id)
        .await?;

    let repo_label = if repo.display_name.trim().is_empty() {
        repo.name.clone()
    } else {
        repo.display_name.clone()
    };

    if repo
        .default_target_branch
        .as_deref()
        .is_some_and(is_direct_branch)
    {
        return Ok(ResponseJson(ApiResponse::success(RepoReleasePreflight {
            repo_id: repo.id,
            repo_name: repo_label,
            is_direct_folder: true,
            has_remote: false,
            remote_name: None,
            remote_url: None,
            target_branch: "__direct__".to_string(),
            head_oid: None,
            head_summary: None,
            commits_ahead: 0,
            commits_since_latest_tag: None,
            latest_tag: None,
            suggested_tag: None,
            ready_release_tag: None,
            detected_manifest_version: None,
            detected_manifest_source: None,
            existing_tags: Vec::new(),
            unmerged_review_issues: Vec::new(),
        })));
    }

    let snapshot = deployment
        .git()
        .inspect_release_branch(&repo.path, repo.default_target_branch.as_deref())?;
    let unmerged_review_issues =
        find_unmerged_review_issues(&deployment.db().pool, query.project_id).await?;

    Ok(ResponseJson(ApiResponse::success(RepoReleasePreflight {
        repo_id: repo.id,
        repo_name: repo_label,
        is_direct_folder: false,
        has_remote: snapshot.remote_url.is_some(),
        remote_name: snapshot.remote_name,
        remote_url: snapshot.remote_url,
        target_branch: snapshot.target_branch,
        head_oid: Some(snapshot.head_oid),
        head_summary: Some(snapshot.head_summary),
        commits_ahead: snapshot.commits_ahead,
        commits_since_latest_tag: snapshot.commits_since_latest_tag,
        latest_tag: snapshot.latest_tag,
        suggested_tag: snapshot.suggested_tag,
        ready_release_tag: snapshot.ready_release_tag,
        detected_manifest_version: snapshot.detected_manifest_version,
        detected_manifest_source: snapshot.detected_manifest_source,
        existing_tags: snapshot.existing_tags,
        unmerged_review_issues,
    })))
}

pub async fn create_repo_release_tag(
    State(deployment): State<DeploymentImpl>,
    Path(repo_id): Path<Uuid>,
    ResponseJson(payload): ResponseJson<CreateReleaseTagRequest>,
) -> Result<ResponseJson<ApiResponse<CreateReleaseTagResponse>>, ApiError> {
    let repo = deployment
        .repo()
        .get_by_id(&deployment.db().pool, repo_id)
        .await?;

    if repo
        .default_target_branch
        .as_deref()
        .is_some_and(is_direct_branch)
    {
        return Err(ApiError::BadRequest(
            "Direct Folder repositories do not support git release tags".into(),
        ));
    }

    let tag_name = payload.tag_name.trim().to_string();
    if tag_name.is_empty() {
        return Err(ApiError::BadRequest("tag_name cannot be empty".into()));
    }

    let git_cli = GitCli::new();
    git_cli
        .validate_tag_ref_name(&repo.path, &tag_name)
        .map_err(|e| ApiError::BadRequest(format!("Invalid release tag name '{tag_name}': {e}")))?;

    let snapshot = deployment
        .git()
        .inspect_release_branch(&repo.path, repo.default_target_branch.as_deref())?;

    let Some(remote_url) = snapshot.remote_url.as_deref() else {
        return Err(ApiError::BadRequest(
            "Repository has no git remote configured".into(),
        ));
    };

    if let Some(expected) = payload
        .expected_head_oid
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        && expected != snapshot.head_oid
    {
        return Err(ApiError::BadRequest(format!(
            "Target branch '{}' moved (expected {}, now {})",
            snapshot.target_branch, expected, snapshot.head_oid
        )));
    }

    if git_cli
        .tag_exists_locally(&repo.path, &tag_name)
        .map_err(git::GitServiceError::from)?
        || git_cli
            .check_remote_tag_exists(&repo.path, remote_url, &tag_name)
            .map_err(git::GitServiceError::from)?
    {
        return Err(ApiError::BadRequest(format!(
            "Tag '{tag_name}' đã tồn tại trên repository/remote"
        )));
    }

    let annotation_msg = payload
        .message
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            if snapshot.head_summary.trim().is_empty() {
                format!("Release {tag_name}")
            } else {
                format!("Release {tag_name}: {}", snapshot.head_summary.trim())
            }
        });

    let repo_label = if repo.display_name.trim().is_empty() {
        repo.name.clone()
    } else {
        repo.display_name.clone()
    };

    if payload.await_approval {
        let Some(exec_id) = find_running_orchestrator_execution_for_project(
            &deployment.db().pool,
            payload.project_id,
        )
        .await?
        else {
            return Err(ApiError::BadRequest(
                "no active orchestrator execution to request approval".into(),
            ));
        };

        let unmerged_review_issues =
            find_unmerged_review_issues(&deployment.db().pool, payload.project_id).await?;
        let warning = build_release_tag_warning(&snapshot, &tag_name, &unmerged_review_issues);
        let push_after = payload.push_target_branch && snapshot.commits_ahead > 0;

        let summary = serde_json::json!({
            "action": "release_tag",
            "repo_id": repo.id.to_string(),
            "repo_name": repo_label,
            "project_id": payload.project_id.map(|id| id.to_string()),
            "destination": snapshot.target_branch,
            "head_sha": snapshot.head_oid,
            "latest_tag": snapshot.latest_tag,
            "tag_name": tag_name,
            "message": annotation_msg,
            "push_after": push_after,
            "commits_ahead": snapshot.commits_ahead,
            "warning": warning,
        })
        .to_string();

        let request = ApprovalRequest::new_with_timeout(
            "create_release_tag".to_string(),
            exec_id,
            APPROVAL_TIMEOUT_SECONDS - 60,
        );
        let outcome = deployment
            .approvals()
            .create_and_wait_with_details(request, ApprovalDetails::plan(None, Some(summary)))
            .await
            .map_err(|e| ApiError::BadRequest(format!("approval request failed: {e}")))?;

        match outcome {
            ApprovalOutcome::Approved { .. } => {}
            ApprovalOutcome::Denied { reason } => {
                return Err(ApiError::BadRequest(
                    reason.unwrap_or_else(|| "release_tag denied by owner".into()),
                ));
            }
            ApprovalOutcome::TimedOut => {
                return Err(ApiError::BadRequest(
                    "release_tag approval timed out".into(),
                ));
            }
            ApprovalOutcome::Answered { .. } => {
                return Err(ApiError::BadRequest("unexpected approval outcome".into()));
            }
        }

        let latest_snapshot = deployment
            .git()
            .inspect_release_branch(&repo.path, repo.default_target_branch.as_deref())?;
        if latest_snapshot.head_oid != snapshot.head_oid {
            return Err(ApiError::BadRequest(format!(
                "Target branch '{}' moved while waiting for approval (expected {}, now {})",
                snapshot.target_branch, snapshot.head_oid, latest_snapshot.head_oid
            )));
        }
    }

    let mut pushed_target_branch = false;
    if payload.push_target_branch && snapshot.commits_ahead > 0 {
        deployment
            .git()
            .push_branch_ref(&repo.path, &snapshot.target_branch)?;
        pushed_target_branch = true;
    }

    let remote_name = deployment.git().create_and_push_release_tag(
        &repo.path,
        &tag_name,
        &snapshot.head_oid,
        &annotation_msg,
    )?;

    Ok(ResponseJson(ApiResponse::success(
        CreateReleaseTagResponse {
            repo_id: repo.id,
            tag_name,
            target_branch: snapshot.target_branch,
            head_oid: snapshot.head_oid,
            pushed_target_branch,
            remote_name,
        },
    )))
}

pub async fn delete_repo(
    State(deployment): State<DeploymentImpl>,
    Path(repo_id): Path<Uuid>,
) -> Result<
    (
        StatusCode,
        ResponseJson<ApiResponse<(), DeleteRepoConflict>>,
    ),
    ApiError,
> {
    let active = Repo::active_workspace_names(&deployment.db().pool, repo_id).await?;
    if !active.is_empty() {
        return Ok((
            StatusCode::CONFLICT,
            ResponseJson(ApiResponse::error_with_data(DeleteRepoConflict {
                message: format!("Repository is used by {} active workspace(s)", active.len()),
                workspaces: active,
            })),
        ));
    }

    Repo::delete(&deployment.db().pool, repo_id).await?;
    Ok((StatusCode::OK, ResponseJson(ApiResponse::success(()))))
}

pub fn router() -> Router<DeploymentImpl> {
    Router::new()
        .route("/repos", get(get_repos).post(register_repo))
        .route("/repos/recent", get(get_recent_repos))
        .route("/repos/inspect", post(inspect_folder))
        .route("/repos/init", post(init_repo))
        .route("/repos/batch", post(get_repos_batch))
        .route(
            "/repos/{repo_id}",
            get(get_repo).put(update_repo).delete(delete_repo),
        )
        .route("/repos/{repo_id}/branches", get(get_repo_branches))
        .route("/repos/{repo_id}/remotes", get(get_repo_remotes))
        .route("/repos/{repo_id}/prs", get(list_open_prs))
        .route("/repos/pr-info", get(get_pr_info))
        .route("/repos/{repo_id}/search", get(search_repo))
        .route("/repos/{repo_id}/open-editor", post(open_repo_in_editor))
        .route(
            "/repos/{repo_id}/release-preflight",
            get(get_repo_release_preflight),
        )
        .route(
            "/repos/{repo_id}/release-tag",
            post(create_repo_release_tag),
        )
}
