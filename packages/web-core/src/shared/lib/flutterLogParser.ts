import type { WorkspaceFileLookup } from '@/shared/hooks/useWorkspaceFileIndex';

// Matches ANSI CSI/OSC escape sequences so colored logs parse cleanly.
// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_RE = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;

const VM_SERVICE_RE =
  /(?:Dart VM [Ss]ervice[^\n]*?|(?:http|ws):\/\/)(https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+\/[^\s)\]]+|ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+\/[^\s)\]]+)/i;
const DIRECT_VM_URL_RE =
  /(https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+\/[A-Za-z0-9_=-]+\/?|ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+\/[^\s)\]]+)/;
const DEVTOOLS_URL_RE =
  /(?:Flutter DevTools[^\n]*?available at:\s*)(https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+[^\s)\]]*)/i;
const WEB_DEBUG_SERVICE_RE =
  /Debug service listening on (ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+[^\s)\]]*)/i;
const FLUTTER_KEY_COMMANDS_RE = /Flutter run key commands/i;
const SESSION_ENDED_RE = /^(?:Application finished\.|Lost connection to device\.)/i;
const DART_STACK_REF_RE =
  /((?:package:[a-zA-Z0-9_]+\/|(?:[a-zA-Z0-9_.-]+\/)*lib\/)[a-zA-Z0-9_./-]+\.dart[: ]\d+(?::\d+)?)/g;
const SINGLE_DART_STACK_REF_RE =
  /^(?:package:([a-zA-Z0-9_]+)\/|((?:[a-zA-Z0-9_.-]+\/)*lib\/))([a-zA-Z0-9_./-]+\.dart)[: ](\d+)(?::(\d+))?$/;

const FLUTTER_PRINT_RE =
  /^(?:I\/)?flutter\s*(?:\(\s*\d+\))?:\s|^Reloaded \d+ of \d+ libraries|^Restarted application in/i;
const FLUTTER_ERROR_RE =
  /EXCEPTION CAUGHT BY|RenderFlex overflowed by|Unhandled Exception:|══╡|A RenderFlex overflowed|\bError:\s/;

export type FlutterLogFilter = 'all' | 'flutter' | 'error';

export interface FlutterSessionUrls {
  vmServiceUri: string | null;
  devToolsUrl: string | null;
  isAppReady: boolean;
}

export interface FlutterErrorSummary {
  title: string;
  snippet: string;
  fileRef: string | null;
}

export interface ResolvedDartRef {
  path: string;
  lineStart: number;
}

export function stripAnsiCodes(text: string): string {
  return text.replace(ANSI_ESCAPE_RE, '');
}

export function isFlutterWorkspaceLookup(
  lookup: WorkspaceFileLookup | null
): boolean {
  if (!lookup) return false;
  return (
    lookup.exactSet.has('pubspec.yaml') || lookup.byBasename.has('pubspec.yaml')
  );
}

/**
 * Extracts the latest local Dart VM Service URI and Flutter DevTools URL from
 * a stream of process log lines.
 */
export function extractFlutterSessionUrls(
  logs: ReadonlyArray<{ content: string }>
): FlutterSessionUrls {
  let vmServiceUri: string | null = null;
  let devToolsUrl: string | null = null;
  let isAppReady = false;

  for (const entry of logs) {
    const clean = stripAnsiCodes(entry.content).trim();
    if (!clean) continue;

    if (SESSION_ENDED_RE.test(clean)) {
      vmServiceUri = null;
      devToolsUrl = null;
      isAppReady = false;
      continue;
    }

    if (FLUTTER_KEY_COMMANDS_RE.test(clean)) {
      isAppReady = true;
    }

    const webDebugMatch = WEB_DEBUG_SERVICE_RE.exec(clean);
    if (webDebugMatch?.[1]) {
      vmServiceUri = webDebugMatch[1].replace(/[.,;]+$/, '');
      isAppReady = true;
      continue;
    }

    const dtMatch = DEVTOOLS_URL_RE.exec(clean);
    if (dtMatch) {
      devToolsUrl = dtMatch[1].replace(/[.,;]+$/, '');
      isAppReady = true;
      try {
        const parsed = new URL(devToolsUrl);
        const uriParam = parsed.searchParams.get('uri');
        if (uriParam) {
          vmServiceUri = uriParam;
        }
      } catch {
        // Keep previously captured VM URI if DevTools URL has malformed query
      }
      continue;
    }

    if (/Dart VM [Ss]ervice/i.test(clean)) {
      const vmMatch =
        VM_SERVICE_RE.exec(clean) ?? DIRECT_VM_URL_RE.exec(clean);
      if (vmMatch?.[1]) {
        vmServiceUri = vmMatch[1].replace(/[.,;]+$/, '');
        isAppReady = true;
      }
    }
  }

  return { vmServiceUri, devToolsUrl, isAppReady };
}

