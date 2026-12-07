use std::path::Path;

use crate::logs::utils::shell_command_parsing::unwrap_shell_command;

pub const ROOT_SCAN_GUARDRAIL_GUIDANCE: &str = "Never run unbounded root-filesystem scans such as `find /` or `grep -r /` without `-maxdepth`; always scope searches to the workspace or specific target directories.";

const ROOT_SCAN_DENIAL_MESSAGE: &str = "Blocked unbounded root-filesystem scan (e.g. 'find /' without '-maxdepth'), which hangs macOS/Linux for >10m. Scope your search to the workspace directory, specific '~/.hivekanban/artifacts/...' paths, or pass '-maxdepth'.";

/// Inspect a shell command string and return a denial reason if it contains
/// an unbounded root-filesystem scan (such as `find /` without `-maxdepth` or
/// recursive `grep`/`rg` over `/`) that is prone to hanging the agent/subagent.
pub fn check_dangerous_hang_command(raw_command: &str) -> Option<String> {
    let unwrapped = unwrap_shell_command(raw_command).trim();
    if unwrapped.is_empty() {
        return None;
    }

    for segment in split_shell_segments(unwrapped) {
        let tokens = tokenize_segment(&segment);
        if tokens.is_empty() {
            continue;
        }
        let Some((cmd_idx, cmd_name)) = find_command_token(&tokens) else {
            continue;
        };
        let args = &tokens[cmd_idx + 1..];
        match cmd_name.as_str() {
            "find" if is_unbounded_find(args) => return Some(ROOT_SCAN_DENIAL_MESSAGE.to_string()),
            "grep" if is_unbounded_grep(args) => return Some(ROOT_SCAN_DENIAL_MESSAGE.to_string()),
            "rg" if is_unbounded_rg(args) => return Some(ROOT_SCAN_DENIAL_MESSAGE.to_string()),
            _ => {}
        }
    }

    None
}

fn split_shell_segments(cmd: &str) -> Vec<String> {
    let mut segments = Vec::new();
    let mut current = String::new();
    let mut chars = cmd.chars().peekable();
    let mut in_single = false;
    let mut in_double = false;
    let mut escaped = false;

    while let Some(c) = chars.next() {
        if escaped {
            current.push(c);
            escaped = false;
            continue;
        }
        if c == '\\' && !in_single {
            current.push(c);
            escaped = true;
            continue;
        }
        if c == '\'' && !in_double {
            in_single = !in_single;
            current.push(c);
            continue;
        }
        if c == '"' && !in_single {
            in_double = !in_double;
            current.push(c);
            continue;
        }
        if !in_single && !in_double {
            match c {
                ';' | '\n' => {
                    if !current.trim().is_empty() {
                        segments.push(std::mem::take(&mut current));
                    } else {
                        current.clear();
                    }
                    continue;
                }
                '|' => {
                    if chars.peek() == Some(&'|') {
                        chars.next();
                    }
                    if !current.trim().is_empty() {
                        segments.push(std::mem::take(&mut current));
                    } else {
                        current.clear();
                    }
                    continue;
                }
                '&' if chars.peek() == Some(&'&') => {
                    chars.next();
                    if !current.trim().is_empty() {
                        segments.push(std::mem::take(&mut current));
                    } else {
                        current.clear();
                    }
                    continue;
                }
                _ => {}
            }
        }
        current.push(c);
    }

    if !current.trim().is_empty() {
        segments.push(current);
    }
    segments
}

fn tokenize_segment(segment: &str) -> Vec<String> {
    let trimmed = segment.trim().trim_start_matches('(').trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let parsed: Vec<String> = shlex::Shlex::new(trimmed).collect();
    if parsed.is_empty() {
        trimmed
            .split_whitespace()
            .map(|s| s.trim_matches(|c| c == '"' || c == '\'').to_string())
            .collect()
    } else {
        parsed
    }
}

