import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowsClockwiseIcon,
  ArrowsInSimpleIcon,
  ArrowsOutSimpleIcon,
  AtIcon,
  CaretDownIcon,
  CaretRightIcon,
  CheckIcon,
  ClipboardTextIcon,
  FolderOpenIcon,
  FolderSimpleIcon,
  MagnifyingGlassIcon,
  SpinnerIcon,
} from '@phosphor-icons/react';
import { useTheme } from '@/shared/hooks/useTheme';
import { getActualTheme } from '@/shared/lib/theme';
import { getFileIcon } from '@/shared/lib/fileTypeIcon';
import { writeClipboardViaBridge } from '@/shared/lib/clipboard';
import { formatWorkspaceChatFileMention } from '@/shared/lib/workspaceChatMention';
import { useWorkspaceContext } from '@/shared/hooks/useWorkspaceContext';
import { useWorkspaceRepo } from '@/shared/hooks/useWorkspaceRepo';
import { makeLocalApiRequest } from '@/shared/lib/localApiTransport';
import { cn } from '@/shared/lib/utils';
import { useDiffs } from '@/shared/stores/useWorkspaceDiffStore';
import {
  openInWorkbench,
  useWorkbenchInspectorStore,
} from '@/shared/stores/useWorkbenchInspectorStore';
import {
  buildDefaultCollapsedFolderPaths,
  buildWorkspaceFolderTree,
  collectAllFolderPaths,
  filterWorkspaceFolderTree,
  type FolderTreeNode,
} from '@/shared/lib/workspaceFolderTree';

export interface WorkspaceFolderExplorerProps {
  workspaceId: string;
  compact?: boolean;
  className?: string;
}

