import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ClockCounterClockwiseIcon,
  ClockIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GitBranchIcon,
  LightningIcon,
  SpinnerIcon,
} from '@phosphor-icons/react';
import { Input } from '@vibe/ui/components/Input';
import { Label } from '@vibe/ui/components/Label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@vibe/ui/components/KeyboardDialog';
import { Alert, AlertDescription } from '@vibe/ui/components/Alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@vibe/ui/components/Select';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  projectsApi,
  repoApi,
  type InspectFolderResponse,
  type RegisterRepoMode,
} from '@/shared/lib/api';
import { create, useModal } from '@ebay/nice-modal-react';
import { useTranslation } from 'react-i18next';
import { defineModal } from '@/shared/lib/modals';
import { useShape } from '@/shared/integrations/electric/hooks';
import {
  PROJECTS_SHAPE,
  PROJECT_MUTATION,
  type Project,
} from 'shared/remote-types';
import { getRandomPresetColor, PRESET_COLORS } from '@/shared/lib/colors';
import { ColorPicker } from '@/shared/components/ui-new/containers/ColorPickerContainer';
import { FolderPickerDialog } from '@/shared/dialogs/shared/FolderPickerDialog';
import { saveProjectRepoDefaults } from '@/shared/hooks/useProjectRepoDefaults';
import {
  DIRECT_FOLDER_BRANCH,
  isDirectRepo,
} from '@/shared/lib/directFolder';
import { cn } from '@/shared/lib/utils';

export type CreateProjectDialogProps = {
  /** ADR-015: when set, the new project is created as a child board of the
   * given parent id (parent_id = parentId). Omit for a top-level project. */
  parentId?: string;
};

export type CreateProjectResult = {
  action: 'created' | 'canceled';
  project?: Project;
};

type SourceMode = 'folder' | 'new' | 'later';
type GitStrategy = 'worktree' | 'direct';
type PlainStrategy = 'direct' | 'init_git';

function inferParentDirectory(samplePath?: string | null): string {
  if (!samplePath) return '~/Development';
  const trimmed = samplePath.replace(/[/\\]+$/, '');
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (idx <= 0) return '~/Development';
  return trimmed.slice(0, idx);
}

