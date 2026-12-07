import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/utils';
import {
  ButtonGroup,
  ButtonGroupItem,
} from '@vibe/ui/components/IconButtonGroup';
import {
  type LogEntry,
  VirtualizedProcessLogs,
} from '@/shared/components/VirtualizedProcessLogs';
import { useLogStream } from '@/shared/hooks/useLogStream';
import { useLogsPanel } from '@/shared/hooks/useLogsPanel';
import { useTerminal } from '@/shared/hooks/useTerminal';
import { useExecutionProcessesContext } from '@/shared/hooks/useExecutionProcessesContext';
import { useWorkspaceContext } from '@/shared/hooks/useWorkspaceContext';
import { useWorkspaceFileIndex } from '@/shared/hooks/useWorkspaceFileIndex';
import { useDiffPaths } from '@/shared/stores/useWorkspaceDiffStore';
import { openInWorkbench } from '@/shared/stores/useWorkbenchInspectorStore';
import {
  classifyFlutterLogLine,
  extractFlutterSessionUrls,
  extractLatestFlutterErrorSummary,
  isFlutterWorkspaceLookup,
  resolveDartStacktraceRef,
  type FlutterLogFilter,
} from '@/shared/lib/flutterLogParser';
import { TerminalPanelContainer } from '@/shared/components/TerminalPanelContainer';
import {
  InteractiveControlBar,
  getInteractiveConfig,
} from './InteractiveControlBar';
import { HeadedApprovalsPanel } from './HeadedApprovalsPanel';
import { HeadedTerminalView } from './HeadedTerminalView';
import {
  ArrowsInSimpleIcon,
  PlusIcon,
  SparkleIcon,
  TerminalWindowIcon,
  WarningIcon,
  XIcon,
} from '@phosphor-icons/react';

export type LogsPanelContent =
  | { type: 'process'; processId: string }
  | {
      type: 'tool';
      toolName: string;
      content: string;
      command: string | undefined;
    }
  | { type: 'terminal' };

interface LogsContentContainerProps {
  className: string;
}