export function WorkspaceFolderExplorer({
  workspaceId,
  compact = false,
  className,
}: WorkspaceFolderExplorerProps) {
  const { theme } = useTheme();
  const actualTheme = getActualTheme(theme);
  const [search, setSearch] = useState('');
  const [copiedFilePath, setCopiedFilePath] = useState<string | null>(null);
  const [insertedFilePath, setInsertedFilePath] = useState<string | null>(null);
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(
    () => new Set()
  );
  const initializedWsRef = useRef<string | null>(null);
  const knownFoldersRef = useRef<Set<string>>(new Set());

  const { activeWorkspaces } = useWorkspaceContext();
  const { repos } = useWorkspaceRepo(workspaceId);
  const singleRepoName = repos.length === 1 ? repos[0].name : null;
  const defaultWorkingDir =
    repos.length === 1 ? repos[0].default_working_dir : null;
  const isWorkspaceRunning = useMemo(
    () => activeWorkspaces.some((w) => w.id === workspaceId && w.isRunning),
    [activeWorkspaces, workspaceId]
  );
  const wasRunningRef = useRef(isWorkspaceRunning);

  const diffs = useDiffs();
  const diffChangeByPath = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of diffs) {
      const key = (d.newPath ?? d.oldPath ?? '').replace(/^\/+/, '');
      if (key) map.set(key, d.change);
    }
    return map;
  }, [diffs]);

  const inspectorTabs = useWorkbenchInspectorStore(
    (s) => s.tabsByWorkspace[workspaceId]
  );
  const activeInspectorTabId = useWorkbenchInspectorStore(
    (s) => s.activeTabIdByWorkspace[workspaceId]
  );
  const selectedFilePath = useMemo(() => {
    if (!activeInspectorTabId) return null;
    const match = (inspectorTabs ?? []).find(
      (t) => t.id === activeInspectorTabId
    );
    return match?.path ?? null;
  }, [activeInspectorTabId, inspectorTabs]);

  const {
    data: files = [],
    isLoading,
    isFetching,
    refetch,
  } = useQuery<string[]>({
    queryKey: ['workbench-folder-files', workspaceId],
    queryFn: async () => {
      const response = await makeLocalApiRequest(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/files/index`
      );
      if (!response.ok) return [];
      const body = (await response.json()) as {
        success?: boolean;
        data?: { files?: string[] };
      };
      return body?.success && Array.isArray(body.data?.files)
        ? body.data.files
        : [];
    },
    enabled: Boolean(workspaceId),
    refetchInterval: isWorkspaceRunning ? 4000 : 8000,
  });

  useEffect(() => {
    if (wasRunningRef.current && !isWorkspaceRunning) {
      void refetch();
    }
    wasRunningRef.current = isWorkspaceRunning;
  }, [isWorkspaceRunning, refetch]);

  const tree = useMemo(() => buildWorkspaceFolderTree(files), [files]);
  const allFolderPaths = useMemo(() => collectAllFolderPaths(tree), [tree]);

  useEffect(() => {
    initializedWsRef.current = null;
    knownFoldersRef.current = new Set();
    setCollapsedPaths(new Set());
  }, [workspaceId]);

  useEffect(() => {
    if (tree.length === 0) return;

    if (initializedWsRef.current !== workspaceId) {
      initializedWsRef.current = workspaceId;
      knownFoldersRef.current = new Set(allFolderPaths);
      setCollapsedPaths(buildDefaultCollapsedFolderPaths(tree));
      return;
    }

    const newlyDiscoveredDotFolders: string[] = [];
    const checkDotFolders = (list: FolderTreeNode[]) => {
      for (const node of list) {
        if (node.type !== 'folder') continue;
        if (!knownFoldersRef.current.has(node.path)) {
          knownFoldersRef.current.add(node.path);
          if (node.isDotHidden) {
            newlyDiscoveredDotFolders.push(node.path);
          }
        }
        if (node.children) checkDotFolders(node.children);
      }
    };
    checkDotFolders(tree);

    if (newlyDiscoveredDotFolders.length > 0) {
      setCollapsedPaths((prev) => {
        const next = new Set(prev);
        for (const p of newlyDiscoveredDotFolders) next.add(p);
        return next;
      });
    }
  }, [allFolderPaths, tree, workspaceId]);

  const pinnedDocs = useMemo(() => {
    return files
      .filter((f) => /\.(md|mdx|markdown|html)$/i.test(f))
      .sort((a, b) => {
        const aScore = /(?:plan|readme)/i.test(a) ? 0 : a.split('/').length;
        const bScore = /(?:plan|readme)/i.test(b) ? 0 : b.split('/').length;
        return aScore - bScore || a.localeCompare(b);
      })
      .slice(0, 6);
  }, [files]);

  const { nodes: visibleNodes, autoExpandedPaths } = useMemo(
    () => filterWorkspaceFolderTree(tree, search),
    [search, tree]
  );

  const isSearching = search.trim().length > 0;
  const isAllExpanded =
    allFolderPaths.length > 0 &&
    allFolderPaths.every((p) => !collapsedPaths.has(p));

  const handleToggleFolder = useCallback((folderPath: string) => {
    setCollapsedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) {
        next.delete(folderPath);
      } else {
        next.add(folderPath);
      }
      return next;
    });
  }, []);

  const handleToggleExpandAll = useCallback(() => {
    if (isAllExpanded) {
      setCollapsedPaths(new Set(allFolderPaths));
    } else {
      setCollapsedPaths(new Set());
    }
  }, [allFolderPaths, isAllExpanded]);

  const handleSelectFile = useCallback(
    (filePath: string) => {
      const hasDiff = diffChangeByPath.has(filePath);
      openInWorkbench(workspaceId, {
        type: 'file',
        path: filePath,
        hasDiff,
        preferCode: !hasDiff,
      });
    },
    [diffChangeByPath, workspaceId]
  );

  const renderTreeNodes = (nodes: FolderTreeNode[], depth = 0) => {
    return nodes.map((node) => {
      if (node.type === 'folder') {
        const isExpanded = isSearching
          ? autoExpandedPaths.has(node.path) || !collapsedPaths.has(node.path)
          : !collapsedPaths.has(node.path);

        return (
          <div key={node.id}>
            <button
              type="button"
              onClick={() => handleToggleFolder(node.path)}
              style={{ paddingLeft: `${depth * 14 + (compact ? 6 : 10)}px` }}
              title={node.path}
              className="w-full flex items-center justify-between gap-1.5 pr-2.5 py-1 text-left hover:bg-secondary/60 transition-colors group"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                {isExpanded ? (
                  <CaretDownIcon
                    className="size-3 shrink-0 text-low"
                    weight="fill"
                  />
                ) : (
                  <CaretRightIcon
                    className="size-3 shrink-0 text-low"
                    weight="fill"
                  />
                )}
                {isExpanded ? (
                  <FolderOpenIcon
                    className={cn(
                      'size-3.5 shrink-0',
                      node.isDotHidden ? 'text-low/70' : 'text-sky-400'
                    )}
                    weight="fill"
                  />
                ) : (
                  <FolderSimpleIcon
                    className={cn(
                      'size-3.5 shrink-0',
                      node.isDotHidden ? 'text-low/70' : 'text-sky-400/80'
                    )}
                    weight="fill"
                  />
                )}
                <span
                  className={cn(
                    'truncate text-xs font-medium',
                    node.isDotHidden
                      ? 'text-low group-hover:text-normal'
                      : 'text-normal group-hover:text-high'
                  )}
                >
                  {node.name}
                </span>
              </span>
              <span className="shrink-0 rounded bg-secondary/70 px-1 py-px font-ibm-plex-mono text-[10px] text-low/90 tabular-nums">
                {node.fileCount}
              </span>
            </button>
            {isExpanded && node.children && node.children.length > 0 && (
              <div>{renderTreeNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }

      const Icon = getFileIcon(node.name, actualTheme);
      const diffChange = diffChangeByPath.get(node.path);
      const isSelected = selectedFilePath === node.path;

      return (
        <div
          key={node.id}
          className={cn(
            'group flex items-center justify-between gap-1 pr-2 transition-colors',
            isSelected
              ? 'bg-brand/15 text-high'
              : 'hover:bg-secondary/50 text-normal'
          )}
        >
          <button
            type="button"
            onClick={() => handleSelectFile(node.path)}
            style={{ paddingLeft: `${depth * 14 + (compact ? 22 : 26)}px` }}
            title={node.path}
            className="flex flex-1 min-w-0 items-center gap-1.5 py-1 text-left"
          >
            <Icon className="size-3.5 shrink-0" />
            <span
              className={cn(
                'truncate text-xs',
                isSelected
                  ? 'font-semibold text-high'
                  : node.isDotHidden
                    ? 'text-low'
                    : 'font-medium text-normal'
              )}
            >
              {node.name}
            </span>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <div className="hidden group-hover:flex group-focus-within:flex items-center gap-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  window.dispatchEvent(
                    new CustomEvent('hivekanban:insert-chat-markdown', {
                      detail: {
                        workspaceId,
                        markdown: formatWorkspaceChatFileMention(node.path, {
                          singleRepoName,
                          defaultWorkingDir,
                        }),
                      },
                    })
                  );
                  setInsertedFilePath(node.path);
                  window.setTimeout(() => setInsertedFilePath(null), 1200);
                }}
                title="Chèn @đường_dẫn vào Chat"
                aria-label={`Chèn @${node.name} vào Chat`}
                className="inline-flex h-5 w-5 items-center justify-center rounded text-low hover:bg-primary hover:text-sky-300 transition-colors"
              >
                {insertedFilePath === node.path ? (
                  <CheckIcon
                    className="size-3 text-emerald-400"
                    weight="bold"
                  />
                ) : (
                  <AtIcon className="size-3" weight="bold" />
                )}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void writeClipboardViaBridge(node.path);
                  setCopiedFilePath(node.path);
                  window.setTimeout(() => setCopiedFilePath(null), 1200);
                }}
                title="Copy đường dẫn tệp"
                aria-label={`Copy đường dẫn ${node.name}`}
                className="inline-flex h-5 w-5 items-center justify-center rounded text-low hover:bg-primary hover:text-normal transition-colors"
              >
                {copiedFilePath === node.path ? (
                  <CheckIcon
                    className="size-3 text-emerald-400"
                    weight="bold"
                  />
                ) : (
                  <ClipboardTextIcon className="size-3" />
                )}
              </button>
            </div>
            {diffChange && (
              <span
                className={cn(
                  'shrink-0 font-ibm-plex-mono text-[10px] font-semibold uppercase',
                  diffChange === 'added'
                    ? 'text-emerald-400'
                    : diffChange === 'deleted'
                      ? 'text-rose-400'
                      : 'text-amber-400'
                )}
              >
                {diffChange === 'added'
                  ? 'A'
                  : diffChange === 'deleted'
                    ? 'D'
                    : 'M'}
              </span>
            )}
          </div>
        </div>
      );
    });
  };

  return (
    <div
      className={cn(
        'h-full min-h-0 flex flex-col',
        compact ? 'bg-secondary/40' : 'bg-primary',
        className
      )}
    >
      {compact ? (
        <div className="flex items-center gap-1 border-b border-border/70 px-2 py-1.5 shrink-0">
          <div className="relative flex-1 min-w-0">
            <MagnifyingGlassIcon className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 size-3 text-low" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tệp..."
              className="h-6 w-full rounded border border-border bg-primary pl-6 pr-2 text-[11px] text-normal placeholder:text-low focus:border-sky-400/60 focus:outline-none"
            />
          </div>
          {allFolderPaths.length > 0 && (
            <button
              type="button"
              onClick={handleToggleExpandAll}
              title={isAllExpanded ? 'Thu gọn tất cả' : 'Mở rộng tất cả'}
              aria-label={isAllExpanded ? 'Thu gọn tất cả' : 'Mở rộng tất cả'}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border bg-primary text-low hover:text-normal transition-colors"
            >
              {isAllExpanded ? (
                <ArrowsInSimpleIcon className="size-3.5" />
              ) : (
                <ArrowsOutSimpleIcon className="size-3.5" />
              )}
            </button>
          )}
        </div>
      ) : (
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-secondary/30 px-3 text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <FolderOpenIcon
              className="size-4 shrink-0 text-sky-400"
              weight="bold"
            />
            <span className="font-semibold text-high truncate">
              Tệp trong thư mục
            </span>
            <span className="rounded bg-secondary px-1.5 py-0.5 font-ibm-plex-mono text-[10px] text-low">
              {files.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-1 justify-end max-w-[300px]">
            <div className="relative flex-1 min-w-0">
              <MagnifyingGlassIcon className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 size-3.5 text-low" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm nhanh tệp..."
                className="h-7 w-full rounded border border-border bg-primary pl-7 pr-2 text-xs text-normal placeholder:text-low focus:border-sky-400/60 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent('hivekanban:open-quick-file-picker', {
                    detail: { workspaceId },
                  })
                )
              }
              title="Tìm nhanh tệp (⌘P / Ctrl+P)"
              className="hidden sm:inline-flex h-7 items-center rounded border border-border bg-primary px-1.5 font-ibm-plex-mono text-[10px] text-low hover:text-normal transition-colors shrink-0"
            >
              ⌘P
            </button>
            <button
              type="button"
              onClick={() => void refetch()}
              title="Làm mới danh sách tệp"
              aria-label="Làm mới danh sách tệp"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-border bg-primary text-low hover:text-normal transition-colors"
            >
              <ArrowsClockwiseIcon
                className={cn(
                  'size-3.5',
                  isFetching && !isLoading && 'animate-spin text-sky-400'
                )}
              />
            </button>
            {allFolderPaths.length > 0 && (
              <button
                type="button"
                onClick={handleToggleExpandAll}
                title={isAllExpanded ? 'Thu gọn tất cả' : 'Mở rộng tất cả'}
                aria-label={isAllExpanded ? 'Thu gọn tất cả' : 'Mở rộng tất cả'}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-border bg-primary text-low hover:text-normal transition-colors"
              >
                {isAllExpanded ? (
                  <ArrowsInSimpleIcon className="size-3.5" />
                ) : (
                  <ArrowsOutSimpleIcon className="size-3.5" />
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {!compact && pinnedDocs.length > 0 && !isSearching && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 bg-secondary/20 px-3 py-2">
          <span className="text-[10.5px] font-medium text-low mr-0.5">
            Mở nhanh:
          </span>
          {pinnedDocs.map((docPath) => {
            const Icon = getFileIcon(docPath, actualTheme);
            const label = docPath.split('/').pop() ?? docPath;
            return (
              <button
                key={docPath}
                type="button"
                onClick={() => handleSelectFile(docPath)}
                title={docPath}
                className="inline-flex items-center gap-1 rounded border border-border bg-secondary/60 px-2 py-0.5 text-[11px] text-normal hover:border-sky-400/50 hover:text-high transition-colors max-w-[220px]"
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate font-ibm-plex-mono">{label}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto py-1">
        {isLoading ? (
          <div className="flex items-center gap-2 px-4 py-4 text-xs text-low">
            <SpinnerIcon className="size-4 animate-spin" />
            <span>Đang lập cây thư mục…</span>
          </div>
        ) : visibleNodes.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-low">
            {isSearching
              ? 'Không tìm thấy tệp nào khớp từ khoá.'
              : 'Thư mục chưa có tệp hoặc nhấn vào một tệp trong Chat để xem tại đây.'}
          </div>
        ) : (
          <div>{renderTreeNodes(visibleNodes)}</div>
        )}
      </div>
    </div>
  );
}
