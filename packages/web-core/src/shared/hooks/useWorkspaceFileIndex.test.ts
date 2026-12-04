import { describe, expect, it } from 'vitest';
import {
  buildWorkspaceFileLookup,
  parseInlineCodeFileCandidate,
  resolveInlineCodeFileTarget,
} from './useWorkspaceFileIndex';

describe('useWorkspaceFileIndex', () => {
  it('resolves spaced Unicode filenames only when verified in the real workspace index', () => {
    const lookup = buildWorkspaceFileLookup([
      'README.md',
      'Hướng_dẫn_sử_dụng FULL VERSION.md',
      'scripts/05_auto.py',
    ]);

    expect(
      resolveInlineCodeFileTarget('Hướng_dẫn_sử_dụng FULL VERSION.md', {
        findMatchingDiffPath: () => null,
        lookup,
      })
    ).toBe('Hướng_dẫn_sử_dụng FULL VERSION.md');

    expect(
      resolveInlineCodeFileTarget('git status --short.md', {
        findMatchingDiffPath: () => null,
        lookup,
      })
    ).toBeNull();

    expect(
      resolveInlineCodeFileTarget('scripts/05_auto.py#L12', {
        findMatchingDiffPath: () => null,
        lookup,
      })
    ).toBe('scripts/05_auto.py#L12');

    expect(
      resolveInlineCodeFileTarget('@[file:scripts/05_auto.py#L12]', {
        findMatchingDiffPath: () => null,
        lookup,
      })
    ).toBe('scripts/05_auto.py#L12');
  });

  it('still rejects multiline or shell command tokens', () => {
    expect(parseInlineCodeFileCandidate('foo\nbar.md')).toBeNull();
    expect(parseInlineCodeFileCandidate('npm run build')).toBeNull();
  });
});
