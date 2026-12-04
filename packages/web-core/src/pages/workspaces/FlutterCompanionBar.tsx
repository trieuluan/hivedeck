import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowsClockwiseIcon,
  CameraIcon,
  DeviceMobileIcon,
  LayoutIcon,
  LightningIcon,
  MagnifyingGlassIcon,
  PlayIcon,
  SpinnerIcon,
  StopIcon,
} from '@phosphor-icons/react';
import type { ExecutionProcess } from 'shared/types';
import { executionProcessesApi } from '@/shared/lib/api';
import { makeLocalApiRequest } from '@/shared/lib/localApiTransport';
import { cn } from '@/shared/lib/utils';
import { useExecutionProcessesContext } from '@/shared/hooks/useExecutionProcessesContext';
import { workspaceSummaryKeys } from '@/shared/hooks/workspaceSummaryKeys';
import { useLogStream } from '@/shared/hooks/useLogStream';
import { useLogsPanel } from '@/shared/hooks/useLogsPanel';
import { useWorkspaceFileIndex } from '@/shared/hooks/useWorkspaceFileIndex';
import { useBrowserTabsStore } from '@/shared/stores/useBrowserTabsStore';
import { openInWorkbench } from '@/shared/stores/useWorkbenchInspectorStore';
import {
  RIGHT_MAIN_PANEL_MODES,
  useWorkspacePanelState,
} from '@/shared/stores/useUiPreferencesStore';
import {
  extractFlutterSessionUrls,
  isFlutterWorkspaceLookup,
} from '@/shared/lib/flutterLogParser';

interface FlutterDevice {
  id: string;
  name: string;
  platform: string;
  is_emulator: boolean;
  is_booted: boolean;
}

interface FlutterCompanionBarProps {
  workspaceId: string;
}

