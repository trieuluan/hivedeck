use std::path::{Component, Path, PathBuf};

use axum::{
    Router,
    body::Body,
    extract::{Extension, Query, State},
    http::{StatusCode, header},
    response::Response,
    routing::get,
};
use db::models::{session::Session, workspace::Workspace, workspace_repo::WorkspaceRepo};
use deployment::Deployment;
use mime_guess::MimeGuess;
use serde::{Deserialize, Serialize};
use services::services::{container::ContainerService, file::FileError};
use tokio::{fs::File as TokioFile, io::AsyncReadExt};
use tokio_util::io::ReaderStream;
use utils::response::ApiResponse;
use uuid::Uuid;

const MAX_FILE_CONTENT_BYTES: usize = 1_048_576; // 1 MiB cap for smooth UI rendering
const MAX_WORKSPACE_INDEX_FILES: usize = 50_000;

use crate::{DeploymentImpl, error::ApiError};

#[derive(Serialize)]
pub struct Document {
    repo: String,
    path: String,
    content: String,
}

const SKIP_WALK_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".dart_tool",
    ".venv",
    "__pycache__",
];

fn walk_relative_files(root: &Path, max_depth: Option<usize>, max_files: usize) -> Vec<String> {
    let mut results = Vec::new();
    let mut stack: Vec<(PathBuf, usize)> = vec![(root.to_path_buf(), 0)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.filter_map(|e| e.ok()) {
            let path = entry.path();
            let file_name = entry.file_name();
            let name = file_name.to_string_lossy();
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_dir() {
                if SKIP_WALK_DIRS.contains(&name.as_ref()) {
                    continue;
                }
                if max_depth.is_none_or(|limit| depth + 1 < limit) {
                    stack.push((path, depth + 1));
                }
            } else if ft.is_file()
                && let Ok(rel) = path.strip_prefix(root)
            {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                if !rel_str.is_empty() {
                    results.push(rel_str);
                    if results.len() >= max_files {
                        return results;
                    }
                }
            }
        }
    }
    results.sort();
    results
}

fn is_document_path(path: &str) -> bool {
    !path.is_empty()
        && path.ends_with(".md")
        && Path::new(path)
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
}

pub async fn get_documents(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
) -> Result<axum::Json<ApiResponse<Vec<Document>>>, ApiError> {
    let mut documents = Vec::new();
    let Some(root) = workspace.container_ref else {
        return Ok(axum::Json(ApiResponse::success(documents)));
    };
    let repos = WorkspaceRepo::find_repos_with_target_branch_for_workspace(
        &deployment.db().pool,
        workspace.id,
    )
    .await?;
    for repo in repos {
        let repo_path = Path::new(&root).join(&repo.repo.name);
        let Ok(canonical_root) = tokio::fs::canonicalize(&repo_path).await else {
            continue;
        };
        let is_direct = db::models::repo::is_direct_branch(&repo.target_branch)
            || !repo.repo.path.join(".git").exists()
            || !repo_path.join(".git").exists();

        let candidate_paths: Vec<String> = if is_direct {
            let walk_root = canonical_root.clone();
            tokio::task::spawn_blocking(move || walk_relative_files(&walk_root, Some(3), 500))
                .await
                .unwrap_or_default()
                .into_iter()
                .filter(|path| is_document_path(path))
                .collect()
        } else {
            let base = tokio::process::Command::new("git")
                .current_dir(&repo_path)
                .args(["merge-base", "--", &repo.target_branch, "HEAD"])
                .output()
                .await?;
            if !base.status.success() {
                continue;
            }
            let base = String::from_utf8_lossy(&base.stdout).trim().to_owned();
            let mut git_paths = Vec::new();
            for args in [
                vec![
                    "diff",
                    "--name-only",
                    "--diff-filter=ACMRT",
                    "-z",
                    &base,
                    "--",
                ],
                vec!["ls-files", "--others", "--exclude-standard", "-z"],
            ] {
                let output = tokio::process::Command::new("git")
                    .current_dir(&repo_path)
                    .args(args)
                    .output()
                    .await?;
                if !output.status.success() {
                    continue;
                }
                for path in output
                    .stdout
                    .split(|byte| *byte == 0)
                    .filter_map(|bytes| std::str::from_utf8(bytes).ok())
                    .filter(|path| is_document_path(path))
                {
                    git_paths.push(path.to_owned());
                }
            }
            git_paths
        };

        let mut seen_docs = std::collections::HashSet::new();
        for path in candidate_paths {
            if !seen_docs.insert(path.clone()) {
                continue;
            }
            let Ok(full_path) = tokio::fs::canonicalize(repo_path.join(&path)).await else {
                continue;
            };
            if !full_path.starts_with(&canonical_root) {
                continue;
            }
            if let Ok(content) = tokio::fs::read_to_string(full_path).await {
                documents.push(Document {
                    repo: repo.repo.name.clone(),
                    path,
                    content,
                });
            }
        }
    }
    Ok(axum::Json(ApiResponse::success(documents)))
}

