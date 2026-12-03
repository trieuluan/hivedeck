import { useEffect } from 'react';
import { getDesktopBridge } from '@/shared/lib/platform';
import { router } from '@web/app/router';

/**
 * Listens for notification clicks emitted by the Electron main process
 * when the user clicks an OS notification, and navigates to its deeplink.
 */
export function useDesktopNotificationNavigation() {
  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge) return;

    return bridge.onNotificationClicked(({ deeplinkPath }) => {
      if (deeplinkPath) {
        router.navigate({ to: deeplinkPath as '/' });
      }
    });
  }, []);
}
