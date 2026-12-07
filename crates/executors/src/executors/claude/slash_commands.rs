use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    process::Stdio,
    sync::OnceLock,
    time::Duration,
};

use convert_case::{Case, Casing};
use tokio::{
    fs,
    io::{AsyncBufReadExt, BufReader},
    process::Command,
};
use workspace_utils::command_ext::GroupSpawnNoWindowExt;

use super::{ClaudeCode, ClaudeJson, ClaudePlugin, base_command};
use crate::{
    command::{CommandBuildError, CommandBuilder, apply_overrides},
    env::{ExecutionEnv, RepoContext},
    executors::{ExecutorError, SlashCommandDescription},
    model_selector::AgentInfo,
};

const SLASH_COMMANDS_DISCOVERY_TIMEOUT: Duration = Duration::from_secs(120);

impl ClaudeCode {
    fn unquote_yaml_scalar(raw: &str) -> String {
        let mut s = raw.trim().to_string();
        if s.len() >= 2
            && ((s.starts_with('"') && s.ends_with('"'))
                || (s.starts_with('\'') && s.ends_with('\'')))
        {
            s = s[1..s.len() - 1].to_string();
        } else if s.starts_with('"') || s.starts_with('\'') {
            let q = s.chars().next().unwrap_or('"');
            if !s[1..].contains(q) {
                s = s[1..].to_string();
            }
        }
        s = s.replace("\\\"", "\"").replace("\\'", "'");
        s.split_whitespace().collect::<Vec<_>>().join(" ")
    }

    fn extract_description(content: &str) -> Option<String> {
        let content = content.trim_start_matches('\u{feff}');
        if !content.starts_with("---") {
            return None;
        }

        let after_open = &content[3..];
        let end = after_open
            .find("\n---")
            .or_else(|| after_open.find("\r\n---"))
            .or_else(|| after_open.find("---"))?;
        let frontmatter = &after_open[..end];
        let lines: Vec<&str> = frontmatter.lines().collect();

        for (idx, line) in lines.iter().enumerate() {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("description:") {
                let rest_trimmed = rest.trim();
                if matches!(rest_trimmed, "" | "|" | "|-" | "|+" | ">" | ">-" | ">+") {
                    let mut collected = Vec::new();
                    for next in &lines[idx + 1..] {
                        if next.trim().is_empty() {
                            if !collected.is_empty() {
                                break;
                            }
                            continue;
                        }
                        if next.starts_with(' ') || next.starts_with('\t') {
                            collected.push(next.trim());
                        } else {
                            break;
                        }
                    }
                    let joined = Self::unquote_yaml_scalar(&collected.join(" "));
                    if !joined.is_empty() {
                        return Some(joined);
                    }
                    continue;
                }
                let cleaned = Self::unquote_yaml_scalar(rest_trimmed);
                if !cleaned.is_empty() {
                    return Some(cleaned);
                }
            }
        }
        None
    }

    fn make_key(prefix: &Option<String>, name: &str) -> String {
        prefix
            .as_ref()
            .map(|p| format!("{}:{}", p, name))
            .unwrap_or_else(|| name.to_string())
    }

    async fn try_read_description(path: &Path) -> Option<String> {
        match fs::read_to_string(path).await {
            Ok(content) => Self::extract_description(&content).or_else(|| {
                tracing::warn!("Failed to read frontmatter description from {:?}", path);
                None
            }),
            Err(e) => {
                tracing::error!("Failed to read file {:?}: {}", path, e);
                None
            }
        }
    }

    async fn scan_dir(
        dir: &Path,
        prefix: &Option<String>,
        get_entry: fn(&Path) -> Option<(&str, PathBuf)>,
    ) -> HashMap<String, String> {
        let mut result = HashMap::new();
        if let Ok(mut entries) = fs::read_dir(dir).await {
            while let Ok(Some(entry)) = entries.next_entry().await {
                if let Some((name, desc_path)) = get_entry(&entry.path())
                    && let Some(desc) = Self::try_read_description(&desc_path).await
                {
                    result.insert(Self::make_key(prefix, name), desc);
                }
            }
        }
        result
    }