#[derive(Debug, Deserialize)]
pub struct ViewImageQuery {
    pub path: String,
    pub session_id: Option<Uuid>,
}

#[derive(Debug, Deserialize)]
pub struct FileContentQuery {
    pub path: String,
    pub session_id: Option<Uuid>,
}

#[derive(Debug, Serialize)]
pub struct WorkspaceFileContent {
    pub path: String,
    pub display_path: String,
    pub repo_name: Option<String>,
    pub mime: String,
    pub size_bytes: u64,
    pub is_binary: bool,
    pub truncated: bool,
    pub content: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct WorkspaceFileIndex {
    pub files: Vec<String>,
    pub truncated: bool,
}

async fn resolve_session_base(
    deployment: &DeploymentImpl,
    workspace_id: Uuid,
    session_id: Option<Uuid>,
    workspace_root: &Path,
) -> Result<PathBuf, ApiError> {
    let Some(sid) = session_id else {
        return Ok(workspace_root.to_path_buf());
    };
    let session = Session::find_by_id(&deployment.db().pool, sid)
        .await?
        .ok_or_else(|| ApiError::BadRequest("Session not found".to_string()))?;
    if session.workspace_id != workspace_id {
        return Err(ApiError::Forbidden(
            "Session does not belong to workspace".to_string(),
        ));
    }
    Ok(match session.agent_working_dir.as_deref() {
        Some(dir) if !dir.is_empty() => workspace_root.join(dir),
        _ => workspace_root.to_path_buf(),
    })
}

pub async fn get_workspace_file(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
    Query(query): Query<ViewImageQuery>,
) -> Result<Response, ApiError> {
    let clean_path = normalize_requested_file_path(&query.path);
    if !is_safe_path(&clean_path) {
        return Err(ApiError::Forbidden("Invalid file path".to_string()));
    }

    let container_ref = deployment
        .container()
        .ensure_container_exists(&workspace)
        .await?;
    let workspace_root = PathBuf::from(container_ref);
    let base = resolve_session_base(&deployment, workspace.id, query.session_id, &workspace_root).await?;

    let requested = Path::new(&clean_path);
    let full_path = if requested.is_absolute() {
        requested.to_path_buf()
    } else {
        base.join(requested)
    };
    let canonical_path = tokio::fs::canonicalize(&full_path)
        .await
        .map_err(|_| ApiError::File(FileError::NotFound))?;

    let content_type = MimeGuess::from_path(&canonical_path)
        .first_raw()
        .unwrap_or("application/octet-stream");
    if !is_allowed_image_type(content_type) {
        return Err(ApiError::Forbidden("Not an allowed image type".to_string()));
    }

    let mut roots = vec![
        workspace_root,
        base,
        std::env::temp_dir(),
        PathBuf::from("/tmp"),
        utils::path::get_hivedeck_home_dir(),
        utils::path::expand_tilde("~/.hivedeck"),
        utils::path::expand_tilde("~/.hivedeck-dev"),
        utils::cache_dir(),
    ];
    let repos =
        WorkspaceRepo::find_repos_for_workspace(&deployment.db().pool, workspace.id).await?;
    roots.extend(repos.into_iter().map(|repo| repo.path));
    let mut allowed = false;
    for root in roots {
        if let Ok(root) = tokio::fs::canonicalize(&root).await
            && canonical_path.starts_with(&root)
        {
            allowed = true;
        }
    }
    if !allowed {
        return Err(ApiError::Forbidden("Path not allowed".to_string()));
    }

    let file = TokioFile::open(&canonical_path)
        .await
        .map_err(|_| ApiError::File(FileError::NotFound))?;
    let metadata = file
        .metadata()
        .await
        .map_err(|_| ApiError::File(FileError::NotFound))?;
    if !metadata.is_file() {
        return Err(ApiError::File(FileError::NotFound));
    }

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CONTENT_LENGTH, metadata.len())
        .header(header::CACHE_CONTROL, "private, no-store")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .body(Body::from_stream(ReaderStream::new(file)))
        .map_err(|e| ApiError::File(FileError::ResponseBuildError(e.to_string())))
}

