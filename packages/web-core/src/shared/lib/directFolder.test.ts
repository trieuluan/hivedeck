import { describe, expect, it } from 'vitest';
import {
  DIRECT_FOLDER_BRANCH,
  formatTargetBranchLabel,
  isDirectFolderBranch,
  isDirectRepo,
  isDirectWorkspaceRepos,
} from './directFolder';

describe('directFolder helpers', () => {
  it('recognizes __direct__ branch sentinel regardless of surrounding whitespace', () => {
    expect(isDirectFolderBranch(DIRECT_FOLDER_BRANCH)).toBe(true);
    expect(isDirectFolderBranch(' __direct__ ')).toBe(true);
    expect(isDirectFolderBranch('main')).toBe(false);
    expect(isDirectFolderBranch(null)).toBe(false);
    expect(isDirectFolderBranch(undefined)).toBe(false);
  });

  it('detects direct repos and direct workspaces cleanly', () => {
    expect(isDirectRepo({ default_target_branch: '__direct__' })).toBe(true);
    expect(isDirectRepo({ default_target_branch: 'main' })).toBe(false);
    expect(isDirectRepo({ default_target_branch: null })).toBe(false);

    expect(isDirectWorkspaceRepos([])).toBe(false);
    expect(isDirectWorkspaceRepos([{ target_branch: '__direct__' }])).toBe(
      true
    );
    expect(
      isDirectWorkspaceRepos([
        { target_branch: '__direct__' },
        { target_branch: 'main' },
      ])
    ).toBe(false);
  });

  it('formats target branch label for direct vs git branches', () => {
    expect(formatTargetBranchLabel('__direct__')).toBe(
      'Trực tiếp trên Folder'
    );
    expect(formatTargetBranchLabel('__direct__', 'Direct')).toBe('Direct');
    expect(formatTargetBranchLabel('develop')).toBe('develop');
    expect(formatTargetBranchLabel(null)).toBe('main');
  });
});
