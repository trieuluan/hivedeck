import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GlobeIcon } from '@phosphor-icons/react';
import { useWorkspacesContext } from '@/shared/hooks/useWorkspacesContext';
import { kanbanApi } from '@/shared/lib/api';
import { IssueArtifacts, type Artifact } from '@/pages/kanban/IssueArtifacts';
import { useBrowserTabsStore } from '@/shared/stores/useBrowserTabsStore';
import {
  RIGHT_MAIN_PANEL_MODES,
  useWorkspacePanelState,
} from '@/shared/stores/useUiPreferencesStore';
import { cn } from '@/shared/lib/utils';

interface WorkspaceArtifactsContainerProps {
  workspaceId: string;
  className?: string;
}

export function WorkspaceArtifactsContainer({
  workspaceId,
  className,
}: WorkspaceArtifactsContainerProps) {
  const { workspaces: remoteWorkspaces } = useWorkspacesContext();
  const { openAuxiliaryTab } = useWorkspacePanelState(workspaceId);

  const linkedIssueId = useMemo(() => {
    const match = remoteWorkspaces.find(
      (w) => w.local_workspace_id === workspaceId
    );
    return match?.issue_id ?? null;
  }, [remoteWorkspaces, workspaceId]);

  const { data: linkedIssue } = useQuery({
    queryKey: ['issue', linkedIssueId],
    queryFn: () => kanbanApi.getIssue(linkedIssueId!),
    enabled: !!linkedIssueId,
  });

  const effectiveIssueId = linkedIssueId ?? workspaceId;

  const { data: artifactFiles = [] } = useQuery<Artifact[]>({
    queryKey: ['artifacts', effectiveIssueId],
    queryFn: async () => {
      const response = await fetch(`/api/issues/${effectiveIssueId}/artifacts`);
      if (!response.ok) return [];
      const body = await response.json();
      return body?.success && Array.isArray(body.data) ? body.data : [];
    },
    refetchInterval: 5000,
  });

  const htmlMockups = useMemo(
    () => artifactFiles.filter((f) => /\.html?$/i.test(f.name)),
    [artifactFiles]
  );

  const handleOpenMockupInBrowser = (file: Artifact) => {
    const previewUrl = `${window.location.origin}/api/artifact-preview/${workspaceId}/${file.path}`;
    useBrowserTabsStore
      .getState()
      .createTab(workspaceId, previewUrl, { title: file.name, activate: true });
    openAuxiliaryTab(RIGHT_MAIN_PANEL_MODES.PREVIEW);
  };

  return (
    <div className={cn('h-full overflow-y-auto bg-primary p-base', className)}>
      {!linkedIssueId && (
        <div className="mb-base rounded-sm border border-border bg-secondary/60 px-base py-half text-xs text-low">
          Hiển thị artifacts lưu riêng cho workspace này (chưa gắn issue trên
          Kanban).
        </div>
      )}
      {htmlMockups.length > 0 && (
        <div className="mb-base flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-secondary/60 px-2.5 py-2">
          <span className="text-xs font-medium text-normal mr-1">
            Mở tương tác trên Browser:
          </span>
          {htmlMockups.map((file) => (
            <button
              key={file.path}
              type="button"
              onClick={() => handleOpenMockupInBrowser(file)}
              className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-primary px-2 py-1 text-xs font-medium text-high hover:border-brand/60 hover:text-brand transition-[transform,border-color,color] duration-150 active:scale-95"
            >
              <GlobeIcon className="size-3.5 text-brand shrink-0" />
              <span className="truncate max-w-[200px]">{file.name}</span>
            </button>
          ))}
        </div>
      )}
      <IssueArtifacts
        issueId={effectiveIssueId}
        description={linkedIssue?.description ?? null}
      />
    </div>
  );
}