pub async fn get_workspace_file_content(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
    Query(query): Query<FileContentQuery>,
) -> Result<axum::Json<ApiResponse<WorkspaceFileContent>>, ApiError> {
    let clean_path = normalize_requested_file_path(&query.path);
    if !is_safe_path(&clean_path) {
        return Err(ApiError::Forbidden("Invalid file path".to_string()));
    }

    let container_ref = deployment
        .container()
        .ensure_container_exists(&workspace)
        .await?;
    let workspace_root = PathBuf::from(container_ref);
    let base =
        resolve_session_base(&deployment, workspace.id, query.session_id, &workspace_root).await?;
    let repos = WorkspaceRepo::find_repos_for_workspace(&deployment.db().pool, workspace.id).await?;

    let mut raw_roots: Vec<(Option<String>, PathBuf)> = Vec::new();
    raw_roots.push((None, workspace_root.clone()));
    if base != workspace_root {
        raw_roots.push((None, base.clone()));
    }
    for repo in &repos {
        raw_roots.push((Some(repo.name.clone()), workspace_root.join(&repo.name)));
        raw_roots.push((Some(repo.name.clone()), repo.path.clone()));
    }
    for extra in [
        utils::path::get_hivedeck_home_dir(),
        utils::path::expand_tilde("~/.hivedeck"),
        utils::path::expand_tilde("~/.hivedeck-dev"),
    ] {
        raw_roots.push((None, extra));
    }

    let mut canonical_roots: Vec<(Option<String>, PathBuf)> = Vec::new();
    for (repo_name, root) in raw_roots {
        if let Ok(canon) = tokio::fs::canonicalize(&root).await {
            canonical_roots.push((repo_name, canon));
        }
    }

    let requested = Path::new(&clean_path);
    let mut candidates: Vec<PathBuf> = Vec::new();
    if requested.is_absolute() {
        candidates.push(requested.to_path_buf());
        let normalized_str = clean_path.replace('\\', "/");
        for repo in &repos {
            let needle = format!("/{}/", repo.name);
            if let Some(idx) = normalized_str.rfind(&needle) {
                let rel_suffix = &normalized_str[idx + needle.len()..];
                if !rel_suffix.is_empty() {
                    candidates.push(workspace_root.join(&repo.name).join(rel_suffix));
                    candidates.push(repo.path.join(rel_suffix));
                }
            }
        }
    } else {
        candidates.push(base.join(requested));
        candidates.push(workspace_root.join(requested));
        for repo in &repos {
            candidates.push(workspace_root.join(&repo.name).join(requested));
            candidates.push(repo.path.join(requested));
        }
    }

    let mut matched: Option<(PathBuf, Option<String>, PathBuf)> = None;
    let mut saw_disallowed_existing = false;
    for candidate in candidates {
        let Ok(canon) = tokio::fs::canonicalize(&candidate).await else {
            continue;
        };
        let Ok(meta) = tokio::fs::metadata(&canon).await else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        if let Some((repo_name, root)) = canonical_roots
            .iter()
            .filter(|(_, root)| canon.starts_with(root))
            .max_by_key(|(_, root)| root.components().count())
        {
            matched = Some((canon, repo_name.clone(), root.clone()));
            break;
        } else {
            saw_disallowed_existing = true;
        }
    }

    let (canonical_path, repo_name, matched_root) = match matched {
        Some(m) => m,
        None if saw_disallowed_existing => {
            return Err(ApiError::Forbidden("Path not allowed".to_string()));
        }
        None => return Err(ApiError::File(FileError::NotFound)),
    };

    let display_path = canonical_path
        .strip_prefix(&matched_root)
        .ok()
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| canonical_path.to_string_lossy().into_owned());

    let mime = MimeGuess::from_path(&canonical_path)
        .first_raw()
        .unwrap_or("text/plain")
        .to_string();

    let file = TokioFile::open(&canonical_path)
        .await
        .map_err(|_| ApiError::File(FileError::NotFound))?;
    let metadata = file
        .metadata()
        .await
        .map_err(|_| ApiError::File(FileError::NotFound))?;
    let size_bytes = metadata.len();

    let mut buf = Vec::with_capacity((size_bytes as usize).min(MAX_FILE_CONTENT_BYTES + 1));
    file.take((MAX_FILE_CONTENT_BYTES + 1) as u64)
        .read_to_end(&mut buf)
        .await
        .map_err(|_| ApiError::File(FileError::NotFound))?;

    let (is_binary, truncated, content) = decode_file_content_bytes(&buf, MAX_FILE_CONTENT_BYTES);

    Ok(axum::Json(ApiResponse::success(WorkspaceFileContent {
        path: canonical_path.to_string_lossy().into_owned(),
        display_path,
        repo_name,
        mime,
        size_bytes,
        is_binary,
        truncated,
        content,
    })))
}