    async fn scan_base_path(base_path: &Path, prefix: Option<String>) -> HashMap<String, String> {
        let mut descriptions = HashMap::new();

        descriptions.extend(
            Self::scan_dir(&base_path.join("commands"), &prefix, |path| {
                path.extension()
                    .is_some_and(|ext| ext == "md")
                    .then(|| {
                        let name = path.file_stem()?.to_str()?;
                        Some((name, path.to_path_buf()))
                    })
                    .flatten()
            })
            .await,
        );

        descriptions.extend(
            Self::scan_dir(&base_path.join("skills"), &prefix, |path| {
                path.is_dir()
                    .then(|| {
                        let name = path.file_name()?.to_str()?;
                        let skill_md = path.join("SKILL.md");
                        skill_md.exists().then_some((name, skill_md))
                    })
                    .flatten()
            })
            .await,
        );

        // Also inspect bundled skill packs inside `skills/<bundle>/(commands|skills)`
        // (e.g. `~/.claude/skills/superset/commands/superset-automation.md`).
        if prefix.is_none()
            && let Ok(mut entries) = fs::read_dir(base_path.join("skills")).await
        {
            while let Ok(Some(entry)) = entries.next_entry().await {
                let sub = entry.path();
                if !sub.is_dir() || sub.join("SKILL.md").exists() {
                    continue;
                }
                let Some(bundle_name) = sub.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if !sub.join("commands").is_dir() && !sub.join("skills").is_dir() {
                    continue;
                }
                descriptions.extend(Self::scan_subpack(&sub, Some(bundle_name.to_string())).await);
                descriptions.extend(Self::scan_subpack(&sub, None).await);
            }
        }

        descriptions
    }

    async fn scan_subpack(base_path: &Path, prefix: Option<String>) -> HashMap<String, String> {
        let mut descriptions = HashMap::new();
        descriptions.extend(
            Self::scan_dir(&base_path.join("commands"), &prefix, |path| {
                path.extension()
                    .is_some_and(|ext| ext == "md")
                    .then(|| {
                        let name = path.file_stem()?.to_str()?;
                        Some((name, path.to_path_buf()))
                    })
                    .flatten()
            })
            .await,
        );
        descriptions.extend(
            Self::scan_dir(&base_path.join("skills"), &prefix, |path| {
                path.is_dir()
                    .then(|| {
                        let name = path.file_name()?.to_str()?;
                        let skill_md = path.join("SKILL.md");
                        skill_md.exists().then_some((name, skill_md))
                    })
                    .flatten()
            })
            .await,
        );
        descriptions
    }

    pub async fn discover_custom_command_descriptions(
        current_dir: &Path,
        plugins: &[ClaudePlugin],
    ) -> HashMap<String, String> {
        let mut descriptions = HashMap::new();

        // Shared agent skills (lowest precedence; `.claude` overrides if duplicated)
        if let Some(home) = dirs::home_dir() {
            descriptions.extend(Self::scan_base_path(&home.join(".agents"), None).await);
        }
        descriptions.extend(Self::scan_base_path(&current_dir.join(".agents"), None).await);

        // Global `.claude`
        if let Some(home) = dirs::home_dir() {
            descriptions.extend(Self::scan_base_path(&home.join(".claude"), None).await);
        }

        // Project `.claude`
        descriptions.extend(Self::scan_base_path(&current_dir.join(".claude"), None).await);

        // Plugins
        for plugin in plugins {
            descriptions
                .extend(Self::scan_base_path(&plugin.path, Some(plugin.name.clone())).await);
            descriptions.extend(
                Self::scan_base_path(&plugin.path.join(".claude"), Some(plugin.name.clone())).await,
            );
        }

        descriptions
    }

