import { useEffect } from 'react';
import { getDesktopBridge } from '@/shared/lib/platform';
import { useAppUpdateStore } from '@/shared/stores/useAppUpdateStore';

/**
 * Listens for the `update-installed` event emitted by Electron autoUpdater
 * after a new version is downloaded.
 */
export function useDesktopUpdateReady() {
  const setUpdate = useAppUpdateStore((s) => s.setUpdate);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge) return;

    return bridge.onUpdateReady(({ newVersion }) => {
      setUpdate(newVersion, () => {
        void bridge.restartAndInstallUpdate();
      });
    });
  }, [setUpdate]);
}
