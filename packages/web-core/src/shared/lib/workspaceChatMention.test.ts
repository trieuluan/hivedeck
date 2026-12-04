import { describe, expect, it } from 'vitest';
import {
  formatWorkspaceChatFileMention,
  normalizeWorkspaceRelativeFilePath,
} from './workspaceChatMention';

describe('workspaceChatMention', () => {
  it('strips single-repo and defaultWorkingDir prefixes while keeping multi-repo intact', () => {
    expect(
      normalizeWorkspaceRelativeFilePath('gemini-by-pass/02_Tra_cứu.sh', {
        singleRepoName: 'gemini-by-pass',
      })
    ).toBe('02_Tra_cứu.sh');

    expect(
      normalizeWorkspaceRelativeFilePath('./my-repo/apps/web/src/App.tsx', {
        singleRepoName: 'my-repo',
        defaultWorkingDir: 'apps/web',
      })
    ).toBe('src/App.tsx');

    // Multi-repo mode passes singleRepoName: null -> preserve repo prefix
    expect(
      normalizeWorkspaceRelativeFilePath('repo-b/src/index.ts', {
        singleRepoName: null,
      })
    ).toBe('repo-b/src/index.ts');
  });

  it('formats @[file:...] pill tokens with optional line range safely for spaces & Unicode', () => {
    expect(
      formatWorkspaceChatFileMention('Hướng_dẫn_sử_dụng FULL VER.md', {
        singleRepoName: 'gemini-by-pass',
      })
    ).toBe('@[file:Hướng_dẫn_sử_dụng FULL VER.md] ');

    expect(
      formatWorkspaceChatFileMention('repo/GEMINI ULTRA V2/launcher.py', {
        singleRepoName: 'repo',
        lineStart: 10,
        lineEnd: 24,
      })
    ).toBe('@[file:GEMINI ULTRA V2/launcher.py#L10-L24] ');

    expect(
      formatWorkspaceChatFileMention('src/main.rs', {
        lineStart: 42,
        lineEnd: 42,
      })
    ).toBe('@[file:src/main.rs#L42] ');
  });
});
