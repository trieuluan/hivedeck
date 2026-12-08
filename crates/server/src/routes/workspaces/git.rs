use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};

use axum::{
    Extension, Json, Router,
    extract::State,
    response::{IntoResponse, Json as ResponseJson},
    routing::{get, post},
};
use db::models::{
    issue::Issue as DbIssue,
    issue_workspace::IssueWorkspace,
    merge::{Merge, MergeStatus, PrMerge, PullRequestInfo},
    repo::{Repo, RepoError},
    workspace::Workspace,
    workspace_repo::WorkspaceRepo,
};
use deployment::Deployment;
use git::{ConflictOp, GitCliError, GitServiceError};
use serde::{Deserialize, Serialize};
use services::services::{approvals::ApprovalDetails, container::ContainerService};
use ts_rs::TS;
use utils::{
    approvals::{APPROVAL_TIMEOUT_SECONDS, ApprovalOutcome, ApprovalRequest},
    response::ApiResponse,
};
use uuid::Uuid;

use super::streams::{DiffStreamQuery, stream_workspace_diff_ws};
use crate::{DeploymentImpl, error::ApiError, middleware::signed_ws::SignedWsUpgrade};

#[derive(Debug, Deserialize, Serialize, TS)]
pub struct RebaseWorkspaceRequest {
    pub repo_id: Uuid,
    pub old_base_branch: Option<String>,
    pub new_base_branch: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, TS)]
pub struct AbortConflictsRequest {
    pub repo_id: Uuid,
}

#[derive(Debug, Deserialize, Serialize, TS)]
pub struct ContinueRebaseRequest {
    pub repo_id: Uuid,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
#[ts(tag = "type", rename_all = "snake_case")]
pub enum GitOperationError {
    MergeConflicts {
        message: String,
        op: ConflictOp,
        conflicted_files: Vec<String>,
        target_branch: String,
    },
    RebaseInProgress,
}

#[derive(Debug, Deserialize, Serialize, TS)]
pub struct MergeWorkspaceRequest {
    pub repo_id: Uuid,
    #[serde(default)]
    pub await_approval: bool,
}

/// One-click "Merge" from an In Review card: commit leftovers, rebase if
/// behind, squash-merge into the target branch, optionally push it, archive
/// the workspace. Stops before merging on conflicts.
#[derive(Debug, Deserialize, Serialize, TS)]
pub struct ShipWorkspaceRequest {
    /// Push the target branch to its remote after merging.
    #[serde(default)]
    pub push: bool,
    /// Delete non-pinned workspace, its worktree, and its git branch after merging.
    #[serde(default)]
    pub cleanup: bool,
}

#[derive(Debug, Serialize, Deserialize, TS)]
pub struct ShipWorkspaceResponse {
    /// Repos whose changes were merged.
    pub merged_repos: Vec<String>,
    /// Repos that had nothing to merge.
    pub unchanged_repos: Vec<String>,
    /// Whether the target branches were pushed (when asked to).
    pub pushed: bool,
    /// Why pushing failed, if it did. The merge itself stands.
    pub push_error: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, TS)]
pub struct CommitWorkspaceRequest {
    pub repo_id: Uuid,
}

