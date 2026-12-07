use std::path::{Path, PathBuf};

use db::models::repo::{
    DIRECT_FOLDER_TARGET_BRANCH, Repo as RepoModel, SearchMatchType, SearchResult, UpdateRepo,
    is_direct_branch,
};
use git::{GitBranch, GitService, GitServiceError};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use thiserror::Error;
use ts_rs::TS;
use utils::path::expand_tilde;
use uuid::Uuid;

use super::file_search::{FileSearchCache, SearchQuery};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename_all = "snake_case")]
pub enum RegisterRepoMode {
    Git,
    Direct,
    InitGit,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct InspectFolderResult {
    pub path: String,
    pub name: String,
    pub exists: bool,
    pub is_git_repo: bool,
    pub has_commits: bool,
    pub branches: Vec<GitBranch>,
    pub default_branch: Option<String>,
    pub existing_repo: Option<RepoModel>,
}

#[derive(Debug, Error)]
pub enum RepoError {
    #[error(transparent)]
    Database(#[from] sqlx::Error),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error("Path does not exist: {0}")]
    PathNotFound(PathBuf),
    #[error("Path is not a directory: {0}")]
    PathNotDirectory(PathBuf),
    #[error("Path is not a git repository: {0}")]
    NotGitRepository(PathBuf),
    #[error("Repository not found")]
    NotFound,
    #[error("Directory already exists: {0}")]
    DirectoryAlreadyExists(PathBuf),
    #[error("Git error: {0}")]
    Git(#[from] GitServiceError),
    #[error("Invalid folder name: {0}")]
    InvalidFolderName(String),
}

pub type Result<T> = std::result::Result<T, RepoError>;

#[derive(Clone, Default)]
pub struct RepoService;

impl RepoService {
    pub fn new() -> Self {
        Self
    }

    fn validate_existing_dir(&self, path: &Path) -> Result<()> {
        if !path.exists() {
            return Err(RepoError::PathNotFound(path.to_path_buf()));
        }

        if !path.is_dir() {
            return Err(RepoError::PathNotDirectory(path.to_path_buf()));
        }

        Ok(())
    }

    fn validate_git_repo_path(&self, path: &Path) -> Result<()> {
        self.validate_existing_dir(path)?;

        if !path.join(".git").exists() {
            return Err(RepoError::NotGitRepository(path.to_path_buf()));
        }

        Ok(())
    }

    fn folder_display_name(path: &Path) -> String {
        path.file_name()
            .map(|n| n.to_string_lossy().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "unnamed".to_string())
    }

    fn run_git_command(path: &Path, args: &[&str]) -> Result<std::process::Output> {
        let output = std::process::Command::new("git")
            .current_dir(path)
            .args(args)
            .output()?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(RepoError::Io(std::io::Error::other(format!(
                "git {} failed: {}",
                args.join(" "),
                if stderr.is_empty() {
                    "unknown error".to_string()
                } else {
                    stderr
                }
            ))));
        }
        Ok(output)
    }

    fn ensure_initial_commit_preserving_files(&self, path: &Path) -> Result<()> {
        if !path.join(".git").exists()
            && Self::run_git_command(path, &["init", "-b", "main"]).is_err()
        {
            Self::run_git_command(path, &["init"])?;
            Self::run_git_command(path, &["symbolic-ref", "HEAD", "refs/heads/main"])?;
        }

        Self::run_git_command(path, &["add", "-A"])?;

        let has_user_name = std::process::Command::new("git")
            .current_dir(path)
            .args(["config", "user.name"])
            .output()
            .map(|o| o.status.success() && !String::from_utf8_lossy(&o.stdout).trim().is_empty())
            .unwrap_or(false);
        let has_user_email = std::process::Command::new("git")
            .current_dir(path)
            .args(["config", "user.email"])
            .output()
            .map(|o| o.status.success() && !String::from_utf8_lossy(&o.stdout).trim().is_empty())
            .unwrap_or(false);

        let mut args = vec!["-c", "commit.gpgsign=false"];
        if !has_user_name {
            args.extend(["-c", "user.name=HiveKanban"]);
        }
        if !has_user_email {
            args.extend(["-c", "user.email=hivekanban@local"]);
        }
        args.extend(["commit", "--allow-empty", "-m", "Initial commit"]);
        Self::run_git_command(path, &args)?;
        Ok(())
    }

    fn resolve_default_git_branch(branches: &[GitBranch]) -> Option<String> {
        branches
            .iter()
            .find(|b| b.is_current && !b.is_remote)
            .or_else(|| branches.iter().find(|b| !b.is_remote && b.name == "main"))
            .or_else(|| branches.iter().find(|b| !b.is_remote && b.name == "master"))
            .or_else(|| branches.iter().find(|b| !b.is_remote))
            .or_else(|| branches.first())
            .map(|b| b.name.clone())
    }

    pub fn normalize_path(&self, path: &str) -> std::io::Result<PathBuf> {
        std::path::absolute(expand_tilde(path))
    }

    pub async fn inspect_folder(
        &self,
        pool: &SqlitePool,
        git: &GitService,
        path: &str,
    ) -> Result<InspectFolderResult> {
        let normalized_path = self.normalize_path(path)?;
        let path_str = normalized_path.to_string_lossy().to_string();
        let name = Self::folder_display_name(&normalized_path);

        if !normalized_path.exists() {
            return Ok(InspectFolderResult {
                path: path_str,
                name,
                exists: false,
                is_git_repo: false,
                has_commits: false,
                branches: Vec::new(),
                default_branch: None,
                existing_repo: None,
            });
        }

        if !normalized_path.is_dir() {
            return Err(RepoError::PathNotDirectory(normalized_path));
        }

        let is_git_repo = normalized_path.join(".git").exists();
        let (has_commits, branches, default_branch) = if is_git_repo {
            let has_commits = git.get_head_info(&normalized_path).is_ok();
            let branches = git.get_all_branches(&normalized_path).unwrap_or_default();
            let default_branch =
                Self::resolve_default_git_branch(&branches).or_else(|| Some("main".to_string()));
            (has_commits, branches, default_branch)
        } else {
            (false, Vec::new(), None)
        };

        let existing_repo = RepoModel::find_by_path(pool, &path_str).await?;

        Ok(InspectFolderResult {
            path: path_str,
            name,
            exists: true,
            is_git_repo,
            has_commits,
            branches,
            default_branch,
            existing_repo,
        })
    }

    pub async fn register(
        &self,
        pool: &SqlitePool,
        path: &str,
        display_name: Option<&str>,
    ) -> Result<RepoModel> {
        self.register_with_options(pool, &GitService::new(), path, display_name, None, None)
            .await
    }

    pub async fn register_with_options(
        &self,
        pool: &SqlitePool,
        git: &GitService,
        path: &str,
        display_name: Option<&str>,
        mode: Option<RegisterRepoMode>,
        default_target_branch: Option<&str>,
    ) -> Result<RepoModel> {
        let normalized_path = self.normalize_path(path)?;
        let resolved_mode = mode.unwrap_or(RegisterRepoMode::Git);

        let desired_default_branch: Option<String> = match resolved_mode {
            RegisterRepoMode::Direct => {
                self.validate_existing_dir(&normalized_path)?;
                Some(DIRECT_FOLDER_TARGET_BRANCH.to_string())
            }
            RegisterRepoMode::InitGit => {
                self.validate_existing_dir(&normalized_path)?;
                if !normalized_path.join(".git").exists()
                    || git.get_head_info(&normalized_path).is_err()
                {
                    self.ensure_initial_commit_preserving_files(&normalized_path)?;
                }
                let requested = default_target_branch
                    .map(str::trim)
                    .filter(|s| !s.is_empty() && !is_direct_branch(s))
                    .map(str::to_string);
                requested.or_else(|| {
                    git.get_head_info(&normalized_path)
                        .ok()
                        .map(|h| h.branch)
                        .or_else(|| Some("main".to_string()))
                })
            }
            RegisterRepoMode::Git => {
                self.validate_git_repo_path(&normalized_path)?;
                if git.get_head_info(&normalized_path).is_err() {
                    self.ensure_initial_commit_preserving_files(&normalized_path)?;
                }
                default_target_branch
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
            }
        };

        let name = Self::folder_display_name(&normalized_path);
        let display_name = display_name.unwrap_or(&name);
        let repo = RepoModel::find_or_create(pool, &normalized_path, display_name).await?;

        if let Some(branch) = desired_default_branch
            && repo.default_target_branch.as_deref() != Some(branch.as_str())
        {
            let updated = RepoModel::update(
                pool,
                repo.id,
                &UpdateRepo {
                    default_target_branch: Some(Some(branch)),
                    ..Default::default()
                },
            )
            .await
            .map_err(|e| RepoError::Io(std::io::Error::other(e.to_string())))?;
            return Ok(updated);
        }

        Ok(repo)
    }

    pub async fn find_by_id(&self, pool: &SqlitePool, repo_id: Uuid) -> Result<Option<RepoModel>> {
        let repo = RepoModel::find_by_id(pool, repo_id).await?;
        Ok(repo)
    }

    pub async fn get_by_id(&self, pool: &SqlitePool, repo_id: Uuid) -> Result<RepoModel> {
        self.find_by_id(pool, repo_id)
            .await?
            .ok_or(RepoError::NotFound)
    }

    pub async fn init_repo(
        &self,
        pool: &SqlitePool,
        git: &GitService,
        parent_path: &str,
        folder_name: &str,
    ) -> Result<RepoModel> {
        self.init_repo_with_options(pool, git, parent_path, folder_name, true)
            .await
    }

    pub async fn init_repo_with_options(
        &self,
        pool: &SqlitePool,
        git: &GitService,
        parent_path: &str,
        folder_name: &str,
        init_git: bool,
    ) -> Result<RepoModel> {
        if folder_name.is_empty()
            || folder_name.contains('/')
            || folder_name.contains('\\')
            || folder_name == "."
            || folder_name == ".."
        {
            return Err(RepoError::InvalidFolderName(folder_name.to_string()));
        }

        let normalized_parent = self.normalize_path(parent_path)?;
        if !normalized_parent.exists() {
            return Err(RepoError::PathNotFound(normalized_parent));
        }
        if !normalized_parent.is_dir() {
            return Err(RepoError::PathNotDirectory(normalized_parent));
        }

        let repo_path = normalized_parent.join(folder_name);
        if repo_path.exists() {
            return Err(RepoError::DirectoryAlreadyExists(repo_path));
        }

        let default_branch = if init_git {
            git.initialize_repo_with_main_branch(&repo_path)?;
            "main".to_string()
        } else {
            std::fs::create_dir_all(&repo_path)?;
            DIRECT_FOLDER_TARGET_BRANCH.to_string()
        };

        let repo = RepoModel::find_or_create(pool, &repo_path, folder_name).await?;
        let updated = RepoModel::update(
            pool,
            repo.id,
            &UpdateRepo {
                default_target_branch: Some(Some(default_branch)),
                ..Default::default()
            },
        )
        .await
        .map_err(|e| RepoError::Io(std::io::Error::other(e.to_string())))?;
        Ok(updated)
    }

    pub async fn search_files(
        &self,
        cache: &FileSearchCache,
        repositories: &[RepoModel],
        query: &SearchQuery,
    ) -> Result<Vec<SearchResult>> {
        let query_str = query.q.trim();
        if repositories.is_empty() {
            return Ok(vec![]);
        }

        let multi_repo = repositories.len() > 1;

        // Search in parallel; prefix paths with repo name only in multi-repo setups
        // so single-repo relative paths match `Session::resolve_agent_working_dir`.
        let search_futures: Vec<_> = repositories
            .iter()
            .map(|repo| {
                let repo_name = repo.name.clone();
                let repo_path = repo.path.clone();
                let mode = query.mode.clone();
                let query_str = query_str.to_string();
                async move {
                    let results = cache
                        .search_repo(&repo_path, &query_str, mode)
                        .await
                        .unwrap_or_else(|e| {
                            tracing::warn!("Search failed for repo {}: {}", repo_name, e);
                            vec![]
                        });
                    (repo_name, results)
                }
            })
            .collect();

        let repo_results = futures::future::join_all(search_futures).await;

        let mut all_results: Vec<SearchResult> = repo_results
            .into_iter()
            .flat_map(|(repo_name, results)| {
                results.into_iter().map(move |r| {
                    let clean_path = r.path.replace('\\', "/");
                    let path = if multi_repo {
                        format!("{}/{}", repo_name, clean_path)
                    } else {
                        clean_path
                    };
                    SearchResult {
                        path,
                        is_file: r.is_file,
                        match_type: r.match_type.clone(),
                        score: r.score,
                    }
                })
            })
            .collect();

        if !query_str.is_empty() {
            all_results.sort_by(|a, b| {
                let priority = |m: &SearchMatchType| match m {
                    SearchMatchType::FileName => 0,
                    SearchMatchType::DirectoryName => 1,
                    SearchMatchType::FullPath => 2,
                };
                priority(&a.match_type)
                    .cmp(&priority(&b.match_type))
                    .then_with(|| b.score.cmp(&a.score)) // Higher scores first
            });
        }

        all_results.truncate(15);
        Ok(all_results)
    }
}

#[cfg(test)]
mod tests {
    use db::models::repo::DIRECT_FOLDER_TARGET_BRANCH;
    use git::GitService;
    use sqlx::SqlitePool;
    use sqlx::sqlite::SqlitePoolOptions;
    use tempfile::TempDir;

