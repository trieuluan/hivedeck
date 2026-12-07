import { useQuery } from '@tanstack/react-query';
import { makeLocalApiRequest } from '@/shared/lib/localApiTransport';

export interface InlineCodeFileCandidate {
  path: string;
  isAbsolute: boolean;
  hasSlash: boolean;
  hasWhitespace: boolean;
  lineStart?: number;
  lineEnd?: number;
}

export interface WorkspaceFileLookup {
  files: string[];
  exactSet: Set<string>;
  byBasename: Map<string, string[]>;
}

const EXTENSIONLESS_FILE_NAMES = new Set([
  'Dockerfile',
  'Makefile',
  'Procfile',
  'Justfile',
  'Jenkinsfile',
  'Vagrantfile',
  'Gemfile',
  'Podfile',
]);

const GLOB_OR_SHELL_CHAR_RE = /[*?[\]{}<>$|;&()!'"`\\]/;
const SCHEME_URL_RE =
  /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:\/\/|(?:mailto|javascript|data|vbscript|about|blob|artifact):)/i;
const HASH_LINE_RE = /#L(\d+)(?:-L?(\d+))?$/i;
const COLON_LINE_RE = /:(\d+)(?::\d+)?$/;
const HIVEKANBAN_ABS_DIR_RE = /\/\.(?:hivekanban|hivedeck)(?:-dev)?\//;

/**
 * Layer 1 syntax pre-filter for inline `<code>` spans in chat markdown.
 * Rejects URLs, CLI flags, globs/wildcards, ellipses, directories, and
 * non-file tokens while extracting optional `#Lstart-Lend` or `:line:col`.
 */
export function parseInlineCodeFileCandidate(
  raw: string
): InlineCodeFileCandidate | null {
  let text = raw.trim();
  if (!text || text.length > 512 || /[\r\n\t]/.test(text)) return null;
  if (
    SCHEME_URL_RE.test(text) ||
    text.startsWith('-') ||
    text.startsWith('~')
  ) {
    return null;
  }

  const fileMentionMatch = /^@\[file:([^\][\r\n]+)\]$/.exec(text);
  if (fileMentionMatch) {
    text = fileMentionMatch[1].trim();
  } else if (text.startsWith('@')) {
    text = text.slice(1).trim();
  }
  if (!text) return null;

  let lineStart: number | undefined;
  let lineEnd: number | undefined;

  const hashMatch = HASH_LINE_RE.exec(text);
  if (hashMatch) {
    lineStart = Number.parseInt(hashMatch[1], 10);
    lineEnd = hashMatch[2] ? Number.parseInt(hashMatch[2], 10) : undefined;
    text = text.slice(0, hashMatch.index);
  } else {
    const colonMatch = COLON_LINE_RE.exec(text);
    if (colonMatch) {
      lineStart = Number.parseInt(colonMatch[1], 10);
      text = text.slice(0, colonMatch.index);
    }
  }

  if (!text || text.endsWith('/') || text.endsWith('\\')) return null;
  if (
    GLOB_OR_SHELL_CHAR_RE.test(text) ||
    text.includes('...') ||
    text.includes('…')
  ) {
    return null;
  }

  while (text.startsWith('./')) {
    text = text.slice(2);
  }
  if (!text) return null;

  const isAbsolute = text.startsWith('/');
  const stripped = isAbsolute ? text.slice(1) : text;
  if (!stripped) return null;

  const segments = stripped.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    return null;
  }

  const lastSegment = segments[segments.length - 1];
  const dotIdx = lastSegment.lastIndexOf('.');
  const hasExtension = dotIdx > 0 && dotIdx < lastSegment.length - 1;
  if (!hasExtension && !EXTENSIONLESS_FILE_NAMES.has(lastSegment)) {
    return null;
  }

  return {
    path: text,
    isAbsolute,
    hasSlash: text.includes('/'),
    hasWhitespace: /\s/.test(text),
    ...(lineStart !== undefined && Number.isFinite(lineStart)
      ? { lineStart }
      : {}),
    ...(lineEnd !== undefined && Number.isFinite(lineEnd) ? { lineEnd } : {}),
  };
}

/**
 * Builds an O(1) lookup index from a workspace's relative file paths.
 */
