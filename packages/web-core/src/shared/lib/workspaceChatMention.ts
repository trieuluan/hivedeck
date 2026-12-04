export interface NormalizeWorkspacePathOptions {
  singleRepoName?: string | null;
  defaultWorkingDir?: string | null;
}

export interface FormatWorkspaceMentionOptions
  extends NormalizeWorkspacePathOptions {
  lineStart?: number;
  lineEnd?: number;
}

function stripLeadingDotsAndSlashes(value: string): string {
  let clean = value.replace(/\\/g, '/').trim().replace(/^@+/, '');
  while (clean.startsWith('./')) {
    clean = clean.slice(2);
  }
  return clean.replace(/^\/+/, '');
}

/**
 * Normalizes a workspace file path so it matches the coding agent's effective
 * `working_dir` (`Session::resolve_agent_working_dir` strips single-repo prefix
 * and optional `default_working_dir` subdir).
 */
export function normalizeWorkspaceRelativeFilePath(
  rawPath: string,
  opts?: NormalizeWorkspacePathOptions
): string {
  let clean = stripLeadingDotsAndSlashes(rawPath);
  if (!clean) return '';

  const singleRepo = opts?.singleRepoName?.trim().replace(/^\/+|\/+$/g, '');
  if (singleRepo && clean.startsWith(`${singleRepo}/`)) {
    clean = clean.slice(singleRepo.length + 1);
  }

  const workingDir = opts?.defaultWorkingDir?.trim().replace(/^\/+|\/+$/g, '');
  if (workingDir && clean.startsWith(`${workingDir}/`)) {
    clean = clean.slice(workingDir.length + 1);
  }

  return clean;
}

/**
 * Formats a normalized `@path` (with optional `#Lstart-Lend`) wrapped in inline
 * code backticks so spaces and Unicode filenames never split in Markdown/chat.
 */
export function formatWorkspaceChatFileMention(
  rawPath: string,
  opts?: FormatWorkspaceMentionOptions
): string {
  const normalizedPath = normalizeWorkspaceRelativeFilePath(rawPath, opts);
  if (!normalizedPath) return '';

  const start =
    typeof opts?.lineStart === 'number' &&
    Number.isFinite(opts.lineStart) &&
    opts.lineStart > 0
      ? Math.trunc(opts.lineStart)
      : undefined;
  const end =
    typeof opts?.lineEnd === 'number' &&
    Number.isFinite(opts.lineEnd) &&
    opts.lineEnd > 0
      ? Math.trunc(opts.lineEnd)
      : undefined;

  const lineSuffix = start
    ? `#L${start}${end && end > start ? `-L${end}` : ''}`
    : '';

  return `@[file:${normalizedPath}${lineSuffix}] `;
}
