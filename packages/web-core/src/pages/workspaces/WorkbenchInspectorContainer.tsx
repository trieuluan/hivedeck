import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowsOutSimpleIcon,
  CheckIcon,
  CopyIcon,
  DownloadSimpleIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  SpinnerIcon,
} from '@phosphor-icons/react';
import {
  DiffViewBody,
  useDiffData,
} from '@vibe/ui/components/PierreConversationDiff';
import type { Diff } from 'shared/types';
import {
  fileUrl,
  formatJsonContent,
  size as formatBytes,
} from '@/pages/kanban/IssueArtifacts';
import { ArtifactPreviewDialog } from '@/shared/dialogs/wysiwyg/ArtifactPreviewDialog';
import { ImagePreviewDialog } from '@/shared/dialogs/wysiwyg/ImagePreviewDialog';
import { MarkdownPreview } from '@/shared/components/MarkdownPreview';
import { useTheme } from '@/shared/hooks/useTheme';
import { getActualTheme } from '@/shared/lib/theme';
import { getFileIcon } from '@/shared/lib/fileTypeIcon';
import { writeClipboardViaBridge } from '@/shared/lib/clipboard';
import { makeLocalApiRequest } from '@/shared/lib/localApiTransport';
import { cn } from '@/shared/lib/utils';
import { useDiffs } from '@/shared/stores/useWorkspaceDiffStore';
import { useDiffViewMode } from '@/shared/stores/useDiffViewStore';
import {
  RIGHT_MAIN_PANEL_MODES,
  useWorkspacePanelState,
} from '@/shared/stores/useUiPreferencesStore';
import {
  isImageFileOrMime,
  useWorkbenchInspectorStore,
  type WorkbenchInspectorTab,
} from '@/shared/stores/useWorkbenchInspectorStore';

interface WorkspaceFileContentResponse {
  path: string;
  display_path: string;
  repo_name: string | null;
  mime: string;
  size_bytes: number;
  is_binary: boolean;
  truncated: boolean;
  content: string | null;
}

interface WorkbenchInspectorContainerProps {
  workspaceId: string;
  className?: string;
}

