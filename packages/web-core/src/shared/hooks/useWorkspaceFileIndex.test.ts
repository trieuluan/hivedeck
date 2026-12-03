import { describe, expect, it } from 'vitest';
import {
  buildWorkspaceFileLookup,
  parseInlineCodeFileCandidate,
  resolveInlineCodeFileTarget,
} from './useWorkspaceFileIndex';

const SAMPLE_FILES = [
  'packages/ui/src/components/PreviewBrowser.tsx',
  'packages/ui/src/components/dnd/index.ts',
  'packages/ui/src/components/outliner/index.ts',
  'crates/server/src/routes/workspaces/files.rs',
  'Cargo.toml',
  'Dockerfile',
];

describe('parseInlineCodeFileCandidate', () => {
  it('extracts file paths with optional @ prefix and #L / :line:col suffixes', () => {
    expect(
      parseInlineCodeFileCandidate('packages/ui/src/components/PreviewBrowser.tsx:120:4')
    ).toEqual({
      path: 'packages/ui/src/components/PreviewBrowser.tsx',
      isAbsolute: false,
      hasSlash: true,
      lineStart: 120,
    });

    expect(parseInlineCodeFileCandidate('@./Cargo.toml#L10-L25')).toEqual({
      path: 'Cargo.toml',
      isAbsolute: false,
      hasSlash: false,
      lineStart: 10,
      lineEnd: 25,
    });

    expect(parseInlineCodeFileCandidate('Dockerfile')).toEqual({
      path: 'Dockerfile',
      isAbsolute: false,
      hasSlash: false,
    });
  });

  it('rejects globs, shell patterns, ellipses, URLs, flags, directories, and traversal', () => {
    for (const sample of [
      'desktop/src-tauri/gen/schemas/*.json',
      'src/**/*.tsx',
      '${name}.json',
      'src/.../foo.ts',
      'desktop/src-tauri/gen/schemas/',
      '--config=foo.json',
      'https://example.com/a.json',
      '~/.hivedeck/config.json',
      '../secret.ts',
      'a/b/../c.ts',
      'foo bar.ts',
      'rust-cli',
    ]) {
      expect(parseInlineCodeFileCandidate(sample), sample).toBeNull();
    }
  });
});

describe('resolveInlineCodeFileTarget', () => {
  const lookup = buildWorkspaceFileLookup(SAMPLE_FILES);
  const noDiff = () => null;

  it('rejects non-existent files, framework names, globs, and missing repo paths', () => {
    for (const sample of [
      'desktop/src-tauri/gen/schemas/*.json',
      'desktop/src-tauri/tauri.conf.json',
      'Next.js',
      'Node.js',
      'res.json',
    ]) {
      expect(
        resolveInlineCodeFileTarget(sample, {
          findMatchingDiffPath: noDiff,
          lookup,
        }),
        sample
      ).toBeNull();
    }
  });

  it('returns null for repo-relative paths when lookup is empty (Captain orchestrator workspace)', () => {
    const emptyLookup = buildWorkspaceFileLookup([]);
    expect(
      resolveInlineCodeFileTarget('crates/server/src/routes/workspaces/files.rs', {
        findMatchingDiffPath: noDiff,
        lookup: emptyLookup,
      })
    ).toBeNull();

    // Explicit ~/.hivedeck/ paths remain clickable even in Captain workspaces.
    expect(
      resolveInlineCodeFileTarget('/Users/louis/.hivedeck/artifacts/a/report.md#L5', {
        findMatchingDiffPath: noDiff,
        lookup: emptyLookup,
      })
    ).toBe('/Users/louis/.hivedeck/artifacts/a/report.md#L5');
  });

  it('resolves exact paths, unique bare basenames, and directory-qualified suffixes', () => {
    expect(
      resolveInlineCodeFileTarget('PreviewBrowser.tsx:120', {
        findMatchingDiffPath: noDiff,
        lookup,
      })
    ).toBe('packages/ui/src/components/PreviewBrowser.tsx#L120');

    // Ambiguous bare filename (`index.ts` exists in both dnd/ and outliner/) must NOT guess.
    expect(
      resolveInlineCodeFileTarget('index.ts', {
        findMatchingDiffPath: noDiff,
        lookup,
      })
    ).toBeNull();

    // Disambiguated by folder prefix resolves deterministically.
    expect(
      resolveInlineCodeFileTarget('dnd/index.ts#L10-L20', {
        findMatchingDiffPath: noDiff,
        lookup,
      })
    ).toBe('packages/ui/src/components/dnd/index.ts#L10-L20');
  });

  it('prioritizes active diff matches even before the workspace index loads', () => {
    expect(
      resolveInlineCodeFileTarget('PreviewBrowser.tsx:45', {
        findMatchingDiffPath: (t) =>
          t === 'PreviewBrowser.tsx'
            ? 'packages/ui/src/components/PreviewBrowser.tsx'
            : null,
        lookup: null,
      })
    ).toBe('packages/ui/src/components/PreviewBrowser.tsx#L45');
  });
});