    use super::{RegisterRepoMode, RepoService};

    async fn test_pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .expect("in-memory sqlite");
        sqlx::migrate!("../db/migrations")
            .run(&pool)
            .await
            .expect("migrations");
        pool
    }

    #[tokio::test]
    async fn inspect_and_register_direct_folder_without_git() {
        let pool = test_pool().await;
        let svc = RepoService::new();
        let git = GitService::new();
        let dir = TempDir::new().expect("temp dir");
        std::fs::write(dir.path().join("notes.md"), "# Direct notes\n").expect("write note");

        let inspected = svc
            .inspect_folder(&pool, &git, &dir.path().to_string_lossy())
            .await
            .expect("inspect plain folder");
        assert!(inspected.exists);
        assert!(!inspected.is_git_repo);
        assert!(!inspected.has_commits);
        assert!(inspected.branches.is_empty());
        assert!(inspected.existing_repo.is_none());

        let registered = svc
            .register_with_options(
                &pool,
                &git,
                &dir.path().to_string_lossy(),
                None,
                Some(RegisterRepoMode::Direct),
                None,
            )
            .await
            .expect("register direct folder");
        assert_eq!(
            registered.default_target_branch.as_deref(),
            Some(DIRECT_FOLDER_TARGET_BRANCH)
        );
        assert!(registered.is_direct_folder());
        assert!(!dir.path().join(".git").exists());
    }