function findMatchingDiffForPath(diffs: Diff[], rawPath: string): Diff | null {
  const clean = rawPath.replace(/^file:\/\//, '').split(/[?#]/)[0] ?? rawPath;
  const exact = diffs.find(
    (d) => d.newPath === clean || d.oldPath === clean
  );
  if (exact) return exact;

  const normalized = clean.replace(/^\/+/, '');
  for (const d of diffs) {
    const candidate = d.newPath ?? d.oldPath;
    if (!candidate) continue;
    if (
      candidate === normalized ||
      clean.endsWith('/' + candidate) ||
      candidate.endsWith('/' + normalized)
    ) {
      return d;
    }
  }
  return null;
}

function InlineImageViewer({
  tab,
}: {
  tab: WorkbenchInspectorTab;
}) {
  const [zoomMode, setZoomMode] = useState<'fit' | 'actual'>('fit');
  const [zoomScale, setZoomScale] = useState(1);
  const [dimensions, setDimensions] = useState<{ w: number; h: number } | null>(
    null
  );
  const [loadError, setLoadError] = useState(false);

  const src =
    tab.imageUrl ??
    (tab.issueId && tab.path ? fileUrl(tab.issueId, tab.path) : '');

  useEffect(() => {
    setZoomMode('fit');
    setZoomScale(1);
    setDimensions(null);
    setLoadError(false);
  }, [src, tab.id]);

  const handleOpenFullscreen = () => {
    if (tab.kind === 'artifact' && tab.issueId && tab.path) {
      void ArtifactPreviewDialog.show({
        issueId: tab.issueId,
        path: tab.path,
      });
      return;
    }
    if (!src) return;
    void ImagePreviewDialog.show({
      imageUrl: src,
      altText: tab.title,
      fileName: tab.title,
      format: tab.mime?.split('/')[1]?.toUpperCase(),
      sizeBytes: tab.sizeBytes != null ? BigInt(tab.sizeBytes) : undefined,
    });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-primary">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-secondary/30 px-3 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-ibm-plex-mono font-medium text-high">
            {tab.title}
          </span>
          {(dimensions || tab.sizeBytes != null) && (
            <span className="hidden sm:inline-flex shrink-0 rounded border border-border bg-primary/70 px-1.5 py-0.5 text-[11px] text-low tabular-nums">
              {dimensions ? `${dimensions.w} × ${dimensions.h}` : ''}
              {dimensions && tab.sizeBytes ? ' · ' : ''}
              {tab.sizeBytes ? formatBytes(tab.sizeBytes) : ''}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <div className="inline-flex items-center rounded-sm border border-border bg-primary p-0.5">
            <button
              type="button"
              onClick={() => {
                setZoomMode('fit');
                setZoomScale(1);
              }}
              className={cn(
                'rounded-sm px-2 py-0.5 text-xs font-medium transition-colors',
                zoomMode === 'fit'
                  ? 'bg-brand text-white'
                  : 'text-low hover:text-normal'
              )}
            >
              Vừa khung
            </button>
            <button
              type="button"
              onClick={() => {
                setZoomMode('actual');
                setZoomScale(1);
              }}
              className={cn(
                'rounded-sm px-2 py-0.5 text-xs font-medium transition-colors',
                zoomMode === 'actual' && zoomScale === 1
                  ? 'bg-brand text-white'
                  : 'text-low hover:text-normal'
              )}
            >
              1:1
            </button>
          </div>

          <div className="hidden sm:inline-flex items-center gap-0.5 rounded-sm border border-border bg-primary p-0.5">
            <button
              type="button"
              onClick={() => {
                setZoomMode('actual');
                setZoomScale((s) =>
                  Math.max(0.25, Number((s - 0.25).toFixed(2)))
                );
              }}
              aria-label="Thu nhỏ"
              title="Thu nhỏ"
              className="rounded-sm p-1 text-low hover:bg-secondary hover:text-normal"
            >
              <MagnifyingGlassMinusIcon className="size-3.5" />
            </button>
            <span className="min-w-[42px] text-center font-ibm-plex-mono text-[11px] text-normal tabular-nums">
              {zoomMode === 'fit' ? 'Fit' : `${Math.round(zoomScale * 100)}%`}
            </span>
            <button
              type="button"
              onClick={() => {
                setZoomMode('actual');
                setZoomScale((s) =>
                  Math.min(3, Number((s + 0.25).toFixed(2)))
                );
              }}
              aria-label="Phóng to"
              title="Phóng to"
              className="rounded-sm p-1 text-low hover:bg-secondary hover:text-normal"
            >
              <MagnifyingGlassPlusIcon className="size-3.5" />
            </button>
          </div>

          {src && (
            <a
              href={src}
              download={tab.title}
              aria-label="Tải xuống"
              title="Tải xuống"
              className="inline-flex h-7 w-7 items-center justify-center rounded-sm border border-border bg-primary text-low hover:text-normal transition-colors"
            >
              <DownloadSimpleIcon className="size-3.5" />
            </a>
          )}

          <button
            type="button"
            onClick={handleOpenFullscreen}
            title="Phóng toàn màn hình"
            aria-label="Phóng toàn màn hình"
            className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-primary px-2 text-xs text-low hover:text-normal transition-colors"
          >
            <ArrowsOutSimpleIcon className="size-3.5" />
          </button>
        </div>
      </div>

      <div className="flex flex-1 min-h-0 items-center justify-center overflow-auto bg-secondary/20 p-4">
        {loadError || !src ? (
          <div className="text-xs text-error">Không thể tải ảnh xem trước.</div>
        ) : (
          <img
            src={src}
            alt={tab.title}
            onClick={() => {
              setZoomMode((m) => (m === 'fit' ? 'actual' : 'fit'));
              setZoomScale(1);
            }}
            onLoad={(e) =>
              setDimensions({
                w: e.currentTarget.naturalWidth,
                h: e.currentTarget.naturalHeight,
              })
            }
            onError={() => setLoadError(true)}
            style={
              zoomMode === 'actual' && dimensions
                ? {
                    width: Math.round(dimensions.w * zoomScale),
                    height: Math.round(dimensions.h * zoomScale),
                  }
                : undefined
            }
            className={cn(
              'rounded-md border border-border bg-primary shadow-md transition-transform',
              zoomMode === 'fit'
                ? 'max-h-full max-w-full cursor-zoom-in object-contain'
                : 'max-h-none max-w-none shrink-0 cursor-zoom-out'
            )}
          />
        )}
      </div>
    </div>
  );
}

function InlineArtifactDocViewer({
  workspaceId,
  tab,
}: {
  workspaceId: string;
  tab: WorkbenchInspectorTab;
}) {
  const { theme } = useTheme();
  const actualTheme = getActualTheme(theme);
  const updateTab = useWorkbenchInspectorStore((s) => s.updateInspectorTab);
  const [copied, setCopied] = useState(false);

  const issueId = tab.issueId ?? workspaceId;
  const docSubMode = tab.docSubMode ?? 'rendered';
  const isMarkdown = /\.md(?:own)?$/i.test(tab.path);
  const isJsonLike = /\.(json|jsonl|ndjson)$/i.test(tab.path);

  const { data: content, isLoading, error } = useQuery<string>({
    queryKey: ['workbench-artifact-text', issueId, tab.path],
    queryFn: async () => {
      const response = await fetch(fileUrl(issueId, tab.path), {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Không thể tải nội dung artifact');
      return response.text();
    },
    enabled: Boolean(issueId && tab.path),
  });

  const displayedText = useMemo(() => {
    if (content == null) return '';
    if (isJsonLike && docSubMode === 'rendered') {
      return formatJsonContent(tab.title, content);
    }
    return content;
  }, [content, docSubMode, isJsonLike, tab.title]);

  const handleCopy = async () => {
    if (!displayedText) return;
    await writeClipboardViaBridge(displayedText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-primary">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-secondary/30 px-3 text-xs">
        <span
          className="truncate font-ibm-plex-mono text-normal"
          title={tab.path}
        >
          {tab.path}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {(isMarkdown || isJsonLike) && (
            <div className="inline-flex rounded-sm border border-border bg-primary p-0.5">
              <button
                type="button"
                onClick={() =>
                  updateTab(workspaceId, tab.id, { docSubMode: 'rendered' })
                }
                className={cn(
                  'rounded-sm px-2 py-0.5 text-xs font-medium transition-colors',
                  docSubMode === 'rendered'
                    ? 'bg-brand text-white'
                    : 'text-low hover:text-normal'
                )}
              >
                {isJsonLike ? 'Format JSON' : 'Xem đẹp'}
              </button>
              <button
                type="button"
                onClick={() =>
                  updateTab(workspaceId, tab.id, { docSubMode: 'raw' })
                }
                className={cn(
                  'rounded-sm px-2 py-0.5 text-xs font-medium transition-colors',
                  docSubMode === 'raw'
                    ? 'bg-brand text-white'
                    : 'text-low hover:text-normal'
                )}
              >
                Raw
              </button>
            </div>
          )}

          {content != null && (
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-primary px-2 text-xs text-low hover:text-normal transition-colors"
            >
              {copied ? (
                <>
                  <CheckIcon className="size-3.5 text-emerald-400" weight="bold" />
                  <span className="text-emerald-400">Đã copy</span>
                </>
              ) : (
                <>
                  <CopyIcon className="size-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
          )}

          <a
            href={fileUrl(issueId, tab.path)}
            download={tab.title}
            aria-label="Tải xuống"
            title="Tải xuống"
            className="inline-flex h-7 w-7 items-center justify-center rounded-sm border border-border bg-primary text-low hover:text-normal transition-colors"
          >
            <DownloadSimpleIcon className="size-3.5" />
          </a>

          <button
            type="button"
            onClick={() =>
              void ArtifactPreviewDialog.show({
                issueId,
                path: tab.path,
              })
            }
            aria-label="Phóng toàn màn hình"
            title="Phóng toàn màn hình"
            className="inline-flex h-7 w-7 items-center justify-center rounded-sm border border-border bg-primary text-low hover:text-normal transition-colors"
          >
            <ArrowsOutSimpleIcon className="size-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-4">
        {isLoading ? (
          <div className="flex items-center gap-2 text-xs text-low">
            <SpinnerIcon className="size-4 animate-spin" />
            <span>Đang tải tài liệu…</span>
          </div>
        ) : error ? (
          <div className="text-xs text-error">
            Không thể đọc nội dung artifact này.
          </div>
        ) : isMarkdown && docSubMode === 'rendered' ? (
          <div className="mx-auto max-w-3xl select-text">
            <MarkdownPreview content={displayedText} theme={actualTheme} />
          </div>
        ) : (
          <pre className="whitespace-pre-wrap break-words font-ibm-plex-mono text-xs leading-relaxed text-normal select-text">
            {displayedText}
          </pre>
        )}
      </div>
    </div>
  );
}

function InlineWorkspaceFileViewer({
  workspaceId,
  tab,
}: {
  workspaceId: string;
  tab: WorkbenchInspectorTab;
}) {
  const { theme } = useTheme();
  const actualTheme = getActualTheme(theme);
  const diffMode = useDiffViewMode();
  const diffs = useDiffs();
  const updateTab = useWorkbenchInspectorStore((s) => s.updateInspectorTab);
  const { openAuxiliaryTab } = useWorkspacePanelState(workspaceId);
  const [copied, setCopied] = useState(false);
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const matchedDiff = useMemo(
    () => findMatchingDiffForPath(diffs, tab.path),
    [diffs, tab.path]
  );

  // Default to Diff first whenever file has Git changes (User Decision #1)
  const effectiveSubMode: 'diff' | 'code' =
    matchedDiff && (tab.codeSubMode ?? 'diff') === 'diff' ? 'diff' : 'code';

  const diffData = useDiffData(
    matchedDiff && !matchedDiff.contentOmitted
      ? {
          type: 'content',
          oldContent: matchedDiff.oldContent ?? '',
          newContent: matchedDiff.newContent ?? '',
          oldPath: matchedDiff.oldPath ?? undefined,
          newPath: matchedDiff.newPath ?? tab.path,
        }
      : { type: 'unified', path: tab.path, unifiedDiff: '' }
  );

  const {
    data: fileResponse,
    isLoading,
    error,
  } = useQuery<WorkspaceFileContentResponse>({
    queryKey: ['workbench-file-content', workspaceId, tab.path, tab.sessionId],
    queryFn: async () => {
      const params = new URLSearchParams({ path: tab.path });
      if (tab.sessionId) params.set('session_id', tab.sessionId);
      const res = await makeLocalApiRequest(
        `/api/workspaces/${workspaceId}/files/content?${params.toString()}`
      );
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const body = await res.json();
      if (!body?.success || !body.data) {
        throw new Error(body?.message || 'Không thể đọc tệp');
      }
      return body.data as WorkspaceFileContentResponse;
    },
    enabled: Boolean(workspaceId && tab.path) && effectiveSubMode === 'code',
  });

  const codeLines = useMemo(() => {
    if (!fileResponse?.content) return [];
    return fileResponse.content.split(/\r?\n/);
  }, [fileResponse?.content]);

  useEffect(() => {
    if (effectiveSubMode !== 'code' || !tab.lineStart || codeLines.length === 0)
      return;
    const targetEl = lineRefs.current[tab.lineStart];
    if (targetEl && typeof targetEl.scrollIntoView === 'function') {
      targetEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [codeLines.length, effectiveSubMode, tab.id, tab.lineStart]);

  const FileIcon = useMemo(
    () => getFileIcon(tab.path, actualTheme),
    [actualTheme, tab.path]
  );

  const displayPath = fileResponse?.display_path || matchedDiff?.newPath || tab.path;
  const copySource =
    effectiveSubMode === 'diff'
      ? (matchedDiff?.newContent ?? '')
      : (fileResponse?.content ?? '');

  const handleCopy = async () => {
    if (!copySource) return;
    await writeClipboardViaBridge(copySource);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  const additions = matchedDiff?.additions ?? diffData.additions;
  const deletions = matchedDiff?.deletions ?? diffData.deletions;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-primary">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-secondary/30 px-3 text-xs">
        <div className="flex min-w-0 items-center gap-1.5">
          <FileIcon className="size-4 shrink-0" />
          <span
            className="truncate font-ibm-plex-mono text-high"
            title={displayPath}
          >
            {displayPath}
          </span>
          {tab.lineStart && (
            <span className="shrink-0 rounded border border-border bg-primary/70 px-1.5 py-0.5 font-ibm-plex-mono text-[11px] text-brand">
              L{tab.lineStart}
              {tab.lineEnd && tab.lineEnd > tab.lineStart
                ? `–${tab.lineEnd}`
                : ''}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {matchedDiff ? (
            <div className="inline-flex rounded-sm border border-border bg-primary p-0.5">
              <button
                type="button"
                onClick={() =>
                  updateTab(workspaceId, tab.id, { codeSubMode: 'diff' })
                }
                className={cn(
                  'inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium transition-colors',
                  effectiveSubMode === 'diff'
                    ? 'bg-brand text-white'
                    : 'text-low hover:text-normal'
                )}
              >
                <span>Diff</span>
                {(additions > 0 || deletions > 0) && (
                  <span className="font-ibm-plex-mono text-[11px] opacity-90">
                    {additions > 0 ? `+${additions}` : ''}
                    {additions > 0 && deletions > 0 ? ' ' : ''}
                    {deletions > 0 ? `-${deletions}` : ''}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  updateTab(workspaceId, tab.id, { codeSubMode: 'code' })
                }
                className={cn(
                  'rounded-sm px-2 py-0.5 text-xs font-medium transition-colors',
                  effectiveSubMode === 'code'
                    ? 'bg-brand text-white'
                    : 'text-low hover:text-normal'
                )}
              >
                Code
              </button>
            </div>
          ) : (
            <span className="hidden sm:inline-flex rounded-sm border border-border bg-primary/60 px-2 py-0.5 font-ibm-plex-mono text-[11px] text-low">
              Read-only
            </span>
          )}

          {copySource && (
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-primary px-2 text-xs text-low hover:text-normal transition-colors"
            >
              {copied ? (
                <>
                  <CheckIcon className="size-3.5 text-emerald-400" weight="bold" />
                  <span className="text-emerald-400">Đã copy</span>
                </>
              ) : (
                <>
                  <CopyIcon className="size-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {effectiveSubMode === 'diff' && matchedDiff ? (
        matchedDiff.contentOmitted ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-xs text-low">
            <p>Diff của tệp này quá lớn nên được thu gọn.</p>
            <button
              type="button"
              onClick={() => openAuxiliaryTab(RIGHT_MAIN_PANEL_MODES.CHANGES)}
              className="rounded-sm border border-border bg-secondary px-3 py-1.5 text-xs font-medium text-high hover:border-brand/60 transition-colors"
            >
              Mở trong tab Changes
            </button>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-auto p-2">
            <DiffViewBody
              fileDiffMetadata={diffData.fileDiffMetadata}
              unifiedDiff={diffData.unifiedDiff}
              isValid={diffData.isValid}
              hideLineNumbers={diffData.hideLineNumbers}
              theme={actualTheme}
              diffMode={diffMode}
            />
          </div>
        )
      ) : (
        <div className="flex-1 min-h-0 overflow-auto py-2">
          {isLoading ? (
            <div className="flex items-center gap-2 px-4 py-3 text-xs text-low">
              <SpinnerIcon className="size-4 animate-spin" />
              <span>Đang tải mã nguồn…</span>
            </div>
          ) : error ? (
            <div className="px-4 py-3 text-xs text-error">
              Không tìm thấy hoặc không có quyền đọc tệp: {tab.path}
            </div>
          ) : fileResponse?.is_binary ? (
            <div className="px-4 py-3 text-xs text-low">
              Đây là tệp nhị phân ({formatBytes(fileResponse.size_bytes)}),
              không hiển thị dạng văn bản.
            </div>
          ) : (
            <div className="min-w-max font-ibm-plex-mono text-xs leading-5 select-text">
              {fileResponse?.truncated && (
                <div className="mx-3 mb-2 rounded-sm border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-300">
                  Tệp lớn hơn 1 MiB — đang hiển thị phần đầu tệp.
                </div>
              )}
              {codeLines.map((lineText, idx) => {
                const lineNum = idx + 1;
                const endLine = tab.lineEnd ?? tab.lineStart ?? -1;
                const isHighlighted = Boolean(
                  tab.lineStart && lineNum >= tab.lineStart && lineNum <= endLine
                );
                return (
                  <div
                    key={lineNum}
                    ref={(node) => {
                      lineRefs.current[lineNum] = node;
                    }}
                    className={cn(
                      'flex items-start px-3 hover:bg-secondary/40',
                      isHighlighted
                        ? 'border-l-2 border-brand bg-brand/15'
                        : 'border-l-2 border-transparent'
                    )}
                  >
                    <span
                      className={cn(
                        'w-12 shrink-0 select-none pr-3 text-right tabular-nums',
                        isHighlighted ? 'font-semibold text-brand' : 'text-low'
                      )}
                    >
                      {lineNum}
                    </span>
                    <span className="whitespace-pre text-normal">
                      {lineText || ' '}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function WorkbenchInspectorContainer({
  workspaceId,
  className,
}: WorkbenchInspectorContainerProps) {
  const tabs = useWorkbenchInspectorStore(
    (s) => s.tabsByWorkspace[workspaceId]
  );
  const activeTabId = useWorkbenchInspectorStore(
    (s) => s.activeTabIdByWorkspace[workspaceId] ?? ''
  );

  const activeTab = useMemo(() => {
    const list = tabs ?? [];
    return list.find((t) => t.id === activeTabId) ?? list[0];
  }, [activeTabId, tabs]);

  if (!activeTab) {
    return (
      <div
        className={cn(
          'flex h-full items-center justify-center p-6 text-xs text-low',
          className
        )}
      >
        Chọn một tệp, ảnh hoặc artifact trong Chat để xem tại đây.
      </div>
    );
  }

  const showAsImage =
    activeTab.kind === 'image' ||
    (activeTab.kind === 'artifact' &&
      isImageFileOrMime(activeTab.path, activeTab.mime));

  return (
    <div className={cn('h-full min-h-0 flex flex-col', className)}>
      {showAsImage ? (
        <InlineImageViewer key={activeTab.id} tab={activeTab} />
      ) : activeTab.kind === 'artifact' ? (
        <InlineArtifactDocViewer
          key={activeTab.id}
          workspaceId={workspaceId}
          tab={activeTab}
        />
      ) : (
        <InlineWorkspaceFileViewer
          key={activeTab.id}
          workspaceId={workspaceId}
          tab={activeTab}
        />
      )}
    </div>
  );
}