fn decode_file_content_bytes(buf: &[u8], max_bytes: usize) -> (bool, bool, Option<String>) {
    let check_len = buf.len().min(8192);
    if buf[..check_len].contains(&0) {
        return (true, false, None);
    }
    let truncated = buf.len() > max_bytes;
    let slice = &buf[..buf.len().min(max_bytes)];
    let text = String::from_utf8_lossy(slice).into_owned();
    (false, truncated, Some(text))
}

fn normalize_requested_file_path(raw: &str) -> String {
    let trimmed = raw.trim();
    let without_fragment = trimmed.split('#').next().unwrap_or(trimmed).trim();
    let raw_no_scheme = without_fragment
        .strip_prefix("file://")
        .unwrap_or(without_fragment);
    // Preserve explicit parent-traversal segments so `is_safe_path` always rejects them
    // even if `Url::parse` would normalize `/a/../b`.
    if raw_no_scheme.split(['/', '\\']).any(|seg| seg == "..") {
        return raw_no_scheme.to_string();
    }
    let unescaped = if without_fragment.starts_with("file://") {
        url::Url::parse(without_fragment)
            .ok()
            .and_then(|u| u.to_file_path().ok())
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_else(|| raw_no_scheme.to_string())
    } else {
        without_fragment.to_string()
    };

    // Strip optional trailing :line or :line:col (e.g. PreviewBrowser.tsx:120 or :120:4)
    if let Some((prefix, suffix)) = unescaped.rsplit_once(':')
        && !suffix.is_empty()
        && suffix.chars().all(|c| c.is_ascii_digit())
    {
        if let Some((prefix2, suffix2)) = prefix.rsplit_once(':')
            && !suffix2.is_empty()
            && suffix2.chars().all(|c| c.is_ascii_digit())
        {
            return prefix2.to_string();
        }
        return prefix.to_string();
    }
    unescaped
}