    #[tokio::test]
    async fn register_init_git_preserves_existing_files_on_main() {
        let pool = test_pool().await;
        let svc = RepoService::new();
        let git = GitService::new();
        let dir = TempDir::new().expect("temp dir");
        std::fs::write(dir.path().join("brief.md"), "Keep me\n").expect("write brief");

        let registered = svc
            .register_with_options(
                &pool,
                &git,
                &dir.path().to_string_lossy(),
                None,
                Some(RegisterRepoMode::InitGit),
                Some("main"),
            )
            .await
            .expect("init git on existing folder");
        assert_eq!(registered.default_target_branch.as_deref(), Some("main"));
        assert!(dir.path().join(".git").exists());

        let inspected = svc
            .inspect_folder(&pool, &git, &dir.path().to_string_lossy())
            .await
            .expect("inspect initialized repo");
        assert!(inspected.is_git_repo);
        assert!(inspected.has_commits);
        assert!(inspected.branches.iter().any(|b| b.name == "main"));
        assert!(dir.path().join("brief.md").exists());
    }

    #[tokio::test]
    async fn init_repo_without_git_creates_plain_direct_folder() {
        let pool = test_pool().await;
        let svc = RepoService::new();
        let git = GitService::new();
        let parent = TempDir::new().expect("temp parent");

        let created = svc
            .init_repo_with_options(
                &pool,
                &git,
                &parent.path().to_string_lossy(),
                "plain-project",
                false,
            )
            .await
            .expect("create plain folder");
        assert!(parent.path().join("plain-project").is_dir());
        assert!(!parent.path().join("plain-project/.git").exists());
        assert_eq!(
            created.default_target_branch.as_deref(),
            Some(DIRECT_FOLDER_TARGET_BRANCH)
        );
    }