export function classifyFlutterLogLine(
  content: string
): 'flutter' | 'error' | 'system' {
  const clean = stripAnsiCodes(content).trimStart();
  if (!clean) return 'system';
  if (FLUTTER_ERROR_RE.test(clean)) return 'error';
  if (FLUTTER_PRINT_RE.test(clean)) return 'flutter';
  return 'system';
}

/**
 * Resolves a Dart stacktrace frame (`package:app/screens/foo.dart:42:9` or
 * `lib/screens/foo.dart:42`) against the real workspace file index so
 * framework frames (`package:flutter/...`) are ignored cleanly.
 */
export function resolveDartStacktraceRef(
  rawRef: string,
  lookup: WorkspaceFileLookup | null
): ResolvedDartRef | null {
  const match = SINGLE_DART_STACK_REF_RE.exec(rawRef.trim());
  if (!match) return null;

  const [, pkgName, libPrefix, relDart, lineStr] = match;
  const lineStart = Number.parseInt(lineStr, 10);
  if (!Number.isFinite(lineStart)) return null;

  const candidatePaths: string[] = [];
  if (pkgName) {
    if (
      pkgName === 'flutter' ||
      pkgName === 'flutter_test' ||
      pkgName === 'vector_math' ||
      pkgName === 'meta'
    ) {
      return null;
    }
    candidatePaths.push(`lib/${relDart}`);
    candidatePaths.push(`${pkgName}/lib/${relDart}`);
  } else if (libPrefix) {
    candidatePaths.push(`${libPrefix}${relDart}`);
  }

  if (!lookup) {
    return null;
  }

  for (const candidate of candidatePaths) {
    if (lookup.exactSet.has(candidate)) {
      return { path: candidate, lineStart };
    }
  }

  const fileName = relDart.includes('/')
    ? relDart.slice(relDart.lastIndexOf('/') + 1)
    : relDart;
  const bucket = lookup.byBasename.get(fileName);
  if (!bucket || bucket.length === 0) return null;

  for (const candidate of candidatePaths) {
    const suffixMatches = bucket.filter(
      (p) => p === candidate || p.endsWith(`/${candidate}`)
    );
    if (suffixMatches.length > 0) {
      suffixMatches.sort((a, b) => a.length - b.length);
      return { path: suffixMatches[0], lineStart };
    }
  }

  return null;
}

export function extractDartStacktraceTokens(line: string): string[] {
  const clean = stripAnsiCodes(line);
  const matches = clean.match(DART_STACK_REF_RE);
  return matches ? [...matches] : [];
}

/**
 * Finds the most recent Flutter error/overflow block and returns a compact
 * summary with the first resolvable workspace Dart stack frame.
 */
export function extractLatestFlutterErrorSummary(
  logs: ReadonlyArray<{ content: string }>,
  lookup: WorkspaceFileLookup | null
): FlutterErrorSummary | null {
  let latestTriggerIdx = -1;
  let title = '';

  for (let i = logs.length - 1; i >= 0; i -= 1) {
    const clean = stripAnsiCodes(logs[i].content).trim();
    const overflow = /(RenderFlex overflowed by [^\n.]+)/i.exec(clean);
    if (overflow) {
      latestTriggerIdx = i;
      title = overflow[1];
      break;
    }
    if (
      /EXCEPTION CAUGHT BY WIDGETS LIBRARY/i.test(clean) ||
      /Unhandled Exception:/i.test(clean)
    ) {
      latestTriggerIdx = i;
      title = clean.replace(/^═+\s*/, '').replace(/\s*═+$/, '');
      break;
    }
  }

  if (latestTriggerIdx === -1) return null;

  const endIdx = Math.min(logs.length, latestTriggerIdx + 18);
  const blockLines: string[] = [];
  let fileRef: string | null = null;

  for (let i = latestTriggerIdx; i < endIdx; i += 1) {
    const clean = stripAnsiCodes(logs[i].content).trim();
    if (!clean) continue;
    if (i > latestTriggerIdx && /^═{10,}$/.test(clean)) break;
    blockLines.push(clean);

    if (!fileRef) {
      for (const token of extractDartStacktraceTokens(clean)) {
        if (resolveDartStacktraceRef(token, lookup)) {
          fileRef = token;
          break;
        }
      }
    }
  }

  return {
    title,
    snippet: blockLines.slice(0, 6).join('\n'),
    fileRef,
  };
}