export function LogsContentContainer({ className }: LogsContentContainerProps) {
  const {
    logsPanelContent: content,
    logSearchQuery: searchQuery,
    logCurrentMatchIdx: currentMatchIndex,
    setLogMatchIndices: onMatchIndicesChange,
    expandTerminal,
    collapseTerminal,
  } = useLogsPanel();
  const { t } = useTranslation('common');
  const { workspaceId, workspace } = useWorkspaceContext();
  const { clearWorkspaceTabs, getTabsForWorkspace, createTab } = useTerminal();
  const workspaceFileLookup = useWorkspaceFileIndex(workspaceId);
  const diffPaths = useDiffPaths();
  const { executionProcessesByIdVisible, executionProcessesByIdAll } =
    useExecutionProcessesContext();
  // Get logs for process content (only when type is 'process')
  const processId = content?.type === 'process' ? content.processId : '';
  const { logs, error } = useLogStream(processId);
  const [flutterFilter, setFlutterFilter] = useState<FlutterLogFilter>('all');
  const [dismissedErrorKey, setDismissedErrorKey] = useState<string | null>(null);

  // Resolve the selected process so we can offer interactive (headed) controls.
  const selectedProcess = processId
    ? (executionProcessesByIdVisible[processId] ??
      executionProcessesByIdAll[processId])
    : undefined;
  const interactiveConfig = selectedProcess
    ? getInteractiveConfig(selectedProcess)
    : null;

  // A "live headed session" for the SELECTED process: a running coding-agent
  // execution with an interactive tmux config. This is stricter than the
  // `interactiveConfig` check that gates `InteractiveControlBar` (which also
  // shows for finished headed processes with its buttons disabled): the Terminal
  // view can only attach when the backend will accept it, i.e. the process is
  // actually running. Keyed off the selected process, NOT `useHeadedSession`
  // (which resolves the latest-running headed process for the workspace).
  const isLiveHeaded =
    !!selectedProcess &&
    selectedProcess.run_reason === 'codingagent' &&
    selectedProcess.status === 'running' &&
    interactiveConfig !== null;

  // The Log/Terminal choice, tied to the process it belongs to. The effective
  // view is derived at render time so it falls back to Log SYNCHRONOUSLY both
  // when the selected process changes (stored id no longer matches) and when the
  // process stops being a live headed session (`isLiveHeaded` goes false as its
  // status leaves `running`) — no effect lag, no transient terminal mount for a
  // freshly-selected process.
  const [viewState, setViewState] = useState<{
    processId: string | null;
    view: 'log' | 'terminal';
  }>({ processId: null, view: 'log' });
  const processView: 'log' | 'terminal' =
    isLiveHeaded && viewState.processId === processId ? viewState.view : 'log';

  // "Session ended" notice: show it only when the SAME process we were watching
  // in Terminal transitions from live-headed to not-live — never on ordinary
  // navigation to a different (non-live) process.
  const [sessionEndedNotice, setSessionEndedNotice] = useState(false);
  const prevProcessIdRef = useRef<string | null>(null);
  const wasLiveTerminalRef = useRef(false);
  useEffect(() => {
    const sameProcess = prevProcessIdRef.current === processId;
    if (!sameProcess) {
      setSessionEndedNotice(false);
    } else if (wasLiveTerminalRef.current && !isLiveHeaded) {
      setSessionEndedNotice(true);
    }
    prevProcessIdRef.current = processId;
    wasLiveTerminalRef.current = isLiveHeaded && processView === 'terminal';
  }, [processId, isLiveHeaded, processView]);

  // Reset Flutter log filter when switching processes
  useEffect(() => {
    setFlutterFilter('all');
    setDismissedErrorKey(null);
  }, [processId]);

  const flutterUrls = useMemo(() => extractFlutterSessionUrls(logs), [logs]);
  const isFlutterMode = useMemo(
    () =>
      isFlutterWorkspaceLookup(workspaceFileLookup) ||
      Boolean(flutterUrls.vmServiceUri || flutterUrls.devToolsUrl),
    [flutterUrls.devToolsUrl, flutterUrls.vmServiceUri, workspaceFileLookup]
  );

  const canLinkDartRef = useCallback(
    (rawRef: string) =>
      resolveDartStacktraceRef(rawRef, workspaceFileLookup) !== null,
    [workspaceFileLookup]
  );

  const handleClickDartRef = useCallback(
    (rawRef: string) => {
      if (!workspaceId) return;
      const resolved = resolveDartStacktraceRef(rawRef, workspaceFileLookup);
      if (!resolved) return;
      openInWorkbench(workspaceId, {
        type: 'file',
        path: resolved.path,
        lineStart: resolved.lineStart,
        hasDiff: diffPaths.has(resolved.path),
      });
    },
    [diffPaths, workspaceFileLookup, workspaceId]
  );

  const flutterCounts = useMemo(() => {
    if (!isFlutterMode) return { flutter: 0, error: 0 };
    let flutter = 0;
    let errCount = 0;
    for (const entry of logs) {
      const kind = classifyFlutterLogLine(entry.content);
      if (kind === 'flutter') flutter += 1;
      else if (kind === 'error') errCount += 1;
    }
    return { flutter, error: errCount };
  }, [isFlutterMode, logs]);

  const isCodingAgentProcess = selectedProcess?.run_reason === 'codingagent';
  const showFlutterLogTools =
    isFlutterMode && !isCodingAgentProcess && logs.length > 0;

  const latestFlutterError = useMemo(() => {
    if (!showFlutterLogTools) return null;
    return extractLatestFlutterErrorSummary(logs, workspaceFileLookup);
  }, [logs, showFlutterLogTools, workspaceFileLookup]);

  const displayedProcessLogs = useMemo(() => {
    if (!isFlutterMode || isCodingAgentProcess || flutterFilter === 'all') {
      return logs;
    }
    return logs.filter(
      (entry) => classifyFlutterLogLine(entry.content) === flutterFilter
    );
  }, [flutterFilter, isCodingAgentProcess, isFlutterMode, logs]);

  // Get the current logs based on content type
  const currentLogs = useMemo(() => {
    if (content?.type === 'tool') {
      return content.content
        .split('\n')
        .map((line) => ({ type: 'STDOUT' as const, content: line }));
    }
    return displayedProcessLogs;
  }, [content, displayedProcessLogs]);

  const handleSendFlutterErrorToAgent = useCallback(() => {
    if (!latestFlutterError) return;
    const resolved = latestFlutterError.fileRef
      ? resolveDartStacktraceRef(latestFlutterError.fileRef, workspaceFileLookup)
      : null;
    const fileNote = resolved
      ? ` tại \`${resolved.path}:${resolved.lineStart}\``
      : latestFlutterError.fileRef
        ? ` tại \`${latestFlutterError.fileRef}\``
        : '';
    const markdown = `Sửa lỗi Flutter \`${latestFlutterError.title}\`${fileNote}:\n\`\`\`\n${latestFlutterError.snippet}\n\`\`\``;
    window.dispatchEvent(
      new CustomEvent('hivekanban:insert-chat-markdown', {
        detail: { workspaceId, markdown },
      })
    );
  }, [latestFlutterError, workspaceFileLookup, workspaceId]);

  // Compute which log indices match the search query (reversed for bottom-to-top)
  const matchIndices = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const query = searchQuery.toLowerCase();
    const matches = currentLogs
      .map((log, idx) => (log.content.toLowerCase().includes(query) ? idx : -1))
      .filter((idx) => idx !== -1);
    // Reverse so newest matches (bottom) come first
    return matches.reverse();
  }, [currentLogs, searchQuery]);

  // Report match indices to parent
  useEffect(() => {
    onMatchIndicesChange?.(matchIndices);
  }, [matchIndices, onMatchIndicesChange]);

  const handleCloseAndStopTerminal = useCallback(() => {
    if (workspaceId) {
      clearWorkspaceTabs(workspaceId);
    }
    collapseTerminal();
  }, [clearWorkspaceTabs, collapseTerminal, workspaceId]);

  const handleOpenTerminalFromEmpty = useCallback(() => {
    if (
      workspace?.id &&
      workspace.container_ref &&
      getTabsForWorkspace(workspace.id).length === 0
    ) {
      createTab(workspace.id, workspace.container_ref);
    }
    expandTerminal();
  }, [createTab, expandTerminal, getTabsForWorkspace, workspace]);

  // Empty state
  if (!content) {
    return (
      <div className="w-full h-full bg-secondary flex flex-col items-center justify-center gap-3 text-low px-4 text-center">
        <p className="text-sm">{t('logs.selectProcessToView')}</p>
        <button
          type="button"
          onClick={handleOpenTerminalFromEmpty}
          className="inline-flex items-center gap-1.5 rounded border border-border bg-primary px-3 py-1.5 text-xs font-medium text-normal transition-colors hover:bg-primary/80 hover:text-high"
        >
          <TerminalWindowIcon className="size-3.5" weight="duotone" />
          <PlusIcon className="size-3" weight="bold" />
          <span>Mở Terminal</span>
        </button>
      </div>
    );
  }

  // Tool content - render static content using VirtualizedProcessLogs
  if (content.type === 'tool') {
    const toolLogs: LogEntry[] = content.content
      .split('\n')
      .map((line) => ({ type: 'STDOUT' as const, content: line }));

    return (
      <div className={cn('h-full bg-secondary flex flex-col', className)}>
        <div className="px-4 py-2 border-b border-border text-sm font-medium text-normal shrink-0">
          {content.toolName}
        </div>
        {content.command && (
          <div className="px-4 py-2 font-mono text-xs text-low border-b border-border bg-tertiary shrink-0">
            $ {content.command}
          </div>
        )}
        <div className="flex-1 min-h-0">
          <VirtualizedProcessLogs
            logs={toolLogs}
            error={null}
            searchQuery={searchQuery}
            matchIndices={matchIndices}
            currentMatchIndex={currentMatchIndex}
          />
        </div>
      </div>
    );
  }

  // Terminal content - render terminal with collapse & close-and-stop actions
  if (content.type === 'terminal') {
    return (
      <div className={cn('h-full bg-secondary flex flex-col', className)}>
        <div className="px-4 py-1 flex items-center justify-between shrink-0 h-8">
          <span className="text-sm font-medium text-normal">
            {t('processes.terminal')}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={collapseTerminal}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-low hover:bg-primary hover:text-normal transition-colors"
              title="Thu gọn vùng xem Terminal (giữ phiên chạy ngầm)"
            >
              <ArrowsInSimpleIcon className="size-3.5" weight="bold" />
              <span>Thu gọn</span>
            </button>
            <button
              type="button"
              onClick={handleCloseAndStopTerminal}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-rose-300/90 hover:bg-rose-500/15 hover:text-rose-200 transition-colors"
              title="Đóng và dừng tất cả phiên Terminal"
            >
              <XIcon className="size-3.5" weight="bold" />
              <span>Đóng</span>
            </button>
          </div>
        </div>
        <div className="flex-1 flex min-h-0 border-t border-border">
          <div className="flex-1 min-h-0 w-full">
            <TerminalPanelContainer onAllTabsClosed={collapseTerminal} />
          </div>
        </div>
      </div>
    );
  }

  // Process logs - render with VirtualizedProcessLogs, plus an interactive
  // control bar for headed (detached tmux) executions.
  return (
    <div className={cn('h-full bg-secondary flex flex-col', className)}>
      {isLiveHeaded && (
        <div className="px-base py-half flex items-center gap-base border-b border-border bg-tertiary shrink-0">
          <ButtonGroup>
            <ButtonGroupItem
              active={processView === 'log'}
              onClick={() => setViewState({ processId, view: 'log' })}
            >
              {t('processes.viewLog')}
            </ButtonGroupItem>
            <ButtonGroupItem
              active={processView === 'terminal'}
              onClick={() => setViewState({ processId, view: 'terminal' })}
            >
              {t('processes.viewTerminal')}
            </ButtonGroupItem>
          </ButtonGroup>
        </div>
      )}
      {sessionEndedNotice && (
        <div className="px-base py-half text-xs text-low border-b border-border bg-tertiary shrink-0">
          {t('processes.sessionEnded')}
        </div>
      )}
      {selectedProcess && interactiveConfig && (
        <>
          <InteractiveControlBar
            process={selectedProcess}
            config={interactiveConfig}
          />
          <HeadedApprovalsPanel executionProcessId={selectedProcess.id} />
        </>
      )}
      {processView === 'terminal' ? (
        <HeadedTerminalView processId={processId} />
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          {isCodingAgentProcess && (
            <div className="flex items-center justify-between gap-2 border-b border-border bg-primary/40 px-3 py-1.5 text-[11px] text-low shrink-0">
              <span>
                Log JSON thô của CLI Agent — nội dung hội thoại đã được hiển thị ở cột Chat bên trái.
              </span>
            </div>
          )}
          {showFlutterLogTools && (
            <div className="flex flex-col border-b border-border bg-primary/40 shrink-0">
              <div className="flex items-center gap-1.5 px-3 py-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setFlutterFilter('all')}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 transition-colors',
                    flutterFilter === 'all'
                      ? 'border-border bg-secondary text-high'
                      : 'border-transparent text-low hover:text-normal'
                  )}
                >
                  Tất cả ({logs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFlutterFilter('flutter')}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 font-mono transition-colors',
                    flutterFilter === 'flutter'
                      ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                      : 'border-transparent text-low hover:text-normal'
                  )}
                >
                  flutter: ({flutterCounts.flutter})
                </button>
                <button
                  type="button"
                  onClick={() => setFlutterFilter('error')}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 transition-colors',
                    flutterFilter === 'error'
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                      : flutterCounts.error > 0
                        ? 'border-rose-500/25 text-rose-300/90 hover:bg-rose-500/10'
                        : 'border-transparent text-low hover:text-normal'
                  )}
                >
                  Lỗi &amp; Overflow ({flutterCounts.error})
                </button>
              </div>
              {latestFlutterError &&
                dismissedErrorKey !== latestFlutterError.title && (
                  <div className="mx-3 mb-2 flex items-start justify-between gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-xs">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 font-medium text-rose-200">
                        <WarningIcon
                          className="size-3.5 shrink-0 text-rose-400"
                          weight="bold"
                        />
                        <span className="truncate">
                          {latestFlutterError.title}
                        </span>
                      </div>
                      {latestFlutterError.fileRef && (
                        <button
                          type="button"
                          onClick={() =>
                            handleClickDartRef(latestFlutterError.fileRef!)
                          }
                          className="block truncate font-mono text-[11px] text-sky-400 underline hover:text-sky-300"
                        >
                          {latestFlutterError.fileRef}
                        </button>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleSendFlutterErrorToAgent}
                        className="inline-flex h-6 items-center gap-1 rounded bg-brand px-2 text-[11px] font-semibold text-white transition-colors hover:bg-brand-hover"
                      >
                        <SparkleIcon className="size-3" weight="fill" />
                        Gửi lỗi cho Agent
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDismissedErrorKey(latestFlutterError.title)
                        }
                        aria-label="Đóng thông báo lỗi"
                        className="rounded p-0.5 text-rose-300/70 hover:text-rose-200"
                      >
                        <XIcon className="size-3.5" />
                      </button>
                    </div>
                  </div>
                )}
            </div>
          )}
          <div className="flex-1 min-h-0">
            <VirtualizedProcessLogs
              key={`${processId}:${flutterFilter}`}
              logs={displayedProcessLogs}
              error={error}
              searchQuery={searchQuery}
              matchIndices={matchIndices}
              currentMatchIndex={currentMatchIndex}
              onClickDartRef={handleClickDartRef}
              canLinkDartRef={canLinkDartRef}
            />
          </div>
        </div>
      )}
    </div>
  );
}
