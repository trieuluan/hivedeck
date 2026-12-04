export const DIRECT_FOLDER_BRANCH = '__direct__';

export function isDirectFolderBranch(branch?: string | null): boolean {
  return (branch ?? '').trim() === DIRECT_FOLDER_BRANCH;
}

export function isDirectRepo(repo: {
  default_target_branch?: string | null;
}): boolean {
  return isDirectFolderBranch(repo.default_target_branch);
}

export function isDirectWorkspaceRepos(
  repos: ReadonlyArray<{ target_branch?: string | null }>
): boolean {
  return (
    repos.length > 0 && repos.every((r) => isDirectFolderBranch(r.target_branch))
  );
}

export function formatTargetBranchLabel(
  branch?: string | null,
  directLabel = 'Trực tiếp trên Folder'
): string {
  if (isDirectFolderBranch(branch)) return directLabel;
  return branch?.trim() || 'main';
}