export function FlutterCompanionBar({ workspaceId }: FlutterCompanionBarProps) {
  const queryClient = useQueryClient();
  const workspaceFileLookup = useWorkspaceFileIndex(workspaceId);
  const { executionProcessesVisible } = useExecutionProcessesContext();
  const { viewProcessInPanel } = useLogsPanel();
  const { setRightMainPanelMode } = useWorkspacePanelState(workspaceId);

  const runningDevServers = useMemo(
    () =>
      executionProcessesVisible.filter(
        (p) => p.status === 'running' && p.run_reason === 'devserver'
      ),
    [executionProcessesVisible]
  );

  const runningFlutterProcess = runningDevServers[0] ?? null;
  const isRunningFlutter = runningDevServers.length > 0;
  const { logs } = useLogStream(runningFlutterProcess?.id ?? '');
  const flutterUrls = useMemo(
    () =>
      isRunningFlutter
        ? extractFlutterSessionUrls(logs)
        : { vmServiceUri: null, devToolsUrl: null, isAppReady: false },
    [isRunningFlutter, logs]
  );

  useEffect(() => {
    if (!isRunningFlutter) {
      setDebugPaintEnabled(false);
    }
  }, [isRunningFlutter]);

  const isFlutterWorkspace = useMemo(
    () =>
      isFlutterWorkspaceLookup(workspaceFileLookup) ||
      Boolean(flutterUrls.vmServiceUri || flutterUrls.devToolsUrl),
    [flutterUrls.devToolsUrl, flutterUrls.vmServiceUri, workspaceFileLookup]
  );

  const {
    data: devices = [],
    isFetching: isLoadingDevices,
    refetch: refetchDevices,
  } = useQuery<FlutterDevice[]>({
    queryKey: ['flutter-devices', workspaceId],
    queryFn: async () => {
      const res = await makeLocalApiRequest(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/flutter/devices`
      );
      if (!res.ok) return [];
      const body = (await res.json()) as {
        success?: boolean;
        data?: { devices?: FlutterDevice[] };
      };
      return body?.success && Array.isArray(body.data?.devices)
        ? body.data.devices
        : [];
    },
    enabled: isFlutterWorkspace,
    staleTime: 60_000,
  });

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [busyAction, setBusyAction] = useState<
    | 'run'
    | 'stop'
    | 'hot_reload'
    | 'hot_restart'
    | 'debug_paint'
    | 'screenshot'
    | null
  >(null);
  const [debugPaintEnabled, setDebugPaintEnabled] = useState(false);
  const [feedback, setFeedback] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);

  useEffect(() => {
    if (devices.length === 0) return;
    if (
      !selectedDeviceId ||
      !devices.some((d) => d.id === selectedDeviceId)
    ) {
      const preferred =
        devices.find((d) => d.is_booted) ?? devices[0];
      setSelectedDeviceId(preferred.id);
    }
  }, [devices, selectedDeviceId]);

  const showFeedback = useCallback((text: string, isError = false) => {
    setFeedback({ text, isError });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 3000);
  }, []);

  const handleRun = useCallback(async () => {
    if (!selectedDeviceId || busyAction) return;
    setBusyAction('run');
    try {
      const res = await makeLocalApiRequest(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/flutter/run`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device_id: selectedDeviceId }),
        }
      );
      const body = (await res.json()) as {
        success?: boolean;
        data?: ExecutionProcess;
        message?: string;
      };
      if (!res.ok || !body?.success || !body.data) {
        showFeedback(body?.message || 'Không thể chạy flutter run', true);
        return;
      }
      viewProcessInPanel(body.data.id);
      void queryClient.invalidateQueries({
        queryKey: ['executionProcesses', workspaceId],
      });
      showFeedback('Đang khởi chạy Flutter...');
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, queryClient, selectedDeviceId, showFeedback, viewProcessInPanel, workspaceId]);

  const handleStop = useCallback(async () => {
    if (runningDevServers.length === 0 || busyAction) return;
    setBusyAction('stop');
    try {
      await Promise.all(
        runningDevServers.map((ds) =>
          executionProcessesApi.stopExecutionProcess(ds.id)
        )
      );
      await queryClient.invalidateQueries({
        queryKey: ['executionProcesses', workspaceId],
      });
      void queryClient.invalidateQueries({ queryKey: workspaceSummaryKeys.all });
      showFeedback('⏹ Đã dừng');
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, queryClient, runningDevServers, showFeedback, workspaceId]);

  const runAction = useCallback(
    async (
      action: 'hot_reload' | 'hot_restart' | 'debug_paint',
      enabled?: boolean
    ) => {
      if (busyAction) return;
      setBusyAction(action);
      const started = performance.now();
      try {
        const res = await makeLocalApiRequest(
          `/api/workspaces/${encodeURIComponent(workspaceId)}/flutter/action`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action,
              vm_service_uri: flutterUrls.vmServiceUri,
              ...(enabled !== undefined ? { enabled } : {}),
            }),
          }
        );
        const body = (await res.json()) as {
          success?: boolean;
          message?: string;
        };
        if (!res.ok || !body?.success) {
          showFeedback(body?.message || 'Thao tác Flutter thất bại', true);
          return;
        }
        const elapsed = Math.max(1, Math.round(performance.now() - started));
        if (action === 'hot_reload') {
          showFeedback(`⚡ ${elapsed}ms`);
        } else if (action === 'hot_restart') {
          showFeedback(`↻ ${elapsed}ms`);
        } else if (action === 'debug_paint') {
          const nextState = Boolean(enabled);
          setDebugPaintEnabled(nextState);
          showFeedback(nextState ? 'Debug Paint: ON' : 'Debug Paint: OFF');
        }
      } catch (err) {
        showFeedback(err instanceof Error ? err.message : String(err), true);
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, flutterUrls.vmServiceUri, showFeedback, workspaceId]
  );

  const handleCaptureScreenshot = useCallback(async () => {
    if (busyAction) return;
    setBusyAction('screenshot');
    try {
      const res = await makeLocalApiRequest(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/flutter/screenshot`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            device_id: selectedDeviceId || undefined,
          }),
        }
      );
      const body = (await res.json()) as {
        success?: boolean;
        data?: { path: string; filename: string };
        message?: string;
      };
      if (!res.ok || !body?.success || !body.data) {
        showFeedback(body?.message || 'Không chụp được Simulator', true);
        return;
      }
      openInWorkbench(workspaceId, {
        type: 'file',
        path: body.data.path,
      });
      showFeedback(`📸 ${body.data.filename}`);
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, selectedDeviceId, showFeedback, workspaceId]);

  const handleOpenInspector = useCallback(() => {
    if (!flutterUrls.devToolsUrl) return;
    const store = useBrowserTabsStore.getState();
    const existingTabs = store.tabsByWorkspace[workspaceId] ?? [];
    const inspectorTab = existingTabs.find(
      (t) => t.title === 'Flutter Inspector'
    );
    if (inspectorTab) {
      store.updateTab(workspaceId, inspectorTab.id, {
        url: flutterUrls.devToolsUrl,
        preferredScreenSize: 'fluid',
        navTarget: {
          url: flutterUrls.devToolsUrl,
          seq: (inspectorTab.navTarget?.seq ?? 0) + 1,
        },
      });
      store.setActiveTab(workspaceId, inspectorTab.id);
    } else {
      store.createTab(workspaceId, flutterUrls.devToolsUrl, {
        title: 'Flutter Inspector',
        activate: true,
        preferredScreenSize: 'fluid',
      });
    }
    setRightMainPanelMode(RIGHT_MAIN_PANEL_MODES.PREVIEW);
  }, [flutterUrls.devToolsUrl, setRightMainPanelMode, workspaceId]);

  const selectedDevice = useMemo(
    () => devices.find((d) => d.id === selectedDeviceId) ?? null,
    [devices, selectedDeviceId]
  );
  const isMobileSimDevice = Boolean(
    selectedDevice &&
      (selectedDevice.is_emulator ||
        /^(ios|android)/i.test(selectedDevice.platform)) &&
      !/web|chrome/i.test(selectedDevice.platform)
  );

  const canHotReload =
    isRunningFlutter && flutterUrls.isAppReady && busyAction === null;
  const canHotRestart =
    isRunningFlutter && flutterUrls.isAppReady && busyAction === null;
  const canDebugPaint =
    isRunningFlutter && Boolean(flutterUrls.vmServiceUri) && busyAction === null;
  const canCaptureSim =
    isRunningFlutter && isMobileSimDevice && busyAction === null;
  const canOpenInspector =
    isRunningFlutter && Boolean(flutterUrls.devToolsUrl);

  const disabledControlClass =
    'border-border/60 bg-primary/40 text-low/50 cursor-not-allowed';

  if (!isFlutterWorkspace) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-gradient-to-r from-sky-500/10 via-secondary/40 to-secondary/30 px-2.5 py-1.5 text-xs shrink-0">
      <div className="inline-flex items-center gap-1 font-medium text-sky-300 shrink-0 pr-1">
        <DeviceMobileIcon className="size-3.5" weight="bold" />
        <span>Flutter</span>
      </div>

      <select
        value={selectedDeviceId}
        onChange={(e) => setSelectedDeviceId(e.target.value)}
        disabled={isLoadingDevices || devices.length === 0 || isRunningFlutter}
        aria-label="Chọn thiết bị Flutter"
        title={
          isRunningFlutter
            ? 'Dừng ứng dụng đang chạy để đổi thiết bị'
            : 'Chọn thiết bị chạy Flutter'
        }
        className="h-6 max-w-[185px] rounded-sm border border-border bg-primary px-1.5 text-[11px] text-high focus:outline-none focus:ring-1 focus:ring-sky-500/60 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {devices.length === 0 ? (
          <option value="">
            {isLoadingDevices ? 'Đang tìm thiết bị...' : 'Chưa thấy thiết bị'}
          </option>
        ) : (
          devices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} ({d.platform})
              {d.is_booted ? ' · Booted' : ''}
            </option>
          ))
        )}
      </select>

      <button
        type="button"
        disabled={isLoadingDevices}
        onClick={() => void refetchDevices()}
        title="Quét lại danh sách thiết bị Flutter / Simulator"
        aria-label="Quét lại thiết bị Flutter"
        className="inline-flex h-6 w-6 items-center justify-center rounded-sm border border-border bg-primary text-low transition-colors hover:text-high disabled:opacity-45"
      >
        <ArrowsClockwiseIcon
          className={cn('size-3', isLoadingDevices && 'animate-spin')}
        />
      </button>

      {isRunningFlutter ? (
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void handleStop()}
          title="Dừng tiến trình flutter run đang chạy"
          className="inline-flex h-6 items-center gap-1 rounded-sm border border-rose-500/40 bg-rose-500/15 px-2 text-[11px] font-medium text-rose-300 transition-colors hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {busyAction === 'stop' ? (
            <SpinnerIcon className="size-3 animate-spin" />
          ) : (
            <StopIcon className="size-3" weight="fill" />
          )}
          <span>Stop</span>
        </button>
      ) : (
        <button
          type="button"
          disabled={!selectedDeviceId || busyAction !== null}
          onClick={() => void handleRun()}
          title="Khởi chạy flutter run trên thiết bị đã chọn"
          className="inline-flex h-6 items-center gap-1 rounded-sm border border-emerald-500/35 bg-emerald-500/15 px-2 text-[11px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {busyAction === 'run' ? (
            <SpinnerIcon className="size-3 animate-spin" />
          ) : (
            <PlayIcon className="size-3" weight="fill" />
          )}
          <span>Run</span>
        </button>
      )}

      <button
        type="button"
        disabled={!canHotReload}
        onClick={() => void runAction('hot_reload')}
        title={
          canHotReload
            ? 'Hot Reload (SIGUSR1 / VM Service)'
            : isRunningFlutter
              ? 'Đang chờ ứng dụng Flutter sẵn sàng để Hot Reload...'
              : 'Nhấn Run để khởi chạy Flutter trước khi Hot Reload'
        }
        className={cn(
          'inline-flex h-6 items-center gap-1 rounded-sm border px-2 text-[11px] font-medium transition-colors',
          canHotReload
            ? 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
            : disabledControlClass
        )}
      >
        {busyAction === 'hot_reload' ? (
          <SpinnerIcon className="size-3 animate-spin" />
        ) : (
          <LightningIcon className="size-3" weight="fill" />
        )}
        <span>Hot Reload</span>
      </button>

      <button
        type="button"
        disabled={!canHotRestart}
        onClick={() => void runAction('hot_restart')}
        title={
          canHotRestart
            ? 'Hot Restart (SIGUSR2)'
            : isRunningFlutter
              ? 'Đang chờ ứng dụng Flutter sẵn sàng để Restart...'
              : 'Nhấn Run để khởi chạy Flutter trước khi Restart'
        }
        className={cn(
          'inline-flex h-6 items-center gap-1 rounded-sm border px-2 text-[11px] transition-colors',
          canHotRestart
            ? 'border-border bg-primary text-normal hover:text-high'
            : disabledControlClass
        )}
      >
        {busyAction === 'hot_restart' ? (
          <SpinnerIcon className="size-3 animate-spin" />
        ) : (
          <ArrowsClockwiseIcon className="size-3" />
        )}
        <span>Restart</span>
      </button>

      <button
        type="button"
        disabled={!canDebugPaint}
        onClick={() => void runAction('debug_paint', !debugPaintEnabled)}
        title={
          canDebugPaint
            ? 'Bật/Tắt Debug Paint lưới layout trên ứng dụng'
            : isRunningFlutter
              ? 'Đang chờ Dart VM Service URI...'
              : 'Nhấn Run để bật Debug Paint khi app đang chạy'
        }
        className={cn(
          'inline-flex h-6 items-center gap-1 rounded-sm border px-2 text-[11px] transition-colors',
          !canDebugPaint
            ? disabledControlClass
            : debugPaintEnabled
              ? 'border-emerald-500/45 bg-emerald-500/20 text-emerald-300'
              : 'border-border bg-primary text-normal hover:text-high'
        )}
      >
        <LayoutIcon className="size-3" />
        <span>Debug Paint</span>
      </button>

      <button
        type="button"
        disabled={!canCaptureSim}
        onClick={() => void handleCaptureScreenshot()}
        title={
          !isRunningFlutter
            ? 'Nhấn Run để chạy Simulator/Emulator trước khi chụp màn hình'
            : !isMobileSimDevice
              ? 'Chụp Sim chỉ áp dụng khi chạy trên iOS Simulator / Android Emulator'
              : 'Chụp ảnh màn hình Simulator/Emulator hiện tại và mở trong Inspector'
        }
        className={cn(
          'inline-flex h-6 items-center gap-1 rounded-sm border px-2 text-[11px] transition-colors',
          canCaptureSim
            ? 'border-border bg-primary text-normal hover:text-high'
            : disabledControlClass
        )}
      >
        {busyAction === 'screenshot' ? (
          <SpinnerIcon className="size-3 animate-spin" />
        ) : (
          <CameraIcon className="size-3" />
        )}
        <span>Chụp Sim</span>
      </button>

      <button
        type="button"
        disabled={!canOpenInspector}
        onClick={handleOpenInspector}
        title={
          canOpenInspector
            ? 'Mở Flutter DevTools Inspector (Fluid 100%) trong tab Browser'
            : isRunningFlutter
              ? 'Chờ flutter run khởi tạo URL DevTools...'
              : 'Nhấn Run để khởi chạy Flutter trước khi mở Inspector'
        }
        className={cn(
          'inline-flex h-6 items-center gap-1 rounded-sm border px-2 text-[11px] font-medium transition-colors',
          canOpenInspector
            ? 'border-sky-500/40 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'
            : disabledControlClass
        )}
      >
        <MagnifyingGlassIcon className="size-3" weight="bold" />
        <span>Mở Inspector ↗</span>
      </button>

      {feedback && (
        <span
          className={cn(
            'ml-auto rounded px-1.5 py-0.5 font-mono text-[11px]',
            feedback.isError
              ? 'bg-rose-500/15 text-rose-300'
              : 'bg-emerald-500/15 text-emerald-300'
          )}
        >
          {feedback.text}
        </span>
      )}
    </div>
  );
}