    #[tokio::test]
    async fn search_files_respects_single_vs_multi_repo_empty_query_and_direct_ignores() {
        let pool = test_pool().await;
        let svc = RepoService::new();
        let git = GitService::new();
        let cache = super::super::file_search::FileSearchCache::new();

        let dir_a = TempDir::new().expect("temp dir a");
        std::fs::write(dir_a.path().join(".gitignore"), "ignored.log\n").expect("gitignore");
        std::fs::write(dir_a.path().join("README.md"), "# Hello\n").expect("readme");
        std::fs::write(dir_a.path().join("ignored.log"), "secret").expect("ignored");
        std::fs::create_dir_all(dir_a.path().join("src")).expect("src dir");
        std::fs::write(dir_a.path().join("src/main.py"), "print(1)\n").expect("main.py");
        std::fs::create_dir_all(dir_a.path().join(".venv/lib")).expect("venv dir");
        std::fs::write(dir_a.path().join(".venv/lib/site.py"), "# skip\n").expect("site.py");

        let dir_b = TempDir::new().expect("temp dir b");
        std::fs::write(dir_b.path().join("package.json"), "{}\n").expect("package.json");
        std::fs::create_dir_all(dir_b.path().join("app")).expect("app dir");
        std::fs::write(dir_b.path().join("app/index.ts"), "export {};\n").expect("index.ts");

        let repo_a = svc
            .register_with_options(
                &pool,
                &git,
                &dir_a.path().to_string_lossy(),
                Some("folder-a"),
                Some(RegisterRepoMode::Direct),
                None,
            )
            .await
            .expect("register direct folder a");
        let repo_b = svc
            .register_with_options(
                &pool,
                &git,
                &dir_b.path().to_string_lossy(),
                Some("folder-b"),
                Some(RegisterRepoMode::Direct),
                None,
            )
            .await
            .expect("register direct folder b");

        // Empty query returns initial suggested files without repo prefix in single-repo mode
        let empty_single = svc
            .search_files(
                &cache,
                std::slice::from_ref(&repo_a),
                &super::super::file_search::SearchQuery {
                    q: "".to_string(),
                    mode: super::super::file_search::SearchMode::TaskForm,
                },
            )
            .await
            .expect("empty query single repo");
        assert!(empty_single.iter().any(|r| r.path == "README.md"));
        assert!(empty_single.iter().any(|r| r.path == "src/main.py"));
        assert!(!empty_single.iter().any(|r| r.path.contains(".venv")));
        assert!(!empty_single.iter().any(|r| r.path.contains("ignored.log")));
        assert!(
            empty_single
                .iter()
                .all(|r| !r.path.starts_with(&format!("{}/", repo_a.name)))
        );

        // Multi-repo search keeps `<repo_name>/` prefix
        let multi = svc
            .search_files(
                &cache,
                &[repo_a.clone(), repo_b.clone()],
                &super::super::file_search::SearchQuery {
                    q: "index.ts".to_string(),
                    mode: super::super::file_search::SearchMode::TaskForm,
                },
            )
            .await
            .expect("multi repo search");
        assert!(
            multi
                .iter()
                .any(|r| r.path == format!("{}/app/index.ts", repo_b.name))
        );
    }
}