fn is_safe_path(path: &str) -> bool {
    !path.is_empty()
        && !path.contains('\0')
        && Path::new(path)
            .components()
            .all(|c| !matches!(c, Component::ParentDir))
}

fn is_allowed_image_type(mime_type: &str) -> bool {
    matches!(
        mime_type,
        "image/png"
            | "image/jpeg"
            | "image/gif"
            | "image/webp"
            | "image/bmp"
            | "image/x-icon"
            | "image/tiff"
    )
}

pub async fn get_workspace_file_index(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
) -> Result<axum::Json<ApiResponse<WorkspaceFileIndex>>, ApiError> {
    let repos = WorkspaceRepo::find_repos_for_workspace(&deployment.db().pool, workspace.id).await?;
    if repos.is_empty() {
        return Ok(axum::Json(ApiResponse::success(WorkspaceFileIndex {
            files: Vec::new(),
            truncated: false,
        })));
    }

    let multi_repo = repos.len() > 1;
    let mut all_files: Vec<String> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut truncated = false;

    for repo in &repos {
        let worktree_candidate = workspace
            .container_ref
            .as_deref()
            .map(|root| Path::new(root).join(&repo.name));
        let target_dir = match worktree_candidate {
            Some(wt) if tokio::fs::metadata(&wt).await.is_ok() => wt,
            _ => repo.path.clone(),
        };

        let rel_paths = if let Some(cached) = deployment
            .file_search_cache()
            .list_cached_files(&target_dir)
            .await
        {
            cached
        } else if target_dir.join(".git").exists() {
            let output = tokio::process::Command::new("git")
                .current_dir(&target_dir)
                .args(["ls-files", "--cached", "--others", "--exclude-standard", "-z"])
                .output()
                .await;
            match output {
                Ok(out) if out.status.success() => out
                    .stdout
                    .split(|b| *b == 0)
                    .filter_map(|bytes| std::str::from_utf8(bytes).ok())
                    .filter(|s| !s.is_empty())
                    .map(|s| s.replace('\\', "/"))
                    .collect(),
                _ => {
                    let walk_root = tokio::fs::canonicalize(&target_dir)
                        .await
                        .unwrap_or_else(|_| target_dir.clone());
                    tokio::task::spawn_blocking(move || {
                        walk_relative_files(&walk_root, None, MAX_WORKSPACE_INDEX_FILES)
                    })
                    .await
                    .unwrap_or_default()
                }
            }
        } else {
            let walk_root = tokio::fs::canonicalize(&target_dir)
                .await
                .unwrap_or_else(|_| target_dir.clone());
            tokio::task::spawn_blocking(move || {
                walk_relative_files(&walk_root, None, MAX_WORKSPACE_INDEX_FILES)
            })
            .await
            .unwrap_or_default()
        };

        for rel in rel_paths {
            let normalized = if multi_repo {
                format!("{}/{}", repo.name, rel.trim_start_matches('/'))
            } else {
                rel.trim_start_matches('/').to_string()
            };
            if normalized.is_empty() {
                continue;
            }
            if seen.insert(normalized.clone()) {
                all_files.push(normalized);
                if all_files.len() >= MAX_WORKSPACE_INDEX_FILES {
                    truncated = true;
                    break;
                }
            }
        }

        if truncated {
            break;
        }
    }

    Ok(axum::Json(ApiResponse::success(WorkspaceFileIndex {
        files: all_files,
        truncated,
    })))
}

pub fn router() -> Router<DeploymentImpl> {
    Router::new()
        .route("/", get(get_workspace_file))
        .route("/content", get(get_workspace_file_content))
        .route("/index", get(get_workspace_file_index))
        .route("/documents", get(get_documents))
}

#[cfg(test)]
mod tests {
    use super::{
        decode_file_content_bytes, is_allowed_image_type, is_document_path, is_safe_path,
        normalize_requested_file_path,
    };