    pub(super) fn known_command_description(name: &str) -> Option<&'static str> {
        let lower = name.trim().to_ascii_lowercase();
        match lower.as_str() {
            "update-config" => {
                Some("Update Claude Code configuration, settings, or permission rules")
            }
            "doctor" => Some("Check Claude Code installation health, auth, and MCP status"),
            "clear" => Some("Clear current conversation history and start fresh"),
            "memory" => Some("Open or edit CLAUDE.md project and user memory files"),
            "mcp" => Some("Inspect and manage connected MCP servers"),
            "status" => Some("Show current session, account, model, and workspace status"),
            "model" => Some("Switch the active AI model for this session"),
            "permissions" => Some("Inspect or modify allowed/denied tool permissions"),
            "help" => Some("Show available commands and usage help"),
            "simplify" => Some("Review changed code for clarity, reuse, and efficiency"),
            "loop" => Some("Run a prompt or check repeatedly on a schedule"),
            "debug" => Some("Inspect session logs and troubleshoot the current issue"),
            "batch" => Some("Orchestrate parallel code changes across multiple worktrees"),
            "schedule" => Some("Manage scheduled background remote agent triggers"),
            "claude-api" => Some("Guidance for building applications with the Claude API & SDKs"),
            "keybindings-help" => Some("Show or customize Claude Code keyboard shortcuts"),
            "design" => Some("Create, critique, polish, or redesign UI components and screens"),
            "design-sync" => Some("Synchronize design tokens, components, and UI specs"),
            "dataviz" => Some("Build charts, data visualizations, and analytical dashboards"),
            _ => None,
        }
    }

    pub(super) fn hardcoded_slash_commands() -> Vec<SlashCommandDescription> {
        static KNOWN_SLASH_COMMANDS: OnceLock<Vec<SlashCommandDescription>> = OnceLock::new();
        KNOWN_SLASH_COMMANDS.get_or_init(|| {
            vec![
                SlashCommandDescription {
                    name: "compact".to_string(),
                    description: Some(
                        "Clear conversation history but keep a summary in context. Optional: /compact [instructions for summarization]"
                            .to_string(),
                    ),
                },
                SlashCommandDescription {
                    name: "review".to_string(),
                    description: Some("Review a pull request".to_string()),
                },
                SlashCommandDescription {
                    name: "security-review".to_string(),
                    description: Some(
                        "Complete a security review of the pending changes on the current branch"
                            .to_string(),
                    ),
                },
                SlashCommandDescription {
                    name: "init".to_string(),
                    description: Some(
                        "Initialize a new CLAUDE.md file with codebase documentation".to_string(),
                    ),
                },
                SlashCommandDescription {
                    name: "pr-comments".to_string(),
                    description: Some("Get comments from a GitHub pull request".to_string()),
                },
                SlashCommandDescription {
                    name: "context".to_string(),
                    description: Some(
                        "Visualize current context usage as a colored grid".to_string(),
                    ),
                },
                SlashCommandDescription {
                    name: "cost".to_string(),
                    description: Some(
                        "Show the total cost and duration of the current session".to_string(),
                    ),
                },
                SlashCommandDescription {
                    name: "release-notes".to_string(),
                    description: Some("View release notes".to_string()),
                },
            ]
        }).clone()
    }

    async fn build_slash_commands_discovery_command_builder(
        &self,
    ) -> Result<CommandBuilder, CommandBuildError> {
        let mut builder =
            CommandBuilder::new(base_command(self.claude_code_router.unwrap_or(false)))
                .params(["-p"]);

        builder = builder.extend_params([
            "--verbose",
            "--output-format=stream-json",
            "--max-turns",
            "1",
            "--",
            "/",
        ]);

        apply_overrides(builder, &self.cmd)
    }

    async fn discover_available_command_and_plugins(
        &self,
        current_dir: &Path,
    ) -> Result<(Vec<String>, Vec<ClaudePlugin>, Vec<String>), ExecutorError> {
        let command_builder = self
            .build_slash_commands_discovery_command_builder()
            .await?;
        let command_parts = command_builder.build_initial()?;
        let (program_path, args) = command_parts.into_resolved().await?;

        let mut command = Command::new(program_path);
        command
            .kill_on_drop(true)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .current_dir(current_dir)
            .args(&args);

        ExecutionEnv::new(RepoContext::default(), false, String::new())
            .with_profile(&self.cmd)
            .apply_to_command(&mut command);

        if self.disable_api_key.unwrap_or(false) {
            command.env_remove("ANTHROPIC_API_KEY");
        }

        let mut child = command.group_spawn_no_window()?;
        let stdout = child.inner().stdout.take().ok_or_else(|| {
            ExecutorError::Io(std::io::Error::other("Claude Code missing stdout"))
        })?;

        let mut lines = BufReader::new(stdout).lines();

        let mut discovered: Option<(Vec<String>, Vec<ClaudePlugin>, Vec<String>)> = None;
        let discovery = async {
            while let Some(line) = lines.next_line().await.map_err(ExecutorError::Io)? {
                if let Ok(json) = serde_json::from_str::<ClaudeJson>(&line)
                    && let ClaudeJson::System {
                        subtype,
                        slash_commands,
                        plugins,
                        agents,
                        ..
                    } = &json
                    && matches!(subtype.as_deref(), Some("init"))
                {
                    discovered = Some((slash_commands.clone(), plugins.clone(), agents.clone()));
                    break;
                }
            }

            Ok::<(), ExecutorError>(())
        };

        let res = tokio::time::timeout(SLASH_COMMANDS_DISCOVERY_TIMEOUT, discovery).await;
        let _ = child.kill().await;

        let result = match res {
            Ok(Ok(())) => discovered.unwrap_or_else(|| (vec![], vec![], vec![])),
            Ok(Err(e)) => return Err(e),
            Err(_) => {
                return Err(ExecutorError::Io(std::io::Error::other(
                    "Timed out discovering Claude Code slash commands",
                )));
            }
        };

        Ok(result)
    }

    pub async fn discover_agents_and_slash_commands_initial(
        &self,
        current_dir: &Path,
    ) -> Result<
        (
            Vec<AgentInfo>,
            Vec<SlashCommandDescription>,
            Vec<ClaudePlugin>,
        ),
        ExecutorError,
    > {
        let (names, plugins, agents) = self
            .discover_available_command_and_plugins(current_dir)
            .await?;

        let agent_options = Self::map_discovered_agents(agents);

        let builtin: HashSet<String> = Self::hardcoded_slash_commands()
            .iter()
            .map(|c| c.name.clone())
            .collect();

        let mut seen = HashSet::new();
        let slash_commands: Vec<SlashCommandDescription> = names
            .into_iter()
            .filter(|name| !name.is_empty() && !builtin.contains(name) && seen.insert(name.clone()))
            .map(|name| SlashCommandDescription {
                name,
                description: None,
            })
            .collect();

        Ok((agent_options, slash_commands, plugins))
    }

    pub async fn fill_slash_command_descriptions(
        current_dir: &Path,
        plugins: &[ClaudePlugin],
        slash_commands: &[SlashCommandDescription],
    ) -> Vec<SlashCommandDescription> {
        let descriptions = Self::discover_custom_command_descriptions(current_dir, plugins).await;

        slash_commands
            .iter()
            .map(|cmd| SlashCommandDescription {
                name: cmd.name.clone(),
                description: descriptions
                    .get(&cmd.name)
                    .cloned()
                    .or_else(|| cmd.description.clone())
                    .or_else(|| Self::known_command_description(&cmd.name).map(str::to_string)),
            })
            .collect()
    }

    fn map_discovered_agents(agents: Vec<String>) -> Vec<AgentInfo> {
        let mut seen = HashSet::new();

        agents
            .into_iter()
            .filter(|name| name != "statusline-setup")
            .filter_map(|name| {
                let option = AgentInfo {
                    id: name.clone(),
                    label: Self::format_agent_label(&name),
                    description: None,
                    is_default: name == "general-purpose",
                };

                if option.id.trim().is_empty() || !seen.insert(option.id.clone()) {
                    return None;
                }
                Some(option)
            })
            .collect()
    }

    fn format_agent_label(raw: &str) -> String {
        let raw = raw.trim();

        if let Some((prefix, suffix)) = raw.split_once(':') {
            format!("{}: {}", prefix.trim(), suffix.to_case(Case::Title))
        } else {
            raw.to_case(Case::Title)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::ClaudeCode;

    #[test]
    fn extract_description_strips_yaml_quotes_and_escapes() {
        let raw = r#"---
description: "Manage a single Paradev automation: edit its prompt in $EDITOR, view \"recent\" runs."
argument-hint: "<id>"
---
Body text"#;
        assert_eq!(
            ClaudeCode::extract_description(raw).as_deref(),
            Some(
                "Manage a single Paradev automation: edit its prompt in $EDITOR, view \"recent\" runs."
            )
        );
    }

    #[test]
    fn extract_description_supports_multiline_block_scalar() {
        let raw = "---\nname: sample\ndescription: >\n  First line of summary\n  second line here.\nversion: 1.0\n---\n";
        assert_eq!(
            ClaudeCode::extract_description(raw).as_deref(),
            Some("First line of summary second line here.")
        );
    }

    #[test]
    fn known_command_description_covers_modern_claude_builtins() {
        assert!(ClaudeCode::known_command_description("update-config").is_some());
        assert!(ClaudeCode::known_command_description("design").is_some());
        assert!(ClaudeCode::known_command_description("design-sync").is_some());
        assert!(ClaudeCode::known_command_description("dataviz").is_some());
        assert!(ClaudeCode::known_command_description("non-existent-custom-xyz").is_none());
    }
}
