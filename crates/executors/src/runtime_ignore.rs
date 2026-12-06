use std::{
    collections::HashSet,
    path::{Path, PathBuf},
    process::Command,
};

use strum::IntoEnumIterator;

use crate::executors::BaseCodingAgent;

const HIVEDECK_EXCLUDES_HEADER: &str = "# HiveDeck dynamic CLI runtime excludes";
const UNIVERSAL_RUNTIME_GLOBS: [&str; 4] = [
    "**/worktrees/agent-*",
    ".codemap/",
    ".codegraph/",
    ".target-isolated/",
];

/// Aggregate all CLI executor ephemeral paths and universal nested-worktree globs.
pub fn all_runtime_ephemeral_globs() -> Vec<&'static str> {
    let mut seen = HashSet::new();
    let mut globs = Vec::new();

    for agent in BaseCodingAgent::iter() {
        for &pattern in agent.runtime_ephemeral_globs() {
            if seen.insert(pattern) {
                globs.push(pattern);
            }
        }
    }
    for &pattern in &UNIVERSAL_RUNTIME_GLOBS {
        if seen.insert(pattern) {
            globs.push(pattern);
        }
    }

    globs
}

fn sync_ignore_file_lines(ignore_path: &Path, patterns: &[&str]) {
    let existing = std::fs::read_to_string(ignore_path).unwrap_or_default();
    let existing_lines: HashSet<&str> = existing.lines().map(str::trim).collect();
    let missing: Vec<&str> = patterns
        .iter()
        .copied()
        .filter(|pattern| !existing_lines.contains(pattern.trim()))
        .collect();

    if missing.is_empty() {
        return;
    }

    let has_header = existing_lines.contains(HIVEDECK_EXCLUDES_HEADER);
    if let Some(parent) = ignore_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }

    let mut updated = existing;
    if !updated.is_empty() && !updated.ends_with('\n') {
        updated.push('\n');
    }
    if !has_header {
        if !updated.is_empty() {
            updated.push('\n');
        }
        updated.push_str(HIVEDECK_EXCLUDES_HEADER);
        updated.push('\n');
    }
    for pattern in missing {
        updated.push_str(pattern);
        updated.push('\n');
    }
    let _ = std::fs::write(ignore_path, updated);
}

/// Synchronize dynamic CLI runtime exclude globs into `<git-common-dir>/info/exclude`
/// so neither main checkouts nor linked worktrees stage or index ephemeral subagent dirs.
pub fn sync_git_info_exclude(repo_or_worktree_dir: &Path) {
    if !repo_or_worktree_dir.exists() {
        return;
    }
    let Ok(output) = Command::new("git")
        .args(["rev-parse", "--git-path", "info/exclude"])
        .current_dir(repo_or_worktree_dir)
        .output()
    else {
        return;
    };
    if !output.status.success() {
        return;
    }

    let rel_or_abs = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if rel_or_abs.is_empty() {
        return;
    }
    let exclude_path = {
        let p = Path::new(&rel_or_abs);
        if p.is_absolute() {
            p.to_path_buf()
        } else {
            repo_or_worktree_dir.join(p)
        }
    };

    let globs = all_runtime_ephemeral_globs();
    sync_ignore_file_lines(&exclude_path, &globs);
}

/// Synchronize dynamic runtime `.ignore` for non-git wrapper / Direct Folder directories
/// so search tools (`rg`, `fd`, `codemap`) skip nested ephemeral directories cleanly.
pub fn sync_container_ignore_file(container_dir: &Path) {
    if !container_dir.exists() || container_dir.join(".git").exists() {
        return;
    }
    let globs = all_runtime_ephemeral_globs();
    sync_ignore_file_lines(&container_dir.join(".ignore"), &globs);
}

fn nested_worktree_parent_dirs() -> Vec<String> {
    let mut dirs = Vec::new();
    let mut seen = HashSet::new();
    for glob in all_runtime_ephemeral_globs() {
        if let Some(trimmed) = glob.strip_suffix('/')
            && trimmed.ends_with("/worktrees")
            && !trimmed.contains('*')
            && seen.insert(trimmed)
        {
            dirs.push(trimmed.to_string());
        }
    }
    dirs
}