fn is_env_assignment(tok: &str) -> bool {
    let Some((key, _)) = tok.split_once('=') else {
        return false;
    };
    !key.is_empty()
        && !key.starts_with('-')
        && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn find_command_token(tokens: &[String]) -> Option<(usize, String)> {
    let mut i = 0;
    while i < tokens.len() {
        let tok = tokens[i].as_str();
        if tok == "(" || tok == "{" || is_env_assignment(tok) {
            i += 1;
            continue;
        }
        let base = Path::new(tok)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(tok)
            .to_ascii_lowercase();
        match base.as_str() {
            "sudo" | "env" | "command" | "nohup" | "nice" | "time" => {
                i += 1;
                while i < tokens.len() && tokens[i].starts_with('-') {
                    if matches!(tokens[i].as_str(), "-u" | "-g" | "-C" | "-n") {
                        i += 1;
                    }
                    i += 1;
                }
                continue;
            }
            _ => return Some((i, base)),
        }
    }
    None
}

fn is_root_path(arg: &str) -> bool {
    let cleaned = arg.trim().trim_matches(|c| c == '"' || c == '\'');
    matches!(cleaned, "/" | "//" | "/*")
}

fn is_unbounded_find(args: &[String]) -> bool {
    let has_maxdepth = args
        .iter()
        .any(|a| a == "-maxdepth" || a.starts_with("-maxdepth="));
    if has_maxdepth {
        return false;
    }

    let mut i = 0;
    let mut saw_path = false;
    while i < args.len() {
        let arg = args[i].as_str();
        if arg == "-f" {
            if let Some(next) = args.get(i + 1)
                && is_root_path(next)
            {
                return true;
            }
            saw_path = true;
            i += 2;
            continue;
        }
        // Leading BSD/GNU find options before paths (-H, -L, -P, -E, -s, -x, -d)
        if !saw_path && matches!(arg, "-H" | "-L" | "-P" | "-E" | "-s" | "-x" | "-d") {
            i += 1;
            continue;
        }
        if arg.starts_with('-') || arg == "(" || arg == "!" {
            break;
        }
        saw_path = true;
        if is_root_path(arg) {
            return true;
        }
        i += 1;
    }
    false
}

fn is_unbounded_grep(args: &[String]) -> bool {
    let mut is_recursive = false;
    let mut has_explicit_pattern = false;
    let mut positionals = Vec::new();
    let mut i = 0;

    while i < args.len() {
        let arg = args[i].as_str();
        if arg == "--" {
            positionals.extend(args[i + 1..].iter().map(String::as_str));
            break;
        }
        if arg == "--recursive" || arg == "--dereference-recursive" {
            is_recursive = true;
            i += 1;
            continue;
        }
        if arg == "-e" || arg == "--regexp" || arg == "-f" || arg == "--file" {
            has_explicit_pattern = true;
            i += 2;
            continue;
        }
        if arg.starts_with("-e") || arg.starts_with("--regexp=") || arg.starts_with("-f") {
            has_explicit_pattern = true;
            i += 1;
            continue;
        }
        if arg.starts_with('-') && arg != "-" {
            if !arg.starts_with("--") && (arg.contains('r') || arg.contains('R')) {
                is_recursive = true;
            }
            if matches!(
                arg,
                "-m" | "--max-count"
                    | "-A"
                    | "-B"
                    | "-C"
                    | "--include"
                    | "--exclude"
                    | "--exclude-dir"
            ) {
                i += 2;
                continue;
            }
            i += 1;
            continue;
        }
        positionals.push(arg);
        i += 1;
    }

    if !is_recursive {
        return false;
    }

    let path_candidates = if has_explicit_pattern {
        &positionals[..]
    } else if positionals.len() > 1 {
        &positionals[1..]
    } else {
        &[]
    };
    path_candidates.iter().any(|p| is_root_path(p))
}

fn is_unbounded_rg(args: &[String]) -> bool {
    let mut has_maxdepth = false;
    let mut has_explicit_pattern = false;
    let mut positionals = Vec::new();
    let mut i = 0;

    while i < args.len() {
        let arg = args[i].as_str();
        if arg == "--" {
            positionals.extend(args[i + 1..].iter().map(String::as_str));
            break;
        }
        if arg == "--max-depth" || arg.starts_with("--max-depth=") {
            has_maxdepth = true;
            if arg == "--max-depth" {
                i += 2;
                continue;
            }
            i += 1;
            continue;
        }
        if arg == "-e" || arg == "--regexp" || arg == "-f" || arg == "--file" {
            has_explicit_pattern = true;
            i += 2;
            continue;
        }
        if arg.starts_with("-e") || arg.starts_with("--regexp=") || arg.starts_with("-f") {
            has_explicit_pattern = true;
            i += 1;
            continue;
        }
        if arg.starts_with('-') && arg != "-" {
            if matches!(
                arg,
                "-g" | "--glob"
                    | "-t"
                    | "--type"
                    | "-T"
                    | "--type-not"
                    | "-A"
                    | "-B"
                    | "-C"
                    | "-m"
                    | "--max-count"
                    | "-d"
            ) {
                if arg == "-d" {
                    has_maxdepth = true;
                }
                i += 2;
                continue;
            }
            i += 1;
            continue;
        }
        positionals.push(arg);
        i += 1;
    }

    if has_maxdepth {
        return false;
    }

    let path_candidates = if has_explicit_pattern {
        &positionals[..]
    } else if positionals.len() > 1 {
        &positionals[1..]
    } else {
        &[]
    };
    path_candidates.iter().any(|p| is_root_path(p))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_unbounded_find_root() {
        let cmd = "git log -3 --stat | head -40; find / -iname '*mockup*' -not -path '*/node_modules/*' -not -path '/System/*' 2>/dev/null | head; ls /tmp | head -30";
        assert!(check_dangerous_hang_command(cmd).is_some());
    }

    #[test]
    fn blocks_wrapped_and_chained_root_scans() {
        assert!(check_dangerous_hang_command("zsh -lc 'git log -3; find / -name foo'").is_some());
        assert!(check_dangerous_hang_command("find -L / -name foo").is_some());
        assert!(check_dangerous_hang_command("rg mockup /").is_some());
        assert!(check_dangerous_hang_command("grep -rn mockup /").is_some());
    }

    #[test]
    fn allows_scoped_and_bounded_searches() {
        assert!(check_dangerous_hang_command("find . -iname '*mockup*'").is_none());
        assert!(check_dangerous_hang_command("find /tmp -name '*.log'").is_none());
        assert!(
            check_dangerous_hang_command("find /Users/louis/.hivekanban -name '*.md'").is_none()
        );
        assert!(check_dangerous_hang_command("find / -maxdepth 2 -name 'Applications'").is_none());
        assert!(check_dangerous_hang_command("rg / src/").is_none());
        assert!(check_dangerous_hang_command("rg --max-depth 2 mockup /").is_none());
        assert!(check_dangerous_hang_command("echo 'find / -name foo'").is_none());
    }
}