const CreateProjectDialogImpl = create<CreateProjectDialogProps>(
  ({ parentId }) => {
    const modal = useModal();
    const { t } = useTranslation('projects');
    const queryClient = useQueryClient();

    const [name, setName] = useState('');
    const [nameTouched, setNameTouched] = useState(false);
    const [color, setColor] = useState<string>(() => getRandomPresetColor());
    const [error, setError] = useState<string | null>(null);
    const [isCreating, setIsCreating] = useState(false);

    const [sourceMode, setSourceMode] = useState<SourceMode>('later');
    const [showRecent, setShowRecent] = useState(false);
    const [isInspecting, setIsInspecting] = useState(false);
    const [inspected, setInspected] = useState<InspectFolderResponse | null>(
      null
    );
    const [gitStrategy, setGitStrategy] = useState<GitStrategy>('worktree');
    const [plainStrategy, setPlainStrategy] =
      useState<PlainStrategy>('direct');
    const [selectedBranch, setSelectedBranch] = useState<string>('main');

    const [newParentPath, setNewParentPath] = useState('~/Development');
    const [newFolderName, setNewFolderName] = useState('');
    const [newFolderWithGit, setNewFolderWithGit] = useState(true);

    const { data: repos = [] } = useQuery({
      queryKey: ['repos', 'list'],
      queryFn: () => repoApi.list(),
      enabled: modal.visible && !parentId,
    });

    const params = useMemo(() => ({}), []);
    const { insert, error: syncError } = useShape(PROJECTS_SHAPE, params, {
      mutation: PROJECT_MUTATION,
    });

    useEffect(() => {
      if (modal.visible) {
        setName('');
        setNameTouched(false);
        setColor(getRandomPresetColor());
        setError(null);
        setIsCreating(false);
        setSourceMode('later');
        setShowRecent(false);
        setIsInspecting(false);
        setInspected(null);
        setGitStrategy('worktree');
        setPlainStrategy('direct');
        setSelectedBranch('main');
        setNewParentPath(inferParentDirectory(repos[0]?.path));
        setNewFolderName('');
        setNewFolderWithGit(true);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [modal.visible]);

    useEffect(() => {
      if (repos.length > 0 && newParentPath === '~/Development') {
        setNewParentPath(inferParentDirectory(repos[0]?.path));
      }
    }, [repos, newParentPath]);

    useEffect(() => {
      if (syncError) {
        setError(syncError.message || 'Failed to create project');
        setIsCreating(false);
      }
    }, [syncError]);

    const applyFolderInspection = useCallback(
      (result: InspectFolderResponse) => {
        setInspected(result);
        setSourceMode('folder');
        setShowRecent(false);
        setError(null);

        if (!nameTouched || !name.trim()) {
          setName(result.name);
        }

        if (result.is_git_repo) {
          const existingBranch =
            result.existing_repo?.default_target_branch?.trim();
          if (existingBranch === DIRECT_FOLDER_BRANCH) {
            setGitStrategy('direct');
          } else {
            setGitStrategy('worktree');
          }
          const localBranchNames = result.branches
            .filter((b) => !b.is_remote)
            .map((b) => b.name);
          const candidateBranch =
            existingBranch &&
            existingBranch !== DIRECT_FOLDER_BRANCH &&
            localBranchNames.includes(existingBranch)
              ? existingBranch
              : result.default_branch || localBranchNames[0] || 'main';
          setSelectedBranch(candidateBranch);
        } else {
          setPlainStrategy('direct');
        }
      },
      [name, nameTouched]
    );

    const inspectAndSelectPath = useCallback(
      async (folderPath: string) => {
        setError(null);
        setIsInspecting(true);
        try {
          const result = await repoApi.inspect(folderPath);
          if (!result.exists) {
            setError(
              t('createProjectDialog.folderNotFound', {
                defaultValue: 'Thư mục không tồn tại: {{path}}',
                path: result.path,
              })
            );
            return;
          }
          applyFolderInspection(result);
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : 'Không thể kiểm tra thư mục đã chọn'
          );
        } finally {
          setIsInspecting(false);
        }
      },
      [applyFolderInspection, t]
    );

    const handleBrowseFolder = useCallback(async () => {
      const selectedPath = await FolderPickerDialog.show({
        title: t('createProjectDialog.browseTitle', {
          defaultValue: 'Chọn thư mục làm việc',
        }),
        description: t('createProjectDialog.browseDescription', {
          defaultValue:
            'Chọn repo Git có sẵn hoặc bất kỳ thư mục thường nào trên máy để làm việc trực tiếp.',
        }),
        value: inspected?.path,
      });
      if (!selectedPath) return;
      await inspectAndSelectPath(selectedPath);
    }, [inspectAndSelectPath, inspected?.path, t]);

    const handlePickNewParent = useCallback(async () => {
      const selectedPath = await FolderPickerDialog.show({
        title: t('createProjectDialog.pickParentTitle', {
          defaultValue: 'Chọn thư mục cha',
        }),
        description: t('createProjectDialog.pickParentDescription', {
          defaultValue: 'Thư mục dự án mới sẽ được tạo bên trong vị trí này.',
        }),
        value: newParentPath,
      });
      if (selectedPath) {
        setNewParentPath(selectedPath);
      }
    }, [newParentPath, t]);

    const localBranches = useMemo(() => {
      if (!inspected?.is_git_repo) return [];
      const locals = inspected.branches.filter((b) => !b.is_remote);
      const list = locals.length > 0 ? locals : inspected.branches;
      if (list.length === 0) {
        return [{ name: 'main', is_current: true, is_remote: false }];
      }
      return list;
    }, [inspected]);

    const validateName = (value: string): string | null => {
      const trimmedValue = value.trim();
      if (!trimmedValue) return 'Tên project không được để trống';
      if (trimmedValue.length < 2)
        return 'Tên project phải có ít nhất 2 ký tự';
      if (trimmedValue.length > 100)
        return 'Tên project tối đa 100 ký tự';
      return null;
    };

    const effectiveTargetBranch = useMemo(() => {
      if (parentId || sourceMode === 'later') return null;
      if (sourceMode === 'new') {
        return newFolderWithGit ? 'main' : DIRECT_FOLDER_BRANCH;
      }
      if (!inspected) return null;
      if (inspected.is_git_repo) {
        return gitStrategy === 'direct'
          ? DIRECT_FOLDER_BRANCH
          : selectedBranch || inspected.default_branch || 'main';
      }
      return plainStrategy === 'init_git' ? 'main' : DIRECT_FOLDER_BRANCH;
    }, [
      gitStrategy,
      inspected,
      newFolderWithGit,
      parentId,
      plainStrategy,
      selectedBranch,
      sourceMode,
    ]);

    const submitButtonLabel = useMemo(() => {
      if (isCreating) return t('createProjectDialog.creating', 'Đang tạo...');
      if (parentId || sourceMode === 'later' || !effectiveTargetBranch) {
        return t('createProjectDialog.createButton', 'Tạo project');
      }
      if (sourceMode === 'new') {
        return newFolderWithGit
          ? 'Tạo thư mục + Git & Project'
          : 'Tạo Folder thuần & Project';
      }
      if (inspected && !inspected.is_git_repo && plainStrategy === 'init_git') {
        return 'Tạo project & Khởi tạo Git (main)';
      }
      if (effectiveTargetBranch === DIRECT_FOLDER_BRANCH) {
        return 'Tạo project (Folder trực tiếp)';
      }
      return `Tạo project & Gắn Repo (${effectiveTargetBranch})`;
    }, [
      effectiveTargetBranch,
      inspected,
      isCreating,
      newFolderWithGit,
      parentId,
      plainStrategy,
      sourceMode,
      t,
    ]);

    const handleCreate = async () => {
      const nameError = validateName(name);
      if (nameError) {
        setError(nameError);
        return;
      }

      if (!parentId && sourceMode === 'folder' && !inspected) {
        setError('Hãy chọn một thư mục hoặc chuyển sang "Chọn sau".');
        return;
      }

      if (!parentId && sourceMode === 'new') {
        const trimmedFolder = newFolderName.trim();
        if (!trimmedFolder) {
          setError('Vui lòng nhập tên thư mục mới.');
          return;
        }
        if (
          trimmedFolder.includes('/') ||
          trimmedFolder.includes('\\') ||
          trimmedFolder === '.' ||
          trimmedFolder === '..'
        ) {
          setError('Tên thư mục không hợp lệ.');
          return;
        }
      }

      setError(null);
      setIsCreating(true);

      try {
        let linkedRepoId: string | null = null;
        let defaultBranchToSave: string | null = null;

        if (!parentId && sourceMode === 'folder' && inspected) {
          let mode: RegisterRepoMode = 'git';
          let branch = selectedBranch || inspected.default_branch || 'main';
          if (inspected.is_git_repo) {
            mode = gitStrategy === 'direct' ? 'direct' : 'git';
            branch =
              gitStrategy === 'direct'
                ? DIRECT_FOLDER_BRANCH
                : selectedBranch || inspected.default_branch || 'main';
          } else if (plainStrategy === 'init_git') {
            mode = 'init_git';
            branch = 'main';
          } else {
            mode = 'direct';
            branch = DIRECT_FOLDER_BRANCH;
          }

          const registered = await repoApi.register({
            path: inspected.path,
            mode,
            default_target_branch: branch,
          });
          linkedRepoId = registered.id;
          defaultBranchToSave = branch;
          void queryClient.invalidateQueries({ queryKey: ['repos'] });
        } else if (!parentId && sourceMode === 'new') {
          const createdRepo = await repoApi.init({
            parent_path: newParentPath.trim() || '.',
            folder_name: newFolderName.trim(),
            init_git: newFolderWithGit,
          });
          linkedRepoId = createdRepo.id;
          defaultBranchToSave = newFolderWithGit
            ? 'main'
            : DIRECT_FOLDER_BRANCH;
          void queryClient.invalidateQueries({ queryKey: ['repos'] });
        }

        const { data: project, persisted } = insert({
          name: name.trim(),
          color,
          ...(parentId ? { parent_id: parentId } : {}),
        });

        const persistedProject = await persisted;
        const createdId = (persistedProject ?? project)?.id;
        if (!parentId && linkedRepoId && createdId) {
          await projectsApi.linkRepo(createdId, linkedRepoId);
          if (defaultBranchToSave) {
            await saveProjectRepoDefaults(createdId, [
              { repo_id: linkedRepoId, target_branch: defaultBranchToSave },
            ]);
          }
          void queryClient.invalidateQueries({
            queryKey: ['projects', createdId, 'repos'],
          });
        }

        modal.resolve({
          action: 'created',
          project: persistedProject ?? project,
        } as CreateProjectResult);
        modal.hide();
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to create project'
        );
        setIsCreating(false);
      }
    };

    const handleCancel = () => {
      modal.resolve({ action: 'canceled' } as CreateProjectResult);
      modal.hide();
    };

    const handleOpenChange = (open: boolean) => {
      if (isCreating) return;
      if (!open) handleCancel();
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && name.trim() && !isCreating) {
        e.preventDefault();
        void handleCreate();
      }
    };

    const isDirectAccent =
      effectiveTargetBranch === DIRECT_FOLDER_BRANCH &&
      sourceMode !== 'later' &&
      !parentId;
    const isGitAccent =
      Boolean(effectiveTargetBranch) &&
      effectiveTargetBranch !== DIRECT_FOLDER_BRANCH &&
      sourceMode !== 'later' &&
      !parentId;

    return (
      <Dialog
        open={modal.visible}
        onOpenChange={handleOpenChange}
        hideCloseButton
        style={{ maxWidth: 496 }}
        className="rounded-2xl p-6"
      >
        <DialogContent className="w-full gap-4 max-h-[86vh] overflow-y-auto">
          <DialogHeader className="w-full items-center space-y-2 text-center sm:text-center">
            <div
              className="mx-auto flex h-11 w-11 items-center justify-center rounded-full transition-colors"
              style={
                isDirectAccent
                  ? {
                      backgroundColor: 'rgba(56, 189, 248, 0.14)',
                      color: '#38bdf8',
                      boxShadow:
                        'inset 0 0 0 1px rgba(56, 189, 248, 0.36), 0 0 22px -4px rgba(56, 189, 248, 0.35)',
                    }
                  : isGitAccent
                    ? {
                        backgroundColor: 'rgba(16, 185, 129, 0.14)',
                        color: '#10b981',
                        boxShadow:
                          'inset 0 0 0 1px rgba(16, 185, 129, 0.36), 0 0 22px -4px rgba(16, 185, 129, 0.35)',
                      }
                    : {
                        backgroundColor: `hsl(${color} / 0.14)`,
                        color: `hsl(${color})`,
                        boxShadow: `inset 0 0 0 1px hsl(${color} / 0.35), 0 0 22px -4px hsl(${color} / 0.38)`,
                      }
              }
            >
              {isDirectAccent ? (
                <FolderOpenIcon className="size-5" weight="duotone" />
              ) : isGitAccent ? (
                <GitBranchIcon className="size-5" weight="bold" />
              ) : (
                <FolderIcon className="size-5" weight="duotone" />
              )}
            </div>
            <DialogTitle className="text-base font-semibold leading-snug text-high">
              {parentId
                ? t('createProjectDialog.titleChildBoard', 'Create child board')
                : t('createProjectDialog.title', 'Tạo project mới')}
            </DialogTitle>
            <DialogDescription className="mx-auto max-w-[390px] text-center text-xs leading-relaxed text-low">
              {parentId
                ? t(
                    'createProjectDialog.descriptionChildBoard',
                    'Create a new child board under this project.'
                  )
                : t(
                    'createProjectDialog.description',
                    'Đặt tên, chọn thư mục làm việc ngay tại đây — hỗ trợ cả Git Repo + chọn Branch lẫn Folder trực tiếp (không cần Git).'
                  )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Project Name + Color */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label
                  htmlFor="project-name"
                  className="text-xs font-medium text-normal"
                >
                  {t('createProjectDialog.nameLabel', 'Tên project')}
                </Label>
                {!parentId && (
                  <span className="text-[11px] text-low">
                    {t(
                      'createProjectDialog.autoNameHint',
                      'Tự điền theo tên thư mục nếu trống'
                    )}
                  </span>
                )}
              </div>
              <div className="relative">
                <Input
                  id="project-name"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setNameTouched(e.target.value.trim().length > 0);
                    setError(null);
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder={t(
                    'createProjectDialog.namePlaceholder',
                    'Nhập tên project...'
                  )}
                  maxLength={100}
                  autoFocus
                  disabled={isCreating}
                  className="h-10 rounded-xl border-border/80 bg-secondary/40 pl-3.5 pr-11 text-sm"
                />
                <ColorPicker
                  value={color}
                  onChange={setColor}
                  colors={PRESET_COLORS}
                  disabled={isCreating}
                  align="end"
                  side="bottom"
                >
                  <button
                    type="button"
                    className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 cursor-pointer rounded-full ring-1 ring-white/20 transition-transform hover:scale-110 disabled:cursor-not-allowed disabled:opacity-50"
                    style={{ backgroundColor: `hsl(${color})` }}
                    disabled={isCreating}
                    aria-label={t(
                      'createProjectDialog.selectColor',
                      'Màu nhận diện'
                    )}
                    title={t(
                      'createProjectDialog.selectColor',
                      'Màu nhận diện'
                    )}
                  />
                </ColorPicker>
              </div>
            </div>

            {!parentId && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs font-medium text-normal">
                    {t(
                      'createProjectDialog.sourceLabel',
                      'Thư mục / Repository làm việc'
                    )}
                  </Label>
                  <span className="text-[11px] text-low">
                    {t(
                      'createProjectDialog.sourceHelper',
                      'Card đầu tiên tự kế thừa cấu hình này'
                    )}
                  </span>
                </div>

                {/* 4-button action bar */}
                <div className="grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleBrowseFolder()}
                    disabled={isCreating || isInspecting}
                    className={cn(
                      'flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[11px] font-medium transition-colors',
                      sourceMode === 'folder'
                        ? 'border-brand/50 bg-brand/15 text-high'
                        : 'border-border/80 bg-secondary/40 text-normal hover:bg-secondary/70 hover:text-high'
                    )}
                  >
                    {isInspecting ? (
                      <SpinnerIcon className="size-3.5 animate-spin shrink-0" />
                    ) : (
                      <FolderOpenIcon
                        className="size-3.5 shrink-0"
                        weight="bold"
                      />
                    )}
                    <span className="truncate">Chọn thư mục</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSourceMode('new');
                      setShowRecent(false);
                      setError(null);
                    }}
                    disabled={isCreating || isInspecting}
                    className={cn(
                      'flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[11px] font-medium transition-colors',
                      sourceMode === 'new'
                        ? 'border-brand/50 bg-brand/15 text-high'
                        : 'border-border/80 bg-secondary/40 text-normal hover:bg-secondary/70 hover:text-high'
                    )}
                  >
                    <FolderPlusIcon
                      className="size-3.5 shrink-0"
                      weight="bold"
                    />
                    <span className="truncate">Tạo mới</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowRecent((v) => !v)}
                    disabled={isCreating || isInspecting || repos.length === 0}
                    className={cn(
                      'flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[11px] font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed',
                      showRecent
                        ? 'border-brand/50 bg-brand/15 text-high'
                        : 'border-border/80 bg-secondary/40 text-normal hover:bg-secondary/70 hover:text-high'
                    )}
                  >
                    <ClockCounterClockwiseIcon
                      className="size-3.5 shrink-0"
                      weight="bold"
                    />
                    <span className="truncate">Gần đây ({repos.length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSourceMode('later');
                      setShowRecent(false);
                      setError(null);
                    }}
                    disabled={isCreating || isInspecting}
                    className={cn(
                      'flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[11px] font-medium transition-colors',
                      sourceMode === 'later'
                        ? 'border-brand/50 bg-brand/15 text-high'
                        : 'border-border/80 bg-secondary/40 text-normal hover:bg-secondary/70 hover:text-high'
                    )}
                  >
                    <ClockIcon className="size-3.5 shrink-0" weight="bold" />
                    <span className="truncate">Chọn sau</span>
                  </button>
                </div>

                {/* Quick Recent Repos Drawer */}
                {showRecent && repos.length > 0 && (
                  <div className="max-h-44 overflow-y-auto rounded-xl border border-border/80 bg-secondary/50 divide-y divide-border/50">
                    {repos.map((repo) => {
                      const direct = isDirectRepo(repo);
                      return (
                        <button
                          key={repo.id}
                          type="button"
                          onClick={() => void inspectAndSelectPath(repo.path)}
                          className="w-full flex items-center justify-between gap-2.5 px-3 py-2 text-left hover:bg-secondary/90 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-high truncate">
                              {repo.display_name || repo.name}
                            </div>
                            <div className="text-[11px] font-mono text-low truncate">
                              {repo.path}
                            </div>
                          </div>
                          <span
                            className={cn(
                              'shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                              direct
                                ? 'border-sky-400/35 bg-sky-500/15 text-sky-300'
                                : 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                            )}
                          >
                            {direct
                              ? '📁 Trực tiếp'
                              : `🌿 ${repo.default_target_branch || 'Git'}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Selected Folder Card */}
                {sourceMode === 'folder' && inspected && (
                  <div className="rounded-xl border border-border/80 bg-secondary/50 p-3 space-y-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={cn(
                            'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                            inspected.is_git_repo
                              ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-400'
                              : 'border-sky-500/35 bg-sky-500/15 text-sky-400'
                          )}
                        >
                          {inspected.is_git_repo ? (
                            <GitBranchIcon className="size-4" weight="bold" />
                          ) : (
                            <FolderOpenIcon className="size-4" weight="bold" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-semibold text-high truncate">
                              {inspected.name}
                            </span>
                            <span
                              className={cn(
                                'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                                inspected.is_git_repo
                                  ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                  : 'border-sky-500/35 bg-sky-500/15 text-sky-300'
                              )}
                            >
                              {inspected.is_git_repo
                                ? 'Git Repo'
                                : 'Folder thường · Chưa có Git'}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] font-mono text-low break-all">
                            {inspected.path}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleBrowseFolder()}
                        disabled={isCreating || isInspecting}
                        className="shrink-0 rounded-md border border-border px-2 py-1 text-[11px] text-low hover:bg-secondary hover:text-high transition-colors"
                      >
                        Đổi
                      </button>
                    </div>

                    {inspected.is_git_repo ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setGitStrategy('worktree')}
                            disabled={isCreating}
                            className={cn(
                              'rounded-lg border p-2.5 text-left transition-colors',
                              gitStrategy === 'worktree'
                                ? 'border-emerald-500/45 bg-emerald-500/10'
                                : 'border-border/70 bg-primary/40 hover:bg-secondary/70'
                            )}
                          >
                            <div className="flex items-center justify-between gap-1 text-[11.5px] font-semibold text-high">
                              <span>🌿 Git Worktree</span>
                              <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] text-emerald-300">
                                Khuyên dùng
                              </span>
                            </div>
                            <p className="mt-1 text-[10.5px] leading-snug text-low">
                              Mỗi Card chạy nhánh riêng, song song nhiều Agent, đủ Diff &amp; Merge.
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => setGitStrategy('direct')}
                            disabled={isCreating}
                            className={cn(
                              'rounded-lg border p-2.5 text-left transition-colors',
                              gitStrategy === 'direct'
                                ? 'border-sky-500/45 bg-sky-500/10'
                                : 'border-border/70 bg-primary/40 hover:bg-secondary/70'
                            )}
                          >
                            <div className="text-[11.5px] font-semibold text-high">
                              📁 Trực tiếp trên Folder
                            </div>
                            <p className="mt-1 text-[10.5px] leading-snug text-low">
                              Sửa thẳng vào folder gốc, không tạo worktree và không tự commit.
                            </p>
                          </button>
                        </div>

                        {gitStrategy === 'worktree' ? (
                          <div className="space-y-1.5 border-t border-border/60 pt-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <Label
                                htmlFor="project-branch"
                                className="text-[11.5px] font-medium text-normal"
                              >
                                Nhánh mặc định (Target Branch)
                              </Label>
                              {!inspected.has_commits && (
                                <span className="text-[10.5px] text-amber-300">
                                  Chưa có commit · sẽ tự tạo commit đầu trên main
                                </span>
                              )}
                            </div>
                            <Select
                              value={selectedBranch}
                              onValueChange={setSelectedBranch}
                              disabled={isCreating}
                            >
                              <SelectTrigger
                                id="project-branch"
                                className="h-9 rounded-lg border-border/80 bg-primary/70 px-3 text-xs font-mono text-high"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {localBranches.map((branch) => (
                                  <SelectItem
                                    key={branch.name}
                                    value={branch.name}
                                    className="font-mono text-xs"
                                  >
                                    {branch.name}
                                    {branch.is_current ? ' (hiện tại)' : ''}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        ) : (
                          <div className="flex items-start gap-2 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-2 text-[11px] leading-snug text-sky-200">
                            <LightningIcon
                              className="size-3.5 shrink-0 mt-0.5 text-sky-400"
                              weight="fill"
                            />
                            <span>
                              Agent làm việc trực tiếp ngay tại folder gốc — phù hợp sửa nhanh hoặc chạy tuần tự từng Card.
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPlainStrategy('direct')}
                            disabled={isCreating}
                            className={cn(
                              'rounded-lg border p-2.5 text-left transition-colors',
                              plainStrategy === 'direct'
                                ? 'border-sky-500/45 bg-sky-500/10'
                                : 'border-border/70 bg-primary/40 hover:bg-secondary/70'
                            )}
                          >
                            <div className="flex items-center justify-between gap-1 text-[11.5px] font-semibold text-high">
                              <span>⚡ Làm trực tiếp</span>
                              <span className="rounded-full bg-sky-500/15 px-1.5 py-0.5 text-[9.5px] text-sky-300">
                                Không Git
                              </span>
                            </div>
                            <p className="mt-1 text-[10.5px] leading-snug text-low">
                              Sửa trực tiếp trên folder gốc. Đủ Plan, Terminal, Preview &amp; Inspector.
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => setPlainStrategy('init_git')}
                            disabled={isCreating}
                            className={cn(
                              'rounded-lg border p-2.5 text-left transition-colors',
                              plainStrategy === 'init_git'
                                ? 'border-emerald-500/45 bg-emerald-500/10'
                                : 'border-border/70 bg-primary/40 hover:bg-secondary/70'
                            )}
                          >
                            <div className="text-[11.5px] font-semibold text-high">
                              🌿 Khởi tạo Git ngay
                            </div>
                            <p className="mt-1 text-[10.5px] leading-snug text-low">
                              Tự chạy git init + commit các file hiện có trên nhánh main.
                            </p>
                          </button>
                        </div>

                        {plainStrategy === 'direct' ? (
                          <div className="flex items-start gap-2 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-2 text-[11px] leading-snug text-sky-200">
                            <FolderOpenIcon
                              className="size-3.5 shrink-0 mt-0.5 text-sky-400"
                              weight="bold"
                            />
                            <span>
                              Chế độ Direct Folder chạy tuần tự 1 Card/lần để tránh ghi đè file; xóa workspace chỉ gỡ liên kết, an toàn cho thư mục gốc.
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-2 text-[11px] leading-snug text-emerald-200">
                            <GitBranchIcon
                              className="size-3.5 shrink-0 mt-0.5 text-emerald-400"
                              weight="bold"
                            />
                            <span>
                              Khi bấm Tạo project, HiveKanban sẽ khởi tạo Git và lưu commit đầu tiên trên nhánh <code>main</code> (giữ nguyên toàn bộ file hiện có).
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Inline New Folder Card */}
                {sourceMode === 'new' && (
                  <div className="rounded-xl border border-border/80 bg-secondary/50 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-high">
                        Tạo thư mục mới trên máy
                      </span>
                      <span
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                          newFolderWithGit
                            ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                            : 'border-sky-500/35 bg-sky-500/15 text-sky-300'
                        )}
                      >
                        {newFolderWithGit ? '🌿 Git + main' : '📁 Folder thuần'}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <Label
                        htmlFor="new-parent-path"
                        className="text-[11px] text-normal"
                      >
                        Thư mục cha
                      </Label>
                      <div className="flex gap-1.5">
                        <Input
                          id="new-parent-path"
                          value={newParentPath}
                          onChange={(e) => setNewParentPath(e.target.value)}
                          disabled={isCreating}
                          className="h-9 flex-1 rounded-lg border-border/80 bg-primary/70 font-mono text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handlePickNewParent()}
                          disabled={isCreating}
                          className="h-9 shrink-0 rounded-lg border border-border bg-secondary px-2.5 text-xs font-medium text-normal hover:bg-secondary/80 hover:text-high"
                        >
                          Chọn…
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label
                        htmlFor="new-folder-name"
                        className="text-[11px] text-normal"
                      >
                        Tên thư mục mới
                      </Label>
                      <Input
                        id="new-folder-name"
                        value={newFolderName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setNewFolderName(val);
                          if (!nameTouched || !name.trim()) {
                            setName(val);
                          }
                          setError(null);
                        }}
                        placeholder="vd: landing-page-2027"
                        disabled={isCreating}
                        className="h-9 rounded-lg border-border/80 bg-primary/70 font-mono text-xs"
                      />
                      <div className="rounded-md border border-dashed border-border/80 bg-primary/40 px-2.5 py-1.5 text-[11px] font-mono text-low truncate">
                        →{' '}
                        {(newParentPath.trim() || '~/Development').replace(
                          /\/+$/,
                          ''
                        )}
                        /{newFolderName.trim() || 'new-folder'}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setNewFolderWithGit(true)}
                        disabled={isCreating}
                        className={cn(
                          'rounded-lg border p-2 text-left transition-colors',
                          newFolderWithGit
                            ? 'border-emerald-500/45 bg-emerald-500/10'
                            : 'border-border/70 bg-primary/40 hover:bg-secondary/70'
                        )}
                      >
                        <div className="text-[11px] font-semibold text-high">
                          🌿 Tạo kèm Git (main)
                        </div>
                        <div className="mt-0.5 text-[10px] text-low">
                          Đủ worktree, Diff &amp; Merge
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewFolderWithGit(false)}
                        disabled={isCreating}
                        className={cn(
                          'rounded-lg border p-2 text-left transition-colors',
                          !newFolderWithGit
                            ? 'border-sky-500/45 bg-sky-500/10'
                            : 'border-border/70 bg-primary/40 hover:bg-secondary/70'
                        )}
                      >
                        <div className="text-[11px] font-semibold text-high">
                          📁 Folder thuần
                        </div>
                        <div className="mt-0.5 text-[10px] text-low">
                          Không Git · làm trực tiếp luôn
                        </div>
                      </button>
                    </div>
                  </div>
                )}

                {/* Later Info Card */}
                {sourceMode === 'later' && (
                  <div className="rounded-xl border border-dashed border-border/80 bg-secondary/25 px-3 py-2.5 text-center text-[11.5px] leading-relaxed text-low">
                    {t(
                      'createProjectDialog.laterNote',
                      'Bạn có thể tạo bảng Kanban trước rồi gắn Git Repo hoặc Folder trực tiếp sau bất cứ lúc nào.'
                    )}
                  </div>
                )}
              </div>
            )}

            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </div>

          <div className="grid w-full grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleCancel}
              disabled={isCreating}
              className="w-full rounded-lg border border-border bg-secondary/70 px-4 py-2 text-xs font-medium text-normal transition-colors hover:bg-secondary hover:text-high disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t('common:buttons.cancel', 'Huỷ')}
            </button>
            <button
              type="button"
              onClick={() => void handleCreate()}
              disabled={!name.trim() || isCreating || isInspecting}
              className="w-full rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitButtonLabel}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }
);

export const CreateProjectDialog = defineModal<
  CreateProjectDialogProps,
  CreateProjectResult
>(CreateProjectDialogImpl);