/// Safely remove clean, linked subagent worktrees inside nested `.<cli>/worktrees/*`
/// directories and prune stale `.git/worktrees/*` metadata. Never touches dirty worktrees.
pub fn prune_orphan_nested_worktrees(repo_or_worktree_dir: &Path) {
    if !repo_or_worktree_dir.join(".git").exists() {
        return;
    }

    let mut touched_any = false;
    for rel_parent in nested_worktree_parent_dirs() {
        let parent_dir: PathBuf = repo_or_worktree_dir.join(&rel_parent);
        if !parent_dir.is_dir() {
            continue;
        }
        touched_any = true;

        let Ok(read_dir) = std::fs::read_dir(&parent_dir) else {
            continue;
        };
        for entry in read_dir.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if !ft.is_dir() || ft.is_symlink() {
                continue;
            }
            let entry_path = entry.path();
            if !entry_path.join(".git").is_file() {
                continue;
            }

            let Ok(status_out) = Command::new("git")
                .args(["status", "--porcelain"])
                .current_dir(&entry_path)
                .output()
            else {
                continue;
            };
            if !status_out.status.success() || !status_out.stdout.is_empty() {
                continue;
            }

            let _ = Command::new("git")
                .arg("worktree")
                .arg("remove")
                .arg(&entry_path)
                .current_dir(repo_or_worktree_dir)
                .output();
        }
    }

    if touched_any {
        let _ = Command::new("git")
            .args(["worktree", "prune"])
            .current_dir(repo_or_worktree_dir)
            .output();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn git(dir: &Path, args: &[&str]) -> std::process::Output {
        Command::new("git")
            .args(args)
            .current_dir(dir)
            .output()
            .expect("git command should run")
    }

    #[test]
    fn all_globs_include_executor_and_universal_patterns_without_blocking_tracked_skills() {
        let globs = all_runtime_ephemeral_globs();
        for required in [
            ".claude/worktrees/",
            ".cursor/worktrees/",
            "**/worktrees/agent-*",
            ".codemap/",
            ".agents/mcp_config.json",
        ] {
            assert!(
                globs.contains(&required),
                "expected '{required}' in runtime ephemeral globs: {globs:?}"
            );
        }
        assert!(!globs.contains(&".claude/"));
        assert!(!globs.contains(&".claude/skills/"));
    }

    #[test]
    fn sync_git_info_exclude_applies_across_main_repo_and_linked_worktree() {
        let tmp = tempfile::TempDir::new().unwrap();
        let repo = tmp.path().join("repo");
        std::fs::create_dir_all(&repo).unwrap();

        assert!(git(&repo, &["init"]).status.success());
        std::fs::write(repo.join("README.md"), "hello\n").unwrap();
        assert!(git(&repo, &["add", "."]).status.success());
        assert!(
            git(
                &repo,
                &[
                    "-c",
                    "user.name=Test",
                    "-c",
                    "user.email=test@example.com",
                    "commit",
                    "-m",
                    "init",
                ],
            )
            .status
            .success()
        );

        let exclude_path = repo.join(".git/info/exclude");
        std::fs::create_dir_all(exclude_path.parent().unwrap()).unwrap();
        std::fs::write(&exclude_path, "# custom rule\n*.tmp\n").unwrap();

        let wt = tmp.path().join("wt-1");
        assert!(
            git(
                &repo,
                &[
                    "worktree",
                    "add",
                    "-b",
                    "feat/test",
                    wt.to_string_lossy().as_ref(),
                ],
            )
            .status
            .success()
        );

        std::fs::create_dir_all(wt.join(".claude/skills/demo")).unwrap();
        std::fs::write(wt.join(".claude/skills/demo/SKILL.md"), "# skill\n").unwrap();
        std::fs::create_dir_all(wt.join(".claude/worktrees/agent-abc")).unwrap();
        std::fs::write(wt.join(".claude/worktrees/agent-abc/dummy.txt"), "noise\n").unwrap();

        sync_git_info_exclude(&wt);
        // Idempotent second run
        sync_git_info_exclude(&repo);

        assert!(
            git(&wt, &["check-ignore", ".claude/worktrees/agent-abc"])
                .status
                .success()
        );
        assert!(
            !git(&wt, &["check-ignore", ".claude/skills/demo/SKILL.md"])
                .status
                .success()
        );

        let status =
            String::from_utf8_lossy(&git(&wt, &["status", "--porcelain"]).stdout).into_owned();
        assert!(
            status.contains(".claude/"),
            "tracked skills folder under .claude/ should remain visible: {status}"
        );
        assert!(
            !status.contains("worktrees/agent-abc"),
            "nested agent worktree must be excluded: {status}"
        );

        let exclude_contents = std::fs::read_to_string(&exclude_path).unwrap();
        assert!(exclude_contents.contains("*.tmp"));
        assert_eq!(
            exclude_contents.matches(HIVEDECK_EXCLUDES_HEADER).count(),
            1
        );
    }

    #[test]
    fn sync_container_ignore_file_writes_only_in_non_git_container_dirs() {
        let tmp = tempfile::TempDir::new().unwrap();
        let wrapper = tmp.path().join("wrapper");
        std::fs::create_dir_all(&wrapper).unwrap();

        sync_container_ignore_file(&wrapper);
        let ignore_file = wrapper.join(".ignore");
        assert!(ignore_file.is_file());
        let content = std::fs::read_to_string(&ignore_file).unwrap();
        assert!(content.contains(".claude/worktrees/"));
        assert!(content.contains("**/worktrees/agent-*"));

        let git_dir = tmp.path().join("git-repo");
        std::fs::create_dir_all(git_dir.join(".git")).unwrap();
        sync_container_ignore_file(&git_dir);
        assert!(!git_dir.join(".ignore").exists());
    }

    #[test]
    fn prune_orphan_nested_worktrees_removes_clean_and_preserves_dirty() {
        let tmp = tempfile::TempDir::new().unwrap();
        let repo = tmp.path().join("repo");
        std::fs::create_dir_all(&repo).unwrap();

        assert!(git(&repo, &["init"]).status.success());
        std::fs::write(repo.join("README.md"), "hello\n").unwrap();
        assert!(git(&repo, &["add", "."]).status.success());
        assert!(
            git(
                &repo,
                &[
                    "-c",
                    "user.name=Test",
                    "-c",
                    "user.email=test@example.com",
                    "commit",
                    "-m",
                    "init",
                ],
            )
            .status
            .success()
        );

        sync_git_info_exclude(&repo);

        let clean_wt = repo.join(".claude/worktrees/agent-clean");
        let dirty_wt = repo.join(".claude/worktrees/agent-dirty");
        assert!(
            git(
                &repo,
                &[
                    "worktree",
                    "add",
                    "-b",
                    "agent/clean",
                    clean_wt.to_string_lossy().as_ref(),
                ],
            )
            .status
            .success()
        );
        assert!(
            git(
                &repo,
                &[
                    "worktree",
                    "add",
                    "-b",
                    "agent/dirty",
                    dirty_wt.to_string_lossy().as_ref(),
                ],
            )
            .status
            .success()
        );

        std::fs::write(dirty_wt.join("uncommitted.txt"), "keep me\n").unwrap();

        prune_orphan_nested_worktrees(&repo);

        assert!(
            !clean_wt.exists(),
            "clean nested worktree should be removed"
        );
        assert!(
            dirty_wt.join("uncommitted.txt").is_file(),
            "dirty nested worktree and its changes must be preserved"
        );

        let wt_list =
            String::from_utf8_lossy(&git(&repo, &["worktree", "list"]).stdout).into_owned();
        assert!(!wt_list.contains("agent-clean"));
        assert!(wt_list.contains("agent-dirty"));
    }
}