export function buildWorkspaceFileLookup(files: string[]): WorkspaceFileLookup {
  const normalizedFiles: string[] = [];
  const exactSet = new Set<string>();
  const byBasename = new Map<string, string[]>();

  for (const rawFile of files) {
    let clean = rawFile.replace(/\\/g, '/').trim();
    while (clean.startsWith('./')) {
      clean = clean.slice(2);
    }
    clean = clean.replace(/^\/+/, '');
    if (!clean || exactSet.has(clean)) continue;

    normalizedFiles.push(clean);
    exactSet.add(clean);
    const lastSlash = clean.lastIndexOf('/');
    const basename = lastSlash >= 0 ? clean.slice(lastSlash + 1) : clean;
    const bucket = byBasename.get(basename);
    if (bucket) {
      bucket.push(clean);
    } else {
      byBasename.set(basename, [clean]);
    }
  }

  return { files: normalizedFiles, exactSet, byBasename };
}

function appendLineFragment(
  resolvedPath: string,
  candidate: InlineCodeFileCandidate
): string {
  if (candidate.lineStart === undefined) return resolvedPath;
  return `${resolvedPath}#L${candidate.lineStart}${
    candidate.lineEnd !== undefined ? `-L${candidate.lineEnd}` : ''
  }`;
}

/**
 * Layer 2 resolver: matches a syntax-valid candidate strictly against active
 * diffs, allowed `~/.hivekanban/` paths, or the real workspace file index.
 */
export function resolveInlineCodeFileTarget(
  raw: string,
  opts: {
    findMatchingDiffPath: (text: string) => string | null;
    lookup: WorkspaceFileLookup | null;
  }
): string | null {
  const candidate = parseInlineCodeFileCandidate(raw);
  if (!candidate) return null;

  const diffMatch = opts.findMatchingDiffPath(candidate.path);
  if (diffMatch) {
    return appendLineFragment(diffMatch, candidate);
  }

  if (candidate.isAbsolute && HIVEKANBAN_ABS_DIR_RE.test(candidate.path)) {
    return appendLineFragment(candidate.path, candidate);
  }

  const lookup = opts.lookup;
  if (!lookup) return null;

  if (!candidate.isAbsolute && lookup.exactSet.has(candidate.path)) {
    return appendLineFragment(candidate.path, candidate);
  }

  const lastSlash = candidate.path.lastIndexOf('/');
  const basename =
    lastSlash >= 0 ? candidate.path.slice(lastSlash + 1) : candidate.path;
  const bucket = lookup.byBasename.get(basename);
  if (!bucket || bucket.length === 0) return null;

  if (candidate.hasWhitespace) {
    if (candidate.isAbsolute) {
      const exactAbs = bucket.find((rel) => candidate.path.endsWith(`/${rel}`));
      return exactAbs ? appendLineFragment(exactAbs, candidate) : null;
    }
    if (candidate.hasSlash) {
      const exactRel = bucket.find(
        (rel) => rel === candidate.path || rel.endsWith(`/${candidate.path}`)
      );
      return exactRel ? appendLineFragment(exactRel, candidate) : null;
    }
    return bucket.length === 1
      ? appendLineFragment(bucket[0], candidate)
      : null;
  }

  if (candidate.isAbsolute) {
    let bestMatch: string | null = null;
    for (const rel of bucket) {
      if (
        candidate.path.endsWith(`/${rel}`) &&
        (!bestMatch || rel.length > bestMatch.length)
      ) {
        bestMatch = rel;
      }
    }
    return bestMatch ? appendLineFragment(bestMatch, candidate) : null;
  }

  if (candidate.hasSlash) {
    const matches = bucket.filter(
      (rel) => rel === candidate.path || rel.endsWith(`/${candidate.path}`)
    );
    if (matches.length === 0) return null;
    matches.sort((a, b) => a.length - b.length);
    return appendLineFragment(matches[0], candidate);
  }

  // Bare filename (no slash): only link when unique across the workspace.
  return bucket.length === 1 ? appendLineFragment(bucket[0], candidate) : null;
}

/**
 * Fetches and indexes the real workspace worktree file list for inline code
 * file verification (`GET /api/workspaces/{id}/files/index`).
 */
export function useWorkspaceFileIndex(
  workspaceId: string | undefined
): WorkspaceFileLookup | null {
  const { data } = useQuery<WorkspaceFileLookup | null>({
    queryKey: ['workspace-file-index', workspaceId],
    queryFn: async () => {
      const response = await makeLocalApiRequest(
        `/api/workspaces/${encodeURIComponent(workspaceId!)}/files/index`
      );
      if (!response.ok) return null;
      const body = (await response.json()) as {
        success?: boolean;
        data?: { files?: string[] };
      };
      const files =
        body?.success && Array.isArray(body.data?.files) ? body.data.files : [];
      return buildWorkspaceFileLookup(files);
    },
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
  });

  return data ?? null;
}