#[derive(Debug, Serialize, Deserialize, TS)]
pub struct CommitWorkspaceResponse {
    /// Whether a new commit was created. `false` means the worktree was clean
    /// (nothing to commit) — not an error.
    pub committed: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum PushTarget {
    #[default]
    Workspace,
    TargetBranch,
}

#[derive(Debug, Deserialize, Serialize, TS)]
pub struct PushWorkspaceRequest {
    pub repo_id: Uuid,
    #[serde(default)]
    pub await_approval: bool,
    #[serde(default)]
    pub target: PushTarget,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
#[ts(tag = "type", rename_all = "snake_case")]
pub enum PushError {
    ForcePushRequired,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct BranchStatus {
    pub commits_behind: Option<usize>,
    pub commits_ahead: Option<usize>,
    pub has_uncommitted_changes: Option<bool>,
    pub head_oid: Option<String>,
    pub uncommitted_count: Option<usize>,
    pub untracked_count: Option<usize>,
    pub target_branch_name: String,
    pub remote_commits_behind: Option<usize>,
    pub remote_commits_ahead: Option<usize>,
    pub merges: Vec<Merge>,
    pub is_rebase_in_progress: bool,
    pub conflict_op: Option<ConflictOp>,
    pub conflicted_files: Vec<String>,
    pub is_target_remote: bool,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct RepoBranchStatus {
    pub repo_id: Uuid,
    pub repo_name: String,
    #[serde(flatten)]
    pub status: BranchStatus,
}

#[derive(Deserialize, Debug, TS)]
pub struct ChangeTargetBranchRequest {
    pub repo_id: Uuid,
    pub new_target_branch: String,
}

#[derive(Serialize, Debug, TS)]
pub struct ChangeTargetBranchResponse {
    pub repo_id: Uuid,
    pub new_target_branch: String,
    pub status: (usize, usize),
}

#[derive(Deserialize, Debug, TS)]
pub struct RenameBranchRequest {
    pub new_branch_name: String,
}

#[derive(Serialize, Debug, TS)]
pub struct RenameBranchResponse {
    pub branch: String,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
#[ts(tag = "type", rename_all = "snake_case")]
pub enum RenameBranchError {
    EmptyBranchName,
    InvalidBranchNameFormat,
    OpenPullRequest,
    BranchAlreadyExists { repo_name: String },
    RebaseInProgress { repo_name: String },
    RenameFailed { repo_name: String, message: String },
}

pub fn router() -> Router<DeploymentImpl> {
    Router::new()
        .route("/status", get(get_workspace_branch_status))
        .route("/diff/ws", get(stream_diff_ws))
        .route("/merge", post(merge_workspace))
        .route("/ship", post(ship_workspace))
        .route("/commit", post(commit_workspace))
        .route("/push", post(push_workspace_branch))
        .route("/push/force", post(force_push_workspace_branch))
        .route("/rebase", post(rebase_workspace))
        .route("/rebase/continue", post(continue_workspace_rebase))
        .route("/conflicts/abort", post(abort_workspace_conflicts))
        .route("/target-branch", axum::routing::put(change_target_branch))
        .route("/branch", axum::routing::put(rename_branch))
}

async fn resolve_hivekanban_identifier(
    _deployment: &DeploymentImpl,
    local_workspace_id: Uuid,
) -> String {
    local_workspace_id.to_string()
}

#[axum::debug_handler]
pub async fn stream_diff_ws(
    ws: SignedWsUpgrade,
    query: axum::extract::Query<DiffStreamQuery>,
    workspace: Extension<Workspace>,
    deployment: State<DeploymentImpl>,
) -> impl IntoResponse {
    stream_workspace_diff_ws(ws, query, workspace, deployment).await
}

/// HIVE-85: a linked board issue must carry a `revision`-scoped approval
/// whose SHA matches the current workspace head before merge/push is allowed.
/// When called from MCP (`await_approval = true`) without a prior approval,
/// parks an inline approval on the active Captain execution so the owner can
/// confirm and execute in one click from chat.
async fn ensure_revision_approval(
    deployment: &DeploymentImpl,
    workspace_id: Uuid,
    branch_name: &str,
    head_oid: Option<&str>,
    action: &str,
    destination: &str,
    await_approval: bool,
    push_after: bool,
) -> Result<(), ApiError> {
    let Some((issue_id, _)) =
        IssueWorkspace::find_issue_and_project_by_workspace(&deployment.db().pool, workspace_id)
            .await?
    else {
        return Err(ApiError::BadRequest(
            "merge/push requires a linked issue".into(),
        ));
    };
    let Some(mut issue) = DbIssue::find_by_id(&deployment.db().pool, issue_id).await? else {
        return Err(ApiError::BadRequest("linked issue not found".into()));
    };

    let requires_explicit_push_approval = await_approval && matches!(action, "push" | "push_force");
    if requires_explicit_push_approval
        || validate_issue_revision_approval(&issue, head_oid).is_err()
    {
        if !await_approval {
            return validate_issue_revision_approval(&issue, head_oid);
        }
        let Some(exec_id) = find_running_orchestrator_execution(&deployment.db().pool).await?
        else {
            return Err(ApiError::BadRequest(
                "no active orchestrator execution to request approval".into(),
            ));
        };
        let tool_name = if action == "merge" {
            "merge_issue"
        } else {
            "push_issue"
        };
        let summary = serde_json::json!({
            "action": action,
            "issue_id": issue.id.to_string(),
            "issue_key": issue.simple_id,
            "project_id": issue.project_id.to_string(),
            "workspace_id": workspace_id.to_string(),
            "branch": branch_name,
            "destination": destination,
            "head_sha": head_oid,
            "push_after": push_after,
        })
        .to_string();
        let request = ApprovalRequest::new_with_timeout(
            tool_name.to_string(),
            exec_id,
            APPROVAL_TIMEOUT_SECONDS - 60,
        );
        let outcome = deployment
            .approvals()
            .create_and_wait_with_details(request, ApprovalDetails::plan(None, Some(summary)))
            .await
            .map_err(|e| ApiError::BadRequest(format!("approval request failed: {e}")))?;

        match outcome {
            ApprovalOutcome::Approved { .. } => {
                if let Some(updated) = DbIssue::set_approval(
                    &deployment.db().pool,
                    issue.id,
                    "owner",
                    head_oid,
                    "revision",
                )
                .await?
                {
                    issue = updated;
                }
            }
            ApprovalOutcome::Denied { reason } => {
                return Err(ApiError::BadRequest(
                    reason.unwrap_or_else(|| format!("{action} denied by owner")),
                ));
            }
            ApprovalOutcome::TimedOut => {
                return Err(ApiError::BadRequest(format!("{action} approval timed out")));
            }
            ApprovalOutcome::Answered { .. } => {
                return Err(ApiError::BadRequest("unexpected approval outcome".into()));
            }
        }
    }

    let approved = issue.approval_revision.as_deref().unwrap_or("unborn");
    tracing::info!(
        action = action,
        destination = destination,
        workspace_id = %workspace_id,
        issue_id = %issue.id,
        issue_number = issue.issue_number,
        owner = issue.approval_owner.as_deref().unwrap_or("unknown"),
        approved_at = ?issue.approval_at,
        approved_revision = approved,
        head = head_oid.unwrap_or("unborn"),
        "merge/push authorized by owner revision approval"
    );
    Ok(())
}

async fn find_running_orchestrator_execution(
    pool: &sqlx::SqlitePool,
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
           ORDER BY ep.started_at DESC
           LIMIT 1"#,
    )
    .fetch_optional(pool)
    .await
}

fn validate_issue_revision_approval(
    issue: &DbIssue,
    head_oid: Option<&str>,
) -> Result<(), ApiError> {
    if issue
        .extension_metadata
        .get("hivekanban_approval_proposal")
        .is_some()
    {
        return Err(ApiError::BadRequest(
            "revision proposal requires confirmation".into(),
        ));
    }
    validate_revision_approval(
        issue.approval_scope.as_deref(),
        issue.approval_revision.as_deref(),
        head_oid,
    )
}

fn validate_revision_approval(
    scope: Option<&str>,
    revision: Option<&str>,
    head_oid: Option<&str>,
) -> Result<(), ApiError> {
    if scope != Some("revision") {
        return Err(ApiError::BadRequest(
            "merge/push requires a revision-scoped approval".into(),
        ));
    }
    let Some(approved) = revision else {
        return Err(ApiError::BadRequest(
            "revision-scoped approval is missing a revision SHA".into(),
        ));
    };
    if !revision_approval_matches(scope, Some(approved), head_oid) {
        return Err(ApiError::BadRequest(format!(
            "revision approval does not match workspace head (approved {approved}, head {})",
            head_oid.unwrap_or("unborn")
        )));
    }
    Ok(())
}

fn revision_approval_matches(
    scope: Option<&str>,
    revision: Option<&str>,
    head_oid: Option<&str>,
) -> bool {
    scope == Some("revision") && revision.is_some() && revision == head_oid
}

#[axum::debug_handler]
pub async fn merge_workspace(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
    Json(request): Json<MergeWorkspaceRequest>,
) -> Result<ResponseJson<ApiResponse<()>>, ApiError> {
    let pool = &deployment.db().pool;

    let workspace_repo =
        WorkspaceRepo::find_by_workspace_and_repo_id(pool, workspace.id, request.repo_id)
            .await?
            .ok_or(RepoError::NotFound)?;

    let repo = Repo::find_by_id(pool, workspace_repo.repo_id)
        .await?
        .ok_or(RepoError::NotFound)?;

    let merges = Merge::find_by_workspace_and_repo_id(pool, workspace.id, request.repo_id).await?;
    let has_open_pr = merges
        .iter()
        .any(|m| matches!(m, Merge::Pr(pr) if matches!(pr.pr_info.status, MergeStatus::Open)));
    if has_open_pr {
        return Err(ApiError::BadRequest(
            "Cannot merge directly when a pull request is open for this repository.".to_string(),
        ));
    }

    let is_target_remote = deployment
        .git()
        .is_remote_branch(&repo.path, &workspace_repo.target_branch)?;
    if is_target_remote {
        return Err(ApiError::BadRequest(
            "Cannot merge directly into a remote branch. Please create a pull request instead."
                .to_string(),
        ));
    }

    let container_ref = deployment
        .container()
        .ensure_container_exists(&workspace)
        .await?;
    let workspace_path = Path::new(&container_ref);
    let worktree_path = workspace_path.join(repo.name);

    let head_oid = deployment
        .git()
        .get_head_info(&worktree_path)
        .ok()
        .map(|h| h.oid);
    ensure_revision_approval(
        &deployment,
        workspace.id,
        &workspace.branch,
        head_oid.as_deref(),
        "merge",
        &workspace_repo.target_branch,
        request.await_approval,
        false,
    )
    .await?;

    let workspace_label = workspace.name.as_deref().unwrap_or(&workspace.branch);
    let vk_id = resolve_hivekanban_identifier(&deployment, workspace.id).await;
    let commit_message = format!("{} (hivekanban {})", workspace_label, vk_id);

    let merge_commit_id = deployment.git().merge_changes(
        &repo.path,
        &worktree_path,
        &workspace.branch,
        &workspace_repo.target_branch,
        &commit_message,
    )?;

    Merge::create_direct(
        pool,
        workspace.id,
        workspace_repo.repo_id,
        &workspace_repo.target_branch,
        &merge_commit_id,
    )
    .await?;

    if !workspace.pinned
        && let Err(e) = deployment.container().archive_workspace(workspace.id).await
    {
        tracing::error!("Failed to archive workspace {}: {}", workspace.id, e);
    }

    deployment
        .container()
        .force_clean_workspace_nested_worktrees(workspace.id)
        .await;

    Ok(ResponseJson(ApiResponse::success(())))
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ShipChainMode {
    #[default]
    ToRoot,
    ToParent,
}

#[derive(Debug, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ShipIssueWorkspacesRequest {
    #[serde(default)]
    pub workspace_ids: Vec<Uuid>,
    #[serde(default)]
    pub mode: ShipChainMode,
    #[serde(default)]
    pub push: bool,
    #[serde(default)]
    pub archive_unselected: bool,
    #[serde(default)]
    pub await_approval: bool,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ShipFailure {
    pub workspace_id: Uuid,
    pub target_branch: String,
    pub op: ConflictOp,
    pub conflicted_files: Vec<String>,
    pub message: String,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ShipIssueWorkspacesResponse {
    pub succeeded_workspace_ids: Vec<Uuid>,
    pub merged_to_root: bool,
    pub pushed: bool,
    pub push_error: Option<String>,
    pub failed_at: Option<ShipFailure>,
}

/// Build an ordered list of `(workspace_id, target_branch, is_root_merge)` steps
/// for `ship_issue_workspaces`, merging deeper descendants into their parents first
/// and deduping shared ancestors so each edge is merged at most once.
pub fn plan_ship_steps(
    lineage: &[super::lineage::WorkspaceLineageNode],
    selected_tips: &[Uuid],
    mode: ShipChainMode,
) -> Vec<(Uuid, String, bool)> {
    use std::collections::{HashMap, HashSet};
    let by_id: HashMap<Uuid, &super::lineage::WorkspaceLineageNode> =
        lineage.iter().map(|n| (n.workspace_id, n)).collect();
    let mut seen_edges: HashSet<(Uuid, String)> = HashSet::new();
    let mut steps = Vec::new();

    if mode == ShipChainMode::ToParent {
        for &tip_id in selected_tips {
            if let Some(node) = by_id.get(&tip_id)
                && let Some(target) = node.target_branch.clone()
            {
                let is_root = node.parent_workspace_id.is_none();
                if seen_edges.insert((tip_id, target.clone())) {
                    steps.push((tip_id, target, is_root));
                }
            }
        }
        return steps;
    }

    // Collect all nodes along chains from selected_tips up to root, then process
    // from deepest depth down to 0 so child->parent merges happen before parent->root.
    let mut active_nodes: HashSet<Uuid> = HashSet::new();
    for &tip_id in selected_tips {
        let mut cur = Some(tip_id);
        while let Some(id) = cur {
            if !active_nodes.insert(id) {
                break;
            }
            cur = by_id.get(&id).and_then(|n| n.parent_workspace_id);
        }
    }

    let mut ordered: Vec<&super::lineage::WorkspaceLineageNode> = active_nodes
        .into_iter()
        .filter_map(|id| by_id.get(&id).copied())
        .collect();
    ordered.sort_by(|a, b| {
        b.depth
            .cmp(&a.depth)
            .then_with(|| a.workspace_id.cmp(&b.workspace_id))
    });

    for node in ordered {
        let target = node
            .parent_workspace_id
            .and_then(|pid| by_id.get(&pid).map(|p| p.branch.clone()))
            .or_else(|| node.target_branch.clone());
        if let Some(target) = target {
            let is_root = node.parent_workspace_id.is_none();
            if seen_edges.insert((node.workspace_id, target.clone())) {
                steps.push((node.workspace_id, target, is_root));
            }
        }
    }
    steps
}

pub async fn ship_issue_workspaces(
    deployment: &DeploymentImpl,
    issue_id: Uuid,
    request: ShipIssueWorkspacesRequest,
) -> Result<ApiResponse<ShipIssueWorkspacesResponse, GitOperationError>, ApiError> {
    let pool = &deployment.db().pool;
    let git = deployment.git();
    let lineage = super::lineage::load_issue_lineage(pool, issue_id).await?;
    if lineage.is_empty() {
        return Err(ApiError::BadRequest(
            "Issue has no active linked workspaces".into(),
        ));
    }

    let selected_tips: Vec<Uuid> = if request.workspace_ids.is_empty() {
        let tips: Vec<Uuid> = lineage
            .iter()
            .filter(|n| n.is_leaf_tip)
            .map(|n| n.workspace_id)
            .collect();
        if tips.len() == 1 {
            tips
        } else {
            return Err(ApiError::BadRequest(
                "Issue has multiple independent workspace branches; specify workspace_ids to ship."
                    .into(),
            ));
        }
    } else {
        for id in &request.workspace_ids {
            if !lineage.iter().any(|n| n.workspace_id == *id) {
                return Err(ApiError::BadRequest(format!(
                    "Workspace {id} is not an active workspace on issue {issue_id}"
                )));
            }
        }
        request.workspace_ids.clone()
    };

    let primary_tip_id = selected_tips[0];
    let primary_ws = Workspace::find_by_id(pool, primary_tip_id)
        .await?
        .ok_or_else(|| ApiError::NotFound("Workspace not found".into()))?;
    let primary_container = deployment
        .container()
        .ensure_container_exists(&primary_ws)
        .await?;
    let primary_repos = WorkspaceRepo::find_by_workspace_id(pool, primary_ws.id).await?;
    let primary_head_oid = if let Some(first_wr) = primary_repos.first()
        && let Ok(Some(repo)) = Repo::find_by_id(pool, first_wr.repo_id).await
    {
        let wt_path = Path::new(&primary_container).join(&repo.name);
        git.get_head_info(&wt_path).ok().map(|h| h.oid)
    } else {
        None
    };

    let primary_node = lineage.iter().find(|n| n.workspace_id == primary_tip_id);
    let root_label = primary_node
        .and_then(|n| n.root_branch.as_deref().or(n.target_branch.as_deref()))
        .unwrap_or("main");
    let chain_label = if selected_tips.len() > 1 {
        format!("{} nhánh", selected_tips.len())
    } else if primary_node.is_some_and(|n| n.depth > 0) {
        let mut chain_indices = Vec::new();
        let mut cur = Some(primary_tip_id);
        while let Some(id) = cur {
            if let Some(pos) = lineage.iter().position(|n| n.workspace_id == id) {
                chain_indices.push(format!("#{}", pos + 1));
                cur = lineage[pos].parent_workspace_id;
            } else {
                break;
            }
        }
        chain_indices.join(" → ")
    } else {
        primary_ws.branch.clone()
    };
    ensure_revision_approval(
        deployment,
        primary_ws.id,
        &chain_label,
        primary_head_oid.as_deref(),
        "merge",
        root_label,
        request.await_approval,
        request.push,
    )
    .await?;

    let steps = plan_ship_steps(&lineage, &selected_tips, request.mode);
    let mut succeeded_workspace_ids = Vec::new();
    let mut to_push: Vec<(PathBuf, String)> = Vec::new();
    let mut merged_to_root = false;

    for (ws_id, target, is_root_merge) in steps {
        let workspace = Workspace::find_by_id(pool, ws_id)
            .await?
            .ok_or_else(|| ApiError::NotFound("Workspace not found".into()))?;
        let container_ref = deployment
            .container()
            .ensure_container_exists(&workspace)
            .await?;
        let workspace_path = Path::new(&container_ref);
        let workspace_label = workspace.name.as_deref().unwrap_or(&workspace.branch);
        let vk_id = resolve_hivekanban_identifier(deployment, workspace.id).await;
        let commit_message = format!("{} (hivekanban {})", workspace_label, vk_id);

        for workspace_repo in WorkspaceRepo::find_by_workspace_id(pool, workspace.id).await? {
            let repo = Repo::find_by_id(pool, workspace_repo.repo_id)
                .await?
                .ok_or(RepoError::NotFound)?;
            if git.is_remote_branch(&repo.path, &target)? {
                return Err(ApiError::BadRequest(format!(
                    "{}: the target '{target}' is a remote branch; create a pull request instead.",
                    repo.name
                )));
            }
            let worktree_path = workspace_path.join(&repo.name);
            git.commit(&worktree_path, &commit_message)?;

            let (_, behind) = git.get_branch_status(&repo.path, &workspace.branch, &target)?;
            if behind > 0
                && let Err(e) = git.rebase_branch(
                    &repo.path,
                    &worktree_path,
                    &target,
                    &target,
                    &workspace.branch,
                )
            {
                let failure = match e {
                    GitServiceError::MergeConflicts {
                        message,
                        conflicted_files,
                    } => ShipFailure {
                        workspace_id: ws_id,
                        target_branch: target.clone(),
                        op: ConflictOp::Rebase,
                        conflicted_files,
                        message,
                    },
                    GitServiceError::RebaseInProgress => ShipFailure {
                        workspace_id: ws_id,
                        target_branch: target.clone(),
                        op: ConflictOp::Rebase,
                        conflicted_files: Vec::new(),
                        message: "Rebase already in progress".to_string(),
                    },
                    other => return Err(ApiError::GitService(other)),
                };
                return Ok(ApiResponse::success(ShipIssueWorkspacesResponse {
                    succeeded_workspace_ids,
                    merged_to_root,
                    pushed: false,
                    push_error: None,
                    failed_at: Some(failure),
                }));
            }

            let (ahead, _) = git.get_branch_status(&repo.path, &workspace.branch, &target)?;
            if ahead > 0 {
                let merge_commit_id = git.merge_changes(
                    &repo.path,
                    &worktree_path,
                    &workspace.branch,
                    &target,
                    &commit_message,
                )?;
                if is_root_merge {
                    Merge::create_direct(pool, workspace.id, repo.id, &target, &merge_commit_id)
                        .await?;
                    merged_to_root = true;
                    to_push.push((repo.path.clone(), target.clone()));
                }
            }
        }
        succeeded_workspace_ids.push(ws_id);
    }

    let mut pushed = false;
    let mut push_error = None;
    if request.push && !to_push.is_empty() {
        pushed = true;
        for (repo_path, target) in to_push {
            if let Err(e) = git.push_to_remote(&repo_path, &target, false) {
                pushed = false;
                push_error = Some(e.to_string());
                break;
            }
        }
    }

    if request.archive_unselected {
        let selected_set: std::collections::HashSet<Uuid> =
            succeeded_workspace_ids.iter().copied().collect();
        for node in lineage.iter().rev() {
            if !selected_set.contains(&node.workspace_id) {
                let _ = Workspace::update(pool, node.workspace_id, Some(true), None, None).await;
            }
        }
    }

    for ws_id in &succeeded_workspace_ids {
        deployment
            .container()
            .force_clean_workspace_nested_worktrees(*ws_id)
            .await;
    }

    Ok(ApiResponse::success(ShipIssueWorkspacesResponse {
        succeeded_workspace_ids,
        merged_to_root,
        pushed,
        push_error,
        failed_at: None,
    }))
}

pub async fn ship_workspace(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
    Json(request): Json<ShipWorkspaceRequest>,
) -> Result<ResponseJson<ApiResponse<ShipWorkspaceResponse, GitOperationError>>, ApiError> {
    let pool = &deployment.db().pool;
    let git = deployment.git();
    let container_ref = deployment
        .container()
        .ensure_container_exists(&workspace)
        .await?;
    let workspace_path = Path::new(&container_ref);
    let workspace_label = workspace.name.as_deref().unwrap_or(&workspace.branch);
    let vk_id = resolve_hivekanban_identifier(&deployment, workspace.id).await;
    let commit_message = format!("{} (hivekanban {})", workspace_label, vk_id);

    let mut response = ShipWorkspaceResponse {
        merged_repos: Vec::new(),
        unchanged_repos: Vec::new(),
        pushed: false,
        push_error: None,
    };
    // (worktree, target branch) pairs to push once everything merged.
    let mut to_push: Vec<(PathBuf, String)> = Vec::new();

    for workspace_repo in WorkspaceRepo::find_by_workspace_id(pool, workspace.id).await? {
        let repo = Repo::find_by_id(pool, workspace_repo.repo_id)
            .await?
            .ok_or(RepoError::NotFound)?;
        let target = workspace_repo.target_branch.clone();
        if git.is_remote_branch(&repo.path, &target)? {
            return Err(ApiError::BadRequest(format!(
                "{}: the target '{target}' is a remote branch; create a pull request instead.",
                repo.name
            )));
        }
        let worktree_path = workspace_path.join(&repo.name);

        // Work an agent left uncommitted (headed sessions don't auto-commit).
        git.commit(&worktree_path, &commit_message)?;

        let (_, behind) = git.get_branch_status(&repo.path, &workspace.branch, &target)?;
        if behind > 0
            && let Err(e) = git.rebase_branch(
                &repo.path,
                &worktree_path,
                &target,
                &target,
                &workspace.branch,
            )
        {
            return match e {
                GitServiceError::MergeConflicts {
                    message,
                    conflicted_files,
                } => Ok(ResponseJson(ApiResponse::error_with_data(
                    GitOperationError::MergeConflicts {
                        message,
                        op: ConflictOp::Rebase,
                        conflicted_files,
                        target_branch: target,
                    },
                ))),
                GitServiceError::RebaseInProgress => Ok(ResponseJson(
                    ApiResponse::error_with_data(GitOperationError::RebaseInProgress),
                )),
                other => Err(ApiError::GitService(other)),
            };
        }

        let (ahead, _) = git.get_branch_status(&repo.path, &workspace.branch, &target)?;
        if ahead == 0 {
            response.unchanged_repos.push(repo.name.clone());
            continue;
        }
        let head_oid = git.get_head_info(&worktree_path).ok().map(|h| h.oid);
        ensure_revision_approval(
            &deployment,
            workspace.id,
            &workspace.branch,
            head_oid.as_deref(),
            "ship",
            &target,
            false,
            false,
        )
        .await?;
        let merge_commit_id = git.merge_changes(
            &repo.path,
            &worktree_path,
            &workspace.branch,
            &target,
            &commit_message,
        )?;
        Merge::create_direct(pool, workspace.id, repo.id, &target, &merge_commit_id).await?;
        response.merged_repos.push(repo.name.clone());
        to_push.push((worktree_path, target));
    }

    // The captain owns issue status transitions now (HIVE-82). Merging/shipping
    // must only audit the event, never move linked cards by status name.
    tracing::info!(
        "Shipped workspace {}; issue status transitions are left to the captain",
        workspace.id
    );

    if request.push && !to_push.is_empty() {
        let mut errors = Vec::new();
        for (worktree_path, target) in &to_push {
            // Branch refs are shared by all worktrees of a repo, so the task
            // worktree (clean after the commit above) can push the target.
            if let Err(e) = git.push_to_remote(worktree_path, target, false) {
                errors.push(format!("{target}: {e}"));
            }
        }
        response.pushed = errors.is_empty();
        response.push_error = (!errors.is_empty()).then(|| errors.join("; "));
    }

    deployment
        .container()
        .force_clean_workspace_nested_worktrees(workspace.id)
        .await;

    if request.cleanup && !workspace.pinned {
        if let Err(e) =
            super::core::delete_workspace_and_cleanup(&deployment, workspace.clone(), true).await
        {
            tracing::warn!(
                "Shipped workspace {} but failed to delete it ({}); archiving instead",
                workspace.id,
                e
            );
            if let Err(err) = deployment.container().archive_workspace(workspace.id).await {
                tracing::error!("Failed to archive workspace {}: {}", workspace.id, err);
            }
        }
    } else if !workspace.pinned
        && let Err(e) = deployment.container().archive_workspace(workspace.id).await
    {
        tracing::error!("Failed to archive workspace {}: {}", workspace.id, e);
    }

    Ok(ResponseJson(ApiResponse::success(response)))
}

/// Commit all currently-uncommitted changes in the selected repo's worktree to
/// the task branch, reusing the same git plumbing as the coding-agent
/// auto-commit path (`GitService::commit` stages everything and skips when the
/// worktree is clean). This is the reliable way to capture work left behind by
/// headed (interactive) sessions, which do not auto-commit per turn.
#[axum::debug_handler]
pub async fn commit_workspace(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
    Json(request): Json<CommitWorkspaceRequest>,
) -> Result<ResponseJson<ApiResponse<CommitWorkspaceResponse>>, ApiError> {
    let pool = &deployment.db().pool;

    let workspace_repo =
        WorkspaceRepo::find_by_workspace_and_repo_id(pool, workspace.id, request.repo_id)
            .await?
            .ok_or(RepoError::NotFound)?;

    let repo = Repo::find_by_id(pool, workspace_repo.repo_id)
        .await?
        .ok_or(RepoError::NotFound)?;

    let container_ref = deployment
        .container()
        .ensure_container_exists(&workspace)
        .await?;
    let workspace_path = Path::new(&container_ref);
    let worktree_path = workspace_path.join(&repo.name);

    // Refuse to commit while the worktree is mid-rebase or has unresolved
    // conflicts — committing there would capture a half-resolved state.
    if deployment
        .git()
        .is_rebase_in_progress(&worktree_path)
        .unwrap_or(false)
    {
        return Err(ApiError::BadRequest(
            "Cannot commit while a rebase is in progress.".to_string(),
        ));
    }
    if !deployment
        .git()
        .get_conflicted_files(&worktree_path)
        .unwrap_or_default()
        .is_empty()
    {
        return Err(ApiError::BadRequest(
            "Cannot commit while there are unresolved conflicts.".to_string(),
        ));
    }

    let workspace_label = workspace.name.as_deref().unwrap_or(&workspace.branch);
    let vk_id = resolve_hivekanban_identifier(&deployment, workspace.id).await;
    let commit_message = format!(
        "Commit uncommitted changes for {} (hivekanban {})",
        workspace_label, vk_id
    );

    let committed = deployment.git().commit(&worktree_path, &commit_message)?;

    Ok(ResponseJson(ApiResponse::success(
        CommitWorkspaceResponse { committed },
    )))
}

pub async fn push_workspace_branch(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
    Json(request): Json<PushWorkspaceRequest>,
) -> Result<ResponseJson<ApiResponse<(), PushError>>, ApiError> {
    let pool = &deployment.db().pool;

    let workspace_repo =
        WorkspaceRepo::find_by_workspace_and_repo_id(pool, workspace.id, request.repo_id)
            .await?
            .ok_or(RepoError::NotFound)?;

    let repo = Repo::find_by_id(pool, workspace_repo.repo_id)
        .await?
        .ok_or(RepoError::NotFound)?;

    let container_ref = deployment
        .container()
        .ensure_container_exists(&workspace)
        .await?;
    let workspace_path = Path::new(&container_ref);
    let worktree_path = workspace_path.join(&repo.name);

    let root_target_branch: Option<String> = if request.target == PushTarget::TargetBranch {
        if let Some((issue_id, _)) =
            IssueWorkspace::find_issue_and_project_by_workspace(pool, workspace.id).await?
        {
            let lineage = super::lineage::load_issue_lineage(pool, issue_id).await?;
            lineage
                .iter()
                .find(|n| n.workspace_id == workspace.id)
                .and_then(|n| n.root_branch.clone().or_else(|| n.target_branch.clone()))
        } else {
            None
        }
    } else {
        None
    };
    let branch_to_push = match request.target {
        PushTarget::Workspace => workspace.branch.as_str(),
        PushTarget::TargetBranch => root_target_branch
            .as_deref()
            .unwrap_or(workspace_repo.target_branch.as_str()),
    };
    let push_path = match request.target {
        PushTarget::Workspace => worktree_path.as_path(),
        PushTarget::TargetBranch => repo.path.as_path(),
    };
    let head_oid = match request.target {
        PushTarget::Workspace => deployment
            .git()
            .get_head_info(&worktree_path)
            .ok()
            .map(|h| h.oid),
        PushTarget::TargetBranch => deployment
            .git()
            .get_branch_oid(&repo.path, branch_to_push)
            .ok(),
    };
    ensure_revision_approval(
        &deployment,
        workspace.id,
        &workspace.branch,
        head_oid.as_deref(),
        "push",
        branch_to_push,
        request.await_approval,
        false,
    )
    .await?;

    match deployment
        .git()
        .push_to_remote(push_path, branch_to_push, false)
    {
        Ok(_) => Ok(ResponseJson(ApiResponse::success(()))),
        Err(GitServiceError::GitCLI(GitCliError::PushRejected(_))) => Ok(ResponseJson(
            ApiResponse::error_with_data(PushError::ForcePushRequired),
        )),
        Err(e) => Err(ApiError::GitService(e)),
    }
}

pub async fn force_push_workspace_branch(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
    Json(request): Json<PushWorkspaceRequest>,
) -> Result<ResponseJson<ApiResponse<(), PushError>>, ApiError> {
    let pool = &deployment.db().pool;

    let workspace_repo =
        WorkspaceRepo::find_by_workspace_and_repo_id(pool, workspace.id, request.repo_id)
            .await?
            .ok_or(RepoError::NotFound)?;

    let repo = Repo::find_by_id(pool, workspace_repo.repo_id)
        .await?
        .ok_or(RepoError::NotFound)?;

    let container_ref = deployment
        .container()
        .ensure_container_exists(&workspace)
        .await?;
    let workspace_path = Path::new(&container_ref);
    let worktree_path = workspace_path.join(&repo.name);

    let head_oid = deployment
        .git()
        .get_head_info(&worktree_path)
        .ok()
        .map(|h| h.oid);
    ensure_revision_approval(
        &deployment,
        workspace.id,
        &workspace.branch,
        head_oid.as_deref(),
        "push_force",
        &workspace.branch,
        request.await_approval,
        false,
    )
    .await?;

    deployment
        .git()
        .push_to_remote(&worktree_path, &workspace.branch, true)?;

    Ok(ResponseJson(ApiResponse::success(())))
}

pub async fn get_workspace_branch_status(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
) -> Result<ResponseJson<ApiResponse<Vec<RepoBranchStatus>>>, ApiError> {
    let pool = &deployment.db().pool;

    let repositories = WorkspaceRepo::find_repos_for_workspace(pool, workspace.id).await?;
    let workspace_repos = WorkspaceRepo::find_by_workspace_id(pool, workspace.id).await?;
    let target_branches: HashMap<_, _> = workspace_repos
        .iter()
        .map(|wr| (wr.repo_id, wr.target_branch.clone()))
        .collect();

    let container_ref = deployment
        .container()
        .ensure_container_exists(&workspace)
        .await?;
    let workspace_dir = PathBuf::from(&container_ref);

    let all_merges = Merge::find_by_workspace_id(pool, workspace.id).await?;
    let merges_by_repo: HashMap<Uuid, Vec<Merge>> =
        all_merges
            .into_iter()
            .fold(HashMap::new(), |mut acc, merge| {
                let repo_id = match &merge {
                    Merge::Direct(dm) => dm.repo_id,
                    Merge::Pr(pm) => pm.repo_id,
                };
                acc.entry(repo_id).or_insert_with(Vec::new).push(merge);
                acc
            });

    let mut results = Vec::with_capacity(repositories.len());

    for repo in repositories {
        let Some(target_branch) = target_branches.get(&repo.id).cloned() else {
            continue;
        };

        let repo_merges = merges_by_repo.get(&repo.id).cloned().unwrap_or_default();
        let worktree_path = workspace_dir.join(&repo.name);

        let is_symlink = tokio::fs::symlink_metadata(&worktree_path)
            .await
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(false);
        if db::models::repo::is_direct_branch(&target_branch)
            || !repo.path.join(".git").exists()
            || is_symlink
        {
            results.push(RepoBranchStatus {
                repo_id: repo.id,
                repo_name: repo.name,
                status: BranchStatus {
                    commits_ahead: None,
                    commits_behind: None,
                    has_uncommitted_changes: Some(false),
                    head_oid: None,
                    uncommitted_count: Some(0),
                    untracked_count: Some(0),
                    remote_commits_ahead: None,
                    remote_commits_behind: None,
                    merges: repo_merges,
                    target_branch_name: target_branch,
                    is_rebase_in_progress: false,
                    conflict_op: None,
                    conflicted_files: Vec::new(),
                    is_target_remote: false,
                },
            });
            continue;
        }

        let head_oid = deployment
            .git()
            .get_head_info(&worktree_path)
            .ok()
            .map(|h| h.oid);

        let (is_rebase_in_progress, conflicted_files, conflict_op) = {
            let in_rebase = deployment
                .git()
                .is_rebase_in_progress(&worktree_path)
                .unwrap_or(false);
            let conflicts = deployment
                .git()
                .get_conflicted_files(&worktree_path)
                .unwrap_or_default();
            let op = if conflicts.is_empty() {
                None
            } else {
                deployment
                    .git()
                    .detect_conflict_op(&worktree_path)
                    .unwrap_or(None)
            };
            (in_rebase, conflicts, op)
        };

        let (uncommitted_count, untracked_count) =
            match deployment.git().get_worktree_change_counts(&worktree_path) {
                Ok((a, b)) => (Some(a), Some(b)),
                Err(_) => (None, None),
            };

        let has_uncommitted_changes = uncommitted_count.map(|c| c > 0);

        let is_target_remote = deployment
            .git()
            .is_remote_branch(&repo.path, &target_branch)?;

        let (commits_ahead, commits_behind) = if is_target_remote {
            let (ahead, behind) = deployment.git().get_remote_branch_status(
                &repo.path,
                &workspace.branch,
                Some(&target_branch),
            )?;
            (Some(ahead), Some(behind))
        } else {
            let (a, b) = deployment.git().get_branch_status(
                &repo.path,
                &workspace.branch,
                &target_branch,
            )?;
            (Some(a), Some(b))
        };

        let (remote_ahead, remote_behind) = if let Some(Merge::Pr(PrMerge {
            pr_info:
                PullRequestInfo {
                    status: MergeStatus::Open,
                    ..
                },
            ..
        })) = repo_merges.first()
        {
            match deployment
                .git()
                .get_remote_branch_status(&repo.path, &workspace.branch, None)
            {
                Ok((ahead, behind)) => (Some(ahead), Some(behind)),
                Err(_) => (None, None),
            }
        } else {
            (None, None)
        };

        results.push(RepoBranchStatus {
            repo_id: repo.id,
            repo_name: repo.name,
            status: BranchStatus {
                commits_ahead,
                commits_behind,
                has_uncommitted_changes,
                head_oid,
                uncommitted_count,
                untracked_count,
                remote_commits_ahead: remote_ahead,
                remote_commits_behind: remote_behind,
                merges: repo_merges,
                target_branch_name: target_branch,
                is_rebase_in_progress,
                conflict_op,
                conflicted_files,
                is_target_remote,
            },
        });
    }

    Ok(ResponseJson(ApiResponse::success(results)))
}

#[axum::debug_handler]
pub async fn change_target_branch(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
    Json(payload): Json<ChangeTargetBranchRequest>,
) -> Result<ResponseJson<ApiResponse<ChangeTargetBranchResponse>>, ApiError> {
    let repo_id = payload.repo_id;
    let new_target_branch = payload.new_target_branch;
    let pool = &deployment.db().pool;

    let repo = Repo::find_by_id(pool, repo_id)
        .await?
        .ok_or(RepoError::NotFound)?;

    if !deployment
        .git()
        .check_branch_exists(&repo.path, &new_target_branch)?
    {
        return Ok(ResponseJson(ApiResponse::error(
            format!(
                "Branch '{}' does not exist in repository '{}'",
                new_target_branch, repo.name
            )
            .as_str(),
        )));
    };

    WorkspaceRepo::update_target_branch(pool, workspace.id, repo_id, &new_target_branch).await?;

    let status =
        deployment
            .git()
            .get_branch_status(&repo.path, &workspace.branch, &new_target_branch)?;

    Ok(ResponseJson(ApiResponse::success(
        ChangeTargetBranchResponse {
            repo_id,
            new_target_branch,
            status,
        },
    )))
}

#[axum::debug_handler]
pub async fn rename_branch(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
    Json(payload): Json<RenameBranchRequest>,
) -> Result<ResponseJson<ApiResponse<RenameBranchResponse, RenameBranchError>>, ApiError> {
    let new_branch_name = payload.new_branch_name.trim();

    if new_branch_name.is_empty() {
        return Ok(ResponseJson(ApiResponse::error_with_data(
            RenameBranchError::EmptyBranchName,
        )));
    }
    if !deployment.git().is_branch_name_valid(new_branch_name) {
        return Ok(ResponseJson(ApiResponse::error_with_data(
            RenameBranchError::InvalidBranchNameFormat,
        )));
    }
    if new_branch_name == workspace.branch {
        return Ok(ResponseJson(ApiResponse::success(RenameBranchResponse {
            branch: workspace.branch.clone(),
        })));
    }

    let pool = &deployment.db().pool;

    let merges = Merge::find_by_workspace_id(pool, workspace.id).await?;
    let has_open_pr = merges.into_iter().any(|merge| {
        matches!(merge, Merge::Pr(pr_merge) if matches!(pr_merge.pr_info.status, MergeStatus::Open))
    });
    if has_open_pr {
        return Ok(ResponseJson(ApiResponse::error_with_data(
            RenameBranchError::OpenPullRequest,
        )));
    }

    let repos = WorkspaceRepo::find_repos_for_workspace(pool, workspace.id).await?;
    let container_ref = deployment
        .container()
        .ensure_container_exists(&workspace)
        .await?;
    let workspace_dir = PathBuf::from(&container_ref);

    for repo in &repos {
        let worktree_path = workspace_dir.join(&repo.name);

        if deployment
            .git()
            .check_branch_exists(&repo.path, new_branch_name)?
        {
            return Ok(ResponseJson(ApiResponse::error_with_data(
                RenameBranchError::BranchAlreadyExists {
                    repo_name: repo.name.clone(),
                },
            )));
        }

        if deployment.git().is_rebase_in_progress(&worktree_path)? {
            return Ok(ResponseJson(ApiResponse::error_with_data(
                RenameBranchError::RebaseInProgress {
                    repo_name: repo.name.clone(),
                },
            )));
        }
    }

    let old_branch = workspace.branch.clone();
    let mut renamed_repos: Vec<&Repo> = Vec::new();

    for repo in &repos {
        let worktree_path = workspace_dir.join(&repo.name);

        match deployment.git().rename_local_branch(
            &worktree_path,
            &workspace.branch,
            new_branch_name,
        ) {
            Ok(()) => {
                renamed_repos.push(repo);
            }
            Err(e) => {
                for renamed_repo in &renamed_repos {
                    let rollback_path = workspace_dir.join(&renamed_repo.name);
                    if let Err(rollback_err) = deployment.git().rename_local_branch(
                        &rollback_path,
                        new_branch_name,
                        &old_branch,
                    ) {
                        tracing::error!(
                            "Failed to rollback branch rename in '{}': {}",
                            renamed_repo.name,
                            rollback_err
                        );
                    }
                }
                return Ok(ResponseJson(ApiResponse::error_with_data(
                    RenameBranchError::RenameFailed {
                        repo_name: repo.name.clone(),
                        message: e.to_string(),
                    },
                )));
            }
        }
    }

    db::models::workspace::Workspace::update_branch_name(pool, workspace.id, new_branch_name)
        .await?;
    let updated_children_count = WorkspaceRepo::update_target_branch_for_children_of_workspace(
        pool,
        workspace.id,
        &old_branch,
        new_branch_name,
    )
    .await?;

    if updated_children_count > 0 {
        tracing::info!(
            "Updated {} child workspaces to target new branch '{}'",
            updated_children_count,
            new_branch_name
        );
    }

    Ok(ResponseJson(ApiResponse::success(RenameBranchResponse {
        branch: new_branch_name.to_string(),
    })))
}

#[axum::debug_handler]
pub async fn rebase_workspace(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
    Json(payload): Json<RebaseWorkspaceRequest>,
) -> Result<ResponseJson<ApiResponse<(), GitOperationError>>, ApiError> {
    let pool = &deployment.db().pool;

    let workspace_repo =
        WorkspaceRepo::find_by_workspace_and_repo_id(pool, workspace.id, payload.repo_id)
            .await?
            .ok_or(RepoError::NotFound)?;

    let repo = Repo::find_by_id(pool, workspace_repo.repo_id)
        .await?
        .ok_or(RepoError::NotFound)?;

    let old_base_branch = payload
        .old_base_branch
        .unwrap_or_else(|| workspace_repo.target_branch.clone());
    let new_base_branch = payload
        .new_base_branch
        .unwrap_or_else(|| workspace_repo.target_branch.clone());

    match deployment
        .git()
        .check_branch_exists(&repo.path, &new_base_branch)?
    {
        true => {
            WorkspaceRepo::update_target_branch(
                pool,
                workspace.id,
                payload.repo_id,
                &new_base_branch,
            )
            .await?;
        }
        false => {
            return Ok(ResponseJson(ApiResponse::error(
                format!(
                    "Branch '{}' does not exist in the repository",
                    new_base_branch
                )
                .as_str(),
            )));
        }
    }

    let container_ref = deployment
        .container()
        .ensure_container_exists(&workspace)
        .await?;
    let workspace_path = Path::new(&container_ref);
    let worktree_path = workspace_path.join(&repo.name);

    let result = deployment.git().rebase_branch(
        &repo.path,
        &worktree_path,
        &new_base_branch,
        &old_base_branch,
        &workspace.branch.clone(),
    );
    if let Err(e) = result {
        return match e {
            GitServiceError::MergeConflicts {
                message,
                conflicted_files,
            } => Ok(ResponseJson(
                ApiResponse::<(), GitOperationError>::error_with_data(
                    GitOperationError::MergeConflicts {
                        message,
                        op: ConflictOp::Rebase,
                        conflicted_files,
                        target_branch: new_base_branch.clone(),
                    },
                ),
            )),
            GitServiceError::RebaseInProgress => Ok(ResponseJson(ApiResponse::<
                (),
                GitOperationError,
            >::error_with_data(
                GitOperationError::RebaseInProgress,
            ))),
            other => Err(ApiError::GitService(other)),
        };
    }

    Ok(ResponseJson(ApiResponse::success(())))
}

#[axum::debug_handler]
pub async fn abort_workspace_conflicts(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
    Json(payload): Json<AbortConflictsRequest>,
) -> Result<ResponseJson<ApiResponse<()>>, ApiError> {
    let pool = &deployment.db().pool;

    let repo = Repo::find_by_id(pool, payload.repo_id)
        .await?
        .ok_or(RepoError::NotFound)?;

    let container_ref = deployment
        .container()
        .ensure_container_exists(&workspace)
        .await?;
    let workspace_path = Path::new(&container_ref);
    let worktree_path = workspace_path.join(&repo.name);

    deployment.git().abort_conflicts(&worktree_path)?;

    Ok(ResponseJson(ApiResponse::success(())))
}

#[axum::debug_handler]
pub async fn continue_workspace_rebase(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
    Json(payload): Json<ContinueRebaseRequest>,
) -> Result<ResponseJson<ApiResponse<()>>, ApiError> {
    let pool = &deployment.db().pool;

    let repo = Repo::find_by_id(pool, payload.repo_id)
        .await?
        .ok_or(RepoError::NotFound)?;

    let container_ref = deployment
        .container()
        .ensure_container_exists(&workspace)
        .await?;
    let workspace_path = Path::new(&container_ref);
    let worktree_path = workspace_path.join(&repo.name);

    deployment.git().continue_rebase(&worktree_path)?;

    Ok(ResponseJson(ApiResponse::success(())))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn pending_confirmation_gates_mocked_git_actions() {
        use db::models::project::{NewProject, Project};
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("../db/migrations").run(&pool).await.unwrap();
        let project_id = Uuid::new_v4();
        let status_id = Uuid::new_v4();
        let issue_id = Uuid::new_v4();
        Project::create(
            &pool,
            NewProject {
                id: project_id,
                name: "Test",
                key: Some("TEST"),
                color: "#888",
                sort_order: 0,
                default_agent_working_dir: None,
                parent_id: None,
            },
        )
        .await
        .unwrap();
        sqlx::query("INSERT INTO project_statuses (id, project_id, name, color) VALUES (?, ?, 'Review', '#888')").bind(status_id).bind(project_id).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO issues (id, project_id, issue_number, simple_id, status_id, title) VALUES (?, ?, 1, 'TEST-1', ?, 'Test')").bind(issue_id).bind(project_id).bind(status_id).execute(&pool).await.unwrap();
        let proposal_id = Uuid::new_v4();
        let pending =
            DbIssue::propose_revision_approval(&pool, issue_id, proposal_id, "abc", "ready")
                .await
                .unwrap()
                .unwrap();
        assert_eq!(
            pending.extension_metadata["hivekanban_approval_proposal"]["reason"],
            "ready"
        );
        let mut git_calls = 0;
        let mut mocked_git = |issue: &DbIssue, head: &str| {
            if validate_issue_revision_approval(issue, Some(head)).is_ok() {
                git_calls += 1;
                true
            } else {
                false
            }
        };
        assert!(!mocked_git(&pending, "abc"));
        let mut inconsistent = pending.clone();
        inconsistent.approval_scope = Some("revision".into());
        inconsistent.approval_revision = Some("abc".into());
        assert!(!mocked_git(&inconsistent, "abc"));
        assert!(
            DbIssue::confirm_revision_approval(&pool, issue_id, proposal_id, "wrong", "owner")
                .await
                .unwrap()
                .is_none()
        );
        let approved =
            DbIssue::confirm_revision_approval(&pool, issue_id, proposal_id, "abc", "owner")
                .await
                .unwrap()
                .unwrap();
        assert!(mocked_git(&approved, "abc"));
        assert!(!mocked_git(&approved, "def"));
        assert_eq!(git_calls, 1);
        assert!(
            DbIssue::confirm_revision_approval(&pool, issue_id, proposal_id, "abc", "owner")
                .await
                .unwrap()
                .is_none()
        );
        let replacement = Uuid::new_v4();
        DbIssue::propose_revision_approval(&pool, issue_id, replacement, "def", "updated")
            .await
            .unwrap();
        assert!(
            DbIssue::confirm_revision_approval(&pool, issue_id, proposal_id, "abc", "owner")
                .await
                .unwrap()
                .is_none()
        );
        let direct = DbIssue::set_approval(&pool, issue_id, "owner", Some("def"), "revision")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(direct.approval_revision.as_deref(), Some("def"));
        assert!(
            direct
                .extension_metadata
                .get("hivekanban_approval_proposal")
                .is_none()
        );
    }

    #[test]
    fn revision_approval_requires_matching_revision_scope() {
        assert!(!revision_approval_matches(
            Some("issue"),
            Some("abc123"),
            Some("abc123")
        ));
        assert!(!revision_approval_matches(
            Some("revision"),
            None,
            Some("abc123")
        ));
        assert!(!revision_approval_matches(
            Some("revision"),
            Some("abc123"),
            Some("def456")
        ));
        assert!(!revision_approval_matches(
            Some("revision"),
            Some("abc123"),
            None
        ));
        assert!(revision_approval_matches(
            Some("revision"),
            Some("abc123"),
            Some("abc123")
        ));
    }

    #[test]
    fn validate_revision_approval_fails_closed_and_accepts_matching_revision() {
        assert!(matches!(
            validate_revision_approval(None, None, Some("abc123")),
            Err(ApiError::BadRequest(_))
        ));
        assert!(matches!(
            validate_revision_approval(Some("issue"), Some("abc123"), Some("abc123")),
            Err(ApiError::BadRequest(_))
        ));
        assert!(matches!(
            validate_revision_approval(Some("revision"), None, Some("abc123")),
            Err(ApiError::BadRequest(_))
        ));
        assert!(matches!(
            validate_revision_approval(Some("revision"), Some("abc123"), Some("def456")),
            Err(ApiError::BadRequest(_))
        ));
        assert!(matches!(
            validate_revision_approval(Some("revision"), Some("abc123"), None),
            Err(ApiError::BadRequest(_))
        ));
        assert!(
            validate_revision_approval(Some("revision"), Some("abc123"), Some("abc123")).is_ok()
        );
    }
}