    #[test]
    fn validates_document_paths() {
        assert!(is_document_path("docs/research/a.md"));
        for path in ["../a.md", "/tmp/a.md", "a/../b.md", "a.txt", ""] {
            assert!(!is_document_path(path));
        }
    }

    #[test]
    fn rejects_unsafe_paths() {
        assert!(!is_safe_path(""));
        assert!(!is_safe_path("../secret.png"));
        assert!(!is_safe_path("/tmp/../etc/passwd.png"));
        assert!(!is_safe_path("a/../b.png"));
        assert!(!is_safe_path("a\0.png"));
    }

    #[test]
    fn accepts_relative_and_absolute_paths() {
        assert!(is_safe_path("image.png"));
        assert!(is_safe_path("./image.png"));
        assert!(is_safe_path("/tmp/shot.png"));
    }

    #[test]
    fn only_allows_raster_images() {
        assert!(is_allowed_image_type("image/png"));
        assert!(is_allowed_image_type("image/webp"));
        assert!(!is_allowed_image_type("image/svg+xml"));
        assert!(!is_allowed_image_type("text/html"));
        assert!(!is_allowed_image_type("application/octet-stream"));
    }

    #[test]
    fn normalizes_file_links_with_fragments_and_line_suffixes() {
        assert_eq!(
            normalize_requested_file_path("file:///Users/louis/repo/src/My%20File.tsx#L10-L20"),
            "/Users/louis/repo/src/My File.tsx"
        );
        assert_eq!(
            normalize_requested_file_path("packages/ui/src/PreviewBrowser.tsx:120:4"),
            "packages/ui/src/PreviewBrowser.tsx"
        );
        assert_eq!(
            normalize_requested_file_path("crates/server/src/main.rs:42"),
            "crates/server/src/main.rs"
        );
        assert!(!is_safe_path(&normalize_requested_file_path(
            "file:///tmp/../etc/passwd#L1"
        )));
    }

    #[test]
    fn detects_binary_and_truncation_cleanly() {
        let (is_bin, trunc, text) = decode_file_content_bytes(b"hello\nworld", 1024);
        assert!(!is_bin);
        assert!(!trunc);
        assert_eq!(text.as_deref(), Some("hello\nworld"));

        let (is_bin2, trunc2, text2) = decode_file_content_bytes(b"abc\0def", 1024);
        assert!(is_bin2);
        assert!(!trunc2);
        assert!(text2.is_none());

        let (is_bin3, trunc3, text3) = decode_file_content_bytes(b"abcdef", 4);
        assert!(!is_bin3);
        assert!(trunc3);
        assert_eq!(text3.as_deref(), Some("abcd"));
    }

    #[test]
    fn walk_relative_files_skips_ignored_dirs_and_respects_depth() {
        let dir = tempfile::TempDir::new().expect("temp dir");
        std::fs::write(dir.path().join("plan.md"), "# Plan").unwrap();
        std::fs::create_dir_all(dir.path().join("briefs/sub")).unwrap();
        std::fs::write(dir.path().join("briefs/a.md"), "a").unwrap();
        std::fs::write(dir.path().join("briefs/sub/deep.md"), "deep").unwrap();
        std::fs::create_dir_all(dir.path().join("node_modules/pkg")).unwrap();
        std::fs::write(dir.path().join("node_modules/pkg/ignored.md"), "skip").unwrap();

        let shallow = super::walk_relative_files(dir.path(), Some(2), 100);
        assert!(shallow.contains(&"plan.md".to_string()));
        assert!(shallow.contains(&"briefs/a.md".to_string()));
        assert!(!shallow.contains(&"briefs/sub/deep.md".to_string()));
        assert!(!shallow.iter().any(|p| p.contains("node_modules")));

        let full = super::walk_relative_files(dir.path(), None, 100);
        assert!(full.contains(&"briefs/sub/deep.md".to_string()));
    }
}
